package repoconfig

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// write puts a config file in a fresh repository root and returns the root.
//
// The fixture is written with this package's real FileName, which is safe *here*
// because nothing walks up out of a temp directory looking for one. Fixtures that
// live in the repository tree must never be called that: `vantage-check` finds
// `.vantage.toml` by walking up from any document below it, so a committed one
// would silently retune the documentation gate.
func write(t *testing.T, body string) string {
	t.Helper()
	root := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(root, FileName), []byte(body), 0o644))
	return root
}

func TestParseReadsTheStarredTable(t *testing.T) {
	s, _, err := Parse([]byte("[starred]\npromote = [\"roadmap.md\", \"docs/*.md\"]\n"))
	require.NoError(t, err)
	require.Equal(t, []string{"roadmap.md", "docs/*.md"}, s.Starred.Promote)
	require.False(t, s.IsZero())
}

// The theme a repository offers is a top-level key, so a file that says only
// that is still a file the server acts on.
func TestParseReadsTheThemeKey(t *testing.T) {
	s, _, err := Parse([]byte("theme = \"catppuccin\"\n"))
	require.NoError(t, err)
	require.Equal(t, "catppuccin", s.Theme)
	require.False(t, s.IsZero(),
		"a repository offering a theme and nothing else must not read as empty")
}

// TOML puts a bare key after a table header *inside* that table, so a theme
// written below `[check]` is `check.theme` and not ours at all. That trap is
// pinned here because it is the mistake a reader of this file will make, and
// because the other reader of the file is what catches it: `vantage-check`
// polices its own table's keys, so `check.theme` fails a run loudly rather than
// doing nothing.
func TestAThemeUnderTheCheckersTableIsNotOurs(t *testing.T) {
	s, _, err := Parse([]byte("[check]\nstrict = true\ntheme = \"catppuccin\"\n"))
	require.NoError(t, err, "another tool's keys are not ours to reject")
	require.Empty(t, s.Theme)
}

// Guessing at a shape that does not exist has to be an error rather than a key
// that quietly does nothing, which is the discipline the `[starred]` table holds.
// Here it is the decoder's type check that says so, not the unknown-key branch,
// because `theme` is a scalar the decoder consumes either way.
func TestParseRejectsAThemeTable(t *testing.T) {
	for name, body := range map[string]string{
		"table":  "[theme]\nname = \"catppuccin\"\n",
		"dotted": "theme.name = \"catppuccin\"\n",
	} {
		t.Run(name, func(t *testing.T) {
			s, _, err := Parse([]byte(body))
			require.Error(t, err)
			require.True(t, s.IsZero(), "a rejected file must yield nothing, not half")
		})
	}
}

// The whole point of sharing the file: the checker's table is not ours to read,
// and it is not ours to reject either.
func TestParseReadsPastTheCheckersTable(t *testing.T) {
	s, _, err := Parse([]byte("[check]\nstrict = true\n\n[check.rules]\n\"link/x\" = \"off\"\n"))
	require.NoError(t, err)
	require.True(t, s.IsZero())
}

// Nor another tool's.
func TestParseReadsPastAnotherToolsTable(t *testing.T) {
	s, _, err := Parse([]byte("[tool.ruff]\nline-length = 100\n\n[starred]\npromote = [\"a.md\"]\n"))
	require.NoError(t, err)
	require.Equal(t, []string{"a.md"}, s.Starred.Promote)
}

// Inside our own table, a key this server does not know is ignored with a
// warning, and the rest of the file applies (OQ-VS5). It may be a newer
// release's, and refusing the file over it would cost the repository its stars,
// its theme and its planning table on every older server. It may also be a
// typo, so the warning is not silence: it names the key, the release that does
// not know it, what the table does take, and both fixes.
func TestParseIgnoresAnUnknownKeyInOurTableWithAWarning(t *testing.T) {
	s, warnings, err := Parse([]byte("theme = \"catppuccin\"\n\n[starred]\npromote = [\"a.md\"]\npromotes = [\"roadmap.md\"]\n"))
	require.NoError(t, err)
	require.Equal(t, []string{"a.md"}, s.Starred.Promote)
	require.Equal(t, "catppuccin", s.Theme)
	require.Equal(t, []string{
		".vantage.toml: unknown key starred.promotes, which this development build of Vantage does not know, so this server ignores it and reads the rest of the file. Here [starred] takes only promote. If this repository is configured for a newer Vantage, keep the key; if it is a typo, fix it.",
	}, warnings)

	s, warnings, err = Parse([]byte("[planning]\nexclude = [\"docs/gallery/**\"]\nfuture-key = 1\n\n[planning.future]\nkey = 1\nother = 2\n"))
	require.NoError(t, err)
	require.Equal(t, []string{"docs/gallery/**"}, s.Planning.Resolved().Exclude)
	require.Len(t, warnings, 2, "one warning per unknown key, and an unknown sub-table is one key")
	require.Contains(t, warnings[0], "unknown key planning.future-key, which this development build of Vantage does not know")
	require.Contains(t, warnings[0], "Here [planning] takes roadmap, include, exclude, max-file-bytes, max-candidates and a [planning.stages] table.")
	require.Contains(t, warnings[1], "unknown key planning.future, which")
}

