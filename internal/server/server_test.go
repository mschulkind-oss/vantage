package server

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/stretchr/testify/require"

	"github.com/mschulkind-oss/vantage/internal/config"
	"github.com/mschulkind-oss/vantage/internal/git"
	"github.com/mschulkind-oss/vantage/internal/gitenv"
	"github.com/mschulkind-oss/vantage/internal/live"
	"github.com/mschulkind-oss/vantage/internal/model"
	"github.com/mschulkind-oss/vantage/internal/repoconfig"
	"github.com/mschulkind-oss/vantage/web"
)

// initRepo creates a temp git repo with one committed markdown file and returns
// its root. Tests that exercise the git-backed routes need a real repo because
// the git service shells out to the git binary.
func initRepo(t *testing.T, files map[string]string) string {
	t.Helper()
	return initRepoAt(t, t.TempDir(), files)
}

// initRepoAt is initRepo at a caller-chosen path, for the discovery tests: a
// repository has to be created *inside* a source dir to be discovered there,
// which a fresh t.TempDir() cannot be.
func initRepoAt(t *testing.T, root string, files map[string]string) string {
	t.Helper()
	require.NoError(t, os.MkdirAll(root, 0o755))

	run := func(args ...string) {
		cmd := exec.Command("git", args...)
		cmd.Dir = root
		cmd.Env = append(gitenv.Scrubbed(),
			"GIT_AUTHOR_NAME=Test", "GIT_AUTHOR_EMAIL=test@example.com",
			"GIT_COMMITTER_NAME=Test", "GIT_COMMITTER_EMAIL=test@example.com",
			"GIT_CONFIG_NOSYSTEM=1",
		)
		out, err := cmd.CombinedOutput()
		require.NoErrorf(t, err, "git %v: %s", args, out)
	}

	run("init", "-q")
	run("config", "user.email", "test@example.com")
	run("config", "user.name", "Test")

	for name, content := range files {
		full := filepath.Join(root, name)
		require.NoError(t, os.MkdirAll(filepath.Dir(full), 0o755))
		require.NoError(t, os.WriteFile(full, []byte(content), 0o644))
	}
	if len(files) > 0 {
		run("add", "-A")
		run("commit", "-q", "-m", "init")
	}
	return root
}

// singleRepoServer builds a single-repo Server rooted at a fresh git repo.
func singleRepoServer(t *testing.T) (*Server, string) {
	t.Helper()
	isolateUserDirs(t)
	root := initRepo(t, map[string]string{"doc.md": "# Title\n\nbody\n"})

	cfg := config.Defaults()
	cfg.TargetRepo = root
	require.NoError(t, cfg.Resolve())

	srv, err := NewServer(cfg)
	require.NoError(t, err)
	return srv, root
}

// daemonServer builds a daemon (multi-repo) Server with two named git repos.
func daemonServer(t *testing.T) (*Server, map[string]string) {
	t.Helper()
	isolateUserDirs(t)
	rootA := initRepo(t, map[string]string{"a.md": "# A\n"})
	rootB := initRepo(t, map[string]string{"b.md": "# B\n"})

	cfg := config.Defaults()
	cfg.MultiRepo = true
	cfg.Repos = []config.RepoConfig{
		{Name: "alpha", Path: rootA},
		{Name: "beta", Path: rootB},
	}
	require.NoError(t, cfg.Resolve())

	srv, err := NewServer(cfg)
	require.NoError(t, err)
	return srv, map[string]string{"alpha": rootA, "beta": rootB}
}

// discoveryServer builds a daemon Server whose repositories all come from one
// source dir — the shape `source_dirs = ["~/code"]` produces — with "alpha"
// already in it at startup. It returns the server and that source dir, so a
// test can create a second repository in it and watch the daemon pick it up.
// The refresh loop is retuned to a test-scale period; production runs it at
// [defaultRefreshInterval].
func discoveryServer(t *testing.T) (*Server, string) {
	t.Helper()
	isolateUserDirs(t)
	sourceDir := t.TempDir()
	initRepoAt(t, filepath.Join(sourceDir, "alpha"), map[string]string{"a.md": "# A\n"})

	cfg := config.Defaults()
	cfg.MultiRepo = true
	cfg.SourceDirs = []string{sourceDir}
	require.NoError(t, cfg.Resolve())
	// LoadDaemonFile runs this one startup scan; the loop is what this file is
	// about, so the fixture has to start from the same place production does.
	require.Len(t, cfg.DiscoverReposFromSourceDirs(), 1)

	srv, err := NewServer(cfg)
	require.NoError(t, err)
	srv.refreshInterval = 20 * time.Millisecond
	t.Cleanup(func() {
		_ = srv.Shutdown(context.Background())
		srv.wg.Wait()
	})
	return srv, cfg.SourceDirs[0]
}

// repoNames returns the names GET /api/repos currently reports.
func repoNames(t *testing.T, h http.Handler) []string {
	t.Helper()
	rec := doGET(t, h, "/api/repos")
	require.Equal(t, http.StatusOK, rec.Code)
	var infos []model.RepoInfo
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &infos))
	out := make([]string, 0, len(infos))
	for _, i := range infos {
		out = append(out, i.Name)
	}
	return out
}

// waitFor polls cond on the test goroutine — where the require calls inside it
// belong — until it holds or the deadline passes.
func waitFor(t *testing.T, what string, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// filesChangedPush is a files_changed push as the viewer reads it.
type filesChangedPush struct {
	Type  string   `json:"type"`
	Repo  string   `json:"repo"`
	Paths []string `json:"paths"`
}

// readFilesChanged reads pushes from ws until one is a files_changed, and
// returns that one.
func readFilesChanged(ctx context.Context, t *testing.T, ws *websocket.Conn) filesChangedPush {
	t.Helper()
	for {
		_, data, err := ws.Read(ctx)
		require.NoError(t, err)
		var msg filesChangedPush
		require.NoError(t, json.Unmarshal(data, &msg))
		if msg.Type == "files_changed" {
			return msg
		}
	}
}

// slowWatcherStarts holds each of srv's watchers back for a moment before it
// starts watching. A watcher is listed in srv.watchers as soon as Run creates
// it, before its Start has registered a single watch, and on macOS that
// registration is slow: kqueue opens every file in every directory it
// watches. A test that changed a file the moment both watchers were listed
// passed on Linux and timed out on a macOS runner, the change made before
// anything was there to hear it. The delay makes Linux lose that race too, so a
// test that relies on winning it fails everywhere, not only where the
// registration happens to be slow.
func slowWatcherStarts(srv *Server) {
	srv.watcherStart = func(w *live.Watcher, ctx context.Context) error {
		select {
		case <-time.After(200 * time.Millisecond):
		case <-ctx.Done():
		}
		return w.Start(ctx)
	}
}

// awaitWatching returns once each project in roots, a project's name to its
// root directory, has pushed the probe.md written into that root: the event
// loop that pushes a change only runs once Start has registered the whole
// startup watch set, so a change made after this is heard. The probes are
// rewritten until each is heard, since one written before its watch existed
// is never heard at all. seen, when set, is handed every files_changed read
// on the way, so what a test asserts about the pushes covers these ones too.
func awaitWatching(ctx context.Context, t *testing.T, ws *websocket.Conn, roots map[string]string, seen func(filesChangedPush)) {
	t.Helper()
	stop, stopped := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(stopped)
		tick := time.NewTicker(150 * time.Millisecond)
		defer tick.Stop()
		for {
			for _, root := range roots {
				if err := os.WriteFile(filepath.Join(root, "probe.md"), []byte(time.Now().String()), 0o644); err != nil {
					t.Errorf("writing a probe: %v", err)
					return
				}
			}
			select {
			case <-stop:
				return
			case <-tick.C:
			}
		}
	}()
	defer func() {
		close(stop)
		<-stopped
	}()
	heard := map[string]bool{}
	for len(heard) < len(roots) {
		msg := readFilesChanged(ctx, t, ws)
		if seen != nil {
			seen(msg)
		}
		if _, ok := roots[msg.Repo]; ok && slices.Contains(msg.Paths, "probe.md") {
			heard[msg.Repo] = true
		}
	}
}

func doGET(t *testing.T, h http.Handler, target string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, target, nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestHealth(t *testing.T) {
	srv, _ := singleRepoServer(t)
	rec := doGET(t, srv.Handler(), "/api/health")
	require.Equal(t, http.StatusOK, rec.Code)
	require.JSONEq(t, `{"status":"ok"}`, rec.Body.String())
}

func TestReposSingleRepoSentinel(t *testing.T) {
	// R4: single-repo mode MUST return exactly [{"name":""}]. Anything else
	// (including []) makes the frontend route as multi-repo.
	srv, _ := singleRepoServer(t)
	rec := doGET(t, srv.Handler(), "/api/repos")
	require.Equal(t, http.StatusOK, rec.Code)
	require.JSONEq(t, `[{"name":"","last_activity":null}]`, rec.Body.String())
}

func TestTreeSingleRepoLegacyAndMulti(t *testing.T) {
	srv, _ := singleRepoServer(t)
	h := srv.Handler()

	// Legacy route works in single-repo mode and lists the committed file.
	rec := doGET(t, h, "/api/tree?path=.")
	require.Equal(t, http.StatusOK, rec.Code)
	var nodes []map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &nodes))
	require.NotEmpty(t, nodes, "tree should list the committed doc.md")

	found := false
	for _, n := range nodes {
		if n["path"] == "doc.md" {
			found = true
		}
	}
	require.True(t, found, "doc.md should appear in the tree listing")

	// A named /r/{repo}/tree request 404s in single-repo mode (only "" exists).
	rec = doGET(t, h, "/api/r/whatever/tree?path=.")
	require.Equal(t, http.StatusNotFound, rec.Code)
}

func TestDaemonLegacyRoutes404(t *testing.T) {
	srv, _ := daemonServer(t)
	h := srv.Handler()

	for _, path := range []string{
		"/api/tree?path=.",
		"/api/git/history?path=a.md",
		"/api/files",
		"/api/version",
		"/api/info",
	} {
		rec := doGET(t, h, path)
		require.Equalf(t, http.StatusNotFound, rec.Code, "legacy %s must 404 in daemon mode", path)
	}
}

func TestDaemonRepoResolvesAndUnknown404(t *testing.T) {
	srv, _ := daemonServer(t)
	h := srv.Handler()

	// Known repo resolves: its committed file appears.
	rec := doGET(t, h, "/api/r/alpha/tree?path=.")
	require.Equal(t, http.StatusOK, rec.Code)
	var nodes []map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &nodes))
	found := false
	for _, n := range nodes {
		if n["path"] == "a.md" {
			found = true
		}
	}
	require.True(t, found, "a.md should appear under repo alpha")

	// The other repo also resolves independently.
	rec = doGET(t, h, "/api/r/beta/tree?path=.")
	require.Equal(t, http.StatusOK, rec.Code)

	// Unknown repo 404s.
	rec = doGET(t, h, "/api/r/ghost/tree?path=.")
	require.Equal(t, http.StatusNotFound, rec.Code)
}

func TestDaemonReposFanOut(t *testing.T) {
	srv, _ := daemonServer(t)
	// Warm the activity cache so last_activity is populated from the commits.
	srv.warmActivity(context.Background())

	rec := doGET(t, srv.Handler(), "/api/repos")
	require.Equal(t, http.StatusOK, rec.Code)

	var repos []map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &repos))
	require.Len(t, repos, 2)
	require.Equal(t, "alpha", repos[0]["name"])
	require.Equal(t, "beta", repos[1]["name"])
	// Each repo has a commit, so last_activity must be a non-null RFC3339 string.
	require.NotNil(t, repos[0]["last_activity"])
	require.IsType(t, "", repos[0]["last_activity"])
}

func TestDaemonFilesAllFanOut(t *testing.T) {
	srv, _ := daemonServer(t)
	rec := doGET(t, srv.Handler(), "/api/files/all")
	require.Equal(t, http.StatusOK, rec.Code)

	var files []map[string]string
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &files))

	got := map[string]string{}
	for _, f := range files {
		got[f["repo"]] = f["path"]
	}
	require.Equal(t, "a.md", got["alpha"])
	require.Equal(t, "b.md", got["beta"])
}

func TestDaemonRecentAllFanOutAndLimit(t *testing.T) {
	srv, _ := daemonServer(t)
	h := srv.Handler()

	rec := doGET(t, h, "/api/recent/all")
	require.Equal(t, http.StatusOK, rec.Code)
	var items []map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &items))
	require.GreaterOrEqual(t, len(items), 2, "both repos' markdown should appear in recents")

	// limit is clamped and honored across the merged set.
	rec = doGET(t, h, "/api/recent/all?limit=1")
	require.Equal(t, http.StatusOK, rec.Code)
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &items))
	require.Len(t, items, 1)
}

