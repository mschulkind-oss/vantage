package config

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestDefaults(t *testing.T) {
	c := Defaults()
	require.False(t, c.MultiRepo)
	require.Equal(t, ".", c.TargetRepo)
	require.Equal(t, []string{"127.0.0.1"}, c.Host)
	require.Equal(t, 8000, c.Port)
	require.Equal(t, DefaultExcludeDirs, c.ExcludeDirs)
	require.False(t, c.ExcludeDirsSet)
	require.True(t, c.ShowHidden)
	require.Nil(t, c.WalkMaxDepth)
	require.Equal(t, 30*time.Second, c.WalkTimeout)
	require.True(t, c.UseIgnoreFiles)
	require.Equal(t, DefaultWatcherIgnoreDefaults, c.WatcherIgnoreDefaults)
	require.False(t, c.WatcherIgnoreDefaultsSet)
	require.Equal(t, "INFO", c.LogLevel)

	// Mutating the returned slices must not corrupt the package defaults.
	c.ExcludeDirs[0] = "MUTATED"
	require.Equal(t, ".git", DefaultExcludeDirs[0])
	c.WatcherIgnoreDefaults[0] = "MUTATED"
	require.Equal(t, ".yolo/", DefaultWatcherIgnoreDefaults[0])

	require.Contains(t, DefaultExcludeDirs, "target", "target must be in DefaultExcludeDirs")
	require.Contains(t, DefaultExcludeDirs, "worktrees", "worktrees must be in DefaultExcludeDirs")
	require.Contains(t, DefaultExcludeDirs, ".worktrees", ".worktrees must be in DefaultExcludeDirs")
	for _, expected := range []string{".pi/", "target/", "build/", "dist/", ".cache/", "__pycache__/", ".pytest_cache/", ".mypy_cache/", ".ruff_cache/", ".tox/", ".nox/", "worktrees/", ".worktrees/"} {
		require.Contains(t, DefaultWatcherIgnoreDefaults, expected)
	}
}

func TestApplyEnvResolvesConfig(t *testing.T) {
	repo := t.TempDir()
	t.Setenv("TARGET_REPO", repo)
	t.Setenv("HOST", "127.0.0.1, 0.0.0.0 ,localhost")
	t.Setenv("ALLOWED_ORIGINS", "nichis-mac-studio, example.test ")
	t.Setenv("PORT", "9100")
	t.Setenv("SHOW_HIDDEN", "false")
	t.Setenv("WALK_MAX_DEPTH", "7")
	t.Setenv("WALK_TIMEOUT", "12.5")
	t.Setenv("USE_IGNORE_FILES", "false")
	t.Setenv("VANTAGE_LOG_LEVEL", "DEBUG")

	c := Defaults()
	require.NoError(t, c.ApplyEnv())
	require.NoError(t, c.Resolve())

	wantRepo, err := filepath.EvalSymlinks(repo)
	require.NoError(t, err)
	require.Equal(t, wantRepo, c.TargetRepo)
	require.Equal(t, []string{"127.0.0.1", "0.0.0.0", "localhost"}, c.Host)
	require.Equal(t, []string{"nichis-mac-studio", "example.test"}, c.AllowedOrigins)
	require.Equal(t, 9100, c.Port)
	require.False(t, c.ShowHidden)
	require.NotNil(t, c.WalkMaxDepth)
	require.Equal(t, 7, *c.WalkMaxDepth)
	require.Equal(t, 12500*time.Millisecond, c.WalkTimeout)
	require.False(t, c.UseIgnoreFiles)
	require.Equal(t, "DEBUG", c.LogLevel)
}

func TestApplyEnvLeavesDefaultsWhenUnset(t *testing.T) {
	// No env vars set: defaults survive untouched.
	c := Defaults()
	require.NoError(t, c.ApplyEnv())
	require.Equal(t, []string{"127.0.0.1"}, c.Host)
	require.Equal(t, 8000, c.Port)
	require.True(t, c.ShowHidden)
	require.False(t, c.ExcludeDirsSet)
	require.Equal(t, DefaultExcludeDirs, c.ExcludeDirs)
}

func TestApplyEnvBadNumbers(t *testing.T) {
	t.Run("port", func(t *testing.T) {
		t.Setenv("PORT", "not-a-number")
		require.Error(t, Defaults().ApplyEnv())
	})
	t.Run("walk_timeout", func(t *testing.T) {
		t.Setenv("WALK_TIMEOUT", "soon")
		require.Error(t, Defaults().ApplyEnv())
	})
}

func TestExcludeDirsAbsentKeepsDefaults(t *testing.T) {
	c := Defaults()
	require.NoError(t, c.ApplyEnv()) // EXCLUDE_DIRS unset
	require.False(t, c.ExcludeDirsSet)
	require.Equal(t, DefaultExcludeDirs, c.ExcludeDirs)
}

func TestExcludeDirsPresentReplaces(t *testing.T) {
	t.Run("non-empty", func(t *testing.T) {
		t.Setenv("EXCLUDE_DIRS", "node_modules, vendor ,.cache")
		c := Defaults()
		require.NoError(t, c.ApplyEnv())
		require.True(t, c.ExcludeDirsSet)
		require.Equal(t, []string{"node_modules", "vendor", ".cache"}, c.ExcludeDirs)
	})
	t.Run("empty-replaces-with-nothing", func(t *testing.T) {
		t.Setenv("EXCLUDE_DIRS", "")
		c := Defaults()
		require.NoError(t, c.ApplyEnv())
		require.True(t, c.ExcludeDirsSet)
		// Present-but-empty means "exclude nothing", not "use defaults".
		require.Equal(t, []string{}, c.ExcludeDirs)
	})
}

// writeTOML writes a daemon config file into a temp dir and returns its path.
func writeTOML(t *testing.T, body string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "config.toml")
	require.NoError(t, os.WriteFile(path, []byte(body), 0o644))
	return path
}