// A key that needs quoting is named the way TOML writes it, so the warning
// points at the line as written.
func TestParseNamesAQuotedKeyAsTOMLWritesIt(t *testing.T) {
	_, warnings, err := Parse([]byte("[planning]\n\"max files\" = 3\n"))
	require.NoError(t, err)
	require.Len(t, warnings, 1)
	require.Contains(t, warnings[0], `unknown key planning."max files",`)
}

// A release names itself in the warning, so whoever reads the log can tell a
// key from a newer release from a typo; a development build names no release.
func TestServerNameIsTheReleaseOrADevelopmentBuild(t *testing.T) {
	require.Equal(t, "Vantage 0.8.0", serverName("0.8.0"))
	require.Equal(t, "this development build of Vantage", serverName(""))
}

// One of the file's own top-level names written inside one of the server's
// tables is not unknown but misplaced: TOML reads a key written after a [table]
// header as part of that table. Ignoring it would leave the line doing nothing,
// so it still refuses the file, and says where the line goes, in vantage-check's
// words for the same mistake.
func TestParseRefusesATopLevelNameInsideOurTable(t *testing.T) {
	move := "move it above the first [table]."
	for body, want := range map[string]string{
		"[starred]\npromote = [\"a.md\"]\ntheme = \"catppuccin\"\n": "unknown key starred.theme. `theme` is a top-level key, and TOML reads a key written after a [table] header as part of that table: " + move,
		"[starred]\npromote = [\"a.md\"]\ntarget = \"0.8\"\n":       "unknown key starred.target. `target` is a top-level key",
		"[planning]\nexclude = []\ntheme = \"catppuccin\"\n":        "unknown key planning.theme. `theme` is a top-level key",
		"[planning]\nexclude = []\ntarget = \"0.8\"\n":              "unknown key planning.target. `target` is a top-level key",
		"[planning]\n[planning.starred]\npromote = [\"a.md\"]\n":    "unknown key planning.starred. `starred` is the viewer's own table, not part of this one: write it as a top-level [starred] table.",
	} {
		s, warnings, err := Parse([]byte(body))
		require.Error(t, err, body)
		require.Contains(t, err.Error(), want, body)
		require.True(t, s.IsZero(), "a rejected file must yield nothing, not half")
		require.Empty(t, warnings)
	}
}

// A known key with a value it cannot take still refuses the whole file, an
// unknown key beside it notwithstanding: only the unknown key is forgiven.
func TestParseStillRefusesABadValueBesideAnUnknownKey(t *testing.T) {
	s, warnings, err := Parse([]byte("theme = \"catppuccin\"\n\n[planning]\nfuture-key = 1\nmax-candidates = 0\n"))
	require.Error(t, err)
	require.Contains(t, err.Error(), "planning.max-candidates")
	require.True(t, s.IsZero())
	require.Empty(t, warnings)
}

func TestParseRejectsBadSyntaxAndTypes(t *testing.T) {
	for name, body := range map[string]string{
		"syntax":         "[starred\npromote = []\n",
		"wrong type":     "[starred]\npromote = \"roadmap.md\"\n",
		"duplicate key":  "[starred]\npromote = [\"a\"]\npromote = [\"b\"]\n",
		"element type":   "[starred]\npromote = [1, 2]\n",
		"table not list": "[starred]\n[starred.promote]\na = 1\n",
		"theme type":     "theme = 7\n",
		"theme list":     "theme = [\"catppuccin\"]\n",
	} {
		t.Run(name, func(t *testing.T) {
			s, _, err := Parse([]byte(body))
			require.Error(t, err)
			require.True(t, s.IsZero(), "a rejected file must yield nothing, not half")
		})
	}
}

func TestMissingFileIsNotAnError(t *testing.T) {
	c := New(t.TempDir())
	s, err := c.Settings()
	require.NoError(t, err)
	require.True(t, s.IsZero())
}

// An unknown key reaches the server's log once per version of the file, not
// once per request: Settings runs on every page load that needs the file, and
// the same line on each would bury it. An edit is a new version, warned about
// anew if the key is still there.
func TestConfigLogsAnUnknownKeyOncePerVersionOfTheFile(t *testing.T) {
	root := write(t, "[starred]\npromote = [\"a.md\"]\npinned = [\"b.md\"]\n")
	var log bytes.Buffer
	c := New(root)
	c.logger = slog.New(slog.NewTextHandler(&log, nil))
	clock := time.Unix(1700000000, 0)
	c.now = func() time.Time { return clock }

	for range 3 {
		s, err := c.Settings()
		require.NoError(t, err)
		require.Equal(t, []string{"a.md"}, s.Starred.Promote, "the rest of the file applies")
		clock = clock.Add(reloadInterval + time.Second)
	}
	_, err := c.SettingsNow()
	require.NoError(t, err)
	require.Equal(t, 1, strings.Count(log.String(), "level=WARN"), log.String())
	require.Contains(t, log.String(), "unknown key starred.pinned")
	require.Contains(t, log.String(), "path="+c.Path())

	require.NoError(t, os.WriteFile(c.Path(),
		[]byte("[starred]\npromote = [\"a.md\"]\npinned = [\"b.md\", \"c.md\"]\n"), 0o644))
	_, err = c.SettingsNow()
	require.NoError(t, err)
	require.Equal(t, 2, strings.Count(log.String(), "level=WARN"), log.String())
}