func TestDaemonPerfDiagnosticsShape(t *testing.T) {
	srv, _ := daemonServer(t)
	rec := doGET(t, srv.Handler(), "/api/perf/diagnostics?include_shape=true")
	require.Equal(t, http.StatusOK, rec.Code)

	var diag map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &diag))
	shape, ok := diag["repo_shape"].(map[string]any)
	require.True(t, ok, "repo_shape must be present with include_shape=true")
	require.Contains(t, shape, "repo_1")
	require.Contains(t, shape, "repo_2")
}

func TestSPAFallbackServesIndex(t *testing.T) {
	if _, err := web.IndexHTML(); err != nil {
		t.Skip("frontend bundle not embedded; run 'just build' (CI bundles before tests)")
	}
	srv, _ := singleRepoServer(t)
	rec := doGET(t, srv.Handler(), "/some/client/route")
	require.Equal(t, http.StatusOK, rec.Code)
	require.Contains(t, rec.Header().Get("Content-Type"), "text/html")
	require.Contains(t, rec.Body.String(), "<html")
}

func TestUnknownAPIRoute404(t *testing.T) {
	srv, _ := singleRepoServer(t)
	rec := doGET(t, srv.Handler(), "/api/does-not-exist")
	require.Equal(t, http.StatusNotFound, rec.Code)
	require.Contains(t, rec.Header().Get("Content-Type"), "application/json")
}

// A project's name is its URLs' first segment, and "api" is a common name for a
// repository, so /api/README.md is at once the viewer's page for a project
// called api and a path under the API's prefix — as is a folder named api/ in
// a project served on its own. A browser loading it (a reload, a bookmark, the
// startup tip's link) asks for HTML, and gets the viewer, which then reads the
// file through /api/r/api/…. Anything else that misses every API route still
// gets the JSON 404 that keeps a missing endpoint visible.
func TestABrowserLoadingAPageUnderTheAPIPrefixGetsTheViewer(t *testing.T) {
	isolateUserDirs(t)
	root := initRepo(t, map[string]string{"README.md": "# api\n"})
	cfg := config.Defaults()
	cfg.MultiRepo = true
	cfg.Repos = []config.RepoConfig{{Name: "api", Path: root}}
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)
	h := srv.Handler()

	navigate := func(target string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, target, nil)
		req.Header.Set("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	for _, target := range []string{"/api/README.md", "/api", "/api/docs/"} {
		rec := navigate(target)
		require.Equal(t, http.StatusOK, rec.Code, target)
		require.Contains(t, rec.Header().Get("Content-Type"), "text/html", target)
	}

	rec := doGET(t, h, "/api/README.md")
	require.Equal(t, http.StatusNotFound, rec.Code, "not a navigation: the API's own 404")
	require.Contains(t, rec.Header().Get("Content-Type"), "application/json")
	require.Equal(t, http.StatusOK, doGET(t, h, "/api/r/api/content?path=README.md").Code)
	require.Equal(t, http.StatusOK, navigate("/api/repos").Code, "a real route is still the route")
	require.Contains(t, navigate("/api/repos").Header().Get("Content-Type"), "application/json")
}

// A split `vantage serve` answers /repos with real project names, just as the
// daemon does, so the names cannot tell `serve`'s startup tip whether the
// server on the service's port is the background service or someone's
// foreground serve. Every API response says which it is.
func TestAPIResponsesSayWhetherTheServerIsTheDaemon(t *testing.T) {
	single, _ := singleRepoServer(t)
	require.Equal(t, "serve", doGET(t, single.Handler(), "/api/repos").Header().Get("X-Vantage-Mode"))

	split, _ := daemonServer(t) // a multi-project config not read from a file: serve's split
	require.Equal(t, "serve", doGET(t, split.Handler(), "/api/repos").Header().Get("X-Vantage-Mode"))

	isolateUserDirs(t)
	root := initRepo(t, map[string]string{"a.md": "# A\n"})
	file := filepath.Join(t.TempDir(), "config.toml")
	require.NoError(t, os.WriteFile(file, []byte("[[repos]]\nname = \"alpha\"\npath = \""+root+"\"\n"), 0o644))
	cfg, err := config.LoadDaemonFile(file)
	require.NoError(t, err)
	daemon, err := NewServer(cfg)
	require.NoError(t, err)
	require.Equal(t, "daemon", doGET(t, daemon.Handler(), "/api/repos").Header().Get("X-Vantage-Mode"))
	require.Equal(t, "daemon", doGET(t, daemon.Handler(), "/api/health").Header().Get("X-Vantage-Mode"))
}

func TestSecurityHeaders(t *testing.T) {
	srv, _ := singleRepoServer(t)
	rec := doGET(t, srv.Handler(), "/api/health")
	require.Equal(t, "nosniff", rec.Header().Get("X-Content-Type-Options"))
	require.Equal(t, "DENY", rec.Header().Get("X-Frame-Options"))
	require.Equal(t, "strict-origin-when-cross-origin", rec.Header().Get("Referrer-Policy"))
}

// doJSON sends a JSON-bodied request through the assembled router.
func doJSON(t *testing.T, h http.Handler, method, target, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, target, strings.NewReader(body))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

// isolateUserDirs points $HOME at a temp dir BEFORE NewServer resolves the
// per-user paths under it, so a test never reads or writes the developer's real
// ~/.local/share/vantage/reviews or ~/.local/share/vantage/starred.
//
// Every server constructor in this file calls it, so a test gets the isolation
// by building a server rather than by remembering to ask for it. It was named
// isolateReviewDir while reviews were the only thing under $HOME.
//
// USERPROFILE is set alongside HOME because that is the one os.UserHomeDir
// reads on windows — setting only HOME would leave a windows run writing into
// the developer's real profile while looking isolated.
func isolateUserDirs(t *testing.T) {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("HOME", dir)
	t.Setenv("USERPROFILE", dir)
}

// linkedTempDir is a new, empty directory named by a symlink to it. Every temp
// dir on macOS is reached through a link too, since /var is a link to
// /private/var, but there the link is higher up the path. Here it is the
// directory itself, which is stricter: filepath.WalkDir, for one, does not
// descend into a root that is a link. The server compares paths resolved in
// different places — handing a retired clone to the loose project compares the
// clone's path, resolved by the config, with the loose project's root, resolved
// by its file service — and serving a directory reached through a link is what
// makes a test check that they agree.
func linkedTempDir(t *testing.T) string {
	t.Helper()
	link := filepath.Join(t.TempDir(), "link")
	require.NoError(t, os.Symlink(t.TempDir(), link))
	return link
}

func TestReviewCommandRoutesMountedPerRepo(t *testing.T) {
	srv, _ := daemonServer(t)
	h := srv.Handler()

	// Create a comment in alpha through the multi mounting, exercising the
	// {id}-less command route end to end (chi resolve middleware included).
	rec := doJSON(t, h, http.MethodPost, "/api/r/alpha/review/comments?path=a.md",
		`{"id":"c1","comment":"tighten","anchor":{"source_line":1,"block_text_hash":"x","selection_offset":0,"selection_length":0},"created_at":1717000000}`)
	require.Equal(t, http.StatusOK, rec.Code, "body: %s", rec.Body.String())

	// The review landed keyed by the alpha repo name…
	stored, err := srv.reviews.Get("a.md", "alpha")
	require.NoError(t, err)
	require.NotNil(t, stored)
	require.Len(t, stored.Comments, 1)
	// …and captured the anchored block of alpha's committed a.md.
	require.Equal(t, "# a", stored.Comments[0].CapturedBlock)

	// beta is untouched: same path, different repo, separate review.
	other, err := srv.reviews.Get("a.md", "beta")
	require.NoError(t, err)
	require.Nil(t, other)

	// An {id} command resolves through the multi mounting too.
	rec = doJSON(t, h, http.MethodPatch, "/api/r/alpha/review/comments/c1?path=a.md", `{"resolved":true}`)
	require.Equal(t, http.StatusOK, rec.Code, "body: %s", rec.Body.String())
	stored, err = srv.reviews.Get("a.md", "alpha")
	require.NoError(t, err)
	require.True(t, stored.Comments[0].Resolved)

	// Legacy command routes are disabled in daemon mode, like every repo route.
	rec = doJSON(t, h, http.MethodPost, "/api/review/comments?path=a.md", `{"id":"c2","comment":"x"}`)
	require.Equal(t, http.StatusNotFound, rec.Code)

	// Unknown repo 404s before the handler runs.
	rec = doJSON(t, h, http.MethodPost, "/api/r/ghost/review/comments?path=a.md", `{"id":"c2","comment":"x"}`)
	require.Equal(t, http.StatusNotFound, rec.Code)
}

func TestReviewChangedBroadcastReachesWebSocket(t *testing.T) {
	srv, _ := singleRepoServer(t)

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	ws, _, err := websocket.Dial(ctx, "ws"+ts.URL[len("http"):]+"/api/ws", nil)
	require.NoError(t, err)
	defer ws.Close(websocket.StatusNormalClosure, "")

	// First frame is the hello.
	_, data, err := ws.Read(ctx)
	require.NoError(t, err)
	var hello map[string]any
	require.NoError(t, json.Unmarshal(data, &hello))
	require.Equal(t, "hello", hello["type"])

	// A successful command must push review_changed through the live hub.
	resp, err := http.Post(ts.URL+"/api/review/comments?path=doc.md", "application/json",
		strings.NewReader(`{"id":"c1","comment":"tighten","created_at":1717000000}`))
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	require.Equal(t, http.StatusOK, resp.StatusCode)

	_, data, err = ws.Read(ctx)
	require.NoError(t, err)
	// Repo is the explicit single-repo sentinel "", not an omitted key.
	require.JSONEq(t, `{"type":"review_changed","repo":"","path":"doc.md"}`, string(data))
}

func TestRunAndShutdown(t *testing.T) {
	srv, _ := singleRepoServer(t)

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- srv.Run(ctx) }()

	cancel()
	select {
	case err := <-done:
		require.ErrorIs(t, err, context.Canceled)
	case <-time.After(5 * time.Second):
		t.Fatal("Run did not return after context cancel")
	}
	require.NoError(t, srv.Shutdown(context.Background()))
}

// A repository that appears under a source dir after startup used to stay
// invisible until the daemon was restarted: LoadDaemonFile ran the only scan
// there ever was.
func TestSourceDirRepoIsServedWithoutRestart(t *testing.T) {
	srv, sourceDir := discoveryServer(t)
	h := srv.Handler()
	require.Equal(t, []string{"alpha"}, repoNames(t, h))

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- srv.Run(ctx) }()
	defer func() {
		cancel()
		select {
		case err := <-done:
			require.ErrorIs(t, err, context.Canceled)
		case <-time.After(5 * time.Second):
			t.Error("Run did not return after context cancel")
		}
	}()

	initRepoAt(t, filepath.Join(sourceDir, "beta"), map[string]string{"b.md": "# B\n"})

	waitFor(t, "the new repository to be discovered", func() bool {
		return slices.Contains(repoNames(t, h), "beta")
	})

	// Listed is not enough: the discovered repo has to resolve as a repo, which
	// means its own services were built and registered, not just its name.
	rec := doGET(t, h, "/api/r/beta/tree?path=.")
	require.Equal(t, http.StatusOK, rec.Code)
	require.Contains(t, rec.Body.String(), "b.md")
}

// Discovery that only the server knows about leaves every open browser showing
// a stale project list until someone reloads it, which is the same "restart
// something" complaint one level up.
func TestReposChangedBroadcastReachesWebSocket(t *testing.T) {
	srv, sourceDir := discoveryServer(t)

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	runCtx, stop := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- srv.Run(runCtx) }()
	defer func() {
		stop()
		<-done
		require.NoError(t, srv.Shutdown(context.Background()))
	}()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	ws, _, err := websocket.Dial(ctx, "ws"+ts.URL[len("http"):]+"/api/ws", nil)
	require.NoError(t, err)
	defer ws.Close(websocket.StatusNormalClosure, "")

	// First frame is the hello.
	_, data, err := ws.Read(ctx)
	require.NoError(t, err)
	var hello map[string]any
	require.NoError(t, json.Unmarshal(data, &hello))
	require.Equal(t, "hello", hello["type"])

	initRepoAt(t, filepath.Join(sourceDir, "beta"), map[string]string{"b.md": "# B\n"})

	// Skip any files_changed a watcher emits while the repo is being created;
	// the push under test is the one that names the new repository.
	for {
		_, data, err = ws.Read(ctx)
		require.NoError(t, err)
		var msg map[string]any
		require.NoError(t, json.Unmarshal(data, &msg))
		if msg["type"] != "repos_changed" {
			continue
		}
		require.JSONEq(t, `{"type":"repos_changed","added":["beta"],"removed":[]}`, string(data))
		return
	}
}

func TestDiscoverReposAddsEachRepoOnce(t *testing.T) {
	srv, sourceDir := discoveryServer(t)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// The startup scan already saw alpha, so a pass with nothing new adds
	// nothing — otherwise every pass would re-register every repository.
	require.Empty(t, srv.discoverRepos(ctx))

	initRepoAt(t, filepath.Join(sourceDir, "beta"), map[string]string{"b.md": "# B\n"})
	require.Equal(t, []string{"beta"}, srv.discoverRepos(ctx))
	require.Empty(t, srv.discoverRepos(ctx))
}