func TestLoadDaemonFileResolvesConfig(t *testing.T) {
	repoA := t.TempDir()
	repoB := t.TempDir()
	readRoot := t.TempDir()

	body := `
host = ["127.0.0.1", "0.0.0.0"]
allowed_origins = ["nichis-mac-studio", "example.test"]
port = 8080
show_hidden = false
walk_max_depth = 5
walk_timeout = 45.0
use_ignore_files = false
log_level = "WARNING"

[[repos]]
name = "a"
path = "` + repoA + `"
allowed_read_roots = ["` + readRoot + `"]

[[repos]]
name = "b"
path = "` + repoB + `"
`
	c, err := LoadDaemonFile(writeTOML(t, body))
	require.NoError(t, err)

	require.True(t, c.MultiRepo)
	require.Equal(t, []string{"127.0.0.1", "0.0.0.0"}, c.Host)
	require.Equal(t, []string{"nichis-mac-studio", "example.test"}, c.AllowedOrigins)
	require.Equal(t, 8080, c.Port)
	require.False(t, c.ShowHidden)
	require.NotNil(t, c.WalkMaxDepth)
	require.Equal(t, 5, *c.WalkMaxDepth)
	require.Equal(t, 45*time.Second, c.WalkTimeout)
	require.False(t, c.UseIgnoreFiles)
	require.Equal(t, "WARNING", c.LogLevel)

	require.Len(t, c.Repos, 2)
	require.Equal(t, "a", c.Repos[0].Name)
	wantA, _ := filepath.EvalSymlinks(repoA)
	require.Equal(t, wantA, c.Repos[0].Path)
	wantRoot, _ := filepath.EvalSymlinks(readRoot)
	require.Equal(t, []string{wantRoot}, c.Repos[0].AllowedReadRoots)

	require.Empty(t, c.Validate())
}

// ConfigPath is the bookmark store's identity for a daemon, so two spellings of
// one config file must not read as two daemons.
//
// The symlink is created explicitly rather than relying on t.TempDir(), and that
// is the whole point of the test: on Linux /tmp is a real directory and
// EvalSymlinks is the identity there, so a version asserting against a bare
// t.TempDir() path passes with the bug fully present and fails only on macOS,
// where t.TempDir() sits under /var — itself a symlink to /private/var. That
// reads as flaky-by-platform rather than as a correct assertion.
func TestResolveCanonicalizesTheConfigPath(t *testing.T) {
	real := filepath.Join(t.TempDir(), "real")
	require.NoError(t, os.MkdirAll(real, 0o755))
	link := filepath.Join(t.TempDir(), "link")
	require.NoError(t, os.Symlink(real, link))

	body := "port = 8080\n"
	require.NoError(t, os.WriteFile(filepath.Join(real, "config.toml"), []byte(body), 0o644))

	viaReal, err := LoadDaemonFile(filepath.Join(real, "config.toml"))
	require.NoError(t, err)
	require.NoError(t, viaReal.Resolve())

	viaLink, err := LoadDaemonFile(filepath.Join(link, "config.toml"))
	require.NoError(t, err)
	require.NoError(t, viaLink.Resolve())

	want, err := filepath.EvalSymlinks(filepath.Join(real, "config.toml"))
	require.NoError(t, err)
	require.Equal(t, want, viaReal.ConfigPath)
	require.Equal(t, want, viaLink.ConfigPath,
		"a config reached through a symlink must key the same daemon as the real path")

	// Idempotent, like the rest of Resolve.
	require.NoError(t, viaLink.Resolve())
	require.Equal(t, want, viaLink.ConfigPath)
}

// Serve mode has no config file, and the new branch must not invent one.
func TestResolveLeavesAnEmptyConfigPathEmpty(t *testing.T) {
	c := Defaults()
	c.TargetRepo = t.TempDir()
	require.NoError(t, c.Resolve())
	require.Equal(t, "", c.ConfigPath)
}

func TestLoadDaemonFileHostScalar(t *testing.T) {
	repo := t.TempDir()
	body := `
host = "0.0.0.0"
allowed_origins = "nichis-mac-studio"
[[repos]]
name = "a"
path = "` + repo + `"
`
	c, err := LoadDaemonFile(writeTOML(t, body))
	require.NoError(t, err)
	require.Equal(t, []string{"0.0.0.0"}, c.Host)
	require.Equal(t, []string{"nichis-mac-studio"}, c.AllowedOrigins)
}

func TestLoadDaemonFileDefaultsWhenKeysAbsent(t *testing.T) {
	repo := t.TempDir()
	body := `
[[repos]]
name = "a"
path = "` + repo + `"
`
	c, err := LoadDaemonFile(writeTOML(t, body))
	require.NoError(t, err)
	// Absent keys fall through to defaults.
	require.Equal(t, []string{"127.0.0.1"}, c.Host)
	require.Empty(t, c.AllowedOrigins)
	require.Equal(t, 8000, c.Port)
	require.True(t, c.ShowHidden)
	require.True(t, c.UseIgnoreFiles)
	require.Equal(t, "INFO", c.LogLevel)
	require.Equal(t, 30*time.Second, c.WalkTimeout)
	require.False(t, c.ExcludeDirsSet)
	require.Equal(t, DefaultExcludeDirs, c.ExcludeDirs)
	require.False(t, c.WatcherIgnoreDefaultsSet)
	require.Equal(t, DefaultWatcherIgnoreDefaults, c.WatcherIgnoreDefaults)
}

func TestLoadDaemonFileWatcherIgnoreDefaultsSemantics(t *testing.T) {
	repo := t.TempDir()
	t.Run("absent-keeps-defaults", func(t *testing.T) {
		body := "[[repos]]\nname = \"a\"\npath = \"" + repo + "\"\n"
		c, err := LoadDaemonFile(writeTOML(t, body))
		require.NoError(t, err)
		require.False(t, c.WatcherIgnoreDefaultsSet)
		require.Equal(t, DefaultWatcherIgnoreDefaults, c.WatcherIgnoreDefaults)
	})
	t.Run("present-replaces", func(t *testing.T) {
		body := "watcher_ignore_defaults = [\"vendor/\", \"cache/\"]\n[[repos]]\nname = \"a\"\npath = \"" + repo + "\"\n"
		c, err := LoadDaemonFile(writeTOML(t, body))
		require.NoError(t, err)
		require.True(t, c.WatcherIgnoreDefaultsSet)
		require.Equal(t, []string{"vendor/", "cache/"}, c.WatcherIgnoreDefaults)
	})
	t.Run("present-empty-disables-defaults", func(t *testing.T) {
		body := "watcher_ignore_defaults = []\n[[repos]]\nname = \"a\"\npath = \"" + repo + "\"\n"
		c, err := LoadDaemonFile(writeTOML(t, body))
		require.NoError(t, err)
		require.True(t, c.WatcherIgnoreDefaultsSet)
		require.Equal(t, []string{}, c.WatcherIgnoreDefaults)
	})
}