func TestSettingsSurfacesTheParseError(t *testing.T) {
	c := New(write(t, "[starred]\npromote = \"a.md\"\n"))
	s, err := c.Settings()
	require.Error(t, err)
	require.True(t, s.IsZero(),
		"a repository with a bad config is served as if it had none")
}

// A directory, a symlink, or a device where the config should be. os.ReadFile
// would follow the symlink and read whatever it points at.
func TestReadRefusesWhatIsNotARegularFile(t *testing.T) {
	t.Run("directory", func(t *testing.T) {
		root := t.TempDir()
		require.NoError(t, os.MkdirAll(filepath.Join(root, FileName), 0o755))
		_, err := New(root).Settings()
		require.Error(t, err)
		require.Contains(t, err.Error(), "not a regular file")
	})

	t.Run("symlink", func(t *testing.T) {
		root := t.TempDir()
		secret := filepath.Join(t.TempDir(), "secret.toml")
		require.NoError(t, os.WriteFile(secret, []byte("[starred]\npromote = [\"leaked.md\"]\n"), 0o600))
		require.NoError(t, os.Symlink(secret, filepath.Join(root, FileName)))

		s, err := New(root).Settings()
		require.Error(t, err)
		require.Contains(t, err.Error(), "not a regular file")
		require.True(t, s.IsZero(), "a symlinked config must not be read through")
	})
}

// A symlink swapped in between Lstat and Open must be refused: f.Stat()
// follows the open handle to a regular file, so only os.SameFile against the
// Lstat info catches the swap.
func TestReadRefusesASymlinkSwappedInAfterLstat(t *testing.T) {
	root := write(t, "[starred]\npromote = [\"safe.md\"]\n")
	path := filepath.Join(root, FileName)
	info, err := os.Lstat(path)
	require.NoError(t, err)

	secret := filepath.Join(t.TempDir(), "secret.toml")
	require.NoError(t, os.WriteFile(secret, []byte("[starred]\npromote = [\"leaked.md\"]\n"), 0o600))
	require.NoError(t, os.Remove(path))
	require.NoError(t, os.Symlink(secret, path))

	data, err := readGuarded(path, info)
	require.Error(t, err)
	require.Contains(t, err.Error(), "changed while opening")
	require.Nil(t, data)
}

func TestReadRefusesAnOversizedFile(t *testing.T) {
	root := t.TempDir()
	body := "[starred]\npromote = [\"" + strings.Repeat("x", maxSize) + "\"]\n"
	require.NoError(t, os.WriteFile(filepath.Join(root, FileName), []byte(body), 0o644))

	_, err := New(root).Settings()
	require.Error(t, err)
	require.Contains(t, err.Error(), "larger than")
}

// The throttle exists so /starred does not stat once per repository per request.
// It has to be a throttle and not a cache: an edit must land eventually.
func TestReloadIsThrottledThenPicksTheEditUp(t *testing.T) {
	root := write(t, "[starred]\npromote = [\"first.md\"]\n")
	c := New(root)

	clock := time.Unix(1700000000, 0)
	c.now = func() time.Time { return clock }

	s, err := c.Settings()
	require.NoError(t, err)
	require.Equal(t, []string{"first.md"}, s.Starred.Promote)

	require.NoError(t, os.WriteFile(filepath.Join(root, FileName),
		[]byte("[starred]\npromote = [\"second.md\"]\n"), 0o644))

	// Inside the interval: the edit is not looked for.
	s, err = c.Settings()
	require.NoError(t, err)
	require.Equal(t, []string{"first.md"}, s.Starred.Promote)

	clock = clock.Add(reloadInterval + time.Second)
	s, err = c.Settings()
	require.NoError(t, err)
	require.Equal(t, []string{"second.md"}, s.Starred.Promote)
}

// A file that appears after the server started, and one that is deleted.
func TestReloadNoticesTheFileAppearingAndVanishing(t *testing.T) {
	root := t.TempDir()
	c := New(root)
	clock := time.Unix(1700000000, 0)
	c.now = func() time.Time { return clock }

	s, err := c.Settings()
	require.NoError(t, err)
	require.True(t, s.IsZero())

	path := filepath.Join(root, FileName)
	require.NoError(t, os.WriteFile(path, []byte("[starred]\npromote = [\"a.md\"]\n"), 0o644))
	clock = clock.Add(reloadInterval + time.Second)
	s, err = c.Settings()
	require.NoError(t, err)
	require.Equal(t, []string{"a.md"}, s.Starred.Promote)

	require.NoError(t, os.Remove(path))
	clock = clock.Add(reloadInterval + time.Second)
	s, err = c.Settings()
	require.NoError(t, err)
	require.True(t, s.IsZero(), "removing the file must clear what it said")
}

// An edit that keeps the same mtime — a coarse-timestamped filesystem, or two
// writes inside one tick — must still be noticed when the length changes.
func TestReloadNoticesASameMtimeEdit(t *testing.T) {
	root := write(t, "[starred]\npromote = [\"a.md\"]\n")
	path := filepath.Join(root, FileName)
	c := New(root)
	clock := time.Unix(1700000000, 0)
	c.now = func() time.Time { return clock }

	_, err := c.Settings()
	require.NoError(t, err)

	info, err := os.Stat(path)
	require.NoError(t, err)
	require.NoError(t, os.WriteFile(path, []byte("[starred]\npromote = [\"a.md\", \"b.md\"]\n"), 0o644))
	require.NoError(t, os.Chtimes(path, info.ModTime(), info.ModTime()))

	clock = clock.Add(reloadInterval + time.Second)
	s, err := c.Settings()
	require.NoError(t, err)
	require.Len(t, s.Starred.Promote, 2)
}