// The config `serve` builds for a directory of clones: the loose project first,
// then the clones, with the directory as the one source dir. A clone made after
// startup is discovered exactly as the daemon discovers one, and the loose
// project — not a discovered repository — is never retired.
func TestLooseProjectSharesTheRescanAndIsNeverRetired(t *testing.T) {
	isolateUserDirs(t)
	code := linkedTempDir(t)
	initRepoAt(t, filepath.Join(code, "alpha"), map[string]string{"a.md": "# A\n"})
	require.NoError(t, os.WriteFile(filepath.Join(code, "notes.md"), []byte("# notes\n"), 0o644))

	cfg := config.Defaults()
	cfg.TargetRepo = code
	cfg.MultiRepo = true
	cfg.SourceDirs = []string{code}
	cfg.Repos = []config.RepoConfig{{Name: "code", Path: code, Loose: true}}
	require.NoError(t, cfg.Resolve())
	require.Len(t, cfg.DiscoverReposFromSourceDirs(), 1)
	srv, err := NewServer(cfg)
	require.NoError(t, err)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	initRepoAt(t, filepath.Join(code, "beta"), map[string]string{"b.md": "# B\n"})
	require.Equal(t, []string{"beta"}, srv.discoverRepos(ctx))
	require.Equal(t, []string{"code", "alpha", "beta"}, repoNames(t, srv.Handler()))

	require.NoError(t, os.Remove(filepath.Join(code, "notes.md")))
	require.Empty(t, srv.retireRepos())

	// The new clone's files belong to it, not to the loose project.
	rec := doGET(t, srv.Handler(), "/api/r/code/files")
	require.Equal(t, http.StatusOK, rec.Code)
	require.JSONEq(t, `[]`, rec.Body.String())
}

// A relative link from a loose note into a clone — [alpha](alpha/README.md) in
// ~/code/README.md — names a path the loose project refuses, since the clone is
// a project of its own. The loose project's entry in /repos says which project
// serves each directory directly inside it, so the viewer can send the link
// there; a symlink to a clone names the clone's project too. The warmed entry,
// which is what /repos serves once Run has started, says the same as the cold
// one, and keeps the loose project pinned.
func TestLooseProjectNamesTheProjectBehindEachClone(t *testing.T) {
	isolateUserDirs(t)
	code := linkedTempDir(t)
	initRepoAt(t, filepath.Join(code, "alpha"), map[string]string{"a.md": "# A\n"})
	initRepoAt(t, filepath.Join(code, "beta"), map[string]string{"b.md": "# B\n"})
	require.NoError(t, os.Symlink(filepath.Join(code, "alpha"), filepath.Join(code, "link")))
	require.NoError(t, os.MkdirAll(filepath.Join(code, "drafts"), 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(code, "notes.md"), []byte("# notes\n"), 0o644))

	cfg := config.Defaults()
	cfg.TargetRepo = code
	cfg.MultiRepo = true
	cfg.SourceDirs = []string{code}
	cfg.Repos = []config.RepoConfig{{Name: "code", Path: code, Loose: true}}
	require.NoError(t, cfg.Resolve())
	cfg.DiscoverReposFromSourceDirs()
	srv, err := NewServer(cfg)
	require.NoError(t, err)

	want := map[string]string{"alpha": "alpha", "beta": "beta", "link": "alpha"}
	reposNow := func() []model.RepoInfo {
		rec := doGET(t, srv.Handler(), "/api/repos")
		require.Equal(t, http.StatusOK, rec.Code)
		var infos []model.RepoInfo
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &infos))
		return infos
	}
	cold := reposNow()
	require.Equal(t, "code", cold[0].Name)
	require.True(t, cold[0].Pinned)
	require.Equal(t, want, cold[0].Clones)
	for _, r := range cold[1:] {
		require.Nil(t, r.Clones, r.Name)
	}

	srv.warmActivity(context.Background())
	warm := reposNow()
	require.Equal(t, "code", warm[0].Name)
	require.True(t, warm[0].Pinned, "the warmed entry is the one /repos serves while running")
	require.NotNil(t, warm[0].LastActivity)
	require.Equal(t, want, warm[0].Clones)
	for _, r := range warm[1:] {
		require.False(t, r.Pinned, r.Name)
		require.Nil(t, r.Clones, r.Name)
	}
}

// The loose project's watcher stops at every clone, each of which has a
// watcher of its own: a second watch set over every clone's working tree is the
// cost splitting a directory of clones exists to remove. Its only trace is
// what each watcher pushes, so that is what is read: a clone's change comes
// from the clone's project and never from the loose one.
func TestTheLooseProjectsWatcherStaysOutOfItsClones(t *testing.T) {
	isolateUserDirs(t)
	code := linkedTempDir(t)
	alpha := initRepoAt(t, filepath.Join(code, "alpha"), map[string]string{"docs/a.md": "# A\n"})
	require.NoError(t, os.WriteFile(filepath.Join(code, "notes.md"), []byte("# notes\n"), 0o644))
	cfg := config.Defaults()
	cfg.TargetRepo = code
	cfg.MultiRepo = true
	cfg.SourceDirs = []string{code}
	cfg.Repos = []config.RepoConfig{{Name: "code", Path: code, Loose: true}}
	require.NoError(t, cfg.Resolve())
	cfg.DiscoverReposFromSourceDirs()
	srv, err := NewServer(cfg)
	require.NoError(t, err)
	slowWatcherStarts(srv)

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()
	runCtx, stop := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- srv.Run(runCtx) }()
	defer func() {
		stop()
		<-done
		require.NoError(t, srv.Shutdown(context.Background()))
	}()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	ws, _, err := websocket.Dial(ctx, "ws"+ts.URL[len("http"):]+"/api/ws", nil)
	require.NoError(t, err)
	defer ws.Close(websocket.StatusNormalClosure, "")
	_, _, err = ws.Read(ctx) // hello
	require.NoError(t, err)

	var heardClone, heardLoose bool
	hear := func(msg filesChangedPush) {
		switch msg.Repo {
		case "alpha":
			heardClone = heardClone || slices.Contains(msg.Paths, "docs/a.md")
		case "code":
			for _, p := range msg.Paths {
				require.False(t, strings.HasPrefix(p, "alpha/"), "the loose project heard the clone's %s", p)
			}
			heardLoose = heardLoose || slices.Contains(msg.Paths, "notes.md")
		}
	}
	awaitWatching(ctx, t, ws, map[string]string{"code": code, "alpha": alpha}, hear)

	require.NoError(t, os.WriteFile(filepath.Join(alpha, "docs", "a.md"), []byte("# A, edited\n"), 0o644))
	require.NoError(t, os.WriteFile(filepath.Join(code, "notes.md"), []byte("# notes, edited\n"), 0o644))
	for !heardClone || !heardLoose {
		hear(readFilesChanged(ctx, t, ws))
	}
}

// A clone that loses its .git is retired, and its folder is the loose
// project's again: the loose project lists its files, so its watcher has to
// hear them too. It never watched inside the clone, and nothing from in there
// could tell it, so retiring the clone is what hands the folder over.
func TestARetiredCloneIsWatchedByTheLooseProject(t *testing.T) {
	isolateUserDirs(t)
	code := linkedTempDir(t)
	alpha := initRepoAt(t, filepath.Join(code, "alpha"), map[string]string{"a.md": "# A\n"})
	require.NoError(t, os.WriteFile(filepath.Join(code, "notes.md"), []byte("# notes\n"), 0o644))
	cfg := config.Defaults()
	cfg.TargetRepo = code
	cfg.MultiRepo = true
	cfg.SourceDirs = []string{code}
	cfg.Repos = []config.RepoConfig{{Name: "code", Path: code, Loose: true}}
	require.NoError(t, cfg.Resolve())
	cfg.DiscoverReposFromSourceDirs()
	srv, err := NewServer(cfg)
	require.NoError(t, err)
	slowWatcherStarts(srv)

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()
	runCtx, stop := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- srv.Run(runCtx) }()
	defer func() {
		stop()
		<-done
		require.NoError(t, srv.Shutdown(context.Background()))
	}()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	ws, _, err := websocket.Dial(ctx, "ws"+ts.URL[len("http"):]+"/api/ws", nil)
	require.NoError(t, err)
	defer ws.Close(websocket.StatusNormalClosure, "")
	_, _, err = ws.Read(ctx) // hello
	require.NoError(t, err)
	awaitWatching(ctx, t, ws, map[string]string{"code": code, "alpha": alpha}, nil)

	// Reads pushes until one from the loose project names path.
	awaitLoose := func(path string) {
		t.Helper()
		for {
			msg := readFilesChanged(ctx, t, ws)
			if msg.Repo == "code" && slices.Contains(msg.Paths, path) {
				return
			}
		}
	}

	require.NoError(t, os.RemoveAll(filepath.Join(alpha, ".git")))
	require.Equal(t, []string{"alpha"}, srv.retireRepos())
	awaitLoose("alpha/a.md") // what was already there is reported
	require.NoError(t, os.WriteFile(filepath.Join(alpha, "a.md"), []byte("# A, edited\n"), 0o644))
	awaitLoose("alpha/a.md") // and what changes after is heard
}

func TestRetireReposDropsOnlyWhatIsGone(t *testing.T) {
	srv, sourceDir := discoveryServer(t)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// An explicitly configured repo is never retired, whatever happens to its
	// directory: the user asserted it should be served.
	configured := initRepo(t, map[string]string{"c.md": "# C\n"})
	srv.cfg.Repos = append(srv.cfg.Repos, config.RepoConfig{Name: "configured", Path: configured})
	srv.register(config.RepoConfig{Name: "configured", Path: configured})

	initRepoAt(t, filepath.Join(sourceDir, "beta"), map[string]string{"b.md": "# B\n"})
	require.Equal(t, []string{"beta"}, srv.discoverRepos(ctx))
	require.Empty(t, srv.retireRepos(), "nothing is missing yet")

	require.NoError(t, os.RemoveAll(filepath.Join(sourceDir, "beta")))
	require.NoError(t, os.RemoveAll(configured))

	require.Equal(t, []string{"beta"}, srv.retireRepos())
	require.Empty(t, srv.retireRepos(), "and not again once it is gone")

	names := repoNames(t, srv.Handler())
	require.NotContains(t, names, "beta")
	require.Contains(t, names, "configured")

	// A repo that stops being a git repo is gone by the same test that admitted
	// it, even though its directory is still there.
	require.NoError(t, os.RemoveAll(filepath.Join(sourceDir, "alpha", ".git")))
	require.Equal(t, []string{"alpha"}, srv.retireRepos())
}

// Ordering inside one reconciliation pass: the name a departing repository gives
// up is available to one arriving in the same pass. Discovering first would name
// the arrival "foo-2" — permanently, since nothing renames a repo later — and
// leave "foo" unused.
func TestRetiringFreesTheNameForANewcomer(t *testing.T) {
	isolateUserDirs(t)
	srcA, srcB := t.TempDir(), t.TempDir()
	initRepoAt(t, filepath.Join(srcA, "foo"), map[string]string{"a.md": "# A\n"})

	cfg := config.Defaults()
	cfg.MultiRepo = true
	cfg.SourceDirs = []string{srcA, srcB}
	require.NoError(t, cfg.Resolve())
	require.Len(t, cfg.DiscoverReposFromSourceDirs(), 1)

	srv, err := NewServer(cfg)
	require.NoError(t, err)
	// Stop the watchers before the test's TempDirs are cleaned up: the
	// newcomer discovered below gets a watcher of its own, and on macOS
	// (kqueue) a live watcher holds the watched directories open, so
	// RemoveAll racing it fails the cleanup with EBADF. Every other test
	// in this file shuts the server down; this one forgot.
	defer func() { require.NoError(t, srv.Shutdown(context.Background())) }()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// Same basename, different directory, inside one refresh window.
	require.NoError(t, os.RemoveAll(filepath.Join(srcA, "foo")))
	initRepoAt(t, filepath.Join(srcB, "foo"), map[string]string{"b.md": "# B\n"})

	require.Equal(t, []string{"foo"}, srv.retireRepos())
	require.Equal(t, []string{"foo"}, srv.discoverRepos(ctx))
	require.Equal(t, []string{"foo"}, repoNames(t, srv.Handler()))

	rec := doGET(t, srv.Handler(), "/api/r/foo/tree?path=.")
	require.Equal(t, http.StatusOK, rec.Code)
	require.Contains(t, rec.Body.String(), "b.md", "the name now serves the new directory")
}