func TestLoadDaemonFileExcludeDirsSemantics(t *testing.T) {
	repo := t.TempDir()
	t.Run("absent-keeps-defaults", func(t *testing.T) {
		body := "[[repos]]\nname = \"a\"\npath = \"" + repo + "\"\n"
		c, err := LoadDaemonFile(writeTOML(t, body))
		require.NoError(t, err)
		require.False(t, c.ExcludeDirsSet)
		require.Equal(t, DefaultExcludeDirs, c.ExcludeDirs)
	})
	t.Run("present-replaces", func(t *testing.T) {
		body := "exclude_dirs = [\"vendor\", \"target\"]\n[[repos]]\nname = \"a\"\npath = \"" + repo + "\"\n"
		c, err := LoadDaemonFile(writeTOML(t, body))
		require.NoError(t, err)
		require.True(t, c.ExcludeDirsSet)
		require.Equal(t, []string{"vendor", "target"}, c.ExcludeDirs)
	})
	t.Run("present-empty-replaces-with-nothing", func(t *testing.T) {
		body := "exclude_dirs = []\n[[repos]]\nname = \"a\"\npath = \"" + repo + "\"\n"
		c, err := LoadDaemonFile(writeTOML(t, body))
		require.NoError(t, err)
		require.True(t, c.ExcludeDirsSet)
		require.Equal(t, []string{}, c.ExcludeDirs)
	})
}

func TestLoadDaemonFileWalkTimeoutSubSecond(t *testing.T) {
	repo := t.TempDir()
	body := "walk_timeout = 2.5\n[[repos]]\nname = \"a\"\npath = \"" + repo + "\"\n"
	c, err := LoadDaemonFile(writeTOML(t, body))
	require.NoError(t, err)
	require.Equal(t, 2500*time.Millisecond, c.WalkTimeout)
}

// A [[repos]] entry written without a name used to be served as a project named
// "": that is single-repo mode's sentinel, so every /api/r//… request answered
// 404 and the project list drew a blank row nothing could open, while the daemon
// logged "- : <path>" and said nothing else about it. Leaving the name out is a
// request for the directory's own name, which is what source_dirs discovery has
// always used.
func TestLoadDaemonFileDerivesAMissingRepoNameFromItsPath(t *testing.T) {
	parent := t.TempDir()
	mattCraft := filepath.Join(parent, "code", "matt-craft")
	notes := filepath.Join(parent, "notes")
	require.NoError(t, os.MkdirAll(mattCraft, 0o755))
	require.NoError(t, os.MkdirAll(notes, 0o755))

	// One entry leaves the key out, the other writes it empty; both mean the
	// same thing.
	body := `
[[repos]]
path = "` + mattCraft + `"

[[repos]]
name = ""
path = "` + notes + `"
`
	c, err := LoadDaemonFile(writeTOML(t, body))
	require.NoError(t, err)

	require.Equal(t, []string{"matt-craft", "notes"}, repoNames(c.Repos))
	require.Empty(t, c.Validate())
}

func TestDeriveRepoNamesSuffixesLikeDiscovery(t *testing.T) {
	notesIn := func() string {
		dir := filepath.Join(t.TempDir(), "notes")
		require.NoError(t, os.MkdirAll(dir, 0o755))
		return dir
	}
	newRepos := func(rs ...RepoConfig) *Config {
		c := Defaults()
		c.MultiRepo = true
		c.Repos = rs
		return c
	}

	t.Run("two derived names", func(t *testing.T) {
		c := newRepos(
			RepoConfig{Path: notesIn()},
			RepoConfig{Path: notesIn()},
		)
		c.deriveRepoNames("linux")
		require.Equal(t, []string{"notes", "notes-2"}, repoNames(c.Repos))
	})

	t.Run("a derived name steps over one already taken", func(t *testing.T) {
		c := newRepos(
			RepoConfig{Path: notesIn()},
			RepoConfig{Name: "notes-2", Path: t.TempDir()},
		)
		c.deriveRepoNames("linux")
		require.Equal(t, []string{"notes", "notes-2"}, repoNames(c.Repos))
	})

	// An explicit name is a statement about the project, so it wins however
	// late in the file it is written; the derived one moves aside.
	t.Run("an explicit name written later still wins", func(t *testing.T) {
		c := newRepos(
			RepoConfig{Path: notesIn()},
			RepoConfig{Name: "notes", Path: t.TempDir()},
		)
		c.deriveRepoNames("linux")
		require.Equal(t, []string{"notes-2", "notes"}, repoNames(c.Repos))
	})

	// Discovery decides a collision the way the filesystem does, because a
	// project's review files are named after it in one shared directory.
	for goos, want := range map[string]string{"darwin": "notes-2", "linux": "notes"} {
		t.Run("collides as the filesystem does on "+goos, func(t *testing.T) {
			c := newRepos(
				RepoConfig{Name: "Notes", Path: t.TempDir()},
				RepoConfig{Path: notesIn()},
			)
			c.deriveRepoNames(goos)
			require.Equal(t, []string{"Notes", want}, repoNames(c.Repos))
		})
	}
}

func TestLoadDaemonFileMissing(t *testing.T) {
	_, err := LoadDaemonFile(filepath.Join(t.TempDir(), "nope.toml"))
	require.Error(t, err)
}

func TestDiscoverReposFromSourceDirs(t *testing.T) {
	src := t.TempDir()
	// Two git repos, one plain dir, one hidden dir, one worktree (.git file).
	mkGitRepo(t, filepath.Join(src, "alpha"))
	mkGitRepo(t, filepath.Join(src, "beta"))
	require.NoError(t, os.MkdirAll(filepath.Join(src, "plain"), 0o755))
	require.NoError(t, os.MkdirAll(filepath.Join(src, ".hidden"), 0o755))
	worktree := filepath.Join(src, "gamma")
	require.NoError(t, os.MkdirAll(worktree, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(worktree, ".git"), []byte("gitdir: /elsewhere\n"), 0o644))

	c := Defaults()
	c.MultiRepo = true
	c.SourceDirs = []string{src}
	require.NoError(t, c.Resolve())
	added := c.DiscoverReposFromSourceDirs()

	names := repoNames(added)
	require.ElementsMatch(t, []string{"alpha", "beta"}, names)
	require.NotContains(t, names, "gamma", "linked worktrees must not be auto-discovered")
	require.Len(t, c.Repos, 2)
}

