package fs

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/mschulkind-oss/vantage/internal/config"
	"github.com/mschulkind-oss/vantage/internal/git"
	"github.com/mschulkind-oss/vantage/internal/gitenv"
	"github.com/mschulkind-oss/vantage/internal/model"
)

// jsonMarshal marshals v and returns the JSON as a string for substring asserts.
func jsonMarshal(v any) (string, error) {
	b, err := json.Marshal(v)
	return string(b), err
}

// gitEnv is a deterministic environment for git invocations in tests.
func gitEnv() []string {
	return append(gitenv.Scrubbed(),
		"GIT_AUTHOR_NAME=Tester",
		"GIT_AUTHOR_EMAIL=tester@example.com",
		"GIT_COMMITTER_NAME=Tester",
		"GIT_COMMITTER_EMAIL=tester@example.com",
		"GIT_CONFIG_GLOBAL=/dev/null",
		"GIT_CONFIG_SYSTEM=/dev/null",
		"HOME="+os.TempDir(),
	)
}

func runGit(t *testing.T, dir string, args ...string) {
	t.Helper()
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	cmd.Env = gitEnv()
	out, err := cmd.CombinedOutput()
	require.NoErrorf(t, err, "git %v: %s", args, out)
}

// initRepo makes an empty git repo in a fresh temp dir, skipping when git is
// unavailable. It returns the dir's resolved path so it matches the service's
// internal (EvalSymlinks'd) root on platforms with a symlinked TMPDIR.
func initRepo(t *testing.T) string {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git binary not available")
	}
	dir := t.TempDir()
	if resolved, err := filepath.EvalSymlinks(dir); err == nil {
		dir = resolved
	}
	runGit(t, dir, "-c", "init.defaultBranch=main", "init")
	return dir
}

func writeFile(t *testing.T, dir, rel, content string) {
	t.Helper()
	full := filepath.Join(dir, rel)
	require.NoError(t, os.MkdirAll(filepath.Dir(full), 0o755))
	require.NoError(t, os.WriteFile(full, []byte(content), 0o644))
}

// newSvc builds a service rooted at dir with default options.
func newSvc(dir string) *FileSystemService {
	return New(Config{RootPath: dir})
}

func TestValidatePathRejections(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := t.TempDir()
	if resolved, err := filepath.EvalSymlinks(dir); err == nil {
		dir = resolved
	}
	svc := newSvc(dir)

	tests := []struct {
		name string
		path string
	}{
		{"empty", ""},
		{"null byte", "a\x00b"},
		{"absolute", "/etc/passwd"},
		{"dot-git segment", "docs/.git/config"},
		{"dot-git leading", ".git/HEAD"},
		{"traversal", "../secret"},
		{"traversal nested", "docs/../../secret"},
		{"backslash dot-git", "docs\\.git\\config"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			_, err := svc.ListDirectory(tc.path, Options{})
			require.Error(t, err)
			require.ErrorIs(t, err, ErrInvalidPath)
			var pe *PathError
			require.ErrorAs(t, err, &pe)
			require.NotEmpty(t, pe.Detail, "PathError carries a detail message for HTTP 400")
		})
	}
}

func TestValidatePathAccepts(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	writeFile(t, dir, "docs/readme.md", "# hi\n")

	svc := newSvc(dir)
	// "." resolves to the root and lists fine.
	nodes, err := svc.ListDirectory(".", Options{})
	require.NoError(t, err)
	require.NotEmpty(t, nodes)

	// A normal subdir lists fine.
	nodes, err = svc.ListDirectory("docs", Options{})
	require.NoError(t, err)
	require.Len(t, nodes, 1)
	require.Equal(t, "readme.md", nodes[0].Name)
}