// The round trip the whole design rests on: a repository can leave and come
// back, and the browser watching it is told both times.
func TestRetiredRepoIsServedAgainWhenItReturns(t *testing.T) {
	srv, sourceDir := discoveryServer(t)
	h := srv.Handler()
	beta := filepath.Join(sourceDir, "beta")

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- srv.Run(ctx) }()
	defer func() {
		cancel()
		<-done
		require.NoError(t, srv.Shutdown(context.Background()))
	}()

	initRepoAt(t, beta, map[string]string{"b.md": "# B\n"})
	waitFor(t, "beta to be served", func() bool {
		return slices.Contains(repoNames(t, h), "beta")
	})

	require.NoError(t, os.RemoveAll(beta))
	waitFor(t, "beta to be retired", func() bool {
		return !slices.Contains(repoNames(t, h), "beta")
	})
	// Retired means gone from the routing too, which is what makes the browser
	// show its "repository not found" page rather than a hung request.
	require.Equal(t, http.StatusNotFound, doGET(t, h, "/api/r/beta/tree?path=.").Code)

	initRepoAt(t, beta, map[string]string{"b.md": "# B again\n"})
	waitFor(t, "beta to come back", func() bool {
		return slices.Contains(repoNames(t, h), "beta")
	})
	rec := doGET(t, h, "/api/r/beta/content?path=b.md")
	require.Equal(t, http.StatusOK, rec.Code)
	require.Contains(t, rec.Body.String(), "B again")
}

// Single-repo mode has no source dirs to scan, and its lone repository is keyed
// by the empty-name sentinel — a discovery pass that ran there would register a
// second repo under a name the sentinel routing cannot express.
func TestDiscoverReposIsDaemonOnly(t *testing.T) {
	srv, _ := singleRepoServer(t)
	srv.cfg.SourceDirs = []string{t.TempDir()}
	require.Empty(t, srv.discoverRepos(context.Background()))
	require.Equal(t, []string{""}, repoNames(t, srv.Handler()))
}

// jsEncodeURIComponent mirrors the browser's encodeURIComponent, which is what
// the frontend builds every /api/r/{repo}/… URL with. url.PathEscape is not a
// substitute: it leaves the sub-delims literal, which is precisely the class of
// character this test is about, so using it would make the test vacuous.
func jsEncodeURIComponent(s string) string {
	const unreserved = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()"
	var b strings.Builder
	for _, by := range []byte(s) {
		if strings.IndexByte(unreserved, by) >= 0 {
			b.WriteByte(by)
			continue
		}
		fmt.Fprintf(&b, "%%%02X", by)
	}
	return b.String()
}

func TestRepoRouteResolvesAwkwardNames(t *testing.T) {
	// Repo names come from an explicit config name or a discovered directory
	// basename, neither of which is validated or slugified. Go leaves the
	// sub-delims literal in a URL path, so encodeURIComponent's escaping of them
	// survives into chi.URLParam and missed the map — the repo listed in the
	// sidebar and 404'd on every request against it.
	names := []string{"a+b", "at@x", "a&b", "re:po", "a=b", "a,b", "a;b", "a$b", "my repo", "café", "plain-repo_1.2"}

	cfg := config.Defaults()
	cfg.MultiRepo = true
	for _, name := range names {
		cfg.Repos = append(cfg.Repos, config.RepoConfig{
			Name: name,
			Path: initRepo(t, map[string]string{"doc.md": "# D\n"}),
		})
	}
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)
	h := srv.Handler()

	for _, name := range names {
		rec := doGET(t, h, "/api/r/"+jsEncodeURIComponent(name)+"/tree?path=.")
		require.Equal(t, http.StatusOK, rec.Code, "repo %q -> %s", name, jsEncodeURIComponent(name))
	}

	// A genuinely unknown repo still 404s, decoded or not.
	rec := doGET(t, h, "/api/r/"+jsEncodeURIComponent("no&such")+"/tree?path=.")
	require.Equal(t, http.StatusNotFound, rec.Code)
}

// --- Bookmarks ------------------------------------------------------------

// starredPaths returns the paths GET /api/starred currently reports.
func starredPaths(t *testing.T, h http.Handler) []string {
	t.Helper()
	rec := doGET(t, h, "/api/starred")
	require.Equal(t, http.StatusOK, rec.Code, "body: %s", rec.Body.String())

	var body struct {
		Entries []struct {
			Repo string `json:"repo"`
			Path string `json:"path"`
		} `json:"entries"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))

	out := make([]string, 0, len(body.Entries))
	for _, e := range body.Entries {
		if e.Repo == "" {
			out = append(out, e.Path)
			continue
		}
		out = append(out, e.Repo+"/"+e.Path)
	}
	return out
}

// Bookmarks are keyed by the invocation, so unlike every other path-taking
// route they mount once and have no "/r/{repo}" form — in either mode.
func TestStarredRoutesAreGlobalInBothModes(t *testing.T) {
	t.Run("single repo", func(t *testing.T) {
		srv, _ := singleRepoServer(t)
		h := srv.Handler()

		rec := doJSON(t, h, http.MethodPost, "/api/starred", `{"repo":"","path":"doc.md"}`)
		require.Equal(t, http.StatusOK, rec.Code, "body: %s", rec.Body.String())
		require.Equal(t, []string{"doc.md"}, starredPaths(t, h))
	})

	t.Run("daemon", func(t *testing.T) {
		srv, _ := daemonServer(t)
		h := srv.Handler()

		// The global route works even though every legacy repo route 404s here.
		rec := doJSON(t, h, http.MethodPost, "/api/starred", `{"repo":"alpha","path":"a.md"}`)
		require.Equal(t, http.StatusOK, rec.Code, "body: %s", rec.Body.String())

		// And there is deliberately no repo-scoped mounting to find.
		rec = doJSON(t, h, http.MethodPost, "/api/r/alpha/starred", `{"repo":"alpha","path":"a.md"}`)
		require.Equal(t, http.StatusNotFound, rec.Code,
			"/starred is ScopeGlobal; a /r/{repo} form would key bookmarks by repo, which they are not")
	})
}

// One list spans every served repository, which is the whole reason the store
// is keyed by the invocation rather than by repo.
func TestDaemonBookmarksSpanRepos(t *testing.T) {
	srv, _ := daemonServer(t)
	h := srv.Handler()

	for _, body := range []string{
		`{"repo":"alpha","path":"a.md"}`,
		`{"repo":"beta","path":"b.md"}`,
	} {
		rec := doJSON(t, h, http.MethodPost, "/api/starred", body)
		require.Equal(t, http.StatusOK, rec.Code, "body: %s", rec.Body.String())
	}

	require.Equal(t, []string{"alpha/a.md", "beta/b.md"}, starredPaths(t, h))
}

// The acceptance criterion for "relaunching vantage in the same directory
// restores them": a second Server over the same config and home sees the first
// one's bookmarks, with no shared process state between them.
func TestBookmarksSurviveAServerRestart(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home) // what os.UserHomeDir reads on windows
	root := initRepo(t, map[string]string{"doc.md": "# Title\n"})

	newServerAt := func(t *testing.T) http.Handler {
		t.Helper()
		cfg := config.Defaults()
		cfg.TargetRepo = root
		require.NoError(t, cfg.Resolve())
		srv, err := NewServer(cfg)
		require.NoError(t, err)
		return srv.Handler()
	}

	first := newServerAt(t)
	rec := doJSON(t, first, http.MethodPost, "/api/starred", `{"repo":"","path":"doc.md"}`)
	require.Equal(t, http.StatusOK, rec.Code, "body: %s", rec.Body.String())

	second := newServerAt(t)
	require.Equal(t, []string{"doc.md"}, starredPaths(t, second),
		"a fresh process at the same root must see the bookmarks the last one left")
}

// A different root is a different list — bookmarks do not leak between projects.
func TestBookmarksAreScopedToTheirRoot(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home) // what os.UserHomeDir reads on windows

	handlerFor := func(t *testing.T, root string) http.Handler {
		t.Helper()
		cfg := config.Defaults()
		cfg.TargetRepo = root
		require.NoError(t, cfg.Resolve())
		srv, err := NewServer(cfg)
		require.NoError(t, err)
		return srv.Handler()
	}

	a := handlerFor(t, initRepo(t, map[string]string{"doc.md": "# A\n"}))
	b := handlerFor(t, initRepo(t, map[string]string{"doc.md": "# B\n"}))

	rec := doJSON(t, a, http.MethodPost, "/api/starred", `{"repo":"","path":"doc.md"}`)
	require.Equal(t, http.StatusOK, rec.Code)

	require.Equal(t, []string{"doc.md"}, starredPaths(t, a))
	require.Empty(t, starredPaths(t, b), "another root must start empty")
}

// The push is what keeps several open browsers in sync, so it has to reach a
// real socket rather than merely be wired.
func TestStarredChangedBroadcastReachesWebSocket(t *testing.T) {
	srv, _ := singleRepoServer(t)

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	ws, _, err := websocket.Dial(ctx, "ws"+ts.URL[len("http"):]+"/api/ws", nil)
	require.NoError(t, err)
	defer ws.Close(websocket.StatusNormalClosure, "")

	// First frame is the hello.
	_, data, err := ws.Read(ctx)
	require.NoError(t, err)
	var hello map[string]any
	require.NoError(t, json.Unmarshal(data, &hello))
	require.Equal(t, "hello", hello["type"])

	resp, err := http.Post(ts.URL+"/api/starred", "application/json",
		strings.NewReader(`{"repo":"","path":"doc.md"}`))
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	require.Equal(t, http.StatusOK, resp.StatusCode)

	_, data, err = ws.Read(ctx)
	require.NoError(t, err)
	require.JSONEq(t, `{"type":"starred_changed"}`, string(data))
}

// starredRows returns the /starred list as "repo/path=source" strings, so a test
// can assert where each row came from as well as which rows there are.
func starredRows(t *testing.T, h http.Handler) []string {
	t.Helper()
	rec := doGET(t, h, "/api/starred")
	require.Equal(t, http.StatusOK, rec.Code, "body: %s", rec.Body.String())

	var body struct {
		Entries []struct {
			Repo   string `json:"repo"`
			Path   string `json:"path"`
			Source string `json:"source"`
		} `json:"entries"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))

	out := make([]string, 0, len(body.Entries))
	for _, e := range body.Entries {
		out = append(out, path.Join(e.Repo, e.Path)+"="+e.Source)
	}
	return out
}

// writeRepoConfig puts a .vantage.toml at a repository root.
func writeRepoConfig(t *testing.T, root, body string) {
	t.Helper()
	require.NoError(t, os.WriteFile(filepath.Join(root, ".vantage.toml"), []byte(body), 0o644))
	repoconfig.ClearCache()
	t.Cleanup(repoconfig.ClearCache)
}

// A repository promotes its own documents into Starred, end to end: the config
// file the checker also reads, through the server, into the response the viewer
// renders.
func TestRepositoryPromotesItsOwnDocuments(t *testing.T) {
	isolateUserDirs(t)
	root := initRepo(t, map[string]string{
		"roadmap.md":  "# Roadmap\n",
		"docs/a.md":   "# A\n",
		"docs/b.md":   "# B\n",
		"other/c.md":  "# C\n",
		".vantage.md": "# not config\n",
	})
	writeRepoConfig(t, root, "[check]\nstrict = true\n\n[starred]\npromote = [\"roadmap.md\", \"docs/*.md\"]\n")

	cfg := config.Defaults()
	cfg.TargetRepo = root
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)
	h := srv.Handler()

	require.Equal(t,
		[]string{"docs/a.md=repo", "docs/b.md=repo", "roadmap.md=repo"},
		starredRows(t, h),
		"the literal and the pattern both promote, and nothing else does")
}

// The reader's own bookmark wins a collision: it is the only row with an honest
// timestamp and the only one they can remove.
func TestAUsersBookmarkBeatsAPromotionOfTheSameDocument(t *testing.T) {
	isolateUserDirs(t)
	root := initRepo(t, map[string]string{"roadmap.md": "# Roadmap\n"})
	writeRepoConfig(t, root, "[starred]\npromote = [\"roadmap.md\"]\n")

	cfg := config.Defaults()
	cfg.TargetRepo = root
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)
	h := srv.Handler()

	require.Equal(t, []string{"roadmap.md=repo"}, starredRows(t, h))

	rec := doJSON(t, h, http.MethodPost, "/api/starred", `{"repo":"","path":"roadmap.md"}`)
	require.Equal(t, http.StatusOK, rec.Code, "body: %s", rec.Body.String())

	require.Equal(t, []string{"roadmap.md=user"}, starredRows(t, h),
		"one row, and it is the reader's own")
}

// A repository with a broken config is served as if it had none. Failing here
// would let one contributor's typo take out every other repository on a daemon.
func TestABrokenRepositoryConfigIsIgnoredNotFatal(t *testing.T) {
	isolateUserDirs(t)
	root := initRepo(t, map[string]string{"doc.md": "# Doc\n"})
	writeRepoConfig(t, root, "[starred]\npromote = \"doc.md\"\n")

	cfg := config.Defaults()
	cfg.TargetRepo = root
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err, "a bad repository config must not fail startup")

	require.Empty(t, starredRows(t, srv.Handler()))
}

