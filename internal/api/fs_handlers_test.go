package api

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"github.com/mschulkind-oss/vantage/internal/fs"
	"github.com/mschulkind-oss/vantage/internal/model"
	"github.com/stretchr/testify/require"
)

func TestContentJSONForText(t *testing.T) {
	e := newTestEnv(t, false)
	writeFile(t, e.dir, "a.md", "# hello\n")

	w := e.do(e.h.Content, http.MethodGet, "/content?path=a.md", "", true)
	require.Equal(t, http.StatusOK, w.Code)
	require.Equal(t, "application/json", w.Header().Get("Content-Type"))
	var c model.FileContent
	decode(t, w, &c)
	require.Equal(t, "a.md", c.Path)
	require.Equal(t, "utf-8", c.Encoding)
	require.Equal(t, "# hello\n", c.Content)
}

func TestContentRawImageByExtension(t *testing.T) {
	e := newTestEnv(t, false)
	// A real PNG header byte sequence; content is arbitrary for the test.
	pngBytes := "\x89PNG\r\n\x1a\nFAKEPNGDATA"
	writeFile(t, e.dir, "img.png", pngBytes)

	w := e.do(e.h.Content, http.MethodGet, "/content?path=img.png", "", true)
	require.Equal(t, http.StatusOK, w.Code)
	require.Equal(t, "image/png", w.Header().Get("Content-Type"))
	// Raw bytes returned verbatim, NOT wrapped in JSON.
	require.Equal(t, pngBytes, w.Body.String())
}

func TestContentImageExtensionCaseInsensitive(t *testing.T) {
	e := newTestEnv(t, false)
	writeFile(t, e.dir, "PIC.JPG", "jpegbytes")

	w := e.do(e.h.Content, http.MethodGet, "/content?path=PIC.JPG", "", true)
	require.Equal(t, http.StatusOK, w.Code)
	require.Equal(t, "image/jpeg", w.Header().Get("Content-Type"))
	require.Equal(t, "jpegbytes", w.Body.String())
}

func TestContentMissingPath400Detail(t *testing.T) {
	e := newTestEnv(t, false)
	w := e.do(e.h.Content, http.MethodGet, "/content", "", true)
	require.Equal(t, http.StatusBadRequest, w.Code)
	var env map[string]string
	decode(t, w, &env)
	require.Contains(t, env, "detail")
}

func TestContentBadPath400Detail(t *testing.T) {
	e := newTestEnv(t, false)
	// Traversal ⇒ fs validation error ⇒ 400 {"detail":…}.
	w := e.do(e.h.Content, http.MethodGet, "/content?path=../escape.md", "", true)
	require.Equal(t, http.StatusBadRequest, w.Code)
	var env map[string]string
	decode(t, w, &env)
	require.Contains(t, env, "detail")
	require.NotContains(t, env, "error")
}

func TestContentImageBadPath400Detail(t *testing.T) {
	e := newTestEnv(t, false)
	// Image-extension traversal must also be rejected with a detail 400.
	w := e.do(e.h.Content, http.MethodGet, "/content?path=../secret.png", "", true)
	require.Equal(t, http.StatusBadRequest, w.Code)
	var env map[string]string
	decode(t, w, &env)
	require.Contains(t, env, "detail")
}

func TestContentImageDotGitRejected(t *testing.T) {
	e := newTestEnv(t, false)
	w := e.do(e.h.Content, http.MethodGet, "/content?path=.git/logo.png", "", true)
	require.Equal(t, http.StatusBadRequest, w.Code)
	var env map[string]string
	decode(t, w, &env)
	require.Contains(t, env, "detail")
}

func TestContentVantageDirRejected(t *testing.T) {
	e := newTestEnv(t, false)
	writeFile(t, e.dir, ".vantage/inbox/x.jsonl", `{"secret":"payload"}`)
	writeFile(t, e.dir, ".vantage/pic.png", "\x89PNGdata")

	// .vantage is hidden from the tree and from search, so serving it by direct
	// path made a "hidden" directory fetchable — and openable as a document to
	// annotate — by anyone who typed the URL. Both branches of /content, the
	// JSON one and the raw-image one, must refuse it; the image branch has its
	// own validator that previously only knew about .git.
	for _, path := range []string{".vantage/inbox/x.jsonl", ".vantage/pic.png", ".vantage"} {
		w := e.do(e.h.Content, http.MethodGet, "/content?path="+path, "", true)
		require.Equal(t, http.StatusBadRequest, w.Code, "path %s", path)
		var env map[string]string
		decode(t, w, &env)
		require.Contains(t, env, "detail")
	}
}

func TestContentImageMissingFile404(t *testing.T) {
	e := newTestEnv(t, false)
	// Valid path, no such file: 404 with {"error":…}.
	w := e.do(e.h.Content, http.MethodGet, "/content?path=missing.png", "", true)
	require.Equal(t, http.StatusNotFound, w.Code)
	var env map[string]string
	decode(t, w, &env)
	require.Contains(t, env, "error")
}