func TestDiscoverReposSkipsExistingAndDedupesNames(t *testing.T) {
	src := t.TempDir()
	mkGitRepo(t, filepath.Join(src, "alpha"))
	mkGitRepo(t, filepath.Join(src, "beta"))

	alphaResolved, _ := filepath.EvalSymlinks(filepath.Join(src, "alpha"))

	c := Defaults()
	c.MultiRepo = true
	c.SourceDirs = []string{src}
	// Pre-configure alpha by path (should be skipped) and a name collision
	// "beta" pointing elsewhere (discovered beta becomes "beta-2").
	other := t.TempDir()
	c.Repos = []RepoConfig{
		{Name: "explicit-alpha", Path: alphaResolved},
		{Name: "beta", Path: other},
	}
	require.NoError(t, c.Resolve())
	added := c.DiscoverReposFromSourceDirs()

	names := repoNames(added)
	// alpha skipped (path already present); beta discovered under "beta-2".
	require.ElementsMatch(t, []string{"beta-2"}, names)
}

// Every project's review files are named after it in one directory, so on
// macOS, whose filesystem ignores case, a clone named "notes" beside a project
// named "Notes" would read and write the other's reviews. There a name that
// differs only in case collides; on Linux the two are different files.
func TestDiscoveredNamesDifferInMoreThanCaseWhereTheFilesystemIgnoresIt(t *testing.T) {
	for goos, want := range map[string]string{"darwin": "notes-2", "windows": "notes-2", "linux": "notes"} {
		t.Run(goos, func(t *testing.T) {
			src := t.TempDir()
			mkGitRepo(t, filepath.Join(src, "notes"))
			c := Defaults()
			c.MultiRepo = true
			c.SourceDirs = []string{src}
			c.Repos = []RepoConfig{{Name: "Notes", Path: t.TempDir()}}
			require.NoError(t, c.Resolve())
			require.Equal(t, []string{want}, repoNames(c.discoverReposFromSourceDirs(goos)))
		})
	}
}

// A directory reached two ways is one project, however the two are spelled.
// On macOS the spellings differ in case, which filepath.EvalSymlinks keeps, so
// ~/Code/alpha and ~/code/alpha resolve to two strings. Here a link the config
// never resolved stands in for the second spelling, so Linux runs this too.
func TestDiscoverReposKnowsADirectorySpelledAnotherWay(t *testing.T) {
	src := t.TempDir()
	mkGitRepo(t, filepath.Join(src, "alpha"))
	link := filepath.Join(t.TempDir(), "alpha-link")
	require.NoError(t, os.Symlink(filepath.Join(src, "alpha"), link))
	c := Defaults()
	c.MultiRepo = true
	c.SourceDirs = []string{src}
	require.NoError(t, c.Resolve())
	c.Repos = []RepoConfig{{Name: "explicit", Path: link}}
	require.Empty(t, c.DiscoverReposFromSourceDirs())
}

// source_dirs holding ~/Code and ~/code served every clone twice on macOS, as
// alpha and alpha-2, with two watchers each holding every file open. It runs
// only where the filesystem ignores case, which is where the two are one.
func TestDiscoverReposFromOneSourceDirListedInTwoCases(t *testing.T) {
	src := t.TempDir()
	mkGitRepo(t, filepath.Join(src, "Code", "alpha"))
	if _, err := os.Stat(filepath.Join(src, "code")); err != nil {
		t.Skip("this filesystem tells case apart, so Code and code are two directories here")
	}
	c := Defaults()
	c.MultiRepo = true
	c.SourceDirs = []string{filepath.Join(src, "Code"), filepath.Join(src, "code")}
	require.NoError(t, c.Resolve())
	require.Equal(t, []string{"alpha"}, repoNames(c.DiscoverReposFromSourceDirs()))
}

func TestDiscoveredReposAreMarkedAsSuch(t *testing.T) {
	src := t.TempDir()
	mkGitRepo(t, filepath.Join(src, "alpha"))

	c := Defaults()
	c.MultiRepo = true
	c.SourceDirs = []string{src}
	c.Repos = []RepoConfig{{Name: "explicit", Path: t.TempDir()}}
	require.NoError(t, c.Resolve())
	added := c.DiscoverReposFromSourceDirs()

	// The mark is what tells a later prune which entries the daemon invented
	// and may therefore retire.
	require.True(t, added[0].Discovered)
	require.False(t, c.GetRepo("explicit").Discovered)
	require.True(t, c.GetRepo("alpha").Discovered)
}

func TestPruneMissingDiscoveredRepos(t *testing.T) {
	src := t.TempDir()
	mkGitRepo(t, filepath.Join(src, "alpha"))
	mkGitRepo(t, filepath.Join(src, "beta"))
	mkGitRepo(t, filepath.Join(src, "gamma"))
	explicit := t.TempDir()

	c := Defaults()
	c.MultiRepo = true
	c.SourceDirs = []string{src}
	c.Repos = []RepoConfig{{Name: "explicit", Path: explicit}}
	require.NoError(t, c.Resolve())
	require.Len(t, c.DiscoverReposFromSourceDirs(), 3)

	require.Empty(t, c.PruneMissingDiscoveredRepos(), "nothing is missing yet")

	// beta is deleted outright; gamma stops being a git repo; the explicit
	// entry's directory is deleted too and must survive anyway.
	require.NoError(t, os.RemoveAll(filepath.Join(src, "beta")))
	require.NoError(t, os.RemoveAll(filepath.Join(src, "gamma", ".git")))
	require.NoError(t, os.RemoveAll(explicit))

	removed := c.PruneMissingDiscoveredRepos()
	require.ElementsMatch(t, []string{"beta", "gamma"}, repoNames(removed))
	require.ElementsMatch(t, []string{"explicit", "alpha"}, repoNames(c.Repos))
	require.Empty(t, c.PruneMissingDiscoveredRepos(), "and not again on the next pass")

	// Re-creating the directory makes it discoverable again, under its old name:
	// nothing remembers that it was ever retired.
	mkGitRepo(t, filepath.Join(src, "beta"))
	require.Equal(t, []string{"beta"}, repoNames(c.DiscoverReposFromSourceDirs()))
}