func TestListDirectoryDirsFirstCaseSensitive(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	// Files and dirs whose names exercise case-sensitive ordering: uppercase
	// sorts before lowercase under a byte comparison.
	writeFile(t, dir, "Zebra/inner.md", "z\n")
	writeFile(t, dir, "alpha/inner.md", "a\n")
	writeFile(t, dir, "Beta.md", "b\n")
	writeFile(t, dir, "apple.md", "a\n")

	svc := newSvc(dir)
	nodes, err := svc.ListDirectory(".", Options{})
	require.NoError(t, err)

	var names []string
	for _, n := range nodes {
		names = append(names, n.Name)
	}
	// Dirs first (Zebra, alpha — case-sensitive: 'Z'<'a'), then files
	// (Beta.md, apple.md — 'B'<'a').
	require.Equal(t, []string{"Zebra", "alpha", "Beta.md", "apple.md"}, names)
	require.True(t, nodes[0].IsDir)
	require.True(t, nodes[1].IsDir)
	require.False(t, nodes[2].IsDir)
}

func TestListDirectoryHasMarkdown(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	writeFile(t, dir, "withmd/sub/deep.md", "md\n")
	writeFile(t, dir, "nomd/sub/notes.txt", "txt\n")

	svc := newSvc(dir)
	nodes, err := svc.ListDirectory(".", Options{})
	require.NoError(t, err)

	byName := map[string]model.FileNode{}
	for _, n := range nodes {
		byName[n.Name] = n
	}
	require.Contains(t, byName, "withmd")
	require.Contains(t, byName, "nomd")
	require.True(t, byName["withmd"].HasMarkdown, "dir with a nested .md reports has_markdown")
	require.False(t, byName["nomd"].HasMarkdown, "dir with no .md reports has_markdown false")
}

func TestHasMarkdownSerializesFalse(t *testing.T) {
	// has_markdown is non-omitempty: a false value must serialize as the key.
	n := model.FileNode{Name: "nomd", Path: "nomd", IsDir: true, HasMarkdown: false}
	b, err := jsonMarshal(n)
	require.NoError(t, err)
	require.Contains(t, b, `"has_markdown":false`)
}

func TestReadFileUTF8(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	writeFile(t, dir, "doc.md", "# Héllo\n")

	svc := newSvc(dir)
	fc, err := svc.ReadFile("doc.md")
	require.NoError(t, err)
	require.Equal(t, "utf-8", fc.Encoding)
	require.Equal(t, "# Héllo\n", fc.Content)
	require.Equal(t, "doc.md", fc.Path)
}

func TestReadFileBinaryEmptyContent(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	// Invalid UTF-8 bytes.
	full := filepath.Join(dir, "blob.bin")
	require.NoError(t, os.WriteFile(full, []byte{0xff, 0xfe, 0x00, 0x80}, 0o644))

	svc := newSvc(dir)
	fc, err := svc.ReadFile("blob.bin")
	require.NoError(t, err)
	require.Equal(t, "binary", fc.Encoding)
	require.Empty(t, fc.Content, "binary files return empty content")
	require.Equal(t, "blob.bin", fc.Path)
}

func TestReadFileRejections(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	writeFile(t, dir, "adir/x.md", "x\n")

	svc := newSvc(dir)

	// Validation error → PathError.
	_, err := svc.ReadFile("../escape")
	require.ErrorIs(t, err, ErrInvalidPath)

	// A directory is not a file → PathError.
	_, err = svc.ReadFile("adir")
	require.ErrorIs(t, err, ErrInvalidPath)

	// Missing file → PathError.
	_, err = svc.ReadFile("does-not-exist.md")
	require.ErrorIs(t, err, ErrInvalidPath)
}

func TestSymlinkRelativeTarget(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	writeFile(t, dir, "real.md", "real\n")
	// Symlink inside the root pointing at another in-root file.
	require.NoError(t, os.Symlink(filepath.Join(dir, "real.md"), filepath.Join(dir, "link.md")))

	svc := newSvc(dir)
	nodes, err := svc.ListDirectory(".", Options{})
	require.NoError(t, err)

	byName := map[string]model.FileNode{}
	for _, n := range nodes {
		byName[n.Name] = n
	}
	link, ok := byName["link.md"]
	require.True(t, ok)
	require.True(t, link.IsSymlink)
	require.Equal(t, "real.md", link.SymlinkTarget, "in-root symlink target is the repo-relative path")
}