func TestGetCachesPerRootAndClearCacheDrops(t *testing.T) {
	t.Cleanup(ClearCache)
	root := t.TempDir()

	a := Get(root)
	require.Same(t, a, Get(root), "the throttle is per-Config, so it must be shared")
	require.Same(t, a, Get(root+string(filepath.Separator)+"."), "keyed by the cleaned path")
	require.NotSame(t, a, Get(t.TempDir()))

	ClearCache()
	require.NotSame(t, a, Get(root))
}

func TestPathNamesTheSharedFile(t *testing.T) {
	root := t.TempDir()
	require.Equal(t, filepath.Join(root, ".vantage.toml"), New(root).Path())
}

// The Go half of the shared-file conformance check. Its sibling lives in
// packages/vantage-check/test/config.test.ts and parses the same bytes.
//
// One fixture rather than two copies, because the property under test is that the
// two readers agree about one file. Two fixtures would let them drift apart while
// both suites stayed green, which is exactly the failure sharing a file invites.
func TestSharedFixtureIsReadableByThisReader(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("testdata", "shared-config.toml"))
	require.NoError(t, err)

	s, warnings, err := Parse(data)
	require.NoError(t, err, "the checker's own sections, and its target, must not make this file unreadable")
	require.Empty(t, warnings, "the checker's own sections are not ours to warn about")
	require.Contains(t, string(data), "\ntarget = \"0.8\"\n", "the fixture must hold the checker's top-level key")
	require.Equal(t, []string{"roadmap.md", "docs/design/*.md"}, s.Starred.Promote)

	// [planning] is the table both readers parse, so this half asserts all of
	// it, not only the keys the server acts on.
	// Its roadmap is written as a string, which is a list of one.
	require.Equal(t, Planning{
		Roadmaps:      []string{"plans/ROADMAP.md"},
		Include:       []string{"docs/**", "plans/**"},
		Exclude:       []string{"docs/gallery/**"},
		MaxFileBytes:  65536,
		MaxCandidates: 250,
		Stages: map[string]string{
			"DRAFTED": "open", "SETTLED": "ready", "SHIPPED": "built", "RETIRED": "done",
		},
	}, s.Planning.Resolved())
}

// planningConfigCase is one row of testdata/planning-config.json. `planning` is
// vantage-md's PlanningConfig, camelCased, which is the checker's shape; the
// server's own [Planning] carries the same values under snake_case names.
//
// `roadmaps` is kept raw, so that a case which forgot the key cannot pass for
// one that says `null`: decoded straight into a slice, both would be nil.
type planningConfigCase struct {
	Name     string `json:"name"`
	TOML     string `json:"toml"`
	OK       bool   `json:"ok"`
	Planning *struct {
		Roadmaps      json.RawMessage   `json:"roadmaps"`
		Include       []string          `json:"include"`
		Exclude       []string          `json:"exclude"`
		MaxFileBytes  int64             `json:"maxFileBytes"`
		MaxCandidates int               `json:"maxCandidates"`
		Stages        map[string]string `json:"stages"`
	} `json:"planning"`
}

// The Go half of the [planning] conformance check. vantage-check's config test
// reads the same file, so the two readers accept and refuse exactly the same
// tables and resolve an accepted one to the same values.
func TestPlanningFixtureResolvesAsTheCheckerDoes(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("testdata", "planning-config.json"))
	require.NoError(t, err)
	var fixture struct {
		Cases []planningConfigCase `json:"cases"`
	}
	require.NoError(t, json.Unmarshal(data, &fixture))
	require.NotEmpty(t, fixture.Cases)

	for _, tc := range fixture.Cases {
		t.Run(tc.Name, func(t *testing.T) {
			s, warnings, err := Parse([]byte(tc.TOML))
			if !tc.OK {
				require.Error(t, err)
				require.True(t, s.IsZero(), "a rejected file must yield nothing, not half")
				return
			}
			require.NoError(t, err)
			require.Empty(t, warnings, "this fixture holds only keys both readers know")
			require.NotNil(t, tc.Planning, "an accepted case must say what it resolves to")
			require.NotEmpty(t, tc.Planning.Roadmaps, "an accepted case must say what roadmaps resolves to, null included")
			// null decodes to a nil slice and [] to an empty one, and the
			// comparison below tells the two apart, as the wire does.
			var roadmaps []string
			require.NoError(t, json.Unmarshal(tc.Planning.Roadmaps, &roadmaps))
			require.Equal(t, Planning{
				Roadmaps:      roadmaps,
				Include:       tc.Planning.Include,
				Exclude:       tc.Planning.Exclude,
				MaxFileBytes:  tc.Planning.MaxFileBytes,
				MaxCandidates: tc.Planning.MaxCandidates,
				Stages:        tc.Planning.Stages,
			}, s.Planning.Resolved())
		})
	}
}