// A key from a newer release in the server's own table costs a warning and
// nothing else (OQ-VS5): the repository's stars and theme still apply, where
// the whole file used to be ignored over it. The warning is logged once,
// however many requests read the file.
func TestARepositoryConfigWithANewerKeyStillApplies(t *testing.T) {
	isolateUserDirs(t)
	root := initRepo(t, map[string]string{"doc.md": "# Doc\n"})
	writeRepoConfig(t, root, "theme = \"lila\"\n\n[starred]\npromote = [\"doc.md\"]\npinned = [\"doc.md\"]\n")
	var logs strings.Builder
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, &slog.HandlerOptions{Level: slog.LevelWarn})))
	t.Cleanup(func() { slog.SetDefault(prev) })

	cfg := config.Defaults()
	cfg.TargetRepo = root
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)
	h := srv.Handler()

	require.Equal(t, []string{"doc.md=repo"}, starredRows(t, h))
	require.Equal(t, map[string]string{"": "lila"}, repoThemeDefaults(t, h))
	require.Equal(t, []string{"doc.md=repo"}, starredRows(t, h))
	require.Equal(t, 1, strings.Count(logs.String(), "unknown key starred.pinned"), logs.String())
}

// In daemon mode each repository promotes only its own, and every row says which
// repository it belongs to.
func TestDaemonPromotesPerRepository(t *testing.T) {
	isolateUserDirs(t)
	rootA := initRepo(t, map[string]string{"a.md": "# A\n"})
	rootB := initRepo(t, map[string]string{"b.md": "# B\n"})
	writeRepoConfig(t, rootA, "[starred]\npromote = [\"a.md\"]\n")
	writeRepoConfig(t, rootB, "[starred]\npromote = [\"b.md\"]\n")

	cfg := config.Defaults()
	cfg.MultiRepo = true
	cfg.Repos = []config.RepoConfig{{Name: "alpha", Path: rootA}, {Name: "beta", Path: rootB}}
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)

	require.Equal(t, []string{"alpha/a.md=repo", "beta/b.md=repo"},
		starredRows(t, srv.Handler()))
}

// A promotion pointing out of the tree is refused. Unlike a bookmark, which is
// deliberately never validated against the filesystem, a promoted path has no
// round-trip to protect and is config-driven rather than typed by the reader.
func TestPromotionCannotEscapeTheRepository(t *testing.T) {
	isolateUserDirs(t)
	root := initRepo(t, map[string]string{"doc.md": "# Doc\n"})
	writeRepoConfig(t, root, "[starred]\npromote = [\"../escape.md\", \"doc.md\"]\n")

	cfg := config.Defaults()
	cfg.TargetRepo = root
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)

	require.Equal(t, []string{"doc.md=repo"}, starredRows(t, srv.Handler()),
		"the escaping line is dropped and the rest still promotes")
}

// writeUserConfig puts a `[starred]` list in the reader's own config. The caller
// must have run isolateUserDirs first, or this writes into a real home.
func writeUserConfig(t *testing.T, body string) {
	t.Helper()
	home, err := os.UserHomeDir()
	require.NoError(t, err)
	dir := filepath.Join(home, ".config", "vantage")
	require.NoError(t, os.MkdirAll(dir, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(dir, "config.toml"), []byte(body), 0o644))
}

// "Always star my roadmap" — the reader's own list, applied in whatever project
// they open, in serve mode, which has never read a config file before.
func TestTheUsersOwnListPromotesInServeMode(t *testing.T) {
	isolateUserDirs(t)
	t.Setenv("XDG_CONFIG_HOME", "")
	writeUserConfig(t, "[starred]\npromote = [\"roadmap.md\", \"ROADMAP.md\"]\n")

	root := initRepo(t, map[string]string{"roadmap.md": "# Roadmap\n", "doc.md": "# Doc\n"})
	cfg := config.Defaults()
	cfg.TargetRepo = root
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)

	require.Equal(t, []string{"roadmap.md=user-config"}, starredRows(t, srv.Handler()),
		"the one the project has is promoted; the one it does not have is not")
}

// Their list travels with them, so it applies to every repository a daemon
// serves — and only where the document actually exists.
func TestTheUsersOwnListAppliesToEveryRepository(t *testing.T) {
	isolateUserDirs(t)
	t.Setenv("XDG_CONFIG_HOME", "")
	writeUserConfig(t, "[starred]\npromote = [\"roadmap.md\"]\n")

	withRoadmap := initRepo(t, map[string]string{"roadmap.md": "# A\n"})
	without := initRepo(t, map[string]string{"b.md": "# B\n"})

	cfg := config.Defaults()
	cfg.MultiRepo = true
	cfg.Repos = []config.RepoConfig{
		{Name: "alpha", Path: withRoadmap},
		{Name: "beta", Path: without},
	}
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)

	require.Equal(t, []string{"alpha/roadmap.md=user-config"},
		starredRows(t, srv.Handler()),
		"no phantom row in the project that has no roadmap")
}

// The two promotion lists union; only a collision has a winner, and there the
// reader's own config beats the repository's.
func TestUserAndRepositoryPromotionsUnion(t *testing.T) {
	isolateUserDirs(t)
	t.Setenv("XDG_CONFIG_HOME", "")
	writeUserConfig(t, "[starred]\npromote = [\"roadmap.md\"]\n")

	root := initRepo(t, map[string]string{
		"roadmap.md":     "# Roadmap\n",
		"docs/design.md": "# Design\n",
	})
	writeRepoConfig(t, root, "[starred]\npromote = [\"roadmap.md\", \"docs/design.md\"]\n")

	cfg := config.Defaults()
	cfg.TargetRepo = root
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)

	require.Equal(t,
		[]string{"docs/design.md=repo", "roadmap.md=user-config"},
		starredRows(t, srv.Handler()),
		"both lists contribute; the shared row is labeled with the reader's own")
}

// repoThemeDefaults is the repo_defaults half of GET /api/themes.
func repoThemeDefaults(t *testing.T, h http.Handler) map[string]string {
	t.Helper()
	rec := doGET(t, h, "/api/themes")
	require.Equal(t, http.StatusOK, rec.Code, "body: %s", rec.Body.String())

	var body struct {
		RepoDefaults map[string]string `json:"repo_defaults"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	require.NotNil(t, body.RepoDefaults, "the field marshals as {} rather than null")
	return body.RepoDefaults
}

// captureWarnings points a server's logger at a buffer, so a test can assert on
// what it told the operator and not only on what it served.
func captureWarnings(srv *Server) *strings.Builder {
	var buf strings.Builder
	srv.logger = slog.New(slog.NewTextHandler(&buf, &slog.HandlerOptions{Level: slog.LevelWarn}))
	return &buf
}

// A repository offers a theme, keyed by "" in single-repo mode — the same
// sentinel every other repo-keyed value on the wire uses.
func TestARepositoryOffersADefaultTheme(t *testing.T) {
	isolateUserDirs(t)
	root := initRepo(t, map[string]string{"doc.md": "# Doc\n"})
	// Top-level keys come before the first table header or TOML puts them inside
	// it, which is why the theme leads and `[check]` follows.
	writeRepoConfig(t, root, "theme = \"catppuccin\"\n\n[check]\nstrict = true\n")

	cfg := config.Defaults()
	cfg.TargetRepo = root
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)

	require.Equal(t, map[string]string{"": "catppuccin"},
		repoThemeDefaults(t, srv.Handler()))
}

// In daemon mode each repository speaks only for itself, and one that names no
// theme is absent rather than present and empty: the frontend asks whether a key
// is there.
func TestDaemonReportsEachRepositorysOfferedTheme(t *testing.T) {
	isolateUserDirs(t)
	rootA := initRepo(t, map[string]string{"a.md": "# A\n"})
	rootB := initRepo(t, map[string]string{"b.md": "# B\n"})
	rootC := initRepo(t, map[string]string{"c.md": "# C\n"})
	writeRepoConfig(t, rootA, "theme = \"catppuccin\"\n")
	writeRepoConfig(t, rootB, "theme = \"lila\"\n")
	writeRepoConfig(t, rootC, "[starred]\npromote = [\"c.md\"]\n")

	cfg := config.Defaults()
	cfg.MultiRepo = true
	cfg.Repos = []config.RepoConfig{
		{Name: "alpha", Path: rootA},
		{Name: "beta", Path: rootB},
		{Name: "gamma", Path: rootC},
	}
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)

	require.Equal(t, map[string]string{"alpha": "catppuccin", "beta": "lila"},
		repoThemeDefaults(t, srv.Handler()))
}

// One contributor's typo must not decide what every other repository on a daemon
// is colored in, so a broken config is warned about and stepped over.
func TestABrokenRepositoryConfigDoesNotHideAnothersTheme(t *testing.T) {
	isolateUserDirs(t)
	broken := initRepo(t, map[string]string{"a.md": "# A\n"})
	good := initRepo(t, map[string]string{"b.md": "# B\n"})
	writeRepoConfig(t, broken, "theme = \"catppuccin\"\n\n[starred]\npromote = \"a.md\"\n")
	writeRepoConfig(t, good, "theme = \"lila\"\n")

	cfg := config.Defaults()
	cfg.MultiRepo = true
	cfg.Repos = []config.RepoConfig{
		{Name: "alpha", Path: broken},
		{Name: "beta", Path: good},
	}
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err, "a bad repository config must not fail startup")
	logged := captureWarnings(srv)

	require.Equal(t, map[string]string{"beta": "lila"}, repoThemeDefaults(t, srv.Handler()))
	require.Contains(t, logged.String(), "alpha", "the warning names the repository")
}

// A theme id outside the charset the /themes routes serve under can never resolve
// to a stylesheet, so it is dropped here rather than stored by a browser that then
// requests a permanent 404.
// The reader's own `theme` is held to the same charset as a repository's offer.
// Passing an id nothing can resolve through to the browser buys silence: no
// theme applies and no line anywhere says why.
func TestAnUnusableConfiguredThemeIsDropped(t *testing.T) {
	isolateUserDirs(t)
	writeUserConfig(t, "theme = \"Catppuccin\"\n")
	root := initRepo(t, map[string]string{"doc.md": "# Doc\n"})

	cfg := config.Defaults()
	cfg.TargetRepo = root
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)

	rec := doGET(t, srv.Handler(), "/api/themes")
	require.Equal(t, http.StatusOK, rec.Code, "body: %s", rec.Body.String())
	var body struct {
		Default string `json:"default"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	require.Empty(t, body.Default, "an id outside the charset never reaches the browser")
}

func TestAnUnusableRepositoryThemeIsDropped(t *testing.T) {
	for name, id := range map[string]string{
		"traversal": "../../etc/passwd",
		"a path":    "themes/mine",
		"uppercase": "Catppuccin",
		"dotted":    "mine.css",
		"a space":   "my theme",
		"leading -": "-mine",
		"too long":  strings.Repeat("x", 65),
	} {
		t.Run(name, func(t *testing.T) {
			isolateUserDirs(t)
			root := initRepo(t, map[string]string{"doc.md": "# Doc\n"})
			writeRepoConfig(t, root, "theme = \""+id+"\"\n")

			cfg := config.Defaults()
			cfg.TargetRepo = root
			require.NoError(t, cfg.Resolve())
			srv, err := NewServer(cfg)
			require.NoError(t, err)
			logged := captureWarnings(srv)

			require.Empty(t, repoThemeDefaults(t, srv.Handler()))
			require.Contains(t, logged.String(), "ignoring repository theme",
				"a dropped theme is reported, not silently discarded")
		})
	}
}

// degradedList decodes GET /api/degraded.
func degradedList(t *testing.T, h http.Handler) []model.Degradation {
	t.Helper()
	rec := doGET(t, h, "/api/degraded")
	require.Equal(t, http.StatusOK, rec.Code)
	var out []model.Degradation
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &out))
	return out
}

func TestDegradedIsEmptyByDefault(t *testing.T) {
	srv, _ := singleRepoServer(t)
	rec := doGET(t, srv.Handler(), "/api/degraded")
	require.Equal(t, http.StatusOK, rec.Code)
	require.JSONEq(t, `[]`, rec.Body.String())
}