func TestSymlinkBrokenTargetNull(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	// Broken symlink: target does not exist.
	require.NoError(t, os.Symlink(filepath.Join(dir, "missing.md"), filepath.Join(dir, "broken.md")))
	// External symlink: target is outside the root.
	external := t.TempDir()
	writeFile(t, external, "outside.md", "out\n")
	require.NoError(t, os.Symlink(filepath.Join(external, "outside.md"), filepath.Join(dir, "external.md")))

	svc := newSvc(dir)
	nodes, err := svc.ListDirectory(".", Options{})
	require.NoError(t, err)

	byName := map[string]model.FileNode{}
	for _, n := range nodes {
		byName[n.Name] = n
	}

	broken, ok := byName["broken.md"]
	require.True(t, ok, "broken .md symlink is still surfaced")
	require.True(t, broken.IsSymlink)
	require.Empty(t, broken.SymlinkTarget, "broken symlink target serializes as null (empty)")

	ext, ok := byName["external.md"]
	require.True(t, ok, "external symlink is surfaced")
	require.True(t, ext.IsSymlink)
	require.Empty(t, ext.SymlinkTarget, "external symlink target serializes as null (empty)")

	// SymlinkTarget is omitempty: an empty value must be absent from JSON.
	js, err := jsonMarshal(broken)
	require.NoError(t, err)
	require.NotContains(t, js, "symlink_target")
}

func TestSymlinkTargetOmittedFromJSON(t *testing.T) {
	// A node with a target serializes the key; one without omits it.
	with := model.FileNode{Name: "l", Path: "l", IsSymlink: true, SymlinkTarget: "real.md"}
	js, err := jsonMarshal(with)
	require.NoError(t, err)
	require.Contains(t, js, `"symlink_target":"real.md"`)
}

func TestContainsChangesRollup(t *testing.T) {
	t.Cleanup(func() {
		ClearMarkdownDirCache()
		git.ClearStatusCache()
	})
	git.ClearStatusCache()

	dir := initRepo(t)
	writeFile(t, dir, "committed.md", "v1\n")
	writeFile(t, dir, "docs/nested.md", "v1\n")
	runGit(t, dir, "add", ".")
	runGit(t, dir, "commit", "-m", "initial")

	// Modify a file inside docs/ (uncommitted) → docs/ should roll up
	// "contains_changes". Modify a top-level file → its node gets "modified".
	writeFile(t, dir, "docs/nested.md", "v1\nchanged\n")
	writeFile(t, dir, "committed.md", "v1\nchanged\n")

	svc := newSvc(dir)
	nodes, err := svc.ListDirectory(".", Options{IncludeGit: true})
	require.NoError(t, err)

	byName := map[string]model.FileNode{}
	for _, n := range nodes {
		byName[n.Name] = n
	}

	docs, ok := byName["docs"]
	require.True(t, ok)
	require.Equal(t, "contains_changes", docs.GitStatus, "dir with a changed descendant rolls up contains_changes")

	committed, ok := byName["committed.md"]
	require.True(t, ok)
	require.Equal(t, "modified", committed.GitStatus, "changed file carries its own status")

	// last_commit is populated for committed entries under include_git.
	require.NotNil(t, committed.LastCommit, "include_git populates last_commit")
	require.Equal(t, "initial", committed.LastCommit.Message)
}

func TestGitStatusOmittedWithoutIncludeGit(t *testing.T) {
	t.Cleanup(func() {
		ClearMarkdownDirCache()
		git.ClearStatusCache()
	})
	git.ClearStatusCache()

	dir := initRepo(t)
	writeFile(t, dir, "a.md", "v1\n")
	runGit(t, dir, "add", ".")
	runGit(t, dir, "commit", "-m", "initial")
	writeFile(t, dir, "a.md", "v1\nchanged\n")

	svc := newSvc(dir)
	nodes, err := svc.ListDirectory(".", Options{IncludeGit: false})
	require.NoError(t, err)
	require.Len(t, nodes, 1)
	require.Empty(t, nodes[0].GitStatus, "git status is not annotated without include_git")
	require.Nil(t, nodes[0].LastCommit, "last_commit is not populated without include_git")

	// git_status is omitempty: an empty value must be absent from JSON.
	js, err := jsonMarshal(nodes[0])
	require.NoError(t, err)
	require.NotContains(t, js, "git_status")
}