func TestValidateErrorClasses(t *testing.T) {
	t.Run("no-repos", func(t *testing.T) {
		c := Defaults()
		c.MultiRepo = true
		c.Repos = nil
		errs := c.Validate()
		require.Len(t, errs, 1)
		require.Contains(t, errs[0], "No repositories configured")
	})

	t.Run("duplicate-names", func(t *testing.T) {
		repo := t.TempDir()
		c := Defaults()
		c.MultiRepo = true
		c.Repos = []RepoConfig{
			{Name: "dup", Path: repo},
			{Name: "dup", Path: repo},
		}
		errs := c.Validate()
		require.Contains(t, joinAll(errs), "Duplicate repository name: dup")
	})

	// A name is what a URL and every review file are keyed on, so a project
	// without one is unopenable rather than merely unnamed.
	t.Run("empty-name", func(t *testing.T) {
		c := Defaults()
		c.MultiRepo = true
		repo := t.TempDir()
		c.Repos = []RepoConfig{{Name: "", Path: repo}}
		errs := c.Validate()
		require.Contains(t, joinAll(errs), "Repository name is empty: "+repo)
	})

	t.Run("bad-repo-path", func(t *testing.T) {
		c := Defaults()
		c.MultiRepo = true
		missing := filepath.Join(t.TempDir(), "gone")
		c.Repos = []RepoConfig{{Name: "x", Path: missing}}
		errs := c.Validate()
		require.Contains(t, joinAll(errs), "Repository path does not exist: "+missing)
	})

	t.Run("repo-path-is-file", func(t *testing.T) {
		file := filepath.Join(t.TempDir(), "a-file")
		require.NoError(t, os.WriteFile(file, []byte("x"), 0o644))
		c := Defaults()
		c.MultiRepo = true
		c.Repos = []RepoConfig{{Name: "x", Path: file}}
		errs := c.Validate()
		require.Contains(t, joinAll(errs), "Repository path is not a directory: "+file)
	})

	t.Run("bad-read-root", func(t *testing.T) {
		repo := t.TempDir()
		missing := filepath.Join(t.TempDir(), "noroot")
		c := Defaults()
		c.MultiRepo = true
		c.Repos = []RepoConfig{{Name: "x", Path: repo, AllowedReadRoots: []string{missing}}}
		errs := c.Validate()
		require.Contains(t, joinAll(errs), "Allowed read root does not exist for repo 'x': "+missing)
	})

	t.Run("clean", func(t *testing.T) {
		repo := t.TempDir()
		c := Defaults()
		c.MultiRepo = true
		c.Repos = []RepoConfig{{Name: "ok", Path: repo}}
		require.Empty(t, c.Validate())
	})

	t.Run("invalid-repo-name", func(t *testing.T) {
		repo := t.TempDir()
		for _, bad := range []string{"a/b", `a\b`, "..", "foo..bar"} {
			c := Defaults()
			c.MultiRepo = true
			c.Repos = []RepoConfig{{Name: bad, Path: repo}}
			errs := c.Validate()
			require.Contains(t, joinAll(errs), "Invalid repository name")
		}
	})

	t.Run("duplicate-names-case-folding", func(t *testing.T) {
		repo := t.TempDir()
		c := Defaults()
		c.MultiRepo = true
		c.Repos = []RepoConfig{
			{Name: "Notes", Path: repo},
			{Name: "notes", Path: repo},
		}
		require.Contains(t, joinAll(c.validate("darwin")), "Duplicate repository name: notes")
		require.Empty(t, c.validate("linux"))
	})
}

func TestGetRepo(t *testing.T) {
	c := Defaults()
	c.Repos = []RepoConfig{{Name: "a", Path: "/x"}, {Name: "b", Path: "/y"}}
	require.NotNil(t, c.GetRepo("b"))
	require.Equal(t, "/y", c.GetRepo("b").Path)
	require.Nil(t, c.GetRepo("missing"))
}

func TestHostNormalization(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want []string
	}{
		{"single", "127.0.0.1", []string{"127.0.0.1"}},
		{"trim", "  127.0.0.1  ", []string{"127.0.0.1"}},
		{"comma-list", "127.0.0.1,0.0.0.0", []string{"127.0.0.1", "0.0.0.0"}},
		{"spaces-around-commas", "127.0.0.1 , ::1 , localhost", []string{"127.0.0.1", "::1", "localhost"}},
		{"drops-empties", "127.0.0.1,,0.0.0.0,", []string{"127.0.0.1", "0.0.0.0"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			require.Equal(t, tc.want, normalizeHosts(tc.in))
		})
	}
}

func TestParseSeconds(t *testing.T) {
	cases := []struct {
		in   string
		want time.Duration
		ok   bool
	}{
		{"30", 30 * time.Second, true},
		{"30.0", 30 * time.Second, true},
		{"2.5", 2500 * time.Millisecond, true},
		{" 5 ", 5 * time.Second, true},
		{"nope", 0, false},
	}
	for _, tc := range cases {
		got, err := parseSeconds(tc.in)
		if !tc.ok {
			require.Error(t, err, tc.in)
			continue
		}
		require.NoError(t, err, tc.in)
		require.Equal(t, tc.want, got, tc.in)
	}
}

func TestReviewDirIsLiteralPath(t *testing.T) {
	// REVIEW_DIR must be ~/.local/share/vantage/reviews regardless of XDG.
	t.Setenv("XDG_DATA_HOME", "/somewhere/else")
	dir, err := ReviewDir()
	require.NoError(t, err)
	home, err := os.UserHomeDir()
	require.NoError(t, err)
	require.Equal(t, filepath.Join(home, ".local", "share", "vantage", "reviews"), dir)
}