// The watch limit is reached by configuring it down: three watches cover the
// fixture's root, .git and docs, so the next directory is the first one
// refused — and the browser hears about it.
func TestWatchLimitReachesTheBrowser(t *testing.T) {
	isolateUserDirs(t)
	root := initRepo(t, map[string]string{"docs/a.md": "# A\n"})
	cfg := config.Defaults()
	cfg.TargetRepo = root
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)
	srv.watchLimit = 3
	srv.goos = "linux" // the wording checked below
	slowWatcherStarts(srv)

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()
	runCtx, stop := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- srv.Run(runCtx) }()
	defer func() {
		stop()
		<-done
		require.NoError(t, srv.Shutdown(context.Background()))
	}()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	ws, _, err := websocket.Dial(ctx, "ws"+ts.URL[len("http"):]+"/api/ws", nil)
	require.NoError(t, err)
	defer ws.Close(websocket.StatusNormalClosure, "")
	_, _, err = ws.Read(ctx) // hello
	require.NoError(t, err)
	// Made before the startup walk were over, big would take that walk's last
	// watch, and docs, after it in the walk's order, would be the one refused.
	awaitWatching(ctx, t, ws, map[string]string{"": root}, nil)
	require.Empty(t, degradedList(t, srv.Handler()), "the budget covers the startup tree")

	require.NoError(t, os.MkdirAll(filepath.Join(root, "big"), 0o755))
	for {
		_, data, err := ws.Read(ctx)
		require.NoError(t, err)
		var msg map[string]any
		require.NoError(t, json.Unmarshal(data, &msg))
		if msg["type"] == "degraded_changed" {
			require.JSONEq(t, `{"type":"degraded_changed","repo":""}`, string(data))
			break
		}
	}

	got := degradedList(t, srv.Handler())
	require.Len(t, got, 1)
	require.Equal(t, model.DegradationWatchLimit, got[0].Kind)
	require.Equal(t, "big", got[0].Path)
	require.Equal(t, "Live reload is off below big: the system's limit on watched folders was reached. "+
		"Raise it (on Linux, fs.inotify.max_user_watches), or list the biggest folders in .vantageignore.", got[0].Message)
}

// On macOS every watched file holds a file open, so the server gives all its
// watchers one budget of open files between them, and a project whose watches
// do not fit is refused with the watch-limit banner. The budget is configured
// down to nothing here, so no project fits.
func TestTheFileBudgetReachesEveryWatcher(t *testing.T) {
	srv, _ := daemonServer(t)
	srv.goos = "darwin" // the wording checked below
	srv.fileBudget = live.NewFileBudget(0)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- srv.Run(ctx) }()
	defer func() {
		cancel()
		<-done
		require.NoError(t, srv.Shutdown(context.Background()))
	}()

	waitFor(t, "every project to be refused", func() bool { return len(degradedList(t, srv.Handler())) == 2 })
	for _, d := range degradedList(t, srv.Handler()) {
		require.Equal(t, model.DegradationWatchLimit, d.Kind)
		require.Equal(t, ".", d.Path)
		require.Equal(t, "Live reload is off for this whole project: watching more would use up the files Vantage may keep open, "+
			"and every watched file takes one. Raise the open-file limit (on macOS, sysctl kern.maxfilesperproc), "+
			"or list the biggest folders in .vantageignore.", d.Message)
	}
}

func TestWalkTimeoutReachesTheBrowser(t *testing.T) {
	isolateUserDirs(t)
	root := initRepo(t, map[string]string{"a.md": "# A\n"})
	require.NoError(t, os.WriteFile(filepath.Join(root, "untracked.md"), []byte("# U\n"), 0o644))
	cfg := config.Defaults()
	cfg.TargetRepo = root
	cfg.WalkTimeout = time.Nanosecond
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)

	require.Equal(t, http.StatusOK, doGET(t, srv.Handler(), "/api/git/recent?limit=5").Code)
	got := degradedList(t, srv.Handler())
	require.Len(t, got, 1)
	require.Equal(t, model.DegradationWalkTimeout, got[0].Kind)
	require.Equal(t, "", got[0].Repo)
	require.Contains(t, got[0].Message, "walk_timeout (1ns)")
}

// pushReader dials srv's WebSocket as a browser would and returns a func that
// reads everything pushed since its last call: it sends a probe frame (a
// starred_changed) of its own and collects what arrives before it.
func pushReader(t *testing.T, srv *Server) func() []string {
	t.Helper()
	ts := httptest.NewServer(srv.Handler())
	t.Cleanup(ts.Close)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	t.Cleanup(cancel)
	ws, _, err := websocket.Dial(ctx, "ws"+ts.URL[len("http"):]+"/api/ws", nil)
	require.NoError(t, err)
	t.Cleanup(func() { ws.Close(websocket.StatusNormalClosure, "") })
	_, _, err = ws.Read(ctx) // hello
	require.NoError(t, err)
	return func() []string {
		t.Helper()
		srv.broadcastStarredChanged()
		var got []string
		for {
			_, data, err := ws.Read(ctx)
			require.NoError(t, err)
			if strings.Contains(string(data), "starred_changed") {
				return got
			}
			got = append(got, string(data))
		}
	}
}

// A watcher reports every refused watch, so the count grows long after the
// banner has fetched. Pushing each one would be a push per directory; pushing
// only the first left "and N more folders" as it was on the first fetch. A
// push each time the count doubles keeps it within a factor of two for a
// logarithmic number of pushes.
func TestAGrowingWatchLimitIsPushedAsItDoubles(t *testing.T) {
	srv, _ := daemonServer(t)
	pushes := pushReader(t, srv)
	push := `{"type":"degraded_changed","repo":"alpha"}`
	var got []int
	for n := 1; n <= 9; n++ {
		srv.reportDegraded(model.Degradation{Repo: "alpha", Kind: model.DegradationWatchLimit, Path: "big", Count: n})
		if p := pushes(); len(p) > 0 {
			require.Equal(t, []string{push}, p)
			got = append(got, n)
		}
	}
	require.Equal(t, []int{1, 2, 4, 8}, got)
	require.Equal(t, 9, degradedList(t, srv.Handler())[0].Count)
}

// A walk that later finishes in time — the tree shrank, or it was a slow
// moment — takes its report back, and the browser hears that too. Only the
// same walk can: another child repository's walk, or the walk of a reader
// who hides gitignored files, says nothing about the one that timed out.
func TestAFinishedWalkClearsItsTimeout(t *testing.T) {
	srv, _ := daemonServer(t)
	pushes := pushReader(t, srv)
	degradedPush := `{"type":"degraded_changed","repo":"alpha"}`

	big := git.WalkReport{Dir: "big", Gitignored: true}
	small := git.WalkReport{Dir: "small", Gitignored: true}
	timedOut := func(r git.WalkReport) git.WalkReport { r.TimedOut = true; return r }

	srv.walkFinished("alpha", timedOut(big))
	require.Len(t, degradedList(t, srv.Handler()), 1)
	require.Equal(t, []string{degradedPush}, pushes())

	srv.walkFinished("alpha", small)
	srv.walkFinished("alpha", git.WalkReport{Dir: "big", Gitignored: false})
	require.Len(t, degradedList(t, srv.Handler()), 1, "another walk finishing is not this one")
	require.Empty(t, pushes())

	srv.walkFinished("alpha", timedOut(small))
	srv.walkFinished("alpha", big)
	require.Len(t, degradedList(t, srv.Handler()), 1, "small still has not finished since it timed out")
	require.Empty(t, pushes(), "still degraded: nothing new to fetch")

	srv.walkFinished("alpha", small)
	require.Empty(t, degradedList(t, srv.Handler()))
	require.Equal(t, []string{degradedPush}, pushes(), "the banner goes without a reload")

	srv.walkFinished("alpha", small) // nothing to clear is fine, and silent
	require.Empty(t, degradedList(t, srv.Handler()))
	require.Empty(t, pushes())
}

// A watcher that cannot start at all leaves its project with no live reload.
// Serving a directory of clones takes one inotify instance per clone, and the
// kernel's default of 128 per user is shared with everything else the user
// runs, so a big ~/code can run out: that is a degradation like any other,
// reported where the reader is, not only logged. The failure is injected; no
// test exhausts a real limit.
func TestAWatcherThatCannotStartIsReported(t *testing.T) {
	srv, _ := daemonServer(t)
	srv.goos = "linux" // the wording checked below
	srv.watcherStart = func(w *live.Watcher, _ context.Context) error {
		if w.RepoName() == "beta" {
			return fmt.Errorf("couldn't initialize inotify: %w", syscall.EMFILE)
		}
		return nil
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- srv.Run(ctx) }()
	defer func() {
		cancel()
		<-done
		require.NoError(t, srv.Shutdown(context.Background()))
	}()

	waitFor(t, "the failure to be reported", func() bool { return len(degradedList(t, srv.Handler())) == 1 })
	got := degradedList(t, srv.Handler())[0]
	require.Equal(t, "beta", got.Repo)
	require.Equal(t, model.DegradationWatcherFailed, got.Kind)
	require.Equal(t, "Live reload is off for this whole project: its file watcher could not start, because the system's "+
		"limit on file watchers was reached. Raise it (on Linux, fs.inotify.max_user_instances), then restart Vantage.", got.Message)
}

// A watcher that cannot start for want of files names the platform's limit: on
// Linux the count of inotify instances, on macOS the open-file limit, which the
// watcher's kqueue and every file it watches count against. The Linux advice
// used to be given on both.
func TestAWatcherThatCannotStartNamesThePlatformsLimit(t *testing.T) {
	for goos, want := range map[string]string{
		"linux": "Live reload is off for this whole project: its file watcher could not start, because the system's " +
			"limit on file watchers was reached. Raise it (on Linux, fs.inotify.max_user_instances), then restart Vantage.",
		"darwin": "Live reload is off for this whole project: its file watcher could not start, because the system's " +
			"limit on open files was reached, and every watched file takes one. Raise it (on macOS, sysctl kern.maxfilesperproc), " +
			"or list the biggest folders in .vantageignore, then restart Vantage.",
	} {
		t.Run(goos, func(t *testing.T) {
			srv, _ := daemonServer(t)
			srv.goos = goos
			srv.watcherFailed("beta", fmt.Errorf("kqueue: %w", syscall.EMFILE))
			got := degradedList(t, srv.Handler())
			require.Len(t, got, 1)
			require.Equal(t, want, got[0].Message)
		})
	}
	srv, _ := daemonServer(t)
	srv.goos = "darwin"
	srv.watcherFailed("beta", fmt.Errorf("permission denied"))
	require.Equal(t, "Live reload is off for this whole project: its file watcher could not start (permission denied). "+
		"Restart Vantage once that is fixed.", degradedList(t, srv.Handler())[0].Message)
}

// The server's own last-activity warm walks with gitignored files included,
// and nobody reads its result as a list, so its timeouts are no reader's; a
// reader's own walk is what reports.
func TestTheActivityWarmReportsNoWalkTimeout(t *testing.T) {
	isolateUserDirs(t)
	root := initRepo(t, map[string]string{"a.md": "# A\n"})
	require.NoError(t, os.WriteFile(filepath.Join(root, "untracked.md"), []byte("# U\n"), 0o644))
	cfg := config.Defaults()
	cfg.MultiRepo = true
	cfg.Repos = []config.RepoConfig{{Name: "alpha", Path: root}}
	cfg.WalkTimeout = time.Nanosecond
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)
	git.ClearRecentFilesCache()
	t.Cleanup(git.ClearRecentFilesCache)

	srv.warmActivity(context.Background())
	require.Empty(t, degradedList(t, srv.Handler()))
	require.Equal(t, http.StatusOK, doGET(t, srv.Handler(), "/api/r/alpha/git/recent?limit=5").Code)
	require.Len(t, degradedList(t, srv.Handler()), 1)
}

// A refused watch the kernel names no folder for has no folder to count
// beyond: two of them are not "part of this project and 1 more folder".
func TestAWatchLimitWithNoFolderCountsNone(t *testing.T) {
	msg := degradationMessageFor("linux", model.Degradation{Kind: model.DegradationWatchLimit, Count: 2}, config.Defaults())
	require.Equal(t, "Live reload is off for part of this project: the system's limit on watched folders was reached. "+
		"Raise it (on Linux, fs.inotify.max_user_watches), or list the biggest folders in .vantageignore.", msg)
}

// The setting to raise is the platform's: inotify's watch count on Linux, the
// open-file limit on macOS, where every watched file takes a descriptor.
func TestTheWatchLimitNamesThePlatformsSetting(t *testing.T) {
	d := model.Degradation{Kind: model.DegradationWatchLimit, Path: "docs", Count: 1}
	require.Equal(t, "Live reload is off below docs: the system's limit on watched folders was reached. "+
		"Raise it (on Linux, fs.inotify.max_user_watches), or list the biggest folders in .vantageignore.",
		degradationMessageFor("linux", d, config.Defaults()))
	require.Equal(t, "Live reload is off below docs: watching more would use up the files Vantage may keep open, and every watched file takes one. "+
		"Raise the open-file limit (on macOS, sysctl kern.maxfilesperproc), or list the biggest folders in .vantageignore.",
		degradationMessageFor("darwin", d, config.Defaults()))
}

func TestUnregisterForgetsARepositorysDegradations(t *testing.T) {
	srv, _ := daemonServer(t)
	srv.goos = "linux" // the wording checked below
	srv.reportDegraded(model.Degradation{Repo: "alpha", Kind: model.DegradationWatchLimit, Path: "docs/big", Count: 3})
	srv.reportDegraded(model.Degradation{Repo: "beta", Kind: model.DegradationWalkTimeout})
	got := degradedList(t, srv.Handler())
	require.Len(t, got, 2)
	require.Equal(t, "Live reload is off below docs/big and 2 more folders: the system's limit on watched folders was reached. "+
		"Raise it (on Linux, fs.inotify.max_user_watches), or list the biggest folders in .vantageignore.", got[0].Message)

	srv.unregister("alpha")
	got = degradedList(t, srv.Handler())
	require.Len(t, got, 1)
	require.Equal(t, "beta", got[0].Repo)
}