func TestListAllFilesMarkdownOnlySortedRelative(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	writeFile(t, dir, "z.md", "z\n")
	writeFile(t, dir, "docs/a.md", "a\n")
	writeFile(t, dir, "docs/sub/b.md", "b\n")
	writeFile(t, dir, "notes.txt", "ignored\n")

	svc := newSvc(dir)
	files := svc.ListAllFiles()
	require.Equal(t, []string{"docs/a.md", "docs/sub/b.md", "z.md"}, files)
}

func TestListAllFilesPrunesHiddenAndExcluded(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	writeFile(t, dir, "keep.md", "k\n")
	writeFile(t, dir, ".hidden/secret.md", "s\n")
	writeFile(t, dir, "node_modules/dep.md", "d\n")

	svc := New(Config{RootPath: dir, ExcludeDirs: []string{"node_modules"}})
	files := svc.ListAllFiles()
	require.Equal(t, []string{"keep.md"}, files)
}

func TestListDirectoryExcludeAndHidden(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	writeFile(t, dir, "visible.md", "v\n")
	writeFile(t, dir, ".dotfile.md", "h\n")
	writeFile(t, dir, "node_modules/x.md", "n\n")

	svc := New(Config{RootPath: dir, ExcludeDirs: []string{"node_modules", ".git"}})

	// Default: hidden hidden, excluded excluded.
	nodes, err := svc.ListDirectory(".", Options{})
	require.NoError(t, err)
	var names []string
	for _, n := range nodes {
		names = append(names, n.Name)
	}
	require.Equal(t, []string{"visible.md"}, names)

	// ShowHidden surfaces the dotfile but node_modules stays excluded.
	nodes, err = svc.ListDirectory(".", Options{ShowHidden: true})
	require.NoError(t, err)
	names = nil
	for _, n := range nodes {
		names = append(names, n.Name)
	}
	require.ElementsMatch(t, []string{"visible.md", ".dotfile.md"}, names)
}

func TestListDirectoryExcludesTargetByDefault(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	writeFile(t, dir, "readme.md", "r\n")
	writeFile(t, dir, "target/debug/build.md", "b\n")

	svc := New(Config{RootPath: dir, ExcludeDirs: config.DefaultExcludeDirs})
	nodes, err := svc.ListDirectory(".", Options{})
	require.NoError(t, err)
	var names []string
	for _, n := range nodes {
		names = append(names, n.Name)
	}
	require.Equal(t, []string{"readme.md"}, names, "target must be excluded by DefaultExcludeDirs")

	files := svc.ListAllFiles()
	require.Equal(t, []string{"readme.md"}, files, "ListAllFiles must prune target")
}

func TestWalkForMarkdownPrunesExcludedAndIgnored(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	writeFile(t, dir, "src/node_modules/dep/readme.md", "dep\n")
	writeFile(t, dir, "src/target/debug/build/out.md", "target\n")
	writeFile(t, dir, "src/.git/HEAD.md", "git\n")

	svc := New(Config{RootPath: dir, ExcludeDirs: []string{"node_modules", "target"}})
	// Since all markdown files inside src are in excluded subdirectories, src has no navigable markdown.
	require.False(t, svc.dirHasMarkdown(filepath.Join(dir, "src")), "excluded subtrees must not cause dirHasMarkdown to be true")

	// Adding a real markdown file outside excluded dirs causes dirHasMarkdown to become true.
	ClearMarkdownDirCache()
	writeFile(t, dir, "src/real.md", "real\n")
	require.True(t, svc.dirHasMarkdown(filepath.Join(dir, "src")))
}