// The reader's own standing list, read out of the daemon config file without
// going through LoadDaemonFile.
func TestLoadUserStarred(t *testing.T) {
	setHome := func(t *testing.T) string {
		t.Helper()
		home := t.TempDir()
		t.Setenv("HOME", home)
		t.Setenv("USERPROFILE", home)
		t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, ".config"))
		require.NoError(t, os.MkdirAll(filepath.Join(home, ".config", "vantage"), 0o755))
		return home
	}
	writeUserConfig := func(t *testing.T, home, body string) {
		t.Helper()
		require.NoError(t, os.WriteFile(
			filepath.Join(home, ".config", "vantage", "config.toml"), []byte(body), 0o644))
	}

	t.Run("reads the promote list", func(t *testing.T) {
		home := setHome(t)
		writeUserConfig(t, home, "[starred]\npromote = [\"roadmap.md\", \"ROADMAP.md\"]\n")

		got, err := LoadUserStarred()
		require.NoError(t, err)
		require.Equal(t, []string{"roadmap.md", "ROADMAP.md"}, got.Promote)
	})

	t.Run("no file is not an error", func(t *testing.T) {
		setHome(t)
		got, err := LoadUserStarred()
		require.NoError(t, err)
		require.Empty(t, got.Promote)
	})

	// The file is the daemon's own config, full of keys that are none of this
	// reader's business. Policing them would reject every real config in
	// existence — which is the opposite of repoconfig.Parse's rule for the
	// tables it owns, on purpose.
	t.Run("reads past everything else in the file", func(t *testing.T) {
		home := setHome(t)
		writeUserConfig(t, home, `
port = 9000
host = "0.0.0.0"
log_level = "DEBUG"

[[repos]]
name = "a"
path = "/srv/a"

[starred]
promote = ["roadmap.md"]
`)
		got, err := LoadUserStarred()
		require.NoError(t, err)
		require.Equal(t, []string{"roadmap.md"}, got.Promote)
	})

	// It must not route through LoadDaemonFile, which sets MultiRepo
	// unconditionally — reading one list would otherwise flip a serve process
	// into daemon mode.
	t.Run("does not touch the caller's config", func(t *testing.T) {
		home := setHome(t)
		writeUserConfig(t, home, "[[repos]]\nname = \"a\"\npath = \"/srv/a\"\n\n[starred]\npromote = [\"a.md\"]\n")

		c := Defaults()
		_, err := LoadUserStarred()
		require.NoError(t, err)
		require.False(t, c.MultiRepo, "reading the starred list must not change the mode")
		require.Empty(t, c.Repos)
	})

	t.Run("a broken file is an error, not a panic", func(t *testing.T) {
		home := setHome(t)
		writeUserConfig(t, home, "[starred\npromote = []\n")
		_, err := LoadUserStarred()
		require.Error(t, err)
	})
}

// The data path is an on-disk upgrade contract: a release that moved it would
// orphan what is already there rather than fail, so XDG_DATA_HOME must not move
// it. Modeled on TestReviewDirIsLiteralPath, which makes the same promise for
// the review store.
func TestDataFilePathIsLiteral(t *testing.T) {
	t.Setenv("XDG_DATA_HOME", "/somewhere/else")
	home, err := os.UserHomeDir()
	require.NoError(t, err)

	p, err := DataFilePath(filepath.Join("starred", "abc.json"))
	require.NoError(t, err)
	require.Equal(t,
		filepath.Join(home, ".local", "share", "vantage", "starred", "abc.json"), p)

	// ReviewDir is a wrapper now, so one literal survives in the package.
	reviews, err := ReviewDir()
	require.NoError(t, err)
	wantReviews, err := DataFilePath("reviews")
	require.NoError(t, err)
	require.Equal(t, wantReviews, reviews)
}

// Unlike UserFilePath, the data path has no darwin legacy fallback: nothing has
// ever been written to an Application Support data directory, so consulting one
// would only invent a second place to look.
func TestDataFilePathHasNoLegacyFallback(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("HOME", dir)
	t.Setenv("USERPROFILE", dir)
	legacy := filepath.Join(dir, "Library", "Application Support", "vantage", "reviews")
	require.NoError(t, os.MkdirAll(legacy, 0o755))

	p, err := ReviewDir()
	require.NoError(t, err)
	require.NotEqual(t, legacy, p)
}

func TestDefaultConfigPath(t *testing.T) {
	p, err := DefaultConfigPath()
	require.NoError(t, err)
	require.Equal(t, "config.toml", filepath.Base(p))
	require.Equal(t, "vantage", filepath.Base(filepath.Dir(p)))
}

// The preferred location is XDG-derived on every platform, macOS included.
// os.UserConfigDir answers ~/Library/Application Support on darwin, which is
// the split this resolver exists to close, so the darwin rows are the point of
// the table rather than an afterthought.
func TestResolveUserFilePathPrefersXDG(t *testing.T) {
	const home = "/home/u"
	none := func(string) bool { return false }

	tests := []struct {
		name string
		goos string
		xdg  string
		want string
	}{
		{
			name: "linux falls back to ~/.config",
			goos: "linux",
			want: "/home/u/.config/vantage/config.toml",
		},
		{
			name: "linux honors XDG_CONFIG_HOME",
			goos: "linux",
			xdg:  "/xdg",
			want: "/xdg/vantage/config.toml",
		},
		{
			name: "darwin uses ~/.config, not Application Support",
			goos: "darwin",
			want: "/home/u/.config/vantage/config.toml",
		},
		{
			name: "darwin honors XDG_CONFIG_HOME too",
			goos: "darwin",
			xdg:  "/xdg",
			want: "/xdg/vantage/config.toml",
		},
		{
			name: "a relative XDG_CONFIG_HOME is ignored",
			goos: "linux",
			xdg:  "relative/path",
			want: "/home/u/.config/vantage/config.toml",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := resolveUserFilePath(tt.goos, home, tt.xdg, "config.toml", none)
			require.Equal(t, tt.want, got)
		})
	}
}

