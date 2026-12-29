package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/mschulkind-oss/vantage/internal/perf"
)

func TestServeByDefault(t *testing.T) {
	root := newRootCmd()
	tests := []struct {
		name string
		argv []string
		want []string
	}{
		{
			name: "bare path is rewritten to serve",
			argv: []string{"vantage", "/home/user/notes"},
			want: []string{"vantage", "serve", "/home/user/notes"},
		},
		{
			name: "known subcommand is left alone",
			argv: []string{"vantage", "daemon", "-c", "x.toml"},
			want: []string{"vantage", "daemon", "-c", "x.toml"},
		},
		{
			name: "init-config subcommand is left alone",
			argv: []string{"vantage", "init-config"},
			want: []string{"vantage", "init-config"},
		},
		{
			name: "root flag is left alone",
			argv: []string{"vantage", "--version"},
			want: []string{"vantage", "--version"},
		},
		{
			name: "no args is left alone",
			argv: []string{"vantage"},
			want: []string{"vantage"},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := serveByDefault(tt.argv, root)
			require.Equal(t, tt.want, got)
		})
	}
}

// The `build` summary names third-party deploy commands, which is the one kind
// of output that rots without anything failing: `npx wrangler pages deploy`
// shipped here long after Pages stopped being the way Cloudflare wants static
// assets served. Asserting the hints is what makes that a test failure rather
// than advice nobody rechecks.
func TestBuildPrintsDeployHints(t *testing.T) {
	src := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(src, "index.md"), []byte("# Demo\n"), 0o644))
	out := filepath.Join(t.TempDir(), "site")

	root := newRootCmd()
	var buf bytes.Buffer
	root.SetOut(&buf)
	root.SetArgs([]string{"build", src, "-o", out, "-n", "Demo"})
	require.NoError(t, root.Execute())

	printed := buf.String()
	require.Contains(t, printed, "Static site built successfully!")
	require.Contains(t, printed, "aws s3 sync "+out)
	require.Contains(t, printed, "npx wrangler deploy --assets "+out)
	// The superseded form, which this test exists to keep from coming back.
	require.NotContains(t, printed, "wrangler pages deploy")
}

func TestBuildExcludesDefaultsIgnoreAndNestedOutput(t *testing.T) {
	src := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(src, "README.md"), []byte("# Home\n"), 0o644))
	require.NoError(t, os.WriteFile(filepath.Join(src, ".vantageignore"), []byte("ignored/\n"), 0o644))
	for _, rel := range []string{
		"node_modules/pkg/a.md",
		".venv/lib/b.md",
		"ignored/c.md",
	} {
		p := filepath.Join(src, filepath.FromSlash(rel))
		require.NoError(t, os.MkdirAll(filepath.Dir(p), 0o755))
		require.NoError(t, os.WriteFile(p, []byte("# Skip\n"), 0o644))
	}
	out := filepath.Join(src, "site")
	// Pre-populate a markdown file inside the nested output dir to ensure it is not crawled.
	require.NoError(t, os.MkdirAll(out, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(out, "stale.md"), []byte("# Stale\n"), 0o644))

	root := newRootCmd()
	var buf bytes.Buffer
	root.SetOut(&buf)
	root.SetArgs([]string{"build", src, "-o", out})
	require.NoError(t, root.Execute())

	filesJSON, err := os.ReadFile(filepath.Join(out, "api", "files.json"))
	require.NoError(t, err)
	require.JSONEq(t, `["README.md"]`, string(filesJSON))
}

func TestVersionTemplate(t *testing.T) {
	root := newRootCmd()
	var out bytes.Buffer
	root.SetOut(&out)
	root.SetArgs([]string{"--version"})
	require.NoError(t, root.Execute())
	require.True(t, strings.HasPrefix(out.String(), "vantage-md, version "),
		"got %q", out.String())
}

func TestRootCommandName(t *testing.T) {
	t.Run("Use and UsageString name vantage", func(t *testing.T) {
		root := newRootCmd()
		require.Equal(t, "vantage", root.Use)
		usage := root.UsageString()
		require.Contains(t, usage, "vantage [command]")
		require.NotContains(t, usage, "vantage-md")
	})

	t.Run("help output names vantage", func(t *testing.T) {
		root := newRootCmd()
		var out bytes.Buffer
		root.SetOut(&out)
		root.SetArgs([]string{"--help"})
		require.NoError(t, root.Execute())
		help := out.String()
		require.Contains(t, help, "Usage:\n  vantage [command]")
		require.NotContains(t, help, "vantage-md")
	})

	t.Run("completion output names vantage", func(t *testing.T) {
		root := newRootCmd()
		var out bytes.Buffer
		root.SetOut(&out)
		root.SetArgs([]string{"completion", "bash"})
		require.NoError(t, root.Execute())
		comp := out.String()
		require.Contains(t, comp, "__start_vantage")
		require.NotContains(t, comp, "vantage-md")
	})
}

func TestRootHasAllSubcommands(t *testing.T) {
	root := newRootCmd()
	want := []string{"serve", "daemon", "init-config", "install-service", "build", "perf-report"}
	have := map[string]bool{}
	for _, c := range root.Commands() {
		have[c.Name()] = true
	}
	for _, w := range want {
		require.True(t, have[w], "missing subcommand %q", w)
	}
}