func TestWorktreePrunedFromListingsAndWalk(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	writeFile(t, dir, "root.md", "# Root\n")

	// Create a nested worktree with arbitrary directory name
	wt := filepath.Join(dir, "nested-wt")
	require.NoError(t, os.MkdirAll(wt, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(wt, ".git"), []byte("gitdir: /main/.git/worktrees/nested\n"), 0o644))
	writeFile(t, dir, "nested-wt/duplicate.md", "# Duplicate\n")

	svc := New(Config{RootPath: dir})

	// 1. ListDirectory at root must not include nested-wt
	nodes, err := svc.ListDirectory(".", Options{ShowHidden: true})
	require.NoError(t, err)
	var names []string
	for _, n := range nodes {
		names = append(names, n.Name)
	}
	require.NotContains(t, names, "nested-wt", "worktrees must be pruned from ListDirectory")

	// 2. ListAllFiles must not include files inside the worktree
	files := svc.ListAllFiles()
	require.Equal(t, []string{"root.md"}, files, "worktree files must be pruned from ListAllFiles")

	// 3. dirHasMarkdown on a folder containing only a worktree must be false
	parentOfWt := filepath.Join(dir, "trees")
	wt2 := filepath.Join(parentOfWt, "wt2")
	require.NoError(t, os.MkdirAll(wt2, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(wt2, ".git"), []byte("gitdir: /main/.git/worktrees/wt2\n"), 0o644))
	writeFile(t, dir, "trees/wt2/doc.md", "# Doc\n")
	require.False(t, svc.dirHasMarkdown(parentOfWt), "folder containing only worktrees must report HasMarkdown = false")
}

func TestNonMarkdownFilesHidden(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	writeFile(t, dir, "doc.md", "d\n")
	writeFile(t, dir, "image.png", "fake\n")
	writeFile(t, dir, "script.js", "//\n")

	svc := newSvc(dir)
	nodes, err := svc.ListDirectory(".", Options{})
	require.NoError(t, err)
	require.Len(t, nodes, 1, "only markdown files (and dirs) are surfaced")
	require.Equal(t, "doc.md", nodes[0].Name)
}

func TestListDirectoryNotADirectory(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	writeFile(t, dir, "file.md", "x\n")

	svc := newSvc(dir)
	_, err := svc.ListDirectory("file.md", Options{})
	require.ErrorIs(t, err, ErrInvalidPath)
}

// TestVantageDirIsNeitherListedNorServed pins the ignore package's promise that
// the always-ignored set is one "which no configuration can surface". Both
// halves regressed independently: listings leaked .vantage whenever
// use_ignore_files was off (the matcher was nil, and a nil matcher skips the
// always-ignored check), and direct reads served it under every configuration
// because path validation never consulted the matcher at all.
func TestVantageDirIsNeitherListedNorServed(t *testing.T) {
	for _, useIgnore := range []bool{true, false} {
		t.Run(map[bool]string{true: "ignore-on", false: "ignore-off"}[useIgnore], func(t *testing.T) {
			dir := t.TempDir()
			require.NoError(t, os.MkdirAll(filepath.Join(dir, ".vantage", "inbox"), 0o755))
			require.NoError(t, os.WriteFile(filepath.Join(dir, ".vantage", "inbox", "x.jsonl"), []byte("{}\n"), 0o644))
			require.NoError(t, os.WriteFile(filepath.Join(dir, "README.md"), []byte("# hi\n"), 0o644))

			svc := New(Config{RootPath: dir, UseIgnoreFiles: useIgnore})

			// Hidden from the tree even with the user's "show hidden files"
			// setting on, which is the only reason .vantage stayed invisible in
			// the default UI.
			nodes, err := svc.ListDirectory(".", Options{ShowHidden: true, ShowGitignored: true})
			require.NoError(t, err)
			names := make([]string, 0, len(nodes))
			for _, n := range nodes {
				names = append(names, n.Name)
			}
			require.Equal(t, []string{"README.md"}, names)

			// And not fetchable by typing the path either.
			_, err = svc.ReadFile(".vantage/inbox/x.jsonl")
			require.ErrorAs(t, err, new(*PathError))
			_, err = svc.ListDirectory(".vantage", Options{ShowHidden: true})
			require.ErrorAs(t, err, new(*PathError))
		})
	}
}