// Macs configured before 2026-09-04 keep their config under ~/Library/
// Application Support, and must keep working without being touched. The
// fallback is per-file and existence-gated, so it engages only for a file
// that is genuinely there and only until the same file appears under
// ~/.config.
func TestResolveUserFilePathFallsBackOnDarwin(t *testing.T) {
	const (
		home      = "/Users/matt"
		preferred = "/Users/matt/.config/vantage/config.toml"
		legacy    = "/Users/matt/Library/Application Support/vantage/config.toml"
		legacyIgn = "/Users/matt/Library/Application Support/vantage/ignore"
		preferIgn = "/Users/matt/.config/vantage/ignore"
	)
	only := func(present ...string) func(string) bool {
		return func(p string) bool {
			for _, q := range present {
				if p == q {
					return true
				}
			}
			return false
		}
	}

	t.Run("legacy file wins when the preferred one is absent", func(t *testing.T) {
		got := resolveUserFilePath("darwin", home, "", "config.toml", only(legacy))
		require.Equal(t, legacy, got)
	})

	t.Run("preferred file wins when both exist", func(t *testing.T) {
		got := resolveUserFilePath("darwin", home, "", "config.toml", only(preferred, legacy))
		require.Equal(t, preferred, got)
	})

	t.Run("neither exists yields the preferred path to create", func(t *testing.T) {
		got := resolveUserFilePath("darwin", home, "", "config.toml", only())
		require.Equal(t, preferred, got)
	})

	// Per-file, not per-directory: creating ~/.config/vantage/ignore must not
	// drag config.toml's lookup out of Application Support with it.
	t.Run("each file falls back on its own", func(t *testing.T) {
		exists := only(preferIgn, legacy)
		require.Equal(t, preferIgn, resolveUserFilePath("darwin", home, "", "ignore", exists))
		require.Equal(t, legacy, resolveUserFilePath("darwin", home, "", "config.toml", exists))
	})

	// XDG still leads on darwin, and the fallback still catches behind it.
	t.Run("XDG override still falls back", func(t *testing.T) {
		got := resolveUserFilePath("darwin", home, "/xdg", "config.toml", only(legacy))
		require.Equal(t, legacy, got)
	})

	// Linux never had an Application Support config, so it must never find one
	// even on a home directory that happens to hold that path.
	t.Run("linux never consults Application Support", func(t *testing.T) {
		got := resolveUserFilePath("linux", home, "", "config.toml", only(legacy, legacyIgn))
		require.Equal(t, preferred, got)
	})
}

func TestExampleConfigEmbedded(t *testing.T) {
	require.NotEmpty(t, ExampleConfig)
	require.Contains(t, ExampleConfig, "[[repos]]")
	// Must decode as valid daemon TOML.
	c := Defaults()
	require.NotNil(t, c)
}

func TestSortedExcludeDirsIsStableCopy(t *testing.T) {
	in := []string{"z", "a", "m"}
	out := sortedExcludeDirs(in)
	require.Equal(t, []string{"a", "m", "z"}, out)
	require.Equal(t, []string{"z", "a", "m"}, in, "input must not be mutated")
}

// --- test helpers ---

// mkGitRepo creates dir with a .git subdirectory so discovery treats it as a
// repository, without invoking the git binary.
func mkGitRepo(t *testing.T, dir string) {
	t.Helper()
	require.NoError(t, os.MkdirAll(filepath.Join(dir, ".git"), 0o755))
}

func repoNames(repos []RepoConfig) []string {
	out := make([]string, len(repos))
	for i, r := range repos {
		out[i] = r.Name
	}
	return out
}

func joinAll(ss []string) string {
	out := ""
	for _, s := range ss {
		out += s + "\n"
	}
	return out
}

func TestLoadUserTheme(t *testing.T) {
	setHome := func(t *testing.T) string {
		t.Helper()
		home := t.TempDir()
		t.Setenv("HOME", home)
		t.Setenv("USERPROFILE", home)
		t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, ".config"))
		require.NoError(t, os.MkdirAll(filepath.Join(home, ".config", "vantage"), 0o755))
		return home
	}
	writeUserConfig := func(t *testing.T, home, body string) {
		t.Helper()
		require.NoError(t, os.WriteFile(
			filepath.Join(home, ".config", "vantage", "config.toml"), []byte(body), 0o644))
	}

	t.Run("reads the top-level theme key", func(t *testing.T) {
		home := setHome(t)
		writeUserConfig(t, home, "theme = \"catppuccin\"\n")
		got, err := LoadUserTheme()
		require.NoError(t, err)
		require.Equal(t, "catppuccin", got)
	})

	t.Run("a daemon config's other keys are none of its business", func(t *testing.T) {
		home := setHome(t)
		writeUserConfig(t, home, "port = 8000\ntheme = \"mocha\"\n\n[[repos]]\nname = \"a\"\npath = \"/a\"\n\n[starred]\npromote = [\"x.md\"]\n")
		got, err := LoadUserTheme()
		require.NoError(t, err)
		require.Equal(t, "mocha", got)
	})

	t.Run("no file or no key means the built-in look", func(t *testing.T) {
		home := setHome(t)
		got, err := LoadUserTheme()
		require.NoError(t, err)
		require.Equal(t, "", got)

		writeUserConfig(t, home, "port = 8000\n")
		got, err = LoadUserTheme()
		require.NoError(t, err)
		require.Equal(t, "", got)
	})

	t.Run("the themes directory sits beside the config", func(t *testing.T) {
		home := setHome(t)
		got, err := UserThemesDir()
		require.NoError(t, err)
		require.Equal(t, filepath.Join(home, ".config", "vantage", "themes"), got)
	})

	// Resolved as a name of its own, "themes" took the ~/.config path whenever
	// that folder did not exist yet at startup — even on a Mac whose config.toml
	// is still the legacy one, where the guide says to put it.
	t.Run("follows a legacy darwin config", func(t *testing.T) {
		if runtime.GOOS != "darwin" {
			t.Skip("the legacy location exists only on darwin")
		}
		home := setHome(t)
		legacy := filepath.Join(home, "Library", "Application Support", "vantage")
		require.NoError(t, os.MkdirAll(legacy, 0o755))
		require.NoError(t, os.WriteFile(filepath.Join(legacy, "config.toml"), nil, 0o644))
		got, err := UserThemesDir()
		require.NoError(t, err)
		require.Equal(t, filepath.Join(legacy, "themes"), got)
	})
}

func TestLoadUserTips(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, ".config"))
	dir := filepath.Join(home, ".config", "vantage")
	require.NoError(t, os.MkdirAll(dir, 0o755))
	write := func(body string) {
		require.NoError(t, os.WriteFile(filepath.Join(dir, "config.toml"), []byte(body), 0o644))
	}

	on, err := LoadUserTips()
	require.NoError(t, err)
	require.True(t, on, "no config file means tips are on")

	write("port = 8000\nsource_dirs = [\"~/code\"]\n")
	on, err = LoadUserTips()
	require.NoError(t, err)
	require.True(t, on, "a config without the key leaves them on")

	write("tips = false\nport = 8000\n\n[[repos]]\nname = \"a\"\npath = \"/a\"\n")
	on, err = LoadUserTips()
	require.NoError(t, err)
	require.False(t, on)

	write("tips = \"no\"\n")
	on, err = LoadUserTips()
	require.Error(t, err)
	require.True(t, on, "an unreadable setting leaves the default")
}