func TestRetiredRepoCannotBeReinsertedIntoDegraded(t *testing.T) {
	srv, _ := daemonServer(t)
	srv.unregister("alpha")

	srv.reportDegraded(model.Degradation{Repo: "alpha", Kind: model.DegradationWatchLimit, Path: "docs", Count: 1})
	srv.walkFinished("alpha", git.WalkReport{Dir: "docs", Gitignored: true, TimedOut: true})
	srv.watcherFailed("alpha", fmt.Errorf("boom"))

	require.Empty(t, degradedList(t, srv.Handler()))
}

func TestShouldProbeActivity(t *testing.T) {
	cases := []struct {
		name                          string
		cached, hasWatcher, reconcile bool
		seen, current                 uint64
		want                          bool
	}{
		{name: "no cached entry", cached: false, hasWatcher: true, want: true},
		{name: "no watcher", cached: true, hasWatcher: false, want: true},
		{name: "reconcile pass", cached: true, hasWatcher: true, reconcile: true, seen: 5, current: 5, want: true},
		{name: "watcher unchanged", cached: true, hasWatcher: true, seen: 5, current: 5, want: false},
		{name: "watcher changed", cached: true, hasWatcher: true, seen: 5, current: 6, want: true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			require.Equal(t, tc.want,
				shouldProbeActivity(tc.cached, tc.seen, tc.current, tc.hasWatcher, tc.reconcile))
		})
	}
}

// The activity warm excludes gitignored documents. An ignored .md is one no
// reader can be shown, so it must not make a repository look active — and the
// walk that found it was the one reading node_modules.
func TestActivityWarmIgnoresGitignoredDocuments(t *testing.T) {
	isolateUserDirs(t)
	root := initRepo(t, map[string]string{"tracked.md": "# T\n"})
	require.NoError(t, os.WriteFile(filepath.Join(root, ".gitignore"), []byte("ignored.md\n"), 0o644))

	old := time.Now().Add(-2 * time.Hour)
	require.NoError(t, os.Chtimes(filepath.Join(root, "tracked.md"), old, old))
	now := time.Now()
	require.NoError(t, os.WriteFile(filepath.Join(root, "ignored.md"), []byte("# I\n"), 0o644))
	require.NoError(t, os.Chtimes(filepath.Join(root, "ignored.md"), now, now))

	cfg := config.Defaults()
	cfg.MultiRepo = true
	cfg.Repos = []config.RepoConfig{{Name: "alpha", Path: root}}
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)
	git.ClearRecentFilesCache()
	t.Cleanup(git.ClearRecentFilesCache)

	srv.warmActivity(context.Background())

	rec := doGET(t, srv.Handler(), "/api/repos")
	require.Equal(t, http.StatusOK, rec.Code)
	var repos []model.RepoInfo
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &repos))
	require.Len(t, repos, 1)
	require.NotNil(t, repos[0].LastActivity)
	require.WithinDuration(t, old, *repos[0].LastActivity, 2*time.Second,
		"a gitignored document must not make the repository look active")
}

// A Markdown save or git commit updates GET /api/repos's last_activity via the
// watcher without waiting for a refreshLoop tick.
func TestWatcherUpdatesLastActivityWithoutRefreshTick(t *testing.T) {
	isolateUserDirs(t)
	root := initRepo(t, map[string]string{"tracked.md": "# T\n"})
	old := time.Now().Add(-2 * time.Hour)
	require.NoError(t, os.Chtimes(filepath.Join(root, "tracked.md"), old, old))
	// Backdate the initial commit so its commit time is also old.
	gitCommitAllAt := func(dir string, when time.Time, msg string) {
		t.Helper()
		ts := when.UTC().Format(time.RFC3339)
		cmd := exec.Command("git", "commit", "--amend", "--no-edit", "--date="+ts)
		cmd.Dir = dir
		cmd.Env = append(gitenv.Scrubbed(),
			"GIT_AUTHOR_NAME=Test", "GIT_AUTHOR_EMAIL=test@example.com",
			"GIT_COMMITTER_NAME=Test", "GIT_COMMITTER_EMAIL=test@example.com",
			"GIT_CONFIG_NOSYSTEM=1",
			"GIT_COMMITTER_DATE="+ts, "GIT_AUTHOR_DATE="+ts)
		out, err := cmd.CombinedOutput()
		require.NoError(t, err, "git commit --amend: %s", out)
	}
	gitCommitAllAt(root, old, "old commit")

	cfg := config.Defaults()
	cfg.MultiRepo = true
	cfg.Repos = []config.RepoConfig{{Name: "alpha", Path: root}}
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)
	srv.refreshInterval = time.Hour // refreshLoop must not tick during this test
	git.ClearRecentFilesCache()
	t.Cleanup(git.ClearRecentFilesCache)

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()
	runCtx, stop := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- srv.Run(runCtx) }()
	defer func() {
		stop()
		<-done
		require.NoError(t, srv.Shutdown(context.Background()))
	}()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	ws, _, err := websocket.Dial(ctx, "ws"+ts.URL[len("http"):]+"/api/ws", nil)
	require.NoError(t, err)
	defer ws.Close(websocket.StatusNormalClosure, "")
	_, _, err = ws.Read(ctx) // hello
	require.NoError(t, err)
	repoInfo := func() model.RepoInfo {
		rec := doGET(t, srv.Handler(), "/api/repos")
		require.Equal(t, http.StatusOK, rec.Code)
		var infos []model.RepoInfo
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &infos))
		require.Len(t, infos, 1)
		return infos[0]
	}

	awaitWatching(ctx, t, ws, map[string]string{"alpha": root}, nil)
	require.NoError(t, os.Remove(filepath.Join(root, "probe.md")))
	waitFor(t, "last_activity returns to old after probe.md removed", func() bool {
		info := repoInfo()
		return info.LastActivity != nil && info.LastActivity.Before(old.Add(time.Minute))
	})
	initial := repoInfo()
	require.NotNil(t, initial.LastActivity)
	require.WithinDuration(t, old, *initial.LastActivity, 2*time.Second)

	// 1) A Markdown save advances last_activity via the watcher.
	saveTime := time.Now()
	require.NoError(t, os.WriteFile(filepath.Join(root, "new.md"), []byte("# New\n"), 0o644))
	waitFor(t, "last_activity updated on markdown save", func() bool {
		info := repoInfo()
		return info.LastActivity != nil && info.LastActivity.After(old.Add(time.Minute))
	})
	require.WithinDuration(t, saveTime, *repoInfo().LastActivity, 5*time.Second)

	// 2) A git commit also advances last_activity via the watcher. Update
	// new.md's mtime (an attributes-only change the watcher ignores) and then
	// commit it so the .git state change is what triggers the probe.
	futureCommit := time.Now().Add(10 * time.Minute).Truncate(time.Second)
	require.NoError(t, os.Chtimes(filepath.Join(root, "new.md"), futureCommit, futureCommit))
	addCmd := exec.Command("git", "add", "new.md")
	addCmd.Dir = root
	addCmd.Env = gitenv.Scrubbed()
	require.NoError(t, addCmd.Run())
	commitTS := futureCommit.UTC().Format(time.RFC3339)
	commitCmd := exec.Command("git", "commit", "-m", "add new.md")
	commitCmd.Dir = root
	commitCmd.Env = append(gitenv.Scrubbed(),
		"GIT_AUTHOR_NAME=Test", "GIT_AUTHOR_EMAIL=test@example.com",
		"GIT_COMMITTER_NAME=Test", "GIT_COMMITTER_EMAIL=test@example.com",
		"GIT_CONFIG_NOSYSTEM=1",
		"GIT_COMMITTER_DATE="+commitTS, "GIT_AUTHOR_DATE="+commitTS)
	out, err := commitCmd.CombinedOutput()
	require.NoError(t, err, "git commit: %s", out)

	waitFor(t, "last_activity updated on git commit", func() bool {
		info := repoInfo()
		return info.LastActivity != nil && info.LastActivity.After(saveTime.Add(time.Minute))
	})
	require.WithinDuration(t, futureCommit, *repoInfo().LastActivity, 5*time.Second)
}

// Gitignored .md writes trigger a watcher flush, but the resulting probe still
// excludes gitignored files so last_activity does not advance.
func TestWatcherGitignoredMarkdownDoesNotAdvanceLastActivity(t *testing.T) {
	isolateUserDirs(t)
	root := initRepo(t, map[string]string{
		"tracked.md": "# T\n",
		".gitignore": "ignored.md\n",
	})
	old := time.Now().Add(-2 * time.Hour)
	require.NoError(t, os.Chtimes(filepath.Join(root, "tracked.md"), old, old))
	tsOld := old.UTC().Format(time.RFC3339)
	amend := exec.Command("git", "commit", "--amend", "--no-edit", "--date="+tsOld)
	amend.Dir = root
	amend.Env = append(gitenv.Scrubbed(),
		"GIT_AUTHOR_NAME=Test", "GIT_AUTHOR_EMAIL=test@example.com",
		"GIT_COMMITTER_NAME=Test", "GIT_COMMITTER_EMAIL=test@example.com",
		"GIT_CONFIG_NOSYSTEM=1",
		"GIT_COMMITTER_DATE="+tsOld, "GIT_AUTHOR_DATE="+tsOld)
	out, err := amend.CombinedOutput()
	require.NoError(t, err, "git commit --amend: %s", out)

	cfg := config.Defaults()
	cfg.MultiRepo = true
	cfg.Repos = []config.RepoConfig{{Name: "alpha", Path: root}}
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)
	srv.refreshInterval = time.Hour
	git.ClearRecentFilesCache()
	t.Cleanup(git.ClearRecentFilesCache)

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()
	runCtx, stop := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- srv.Run(runCtx) }()
	defer func() {
		stop()
		<-done
		require.NoError(t, srv.Shutdown(context.Background()))
	}()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	ws, _, err := websocket.Dial(ctx, "ws"+ts.URL[len("http"):]+"/api/ws", nil)
	require.NoError(t, err)
	defer ws.Close(websocket.StatusNormalClosure, "")
	_, _, err = ws.Read(ctx) // hello
	require.NoError(t, err)
	awaitWatching(ctx, t, ws, map[string]string{"alpha": root}, nil)
	require.NoError(t, os.Remove(filepath.Join(root, "probe.md")))
	waitFor(t, "last_activity returns to old after probe.md removed", func() bool {
		rec := doGET(t, srv.Handler(), "/api/repos")
		if rec.Code != http.StatusOK {
			return false
		}
		var infos []model.RepoInfo
		if err := json.Unmarshal(rec.Body.Bytes(), &infos); err != nil || len(infos) != 1 || infos[0].LastActivity == nil {
			return false
		}
		return infos[0].LastActivity.Before(old.Add(time.Minute))
	})

	beforeChanges, ok := srv.watcherChanges("alpha")
	require.True(t, ok)

	require.NoError(t, os.WriteFile(filepath.Join(root, "ignored.md"), []byte("# Ignored\n"), 0o644))
	waitFor(t, "watcher-driven probe completes after ignored write", func() bool {
		cur, has := srv.watcherChanges("alpha")
		return has && cur > beforeChanges && srv.seenActivityChanges("alpha") == cur
	})

	rec := doGET(t, srv.Handler(), "/api/repos")
	require.Equal(t, http.StatusOK, rec.Code)
	var infos []model.RepoInfo
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &infos))
	require.Len(t, infos, 1)
	require.NotNil(t, infos[0].LastActivity)
	require.WithinDuration(t, old, *infos[0].LastActivity, 2*time.Second)
}