// escapeFixture builds an out-of-root directory holding a canary file and
// returns (outsideDir, canaryContent). The directory is resolved so comparisons
// match the service's resolved root.
func escapeFixture(t *testing.T) (string, string) {
	t.Helper()
	outside := t.TempDir()
	if resolved, err := filepath.EvalSymlinks(outside); err == nil {
		outside = resolved
	}
	const canary = "OUT-OF-ROOT-CANARY"
	require.NoError(t, os.WriteFile(filepath.Join(outside, "secret.md"), []byte(canary+"\n"), 0o600))
	return outside, canary
}

// A symlink inside the root that points at a file outside it must not be
// readable: validatePath is lexical, so containment has to survive symlink
// resolution or /content becomes an arbitrary-file read.
func TestReadFileRejectsSymlinkEscapingRoot(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	outside, _ := escapeFixture(t)
	require.NoError(t, os.Symlink(filepath.Join(outside, "secret.md"), filepath.Join(dir, "link.md")))

	svc := newSvc(dir)
	fc, err := svc.ReadFile("link.md")
	require.ErrorIs(t, err, ErrInvalidPath)
	require.Nil(t, fc, "no content is returned for an escaping link")
}

// A symlinked *directory* inside the root exposes its whole subtree, not just
// one file: the rest of the request path rides through the link.
func TestReadFileRejectsSymlinkedDirEscapingRoot(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	outside, _ := escapeFixture(t)
	require.NoError(t, os.Symlink(outside, filepath.Join(dir, "linkdir")))

	svc := newSvc(dir)
	_, err := svc.ReadFile("linkdir/secret.md")
	require.ErrorIs(t, err, ErrInvalidPath)
}

// Listing through an escaping symlinked directory enumerates filenames outside
// the root, so ListDirectory has to refuse it too.
func TestListDirectoryRejectsSymlinkedDirEscapingRoot(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	outside, _ := escapeFixture(t)
	require.NoError(t, os.Symlink(outside, filepath.Join(dir, "linkdir")))

	svc := newSvc(dir)
	_, err := svc.ListDirectory("linkdir", Options{})
	require.ErrorIs(t, err, ErrInvalidPath)
}

// Containment must not cost in-root symlinks, which are a legitimate way to
// surface one document in two places.
func TestReadFileAllowsSymlinkInsideRoot(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	writeFile(t, dir, "real.md", "real\n")
	require.NoError(t, os.Symlink(filepath.Join(dir, "real.md"), filepath.Join(dir, "link.md")))

	svc := newSvc(dir)
	fc, err := svc.ReadFile("link.md")
	require.NoError(t, err)
	require.Equal(t, "real\n", fc.Content)
}

// looseRoot builds a directory that is not a repository: one clone, loose
// Markdown beside it, and a plain folder holding a repository of its own.
func looseRoot(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	if resolved, err := filepath.EvalSymlinks(dir); err == nil {
		dir = resolved
	}
	require.NoError(t, os.MkdirAll(filepath.Join(dir, "alpha", ".git"), 0o755))
	writeFile(t, dir, "alpha/README.md", "# alpha\n")
	writeFile(t, dir, "notes.md", "# notes\n")
	writeFile(t, dir, "drafts/idea.md", "# idea\n")
	require.NoError(t, os.MkdirAll(filepath.Join(dir, "drafts", "old", ".git"), 0o755))
	writeFile(t, dir, "drafts/old/inside.md", "# inside\n")
	writeFile(t, dir, "archive/old/.git/x", "")
	writeFile(t, dir, "archive/old/only.md", "# only\n")
	return dir
}

func nodeNames(nodes []model.FileNode) []string {
	out := make([]string, 0, len(nodes))
	for _, n := range nodes {
		out = append(out, n.Name)
	}
	return out
}