// The fixture's rows that pin the edges this reader is most likely to get wrong
// are asserted to be there, so trimming the fixture cannot quietly drop them.
func TestPlanningFixtureKeepsItsEdgeCases(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("testdata", "planning-config.json"))
	require.NoError(t, err)
	var fixture struct {
		Cases []planningConfigCase `json:"cases"`
	}
	require.NoError(t, json.Unmarshal(data, &fixture))
	names := map[string]bool{}
	for _, tc := range fixture.Cases {
		names[tc.Name] = true
	}
	for _, want := range []string{
		"an empty [planning.stages] table is no stages",
		"an explicitly empty include is kept, not defaulted",
		"stages that are not a table",
		"a role outside the four",
		"a limit of zero",
		"no [planning] table",
		"a list of roadmaps, in the order written",
		"an empty list names no roadmap",
		"paths that differ only in case are two roadmaps",
		"a list holding a number",
		"a list holding a list",
		"a list naming one path twice",
		"a roadmap written as a table",
		"roadmaps written as an array of tables",
	} {
		require.True(t, names[want], "planning-config.json lost the case %q", want)
	}
}

// versionSkewCase is one row of testdata/version-skew-config.json: how each
// reader answers a file written for another release. Only `server`, and
// `planning` where the server accepts the file, are this reader's half.
type versionSkewCase struct {
	Name     string `json:"name"`
	TOML     string `json:"toml"`
	Server   string `json:"server"`
	Checker  string `json:"checker"`
	Says     string `json:"says"`
	Planning *struct {
		Roadmaps      json.RawMessage   `json:"roadmaps"`
		Include       []string          `json:"include"`
		Exclude       []string          `json:"exclude"`
		MaxFileBytes  int64             `json:"maxFileBytes"`
		MaxCandidates int               `json:"maxCandidates"`
		Stages        map[string]string `json:"stages"`
	} `json:"planning"`
}

// The Go half of the version-skew conformance check. vantage-check's config
// test reads the same cases and asserts its own answer to each. Both readers
// ignore a key they do not know in a table they read with a warning, `[planning]`
// above all, which both read; they differ where the fixture says so, which is
// where one of them does not read a table at all. The top-level `target` is the
// checker's, and the server steps over it in every form, a malformed one
// included.
func TestVersionSkewFixtureIsAnsweredAsTheServerShould(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("testdata", "version-skew-config.json"))
	require.NoError(t, err)
	var fixture struct {
		Cases []versionSkewCase `json:"cases"`
	}
	require.NoError(t, json.Unmarshal(data, &fixture))
	require.NotEmpty(t, fixture.Cases)

	answers := map[string]bool{}
	for _, tc := range fixture.Cases {
		t.Run(tc.Name, func(t *testing.T) {
			answers[tc.Server] = true
			s, warnings, err := Parse([]byte(tc.TOML))
			switch tc.Server {
			case "accepts":
				require.NoError(t, err)
				require.Empty(t, warnings)
			case "warns":
				require.NoError(t, err)
				require.Len(t, warnings, 1)
				require.Contains(t, warnings[0], tc.Says)
			case "refuses":
				require.Error(t, err)
				require.True(t, s.IsZero(), "a rejected file must yield nothing, not half")
				return
			default:
				t.Fatalf("server must be accepts, warns or refuses, not %q", tc.Server)
			}
			if tc.Planning == nil {
				return
			}
			var roadmaps []string
			require.NoError(t, json.Unmarshal(tc.Planning.Roadmaps, &roadmaps))
			require.Equal(t, Planning{
				Roadmaps:      roadmaps,
				Include:       tc.Planning.Include,
				Exclude:       tc.Planning.Exclude,
				MaxFileBytes:  tc.Planning.MaxFileBytes,
				MaxCandidates: tc.Planning.MaxCandidates,
				Stages:        tc.Planning.Stages,
			}, s.Planning.Resolved())
		})
	}
	require.True(t, answers["accepts"] && answers["warns"] && answers["refuses"], "the fixture must hold every answer")
}

// The cases the version-skew fixture exists for are asserted to be there, so
// trimming it cannot quietly drop one.
func TestVersionSkewFixtureKeepsItsEdgeCases(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("testdata", "version-skew-config.json"))
	require.NoError(t, err)
	var fixture struct {
		Cases []versionSkewCase `json:"cases"`
	}
	require.NoError(t, json.Unmarshal(data, &fixture))
	byName := map[string]versionSkewCase{}
	for _, tc := range fixture.Cases {
		byName[tc.Name] = tc
	}
	for name, want := range map[string]string{
		"a target above every table":                         "accepts",
		"a target written as a number":                       "accepts",
		"a target below [check]":                             "accepts",
		"a target below [planning]":                          "refuses",
		"a target below [planning.stages]":                   "refuses",
		"a target below [starred]":                           "refuses",
		"an unknown [check] key":                             "accepts",
		"an unknown rule":                                    "accepts",
		"an unknown key":                                     "warns",
		"an unknown sub-table":                               "warns",
		"an unknown [starred] key":                           "warns",
		"a known [planning] key with a value it cannot take": "refuses",
	} {
		tc, ok := byName[name]
		require.True(t, ok, "version-skew-config.json lost the case %q", name)
		require.Equal(t, want, tc.Server, name)
	}
}