func TestLatencyColor(t *testing.T) {
	tests := []struct {
		name string
		p95  float64
		want string
	}{
		{"fast is plain", 50, ""},
		{"medium is yellow", 200, ansiYellow},
		{"slow is red", 800, ansiRed},
		{"boundary 100 is plain", 100, ""},
		{"boundary 500 is yellow", 500, ansiYellow},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			require.Equal(t, tt.want, latencyColor(tt.p95))
		})
	}
}

func TestTopExtensions(t *testing.T) {
	ext := map[string]int{".md": 10, ".go": 5, ".txt": 5, ".json": 1}
	// Descending count, ties broken by name (".go" before ".txt").
	require.Equal(t, ".md: 10, .go: 5, .txt: 5", topExtensions(ext, 3))
	require.Equal(t, ".md: 10", topExtensions(ext, 1))
}

func TestSortedByP95(t *testing.T) {
	m := map[string]perf.OperationStats{
		"a": {P95: 10},
		"b": {P95: 100},
		"c": {P95: 100},
	}
	// Descending p95; equal p95 broken by key ("b" before "c").
	require.Equal(t, []string{"b", "c", "a"}, sortedByP95(m))
}

func TestColorizer(t *testing.T) {
	on := colorizer(true)
	require.Equal(t, ansiRed+"hi"+ansiReset, on(ansiRed, "hi"))
	require.Equal(t, "hi", on("", "hi"))

	off := colorizer(false)
	require.Equal(t, "hi", off(ansiRed, "hi"))
}

func TestPrintPerfReport(t *testing.T) {
	status := 200
	diag := &perf.Diagnostics{
		Requests: perf.RequestsSection{
			Total: 42,
			ByEndpoint: map[string]perf.OperationStats{
				"GET /api/tree": {Count: 10, P50: 1.2, P95: 3.4, P99: 9.9, Max: 12.3},
			},
		},
		Services: perf.ServicesSection{
			Total: 7,
			ByOperation: map[string]perf.OperationStats{
				"git.status": {Category: perf.CategoryGit, Count: 5, P50: 0.5, P95: 600, Max: 700},
			},
		},
		SlowRequests: []perf.SlowRequest{
			{Operation: "GET /api/files/all", DurationMs: 250, Status: &status},
		},
		SlowServices: []perf.SlowOperation{
			{Operation: "activity_warm_recents", DurationMs: 1234},
		},
		Counters: map[string]int{
			"recent_files_cache_hit":  7,
			"recent_files_cache_miss": 2,
		},
		Watchers: &perf.WatcherStats{
			Repos: 1, WatchedDirs: 30, WatchFailedDirs: 3,
			EventsTotal: 400, Kept: 9, DroppedExt: 300, DroppedIgnore: 80,
		},
		Meta: perf.Meta{AppVersion: "1.2.3", GitSha: "abc1234", UptimeS: 90},
		RepoShape: map[string]perf.RepoShape{
			"notes": {
				TotalFiles:            100,
				TotalDirs:             20,
				MaxDepth:              4,
				WalkMs:                42,
				ExtensionDistribution: map[string]int{".md": 90, ".txt": 10},
				DirEntryCount:         perf.DirEntryCount{P50: 5, P95: 30, Max: 50},
			},
		},
	}

	// Plain (no color) output: no ANSI escapes, all sections present.
	var buf bytes.Buffer
	printPerfReport(&buf, diag, false)
	out := buf.String()
	require.NotContains(t, out, "\033[")
	require.Contains(t, out, "Vantage Performance Report")
	require.Contains(t, out, "v1.2.3 (abc1234)")
	require.Contains(t, out, "Total API requests: 42")
	require.Contains(t, out, "GET /api/tree")
	require.Contains(t, out, "git.status")
	require.Contains(t, out, "Category", "service table gains a category column")
	require.Contains(t, out, "Slow Requests")
	require.Contains(t, out, "GET /api/files/all")
	require.Contains(t, out, "Slow Services")
	require.Contains(t, out, "activity_warm_recents")
	require.Contains(t, out, "Counters:")
	require.Contains(t, out, "recent_files_cache_hit: 7")
	require.Contains(t, out, "recent_files_cache_miss: 2")
	require.Contains(t, out, "Watchers:")
	require.Contains(t, out, "Watched dirs: 30")
	require.Contains(t, out, "Dropped: ext=300, ignore=80")
	require.Contains(t, out, "Repository Shape")
	require.Contains(t, out, "notes:")
	require.Contains(t, out, "Walk: 42ms")
	require.Contains(t, out, ".md: 90")

	// A report without watcher stats (single-repo mode) renders no section.
	var nbuf bytes.Buffer
	printPerfReport(&nbuf, &perf.Diagnostics{}, false)
	require.NotContains(t, nbuf.String(), "Watchers:")

	// Colored output emits ANSI escapes.
	var cbuf bytes.Buffer
	printPerfReport(&cbuf, diag, true)
	require.Contains(t, cbuf.String(), "\033[")
}

func TestOrUnknown(t *testing.T) {
	require.Equal(t, "?", orUnknown(""))
	require.Equal(t, "x", orUnknown("x"))
}