// The project that holds the Markdown beside a set of clones sees none of the
// clones: each is served as a project of its own.
func TestStopAtReposKeepsRepositoriesOutOfEveryWalk(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := looseRoot(t)

	control := New(Config{RootPath: dir})
	require.Contains(t, control.ListAllFiles(), "alpha/README.md", "control: a plain root lists its children's files")

	ClearMarkdownDirCache()
	svc := New(Config{RootPath: dir, StopAtRepos: true})

	nodes, err := svc.ListDirectory(".", Options{ShowHidden: true})
	require.NoError(t, err)
	require.ElementsMatch(t, []string{"archive", "drafts", "notes.md"}, nodeNames(nodes))
	for _, n := range nodes {
		if n.Name == "archive" {
			require.False(t, n.HasMarkdown, "a folder whose only Markdown is inside a repository has none")
		}
	}

	nodes, err = svc.ListDirectory("drafts", Options{ShowHidden: true})
	require.NoError(t, err)
	require.Equal(t, []string{"idea.md"}, nodeNames(nodes))

	require.Equal(t, []string{"drafts/idea.md", "notes.md"}, svc.ListAllFiles())
	require.True(t, svc.IsListed("notes.md"))
	require.False(t, svc.IsListed("alpha/README.md"))
	require.False(t, svc.IsListed("drafts/old/inside.md"))

	_, err = svc.ReadFile("alpha/README.md")
	require.ErrorIs(t, err, ErrInvalidPath, "a document inside a repository belongs to that repository's project")
	_, err = svc.ReadFile("drafts/old/inside.md")
	require.ErrorIs(t, err, ErrInvalidPath)
	_, err = svc.ListDirectory("alpha", Options{})
	require.ErrorIs(t, err, ErrInvalidPath)
	got, err := svc.ReadFile("drafts/idea.md")
	require.NoError(t, err)
	require.Equal(t, "# idea\n", got.Content)
}

func TestStopAtReposRejectsSymlinkIntoNestedRepo(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := looseRoot(t)

	require.NoError(t, os.Symlink(filepath.Join(dir, "alpha", "README.md"), filepath.Join(dir, "link.md")))
	require.NoError(t, os.Symlink(filepath.Join(dir, "alpha"), filepath.Join(dir, "linkdir")))

	svc := New(Config{RootPath: dir, StopAtRepos: true})

	_, ok, err := svc.ResolveFile("link.md")
	require.NoError(t, err)
	require.False(t, ok, "symlink into nested repo must not resolve")

	_, err = svc.ReadFile("link.md")
	require.ErrorIs(t, err, ErrInvalidPath)

	_, err = svc.ReadFile("linkdir/README.md")
	require.ErrorIs(t, err, ErrInvalidPath)

	_, err = svc.ListDirectory("linkdir", Options{})
	require.ErrorIs(t, err, ErrInvalidPath)
}

func TestHasMarkdownStopsAtRepositories(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := t.TempDir()
	require.NoError(t, os.MkdirAll(filepath.Join(dir, "alpha", ".git"), 0o755))
	writeFile(t, dir, "alpha/README.md", "# alpha\n")
	writeFile(t, dir, "plain/notes.txt", "not markdown\n")

	require.True(t, New(Config{RootPath: dir}).HasMarkdown(), "control: without boundaries the clone's README counts")
	svc := New(Config{RootPath: dir, StopAtRepos: true})
	require.False(t, svc.HasMarkdown())

	writeFile(t, dir, "plain/deep/er/idea.md", "# idea\n")
	require.True(t, svc.HasMarkdown())

	depth := 1
	capped := New(Config{RootPath: dir, StopAtRepos: true, WalkMaxDepth: &depth})
	require.False(t, capped.HasMarkdown(), "the probe honors walk_max_depth")
}

// A repository with no Markdown — common among the clones of a directory served
// project by project — lists [] rather than nothing: /api/files marshals this
// slice directly, and null is not a list the file picker can filter.
func TestListAllFilesEmptyIsNotNil(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := t.TempDir()
	writeFile(t, dir, "main.go", "package main\n")
	files := New(Config{RootPath: dir}).ListAllFiles()
	require.NotNil(t, files)
	require.Empty(t, files)
}

func TestGitignoredNamesPreservesLeadingAndTrailingSpaces(t *testing.T) {
	dir := initRepo(t)
	writeFile(t, dir, ".gitignore", " ignored-lead.md\nignored-trail.md \n")
	writeFile(t, dir, " ignored-lead.md", "# hidden\n")
	writeFile(t, dir, "ignored-trail.md ", "# hidden\n")
	writeFile(t, dir, "visible.md", "# visible\n")

	svc := New(Config{RootPath: dir})
	nodes, err := svc.ListDirectory(".", Options{ShowHidden: false, ShowGitignored: false})
	require.NoError(t, err)
	names := make([]string, 0, len(nodes))
	for _, n := range nodes {
		names = append(names, n.Name)
	}
	require.Equal(t, []string{"visible.md"}, names)
}