// The top-level `target` is the checker's key (docs/reference/checker-version-skew.md
// §4.1): the server accepts a file that holds one, in any form, and reads
// nothing from it. A misplaced one is another matter, and the fixture above
// pins that.
func TestParseStepsOverTheTarget(t *testing.T) {
	for _, body := range []string{
		"target = \"0.8\"\n",
		"target = \"0.8.1\"\n",
		"target = 0.8\n",
		"target = \"latest\"\n",
		"[target]\nversion = \"0.8\"\n",
	} {
		s, _, err := Parse([]byte(body))
		require.NoError(t, err, body)
		require.True(t, s.IsZero(), "%q: the server acts on nothing in it", body)
	}

	s, _, err := Parse([]byte("target = \"0.9\"\ntheme = \"catppuccin\"\n\n[starred]\npromote = [\"a.md\"]\n"))
	require.NoError(t, err)
	require.Equal(t, "catppuccin", s.Theme)
	require.Equal(t, []string{"a.md"}, s.Starred.Promote)
}

// A rejected [planning] table takes the rest of the file with it, [starred] and
// `theme` included: whole-or-nothing is this file's discipline, and a planning
// typo is no exception to it.
func TestABadPlanningTableRejectsTheWholeFile(t *testing.T) {
	s, _, err := Parse([]byte("theme = \"catppuccin\"\n\n[starred]\npromote = [\"a.md\"]\n\n[planning]\nmax-candidates = 0\n"))
	require.Error(t, err)
	require.Contains(t, err.Error(), "planning.max-candidates")
	require.True(t, s.IsZero())
	require.Equal(t, DefaultPlanning(), s.Planning.Resolved(),
		"a refused file is served with the defaults")
}

// `stages` has to be a table whatever TOML spelling reaches it. The fixture pins
// the array case, which the decoder accepts silently; an array of tables is the
// other shape a guess could take, and an inline table is simply a table.
func TestPlanningStagesMustBeATable(t *testing.T) {
	for name, body := range map[string]string{
		"array":           "[planning]\nstages = [\"DESIGN\"]\n",
		"array of tables": "[[planning.stages]]\nDESIGN = \"open\"\n",
		"empty array":     "[planning]\nstages = []\n",
	} {
		t.Run(name, func(t *testing.T) {
			_, _, err := Parse([]byte(body))
			require.Error(t, err)
		})
	}

	s, _, err := Parse([]byte("[planning]\nstages = { DESIGN = \"open\" }\n"))
	require.NoError(t, err)
	require.Equal(t, map[string]string{"DESIGN": "open"}, s.Planning.Resolved().Stages)
}

// A file that says only [planning] is a file the server acts on.
func TestAPlanningTableAloneIsNotEmpty(t *testing.T) {
	s, _, err := Parse([]byte("[planning]\nexclude = [\"docs/gallery/**\"]\n"))
	require.NoError(t, err)
	require.False(t, s.IsZero())

	s, _, err = Parse([]byte("[planning]\n\n[planning.stages]\n"))
	require.NoError(t, err)
	require.True(t, s.IsZero(), "an empty table resolves to the defaults, so it said nothing")
}

// The endpoint marshals the resolved table directly, and its contract is that
// lists are `[]` and never `null`, and that one caller cannot edit another's
// defaults through the slices it was handed.
func TestResolvedPlanningListsAreFreshAndNeverNil(t *testing.T) {
	a := PlanningSettings{}.Resolved()
	require.NotNil(t, a.Include)
	require.NotNil(t, a.Exclude)
	a.Include[0] = "edited"
	require.Equal(t, []string{"**/*.md"}, PlanningSettings{}.Resolved().Include)

	empty := []string{}
	b := PlanningSettings{Include: &empty}.Resolved()
	require.NotNil(t, b.Include)
	require.Empty(t, b.Include)

	body, err := json.Marshal(PlanningSettings{}.Resolved())
	require.NoError(t, err)
	require.JSONEq(t, `{"roadmaps":null,"include":["**/*.md"],"exclude":[],
		"max_file_bytes":1048576,"max_candidates":5000,"stages":null}`, string(body))
}

// `roadmaps` has three meanings on the wire, and each keeps its own spelling
// through Resolved: null finds roadmaps by name, [] names none, and a list names
// exactly those. Turning [] into null would switch finding by name back on for
// a repository that asked for no roadmap at all.
func TestResolvedRoadmapsKeepNullEmptyAndAListApart(t *testing.T) {
	for toml, want := range map[string]string{
		"[planning]\n":                                           `null`,
		"[planning]\nroadmap = []\n":                             `[]`,
		"[planning]\nroadmap = \"./plans/roadmap.md\"\n":         `["plans/roadmap.md"]`,
		"[planning]\nroadmap = [\"b.md\", \"./a/roadmap.md\"]\n": `["b.md","a/roadmap.md"]`,
	} {
		s, _, err := Parse([]byte(toml))
		require.NoError(t, err, toml)
		body, err := json.Marshal(s.Planning.Resolved().Roadmaps)
		require.NoError(t, err)
		require.JSONEq(t, want, string(body), toml)
	}

	s, _, err := Parse([]byte("[planning]\nroadmap = []\n"))
	require.NoError(t, err)
	require.False(t, s.IsZero(), "naming no roadmap is not saying nothing")

	listed, _, err := Parse([]byte("[planning]\nroadmap = [\"a.md\"]\n"))
	require.NoError(t, err)
	first := listed.Planning.Resolved()
	first.Roadmaps[0] = "edited.md"
	require.Equal(t, []string{"a.md"}, listed.Planning.Resolved().Roadmaps, "a caller cannot edit another's list")
}