// DaemonAddress is what `serve` reads before its service probe: the address
// alone, the daemon's defaults filling in, and no source dir scanned.
func TestDaemonAddress(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config.toml")
	require.NoError(t, os.WriteFile(path, []byte("host = [\"::\", \"127.0.0.1\"]\nport = 9123\nsource_dirs = [\"/nowhere\"]\n"), 0o644))
	host, port, err := DaemonAddress(path)
	require.NoError(t, err)
	require.Equal(t, "::", host)
	require.Equal(t, 9123, port)

	require.NoError(t, os.WriteFile(path, []byte("source_dirs = [\"/nowhere\"]\n"), 0o644))
	host, port, err = DaemonAddress(path)
	require.NoError(t, err)
	require.Equal(t, Defaults().Host[0], host)
	require.Equal(t, Defaults().Port, port)

	_, _, err = DaemonAddress(filepath.Join(dir, "missing.toml"))
	require.Error(t, err)
}

// listen names whole addresses, each with a port of its own — what host and
// port cannot say, since every host shares the one port.
func TestLoadDaemonFileListen(t *testing.T) {
	repo := t.TempDir()
	body := `
listen = ["localhost:8001", "myhost.tail:8000", "[::1]:8002"]
[[repos]]
name = "a"
path = "` + repo + `"
`
	c, err := LoadDaemonFile(writeTOML(t, body))
	require.NoError(t, err)
	require.Equal(t, []ListenAddr{
		{Host: "localhost", Port: 8001},
		{Host: "myhost.tail", Port: 8000},
		{Host: "::1", Port: 8002},
	}, c.Listen)
	host, port := c.ProbeAddress()
	require.Equal(t, "localhost", host)
	require.Equal(t, 8001, port)
}

// One file saying where to bind twice is a mistake to report, not a
// precedence to guess at.
func TestLoadDaemonFileListenRefusesHostOrPort(t *testing.T) {
	repo := t.TempDir()
	for _, extra := range []string{`host = "0.0.0.0"`, `port = 9000`} {
		body := extra + "\nlisten = [\"localhost:8001\"]\n[[repos]]\nname = \"a\"\npath = \"" + repo + "\"\n"
		_, err := LoadDaemonFile(writeTOML(t, body))
		require.ErrorContains(t, err, "listen", extra)
	}
}

func TestLoadDaemonFileListenScalar(t *testing.T) {
	repo := t.TempDir()
	body := "listen = \"127.0.0.1:8001\"\n[[repos]]\nname = \"a\"\npath = \"" + repo + "\"\n"
	c, err := LoadDaemonFile(writeTOML(t, body))
	require.NoError(t, err)
	require.Equal(t, []ListenAddr{{Host: "127.0.0.1", Port: 8001}}, c.Listen)
}

func TestParseListen(t *testing.T) {
	got, err := ParseListen([]string{":8000", "127.0.0.1:8001"})
	require.NoError(t, err)
	require.Equal(t, []ListenAddr{{Host: "", Port: 8000}, {Host: "127.0.0.1", Port: 8001}}, got)

	for _, bad := range []string{"localhost", "localhost:0", "localhost:-1", "localhost:65536", "localhost:http", "::1:8000", ""} {
		_, err := ParseListen([]string{bad})
		require.Error(t, err, bad)
	}
	_, err = ParseListen([]string{"localhost:8000", "localhost:8000"})
	require.ErrorContains(t, err, "twice")
}

func TestApplyEnvListen(t *testing.T) {
	t.Setenv("LISTEN", "localhost:8001, myhost.tail:8000")
	c := Defaults()
	require.NoError(t, c.ApplyEnv())
	require.Equal(t, []ListenAddr{{Host: "localhost", Port: 8001}, {Host: "myhost.tail", Port: 8000}}, c.Listen)

	t.Setenv("PORT", "9000")
	require.ErrorContains(t, Defaults().ApplyEnv(), "LISTEN")
}

// Without listen the probe address is the first host on the shared port.
func TestProbeAddressFallsBackToHostAndPort(t *testing.T) {
	c := Defaults()
	c.Host = []string{"::", "127.0.0.1"}
	c.Port = 9123
	host, port := c.ProbeAddress()
	require.Equal(t, "::", host)
	require.Equal(t, 9123, port)
}

func TestDaemonAddressReadsListen(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.toml")
	require.NoError(t, os.WriteFile(path, []byte("listen = [\"localhost:8001\", \"myhost.tail:8000\"]\n"), 0o644))
	host, port, err := DaemonAddress(path)
	require.NoError(t, err)
	require.Equal(t, "localhost", host)
	require.Equal(t, 8001, port)
}

func TestParseListenRejectsEmpty(t *testing.T) {
	_, err := ParseListen(nil)
	require.Error(t, err)
	_, err = ParseListen([]string{})
	require.Error(t, err)
}

func TestApplyEnvValidatesPortHostWalkTimeout(t *testing.T) {
	t.Run("port out of range", func(t *testing.T) {
		for _, p := range []string{"0", "-1", "65536"} {
			t.Setenv("PORT", p)
			require.Error(t, Defaults().ApplyEnv(), p)
		}
	})
	t.Run("empty host", func(t *testing.T) {
		t.Setenv("HOST", " , ")
		require.Error(t, Defaults().ApplyEnv())
	})
	t.Run("invalid walk timeout", func(t *testing.T) {
		for _, wt := range []string{"0", "-1", "NaN", "Inf"} {
			t.Setenv("WALK_TIMEOUT", wt)
			require.Error(t, Defaults().ApplyEnv(), wt)
		}
	})
}

func TestLoadDaemonFileValidatesPortHostWalkTimeout(t *testing.T) {
	for _, tc := range []struct {
		name, toml string
	}{
		{"port zero", "port = 0\n"},
		{"port too high", "port = 70000\n"},
		{"empty host", "host = []\n"},
		{"empty listen", "listen = []\n"},
		{"negative walk_timeout", "walk_timeout = -1.0\n"},
		{"zero walk_timeout", "walk_timeout = 0.0\n"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "config.toml")
			require.NoError(t, os.WriteFile(path, []byte(tc.toml), 0o644))
			_, err := LoadDaemonFile(path)
			require.Error(t, err)
		})
	}
}