// Rapid saves coalesce per repository (at most one in-flight probe per repo
// plus one follow-up re-probe) and concurrent probes stay within
// activityWarmConcurrency.
func TestWatcherActivityProbesCoalesceAndRespectConcurrency(t *testing.T) {
	isolateUserDirs(t)
	cfg := config.Defaults()
	cfg.MultiRepo = true
	repoNamesList := []string{"r1", "r2", "r3", "r4", "r5", "r6"}
	for _, name := range repoNamesList {
		cfg.Repos = append(cfg.Repos, config.RepoConfig{
			Name: name,
			Path: initRepo(t, map[string]string{"a.md": "# A\n"}),
		})
	}
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)

	var active atomic.Int32
	var maxActive atomic.Int32
	var r1Count atomic.Int32
	var mu sync.Mutex
	inFlightByRepo := map[string]int{}
	var duplicatePerRepo atomic.Bool

	r1Started := make(chan struct{})
	r1Release := make(chan struct{})
	allRelease := make(chan struct{})

	srv.probeActivity = func(rs *repoServices, repos []*repoServices) model.RepoInfo {
		cur := active.Add(1)
		for {
			prev := maxActive.Load()
			if cur <= prev || maxActive.CompareAndSwap(prev, cur) {
				break
			}
		}
		mu.Lock()
		inFlightByRepo[rs.name]++
		if inFlightByRepo[rs.name] > 1 {
			duplicatePerRepo.Store(true)
		}
		mu.Unlock()

		if rs.name == "r1" {
			if r1Count.Add(1) == 1 {
				close(r1Started)
				<-r1Release
			}
		} else {
			<-allRelease
		}

		mu.Lock()
		inFlightByRepo[rs.name]--
		mu.Unlock()
		active.Add(-1)
		return model.RepoInfo{Name: rs.name}
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// Start r1 first and wait until its probe is in flight.
	srv.scheduleActivityProbe(ctx, "r1")
	<-r1Started

	// Fire 10 rapid saves for r1 while its probe is in flight; they must
	// coalesce into a single follow-up probe.
	for range 10 {
		srv.scheduleActivityProbe(ctx, "r1")
	}
	// Also schedule all other repos concurrently to exercise the 4-way cap.
	for _, name := range repoNamesList[1:] {
		srv.scheduleActivityProbe(ctx, name)
	}

	// Give goroutines a moment to contend on the semaphore, then release them.
	time.Sleep(30 * time.Millisecond)
	close(r1Release)
	close(allRelease)
	srv.wg.Wait()

	require.False(t, duplicatePerRepo.Load(), "never run two concurrent probes for the same repo")
	require.LessOrEqual(t, int(maxActive.Load()), activityWarmConcurrency,
		"concurrent watcher probes must stay within activityWarmConcurrency")
	require.Equal(t, int32(2), r1Count.Load(),
		"rapid saves while a probe is in flight must coalesce into one follow-up probe")
}

// An in-flight probe must not resurrect a repository that was retired while
// the probe was running.
func TestInFlightActivityProbeDoesNotResurrectRetiredRepo(t *testing.T) {
	srv, _ := daemonServer(t)

	probeStarted := make(chan struct{})
	probeRelease := make(chan struct{})
	srv.probeActivity = func(rs *repoServices, repos []*repoServices) model.RepoInfo {
		if rs.name == "alpha" {
			close(probeStarted)
			<-probeRelease
		}
		now := time.Now().UTC()
		return model.RepoInfo{Name: rs.name, LastActivity: &now}
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	srv.scheduleActivityProbe(ctx, "alpha")
	<-probeStarted

	srv.unregister("alpha")
	close(probeRelease)
	srv.wg.Wait()

	_, cached := srv.cachedActivity("alpha")
	require.False(t, cached, "retired repo must not be resurrected in s.activity")
	require.Equal(t, []string{"beta"}, repoNames(t, srv.Handler()))
}

// A concurrent warmActivity pass that skips a repository must not overwrite a
// fresher watcher-driven update that landed while warmActivity was probing
// other repositories.
func TestWarmActivitySkippedRepoDoesNotClobberWatcherUpdate(t *testing.T) {
	srv, _ := daemonServer(t)

	oldTime := time.Now().Add(-3 * time.Hour).UTC().Truncate(time.Second)
	newTime := time.Now().UTC().Truncate(time.Second)

	// Seed alpha with oldTime and attach a mock-like watcher state by seeding
	// s.activity and s.watchers? Instead, give alpha a real watcher so
	// shouldProbeActivity returns false for alpha (cached, hasWatcher, seen==0),
	// while beta is uncached so warmActivity probes beta.
	alphaRS := srv.repoByName("alpha")
	w, err := live.NewWatcher(alphaRS.root, "alpha", srv.manager, srv.reviews, false, srv.logger, nil)
	require.NoError(t, err)
	defer w.Close()
	srv.watchersMu.Lock()
	srv.watchers["alpha"] = w
	srv.watchersMu.Unlock()

	srv.mergeActivity(activityProbeResult{
		name:       "alpha",
		info:       model.RepoInfo{Name: "alpha", LastActivity: &oldTime},
		changes:    0,
		hasWatcher: true,
	})

	betaStarted := make(chan struct{})
	betaRelease := make(chan struct{})
	srv.probeActivity = func(rs *repoServices, repos []*repoServices) model.RepoInfo {
		if rs.name == "beta" {
			close(betaStarted)
			<-betaRelease
		}
		return model.RepoInfo{Name: rs.name, LastActivity: &newTime}
	}

	warmDone := make(chan struct{})
	go func() {
		defer close(warmDone)
		srv.warmActivity(context.Background())
	}()

	<-betaStarted
	// Watcher-driven update lands for alpha while warmActivity is mid-pass.
	srv.mergeActivity(activityProbeResult{
		name:       "alpha",
		info:       model.RepoInfo{Name: "alpha", LastActivity: &newTime},
		changes:    1,
		hasWatcher: true,
	})
	close(betaRelease)
	<-warmDone

	got, ok := srv.cachedActivity("alpha")
	require.True(t, ok)
	require.NotNil(t, got.LastActivity)
	require.Equal(t, newTime, *got.LastActivity,
		"warmActivity skipping alpha must not clobber the newer watcher-driven update")
}

// The reconciliation backstop refreshes a repository with no watcher on every
// pass and refreshes a repository with missed watcher events every
// activityReconcileEvery passes.
func TestReconcileBackstopRefreshesWatcherlessAndMissedRepos(t *testing.T) {
	isolateUserDirs(t)
	alphaRoot := initRepo(t, map[string]string{"a.md": "# A\n"})
	betaRoot := initRepo(t, map[string]string{"b.md": "# B\n"})
	old := time.Now().Add(-2 * time.Hour).UTC().Truncate(time.Second)
	require.NoError(t, os.Chtimes(filepath.Join(alphaRoot, "a.md"), old, old))
	require.NoError(t, os.Chtimes(filepath.Join(betaRoot, "b.md"), old, old))

	cfg := config.Defaults()
	cfg.MultiRepo = true
	cfg.Repos = []config.RepoConfig{
		{Name: "alpha", Path: alphaRoot},
		{Name: "beta", Path: betaRoot},
	}
	require.NoError(t, cfg.Resolve())
	srv, err := NewServer(cfg)
	require.NoError(t, err)
	git.ClearRecentFilesCache()
	t.Cleanup(git.ClearRecentFilesCache)

	// Give alpha a watcher (not started, so its Changes() stays 0 to simulate
	// missed events); leave beta watcherless.
	w, err := live.NewWatcher(alphaRoot, "alpha", srv.manager, srv.reviews, false, srv.logger, nil)
	require.NoError(t, err)
	defer w.Close()
	srv.watchersMu.Lock()
	srv.watchers["alpha"] = w
	srv.watchersMu.Unlock()

	// Pass 1: warms both.
	srv.warmActivity(context.Background())

	// Update both files on disk without advancing alpha's watcher.
	now := time.Now().UTC().Truncate(time.Second)
	require.NoError(t, os.WriteFile(filepath.Join(alphaRoot, "a.md"), []byte("# A2\n"), 0o644))
	require.NoError(t, os.Chtimes(filepath.Join(alphaRoot, "a.md"), now, now))
	require.NoError(t, os.WriteFile(filepath.Join(betaRoot, "b.md"), []byte("# B2\n"), 0o644))
	require.NoError(t, os.Chtimes(filepath.Join(betaRoot, "b.md"), now, now))
	git.ClearRecentFilesCache()

	// Pass 2: watcherless beta refreshes immediately; alpha (missed event) waits
	// for the reconcile pass.
	srv.warmActivity(context.Background())
	betaInfo, ok := srv.cachedActivity("beta")
	require.True(t, ok)
	require.NotNil(t, betaInfo.LastActivity)
	require.WithinDuration(t, now, *betaInfo.LastActivity, 2*time.Second)

	alphaInfo, ok := srv.cachedActivity("alpha")
	require.True(t, ok)
	require.NotNil(t, alphaInfo.LastActivity)
	require.WithinDuration(t, old, *alphaInfo.LastActivity, 2*time.Second)

	// Advance through the remaining passes up to activityReconcileEvery.
	for pass := 3; pass <= activityReconcileEvery; pass++ {
		srv.warmActivity(context.Background())
	}
	alphaInfo, ok = srv.cachedActivity("alpha")
	require.True(t, ok)
	require.NotNil(t, alphaInfo.LastActivity)
	require.WithinDuration(t, now, *alphaInfo.LastActivity, 2*time.Second)
}

// Adding or removing a clone refreshes the loose project's clones map before
// repos_changed is broadcast, even when the loose project's own watcher has
// not reported a change.
func TestLooseProjectClonesRefreshedBeforeReposChanged(t *testing.T) {
	isolateUserDirs(t)
	code := linkedTempDir(t)
	initRepoAt(t, filepath.Join(code, "alpha"), map[string]string{"a.md": "# A\n"})
	require.NoError(t, os.WriteFile(filepath.Join(code, "notes.md"), []byte("# notes\n"), 0o644))

	cfg := config.Defaults()
	cfg.TargetRepo = code
	cfg.MultiRepo = true
	cfg.SourceDirs = []string{code}
	cfg.Repos = []config.RepoConfig{{Name: "code", Path: code, Loose: true}}
	require.NoError(t, cfg.Resolve())
	cfg.DiscoverReposFromSourceDirs()

	srv, err := NewServer(cfg)
	require.NoError(t, err)
	srv.refreshInterval = 25 * time.Millisecond
	slowWatcherStarts(srv)

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()
	runCtx, stop := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- srv.Run(runCtx) }()
	defer func() {
		stop()
		<-done
		require.NoError(t, srv.Shutdown(context.Background()))
	}()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	ws, _, err := websocket.Dial(ctx, "ws"+ts.URL[len("http"):]+"/api/ws", nil)
	require.NoError(t, err)
	defer ws.Close(websocket.StatusNormalClosure, "")
	_, _, err = ws.Read(ctx) // hello
	require.NoError(t, err)

	readReposChanged := func() reposChangedMessage {
		for {
			_, raw, err := ws.Read(ctx)
			require.NoError(t, err)
			var probe struct {
				Type string `json:"type"`
			}
			require.NoError(t, json.Unmarshal(raw, &probe))
			if probe.Type == "repos_changed" {
				var msg reposChangedMessage
				require.NoError(t, json.Unmarshal(raw, &msg))
				return msg
			}
		}
	}
	looseClones := func() map[string]string {
		rec := doGET(t, srv.Handler(), "/api/repos")
		require.Equal(t, http.StatusOK, rec.Code)
		var infos []model.RepoInfo
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &infos))
		require.Equal(t, "code", infos[0].Name)
		return infos[0].Clones
	}

	require.Equal(t, map[string]string{"alpha": "alpha"}, looseClones())

	// Add beta while code's watcher is quiet: repos_changed must find code's
	// clones map already updated.
	betaPath := initRepoAt(t, filepath.Join(code, "beta"), map[string]string{"b.md": "# B\n"})
	msg := readReposChanged()
	require.Equal(t, []string{"beta"}, msg.Added)
	require.Equal(t, map[string]string{"alpha": "alpha", "beta": "beta"}, looseClones())

	// Remove beta: repos_changed must find beta dropped from code's clones map.
	require.NoError(t, os.RemoveAll(betaPath))
	msg = readReposChanged()
	require.Equal(t, []string{"beta"}, msg.Removed)
	require.Equal(t, map[string]string{"alpha": "alpha"}, looseClones())
}

func TestWarmActivityHonorsCancelledContext(t *testing.T) {
	srv, _ := daemonServer(t)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	srv.warmActivity(ctx)
	_, ok := srv.cachedActivity("alpha")
	require.False(t, ok, "cancelled warmActivity should not populate activity cache")
}

func TestAPIMethodNotAllowedReturns405(t *testing.T) {
	srv, _ := daemonServer(t)

	req := httptest.NewRequest(http.MethodPost, "/api/health", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	require.Equal(t, http.StatusMethodNotAllowed, rec.Code)

	// Even with Accept: text/html, /api/* MethodNotAllowed must return 405, not SPA 200.
	reqHTML := httptest.NewRequest(http.MethodPost, "/api/health", nil)
	reqHTML.Header.Set("Accept", "text/html")
	recHTML := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recHTML, reqHTML)
	require.Equal(t, http.StatusMethodNotAllowed, recHTML.Code)
}

func TestServerShutdownClosesWSConnections(t *testing.T) {
	srv, _ := daemonServer(t)
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	wsURL := "ws" + strings.TrimPrefix(ts.URL, "http") + "/api/ws"
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, wsURL, nil)
	require.NoError(t, err)
	defer func() { _ = conn.CloseNow() }()

	// Drain hello frame.
	_, _, err = conn.Read(ctx)
	require.NoError(t, err)

	require.NoError(t, srv.Shutdown(context.Background()))

	readCtx, readCancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer readCancel()
	_, _, err = conn.Read(readCtx)
	require.Error(t, err, "WS connection should be closed on Server.Shutdown")
}