// Every refused roadmap names the key, the entry's position counted from 1 and
// its value, whether the path breaks a rule or the entry is no text at all
// (docs/reference/planning-index.md §14). The string form is a list of one,
// so it is entry 1.
func TestARefusedRoadmapNamesTheEntryAndItsValue(t *testing.T) {
	for toml, want := range map[string][]string{
		"[planning]\nroadmap = \"../r.md\"\n":                           {"planning.roadmap", "entry 1", `"../r.md"`, "must not leave the repository"},
		"[planning]\nroadmap = [\"roadmap.md\", \"\"]\n":                {"planning.roadmap", "entry 2", `""`, "must name a file"},
		"[planning]\nroadmap = [\"./\"]\n":                              {"planning.roadmap", "entry 1", `"./"`, "must name a file"},
		"[planning]\nroadmap = [\"a.md\", \"/roadmap.md\"]\n":           {"planning.roadmap", "entry 2", `"/roadmap.md"`, "relative to the repository root"},
		"[planning]\nroadmap = [\"a.md\", \"docs/../a.md\"]\n":          {"planning.roadmap", "entry 2", `"docs/../a.md"`, "must not leave the repository"},
		"[planning]\nroadmap = [\"plans/r.md\", \"./plans/r.md\"]\n":    {"planning.roadmap", "entry 2", `"./plans/r.md"`, "entry 1"},
		"[planning]\nroadmap = [\"roadmap.md\", 3]\n":                   {"planning.roadmap", "entry 2", "3", "not text"},
		"[planning]\nroadmap = [[\"roadmap.md\"]]\n":                    {"planning.roadmap", "entry 1", `["roadmap.md"]`, "not text"},
		"[planning]\nroadmap = [\"a.md\", { path = \"roadmap.md\" }]\n": {"planning.roadmap", "entry 2", "not text"},
		"[planning]\nroadmap = { path = \"roadmap.md\" }\n":             {"planning.roadmap", "a path or a list of paths", "table"},
		"[[planning.roadmap]]\npath = \"roadmap.md\"\n":                 {"planning.roadmap", "a path or a list of paths", "array of tables"},
		"[planning]\nroadmap = true\n":                                  {"planning.roadmap", "a path or a list of paths", "true"},
		"[planning]\nroadmap = 3\n":                                     {"planning.roadmap", "a path or a list of paths", "3"},
	} {
		s, _, err := Parse([]byte(toml))
		require.Error(t, err, toml)
		require.True(t, s.IsZero(), "a rejected file must yield nothing, not half: %s", toml)
		for _, fragment := range want {
			require.Contains(t, err.Error(), fragment, toml)
		}
	}
}

// roadmapsCase is one row of testdata/planning-roadmaps.json. `roadmaps` null
// decodes to a nil slice and [] to an empty one, which is the distinction the
// rows exist to pin.
type roadmapsCase struct {
	Roadmaps  []string `json:"roadmaps"`
	Include   []string `json:"include"`
	Exclude   []string `json:"exclude"`
	Path      string   `json:"path"`
	Candidate bool     `json:"candidate"`
	Roadmap   bool     `json:"roadmap"`
}

func loadRoadmapsFixture(t *testing.T) []roadmapsCase {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("testdata", "planning-roadmaps.json"))
	require.NoError(t, err)
	var f struct {
		Cases []roadmapsCase `json:"cases"`
	}
	require.NoError(t, json.Unmarshal(data, &f))
	require.NotEmpty(t, f.Cases)
	return f.Cases
}

// The roadmap test's half of testdata/planning-roadmaps.json. The candidate
// half is the matcher's, and internal/planning asserts it; vantage-md's
// isRoadmapPath is held to the same rows.
func TestIsRoadmapGivesTheRoadmapsFixturesAnswers(t *testing.T) {
	for _, tc := range loadRoadmapsFixture(t) {
		cfg := Planning{Roadmaps: tc.Roadmaps, Include: tc.Include, Exclude: tc.Exclude}
		require.Equal(t, tc.Roadmap, cfg.IsRoadmap(tc.Path), "roadmaps %q, path %q", tc.Roadmaps, tc.Path)
	}
}

// The fixture's rows are only worth what they cover, so the ones that pin the
// test's edges are asserted to be there: found by name with any case in the
// name, a directory named roadmap.md, a non-ASCII letter no ASCII fold
// reaches, a listed path compared exactly, and [] naming none.
func TestTheRoadmapsFixtureKeepsItsEdges(t *testing.T) {
	type key struct {
		mode string
		path string
	}
	seen := map[key]bool{}
	for _, tc := range loadRoadmapsFixture(t) {
		mode := "listed"
		switch {
		case tc.Roadmaps == nil:
			mode = "by name"
		case len(tc.Roadmaps) == 0:
			mode = "none"
		}
		seen[key{mode, tc.Path}] = tc.Roadmap
	}
	for k, want := range map[key]bool{
		{"by name", "ROADMAP.md"}:          true,
		{"by name", "docs/Roadmap.md"}:     true,
		{"by name", "ROADMAP.MD"}:          true,
		{"by name", "roadmap.md/notes.md"}: false,
		{"by name", "my-roadmap.md"}:       false,
		{"by name", "\u0280oadmap.md"}:     false,
		{"listed", "plans/ROADMAP.md"}:     false,
		{"listed", "docs/PLAN.md"}:         true,
		{"none", "roadmap.md"}:             false,
	} {
		got, ok := seen[k]
		require.True(t, ok, "planning-roadmaps.json lost its %s row for %q", k.mode, k.path)
		require.Equal(t, want, got, "%s, %q", k.mode, k.path)
	}
}