func TestDirHasMarkdownCacheSeparatesOptions(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := t.TempDir()
	require.NoError(t, os.MkdirAll(filepath.Join(dir, "sub", "skip"), 0o755))
	writeFile(t, dir, "sub/skip/doc.md", "# doc\n")

	svcNoExclude := New(Config{RootPath: dir, ExcludeDirs: []string{}})
	svcExcluded := New(Config{RootPath: dir, ExcludeDirs: []string{"skip"}})

	require.True(t, svcNoExclude.dirHasMarkdown(filepath.Join(dir, "sub")))
	require.False(t, svcExcluded.dirHasMarkdown(filepath.Join(dir, "sub")),
		"mdDirCache must not return cached result from different ExcludeDirs/options")
}

func TestBrokenSymlinksHonorIgnoreAndExclude(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := t.TempDir()
	writeFile(t, dir, ".vantageignore", "ignored-link.md\n")
	require.NoError(t, os.Symlink(filepath.Join(dir, "missing1.md"), filepath.Join(dir, "ignored-link.md")))
	require.NoError(t, os.Symlink(filepath.Join(dir, "missing2"), filepath.Join(dir, "excluded-link")))
	require.NoError(t, os.Symlink(filepath.Join(dir, "missing3.md"), filepath.Join(dir, "kept-broken.md")))

	svc := New(Config{
		RootPath:       dir,
		UseIgnoreFiles: true,
		ExcludeDirs:    []string{"excluded-link"},
	})
	nodes, err := svc.ListDirectory(".", Options{ShowHidden: false, ShowGitignored: false})
	require.NoError(t, err)
	names := make([]string, 0, len(nodes))
	for _, n := range nodes {
		names = append(names, n.Name)
	}
	require.Equal(t, []string{"kept-broken.md"}, names)
}

func TestDirHasMarkdownSkipsSymlinkToGit(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	// A symlink named like a markdown file pointing at .git must not count as markdown.
	require.NoError(t, os.Symlink(filepath.Join(dir, ".git"), filepath.Join(dir, "fake.md")))
	// A symlinked directory pointing at .git (even with a .md inside .git) must be skipped.
	writeFile(t, dir, ".git/internal.md", "# internal\n")
	require.NoError(t, os.Symlink(filepath.Join(dir, ".git"), filepath.Join(dir, "gitlink")))

	svc := New(Config{RootPath: dir})
	require.False(t, svc.HasMarkdown(), "symlink to .git must be skipped in dirHasMarkdown")
	require.False(t, svc.dirHasMarkdown(filepath.Join(dir, "gitlink")))
}

func TestGitignoredNamesInSymlinkedDir(t *testing.T) {
	t.Cleanup(ClearMarkdownDirCache)
	dir := initRepo(t)
	writeFile(t, dir, ".gitignore", "sub/secret.md\n")
	writeFile(t, dir, "sub/secret.md", "# secret\n")
	writeFile(t, dir, "sub/public.md", "# public\n")
	require.NoError(t, os.Symlink(filepath.Join(dir, "sub"), filepath.Join(dir, "linkdir")))

	svc := New(Config{RootPath: dir})
	nodes, err := svc.ListDirectory("linkdir", Options{ShowGitignored: false})
	require.NoError(t, err)
	names := make([]string, 0, len(nodes))
	for _, n := range nodes {
		names = append(names, n.Name)
	}
	require.Equal(t, []string{"public.md"}, names, "gitignored files in symlinked dirs must still be hidden")
}

func TestIsListedRejectsBackslashTraversal(t *testing.T) {
	dir := t.TempDir()
	writeFile(t, dir, "a.md", "# a\n")
	svc := New(Config{RootPath: dir})
	require.False(t, svc.IsListed(`..\..\etc\passwd.md`))
	require.False(t, svc.IsListed(`sub\..\a.md`))
}