// The loose project beside a directory of clones refuses every path inside a
// repository the way it refuses a missing file (docs/reference/serve-clones-directory.md
// §4.1), and the image branch answers with raw bytes, so it has to refuse too:
// it used to serve a clone's pictures, and a linked worktree's, which no
// project serves at all.
func TestContentImageStopsAtRepositories(t *testing.T) {
	e := newTestEnv(t, false)
	writeFile(t, e.dir, "pic.png", "loose")
	writeFile(t, e.dir, "alpha/.git/HEAD", "ref: refs/heads/main\n")
	writeFile(t, e.dir, "alpha/pic.png", "in the clone")
	writeFile(t, e.dir, "wt/.git", "gitdir: /elsewhere/.git/worktrees/wt\n")
	writeFile(t, e.dir, "wt/docs/pic.png", "in the worktree")
	e.fs = fs.New(fs.Config{RootPath: e.dir, StopAtRepos: true})

	w := e.do(e.h.Content, http.MethodGet, "/content?path=pic.png", "", true)
	require.Equal(t, http.StatusOK, w.Code)
	require.Equal(t, "loose", w.Body.String())
	for _, path := range []string{"alpha/pic.png", "wt/docs/pic.png"} {
		w := e.do(e.h.Content, http.MethodGet, "/content?path="+path, "", true)
		require.Equal(t, http.StatusNotFound, w.Code, path)
		require.NotContains(t, w.Body.String(), "in the", path)
	}
}

func TestTreeListsEntries(t *testing.T) {
	e := newTestEnv(t, false)
	writeFile(t, e.dir, "a.md", "# a\n")
	writeFile(t, e.dir, "sub/b.md", "# b\n")

	w := e.do(e.h.Tree, http.MethodGet, "/tree?path=.", "", true)
	require.Equal(t, http.StatusOK, w.Code)
	var nodes []model.FileNode
	decode(t, w, &nodes)

	names := map[string]bool{}
	for _, n := range nodes {
		names[n.Name] = true
	}
	require.True(t, names["a.md"])
	require.True(t, names["sub"])
}

func TestTreeDefaultPathIsDot(t *testing.T) {
	e := newTestEnv(t, false)
	writeFile(t, e.dir, "a.md", "# a\n")

	// No path param ⇒ defaults to ".".
	w := e.do(e.h.Tree, http.MethodGet, "/tree", "", true)
	require.Equal(t, http.StatusOK, w.Code)
	var nodes []model.FileNode
	decode(t, w, &nodes)
	require.NotEmpty(t, nodes)
}

func TestTreeBadPath400Detail(t *testing.T) {
	e := newTestEnv(t, false)
	w := e.do(e.h.Tree, http.MethodGet, "/tree?path=/etc", "", true)
	require.Equal(t, http.StatusBadRequest, w.Code)
	var env map[string]string
	decode(t, w, &env)
	require.Contains(t, env, "detail")
	require.NotContains(t, env, "error")
}

func TestFilesAllSingleRepoSentinel(t *testing.T) {
	e := newTestEnv(t, false)
	writeFile(t, e.dir, "a.md", "# a\n")
	writeFile(t, e.dir, "sub/b.md", "# b\n")

	w := e.do(e.h.FilesAll, http.MethodGet, "/files/all", "", true)
	require.Equal(t, http.StatusOK, w.Code)
	var files []model.RepoFile
	decode(t, w, &files)
	require.NotEmpty(t, files)
	for _, f := range files {
		require.Equal(t, "", f.Repo) // single-repo ⇒ empty repo name
		require.NotEmpty(t, f.Path)
	}
}

func TestFilesAllEmptyWhenNoServices(t *testing.T) {
	e := newTestEnv(t, false)
	// No RepoServices in context (daemon mode without server override) ⇒ [].
	w := e.do(e.h.FilesAll, http.MethodGet, "/files/all", "", false)
	require.Equal(t, http.StatusOK, w.Code)
	require.JSONEq(t, `[]`, w.Body.String())
}

func TestRecentAllTagsRepo(t *testing.T) {
	e := newTestEnv(t, true)
	writeFile(t, e.dir, "a.md", "# a\n")
	commitAll(t, e.dir, "add a")

	w := e.do(e.h.RecentAll, http.MethodGet, "/recent/all", "", true)
	require.Equal(t, http.StatusOK, w.Code)
	var items []RecentAllItem
	decode(t, w, &items)
	require.NotEmpty(t, items)
	for _, it := range items {
		require.Equal(t, "", it.Repo)
		require.NotEmpty(t, it.Path)
	}
}