// The name is compared ASCII case-insensitively and nothing more, as the
// checker's port compares it: a letter outside ASCII is never folded onto one
// inside it, however alike the two look.
func TestIsRoadmapFoldsASCIIOnly(t *testing.T) {
	byName := Planning{}
	for path, want := range map[string]bool{
		"roadmap.md":       true,
		"RoadMap.MD":       true,
		"a/b/c/ROADMAP.md": true,
		"roadmap.md/":      false,
		"":                 false,
		"roadmap.m":        false,
		"xroadmap.md":      false,
		"roadmap.md.bak":   false,
		`docs\roadmap.md`:  false, // a backslash is a character of the name, as the listing spells it
		"roadmap\u2024md":  false, // ONE DOT LEADER, not a full stop
		"\uff52oadmap.md":  false, // FULLWIDTH LATIN SMALL LETTER R
		"roadmap.\u1e3fd":  false, // LATIN SMALL LETTER M WITH ACUTE
	} {
		require.Equal(t, want, byName.IsRoadmap(path), "%q", path)
	}
	require.Equal(t, "roadmap.md", RoadmapFileName)

	listed := Planning{Roadmaps: []string{"plans/roadmap.md", "docs/PLAN.md"}}
	require.True(t, listed.IsRoadmap("docs/PLAN.md"))
	require.False(t, listed.IsRoadmap("roadmap.md"), "listing turns finding by name off")
	require.False(t, listed.IsRoadmap("Plans/roadmap.md"), "a listed path is compared exactly")
	require.False(t, listed.IsRoadmap("./plans/roadmap.md"))
	require.False(t, Planning{Roadmaps: []string{}}.IsRoadmap("roadmap.md"), "[] names none")
}

// SettingsNow is for the caller answering a change to this very file, so it
// must see an edit that Settings, inside its throttle window, does not.
func TestSettingsNowSeesAnEditInsideTheThrottleWindow(t *testing.T) {
	root := write(t, "[planning]\nroadmap = \"first.md\"\n")
	c := New(root)
	clock := time.Unix(1700000000, 0)
	c.now = func() time.Time { return clock }

	s, err := c.Settings()
	require.NoError(t, err)
	require.Equal(t, []string{"first.md"}, s.Planning.Resolved().Roadmaps)

	require.NoError(t, os.WriteFile(filepath.Join(root, FileName),
		[]byte("[planning]\nroadmap = \"second.md\"\n"), 0o644))

	s, err = c.Settings()
	require.NoError(t, err)
	require.Equal(t, []string{"first.md"}, s.Planning.Resolved().Roadmaps, "Settings is still throttled")

	s, err = c.SettingsNow()
	require.NoError(t, err)
	require.Equal(t, []string{"second.md"}, s.Planning.Resolved().Roadmaps)

	s, err = c.Settings()
	require.NoError(t, err)
	require.Equal(t, []string{"second.md"}, s.Planning.Resolved().Roadmaps,
		"and what it read is what Settings serves from then on")
}

func TestMaybeReloadDoesNotPermanentlyCacheTransientReadError(t *testing.T) {
	root := write(t, "[planning]\nroadmap = \"ok.md\"\n")
	c := New(root)

	// First load succeeds and populates lastMod/lastSize.
	s, err := c.SettingsNow()
	require.NoError(t, err)
	require.Equal(t, []string{"ok.md"}, s.Planning.Resolved().Roadmaps)

	// Transient Lstat error must not permanently poison the cache once Lstat recovers.
	lstatErr := true
	c.lstat = func(p string) (os.FileInfo, error) {
		if lstatErr {
			return nil, os.ErrPermission
		}
		return os.Lstat(p)
	}
	_, err = c.SettingsNow()
	require.Error(t, err)
	lstatErr = false
	s, err = c.SettingsNow()
	require.NoError(t, err, "transient Lstat error must not be permanently cached")
	require.Equal(t, []string{"ok.md"}, s.Planning.Resolved().Roadmaps)

	// Transient readGuarded error must not permanently cache the mtime/size as loaded.
	readErr := true
	c.readFile = func(p string, info os.FileInfo) ([]byte, error) {
		if readErr {
			return nil, os.ErrPermission
		}
		return readGuarded(p, info)
	}
	// Force a reload by clearing loaded state via a transient Lstat miss or new Config.
	c2 := New(root)
	c2.readFile = c.readFile
	_, err = c2.SettingsNow()
	require.Error(t, err)
	readErr = false
	s, err = c2.SettingsNow()
	require.NoError(t, err, "transient readGuarded error must not be permanently cached")
	require.Equal(t, []string{"ok.md"}, s.Planning.Resolved().Roadmaps)
}

func TestPlanningLimitsUpperBounds(t *testing.T) {
	_, _, err := Parse([]byte(fmt.Sprintf("[planning]\nmax-file-bytes = %d\n", MaxMaxFileBytes+1)))
	require.Error(t, err)

	_, _, err = Parse([]byte(fmt.Sprintf("[planning]\nmax-candidates = %d\n", MaxMaxCandidates+1)))
	require.Error(t, err)
}