func TestRecentAllItemHasRepoAndFileKeys(t *testing.T) {
	// The flattened element must carry both "repo" and the RecentFile keys.
	item := RecentAllItem{
		Repo:       "myrepo",
		RecentFile: model.RecentFile{Path: "a.md"},
	}
	b, err := json.Marshal(item)
	require.NoError(t, err)
	var m map[string]any
	require.NoError(t, json.Unmarshal(b, &m))
	require.Contains(t, m, "repo")
	require.Contains(t, m, "path")
	require.Contains(t, m, "date")
	require.Equal(t, "myrepo", m["repo"])
}

// outsideCanary builds an out-of-root directory holding a canary file under
// each of the two /content branches' extensions, returning (dir, canary).
func outsideCanary(t *testing.T) (string, string) {
	t.Helper()
	outside := t.TempDir()
	if resolved, err := filepath.EvalSymlinks(outside); err == nil {
		outside = resolved
	}
	const canary = "OUT-OF-ROOT-CANARY"
	require.NoError(t, os.WriteFile(filepath.Join(outside, "secret.md"), []byte(canary+"\n"), 0o600))
	require.NoError(t, os.WriteFile(filepath.Join(outside, "secret.png"), []byte(canary+"\n"), 0o600))
	return outside, canary
}

// The raw-image branch streams bytes verbatim with a 200 and an image content
// type, so an escaping symlink there discloses any readable file regardless of
// type — the JSON branch at least blanks non-UTF-8 content. The mime is chosen
// from the *requested* extension, never the target's, so "logo.png" pointing at
// a private key is served as image/png.
func TestContentImageSymlinkEscapingRootRejected(t *testing.T) {
	e := newTestEnv(t, false)
	outside, canary := outsideCanary(t)
	require.NoError(t, os.Symlink(filepath.Join(outside, "secret.png"), filepath.Join(e.dir, "logo.png")))

	w := e.do(e.h.Content, http.MethodGet, "/content?path=logo.png", "", true)
	require.Equal(t, http.StatusBadRequest, w.Code)
	require.NotContains(t, w.Body.String(), canary)
}

func TestContentJSONSymlinkEscapingRootRejected(t *testing.T) {
	e := newTestEnv(t, false)
	outside, canary := outsideCanary(t)
	require.NoError(t, os.Symlink(filepath.Join(outside, "secret.md"), filepath.Join(e.dir, "link.md")))

	w := e.do(e.h.Content, http.MethodGet, "/content?path=link.md", "", true)
	require.Equal(t, http.StatusBadRequest, w.Code)
	require.NotContains(t, w.Body.String(), canary)
}

// A symlinked directory carries the rest of the path with it, on both branches.
func TestContentSymlinkedDirEscapingRootRejected(t *testing.T) {
	e := newTestEnv(t, false)
	outside, canary := outsideCanary(t)
	require.NoError(t, os.Symlink(outside, filepath.Join(e.dir, "linkdir")))

	for _, path := range []string{"linkdir/secret.md", "linkdir/secret.png"} {
		w := e.do(e.h.Content, http.MethodGet, "/content?path="+path, "", true)
		require.Equal(t, http.StatusBadRequest, w.Code, path)
		require.NotContains(t, w.Body.String(), canary, path)
	}
}

// Listing through an escaping symlinked directory enumerates filenames outside
// the root even when their contents stay unreadable.
func TestTreeSymlinkedDirEscapingRootRejected(t *testing.T) {
	e := newTestEnv(t, false)
	outside, _ := outsideCanary(t)
	require.NoError(t, os.Symlink(outside, filepath.Join(e.dir, "linkdir")))

	w := e.do(e.h.Tree, http.MethodGet, "/tree?path=linkdir", "", true)
	require.Equal(t, http.StatusBadRequest, w.Code)
	require.NotContains(t, w.Body.String(), "secret.md")
}

// A missing file must stay a 404 from the image branch, not become a 400: the
// containment check resolves the nearest existing ancestor precisely so that a
// path that simply is not there keeps its old answer.
func TestContentImageMissingFileStill404(t *testing.T) {
	e := newTestEnv(t, false)
	w := e.do(e.h.Content, http.MethodGet, "/content?path=nope/missing.png", "", true)
	require.Equal(t, http.StatusNotFound, w.Code)
}

func TestServeRawSVGIncludesCSPSandboxHeader(t *testing.T) {
	e := newTestEnv(t, false)
	require.NoError(t, os.WriteFile(filepath.Join(e.dir, "diagram.svg"), []byte(`<svg xmlns="http://www.w3.org/2000/svg"></svg>`), 0o644))

	w := e.do(e.h.Content, http.MethodGet, "/content?path=diagram.svg", "", true)
	require.Equal(t, http.StatusOK, w.Code)
	require.Equal(t, "image/svg+xml", w.Header().Get("Content-Type"))
	require.Equal(t, "sandbox", w.Header().Get("Content-Security-Policy"))
}
