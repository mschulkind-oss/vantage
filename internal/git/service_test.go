package git

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/mschulkind-oss/vantage/internal/gitenv"
)

// gitEnv is a deterministic environment for git invocations in tests: fixed
// identity, no global/system config interference, and a stable default branch.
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

// runGit runs git in dir with the deterministic test env, failing the test on
// error.
func runGit(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	cmd.Env = gitEnv()
	out, err := cmd.CombinedOutput()
	require.NoErrorf(t, err, "git %v: %s", args, out)
	return string(out)
}

// initRepo creates an empty git repository in a fresh temp dir and returns its
// path. It skips the whole test when the git binary is unavailable.
func initRepo(t *testing.T) string {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git binary not available")
	}
	dir := t.TempDir()
	runGit(t, dir, "-c", "init.defaultBranch=main", "init")
	return dir
}

// writeFile writes content to dir/rel, creating parent directories.
func writeFile(t *testing.T, dir, rel, content string) {
	t.Helper()
	full := filepath.Join(dir, rel)
	require.NoError(t, os.MkdirAll(filepath.Dir(full), 0o755))
	require.NoError(t, os.WriteFile(full, []byte(content), 0o644))
}

// TestSymlinkedRepoPathResolves guards the macOS regression where the repo path
// lives under a symlink (on macOS, t.TempDir/$TMPDIR sit under /var ->
// /private/var). "git rev-parse --show-toplevel" reports the physical path, so
// unless the service canonicalizes its repo path, every file looks outside the
// work tree and history/status/diff come back empty. Reproduced cross-platform
// here with an explicit symlink.
func TestSymlinkedRepoPathResolves(t *testing.T) {
	ClearStatusCache()
	ClearRecentFilesCache()

	real := initRepo(t)
	writeFile(t, real, "README.md", "line one\nline two\n")
	runGit(t, real, "add", "README.md")
	runGit(t, real, "commit", "-m", "initial commit")

	// Point the service at a symlink to the repo rather than the real path.
	link := filepath.Join(t.TempDir(), "repo-link")
	require.NoError(t, os.Symlink(real, link))

	svc := NewService(link, Options{})

	hist := svc.History("README.md", 10)
	require.Len(t, hist, 1, "history must resolve through a symlinked repo path")
	require.Equal(t, "initial commit", hist[0].Message)

	last := svc.LastCommit("README.md")
	require.NotNil(t, last, "last commit must resolve through a symlinked repo path")
}

// git names its work tree as the system does, which on macOS is in the case
// the directory has on disk, while the service's path keeps the case it was
// given. The work tree is then spelled as the service's path spells it, found
// by what the directory is. A symlink the service never resolved stands in for
// the other spelling here, so Linux checks the search too.
func TestTheWorkTreeIsSpelledAsTheRepoPathSpellsIt(t *testing.T) {
	top := filepath.Join(t.TempDir(), "Repo")
	require.NoError(t, os.MkdirAll(filepath.Join(top, "docs"), 0o755))
	alias := filepath.Join(t.TempDir(), "repo")
	require.NoError(t, os.Symlink(top, alias))

	require.Equal(t, alias, spelledAs(filepath.Join(alias, "docs"), top))
	require.Equal(t, alias, spelledAs(alias, top))
	require.Equal(t, top, spelledAs(filepath.Join(top, "docs"), top), "already spelled alike")
	require.Equal(t, top, spelledAs(t.TempDir(), top), "no ancestor is the work tree")
}

// The case the test above stands in for, where the filesystem ignores case: a
// project served as .../repo/docs when git's work tree is .../Repo. It runs on
// the macOS runner and skips where the two spellings are two directories.
func TestHistoryOfAProjectWhosePathIsSpelledInAnotherCase(t *testing.T) {
	ClearStatusCache()
	ClearRecentFilesCache()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git binary not available")
	}
	parent := t.TempDir()
	repo := filepath.Join(parent, "Repo")
	require.NoError(t, os.MkdirAll(repo, 0o755))
	if _, err := os.Stat(filepath.Join(parent, "repo")); err != nil {
		t.Skip("this filesystem tells case apart, so Repo and repo are two directories here")
	}
	runGit(t, repo, "-c", "init.defaultBranch=main", "init")
	writeFile(t, repo, "docs/a.md", "# A\n")
	runGit(t, repo, "add", ".")
	runGit(t, repo, "commit", "-m", "add a")

	svc := NewService(filepath.Join(parent, "repo", "docs"), Options{})
	require.Equal(t, "docs/a.md", svc.repoRelativePath("a.md"))
	hist := svc.History("a.md", 10)
	require.Len(t, hist, 1)
	require.Equal(t, "add a", hist[0].Message)
}

func TestIntegrationRootCommitHistoryAndDiff(t *testing.T) {
	ClearStatusCache()
	ClearRecentFilesCache()

	dir := initRepo(t)
	writeFile(t, dir, "README.md", "line one\nline two\n")
	runGit(t, dir, "add", "README.md")
	runGit(t, dir, "commit", "-m", "initial commit")

	svc := NewService(dir, Options{})

	// History: one commit, newest first.
	hist := svc.History("README.md", 10)
	require.Len(t, hist, 1)
	require.Equal(t, "initial commit", hist[0].Message)
	require.Equal(t, "Tester", hist[0].AuthorName)
	require.Equal(t, "tester@example.com", hist[0].AuthorEmail)
	require.Len(t, hist[0].Hexsha, 40, "history hexsha is the full 40-char SHA")
	require.False(t, hist[0].Date.IsZero())

	// LastCommit mirrors History[0].
	last := svc.LastCommit("README.md")
	require.NotNil(t, last)
	require.Equal(t, hist[0].Hexsha, last.Hexsha)

	// Diff of the root commit uses the empty-tree base ⇒ all additions.
	diff, err := svc.FileDiff("README.md", hist[0].Hexsha)
	require.NoError(t, err)
	require.NotNil(t, diff)
	require.Equal(t, hist[0].Hexsha, diff.CommitHexsha)
	require.Equal(t, "initial commit", diff.CommitMessage)
	require.Equal(t, "Tester", diff.CommitAuthor)
	require.NotEmpty(t, diff.Hunks)

	var adds int
	for _, h := range diff.Hunks {
		for _, l := range h.Lines {
			if l.Type == "add" {
				adds++
			}
		}
	}
	require.Equal(t, 2, adds, "root commit diff shows both lines as additions")
}

func TestIntegrationSecondCommitDiffAgainstParent(t *testing.T) {
	ClearStatusCache()
	ClearRecentFilesCache()

	dir := initRepo(t)
	writeFile(t, dir, "doc.md", "alpha\n")
	runGit(t, dir, "add", "doc.md")
	runGit(t, dir, "commit", "-m", "first")
	writeFile(t, dir, "doc.md", "alpha\nbeta\n")
	runGit(t, dir, "add", "doc.md")
	runGit(t, dir, "commit", "-m", "second")

	svc := NewService(dir, Options{})
	hist := svc.History("doc.md", 10)
	require.Len(t, hist, 2)
	require.Equal(t, "second", hist[0].Message)

	diff, err := svc.FileDiff("doc.md", hist[0].Hexsha)
	require.NoError(t, err)
	require.NotNil(t, diff)

	var adds, contexts int
	for _, h := range diff.Hunks {
		for _, l := range h.Lines {
			switch l.Type {
			case "add":
				adds++
			case "context":
				contexts++
			}
		}
	}
	require.Equal(t, 1, adds, "only the new line is added vs the parent")
	require.GreaterOrEqual(t, contexts, 1, "the unchanged line appears as context")
}

func TestIntegrationFileDiffInvalidSHA(t *testing.T) {
	dir := initRepo(t)
	writeFile(t, dir, "a.md", "x\n")
	runGit(t, dir, "add", "a.md")
	runGit(t, dir, "commit", "-m", "c")

	svc := NewService(dir, Options{})
	diff, err := svc.FileDiff("a.md", "not-a-sha")
	require.ErrorIs(t, err, ErrInvalidSHA)
	require.Nil(t, diff)
}

func TestIntegrationFileDiffUnknownSHADegrades(t *testing.T) {
	dir := initRepo(t)
	writeFile(t, dir, "a.md", "x\n")
	runGit(t, dir, "add", "a.md")
	runGit(t, dir, "commit", "-m", "c")

	svc := NewService(dir, Options{})
	// Syntactically valid but nonexistent commit ⇒ degrade to (nil, nil).
	diff, err := svc.FileDiff("a.md", "deadbeef")
	require.NoError(t, err)
	require.Nil(t, diff)
}

func TestIntegrationStatusModifiedUntrackedAdded(t *testing.T) {
	ClearStatusCache()

	dir := initRepo(t)
	writeFile(t, dir, "tracked.md", "v1\n")
	runGit(t, dir, "add", "tracked.md")
	runGit(t, dir, "commit", "-m", "c")

	// Modify the tracked file.
	writeFile(t, dir, "tracked.md", "v2\n")
	// Add an untracked file.
	writeFile(t, dir, "new.md", "fresh\n")
	// Stage a brand-new file ⇒ "A ".
	writeFile(t, dir, "staged.md", "staged\n")
	runGit(t, dir, "add", "staged.md")

	svc := NewService(dir, Options{})
	status := svc.Status()

	require.Equal(t, "modified", status["tracked.md"])
	require.Equal(t, "untracked", status["new.md"])
	require.Equal(t, "added", status["staged.md"])
}

func TestIntegrationStatusRenameKeysNewPath(t *testing.T) {
	ClearStatusCache()

	dir := initRepo(t)
	writeFile(t, dir, "old-name.md", "content\n")
	runGit(t, dir, "add", "old-name.md")
	runGit(t, dir, "commit", "-m", "c")

	// Rename and stage so git records it as a single-line rename
	// ("R  old -> new" in porcelain v1).
	runGit(t, dir, "mv", "old-name.md", "new-name.md")

	svc := NewService(dir, Options{})
	status := svc.Status()

	// The rename keys the NEW path; "R " falls through to "modified". The old
	// path is folded into the rename line and gets no entry of its own.
	require.Equal(t, "modified", status["new-name.md"], "rename keys the new path")
	_, hasOld := status["old-name.md"]
	require.False(t, hasOld, "the old path is not keyed separately")
}

func TestIntegrationWorkingDiffModifiedAndUntracked(t *testing.T) {
	ClearStatusCache()

	dir := initRepo(t)
	writeFile(t, dir, "page.md", "one\ntwo\n")
	runGit(t, dir, "add", "page.md")
	runGit(t, dir, "commit", "-m", "c")
	writeFile(t, dir, "page.md", "one\ntwo\nthree\n")

	svc := NewService(dir, Options{})

	diff, err := svc.WorkingDiff("page.md")
	require.NoError(t, err)
	require.NotNil(t, diff)
	require.Equal(t, "working", diff.CommitHexsha)
	require.Equal(t, "Uncommitted changes (modified)", diff.CommitMessage)
	require.Equal(t, "Working directory", diff.CommitAuthor)
	require.NotEmpty(t, diff.Hunks)

	// Untracked file ⇒ all-additions synthetic diff.
	writeFile(t, dir, "untracked.md", "a\nb\n")
	ClearStatusCache()
	udiff, err := svc.WorkingDiff("untracked.md")
	require.NoError(t, err)
	require.NotNil(t, udiff)
	require.Equal(t, "Uncommitted changes (untracked)", udiff.CommitMessage)
	var adds int
	for _, h := range udiff.Hunks {
		for _, l := range h.Lines {
			if l.Type == "add" {
				adds++
			}
		}
	}
	require.Equal(t, 2, adds)
}

func TestIntegrationWorkingDiffCleanFileIsNil(t *testing.T) {
	ClearStatusCache()

	dir := initRepo(t)
	writeFile(t, dir, "clean.md", "stable\n")
	runGit(t, dir, "add", "clean.md")
	runGit(t, dir, "commit", "-m", "c")

	svc := NewService(dir, Options{})
	diff, err := svc.WorkingDiff("clean.md")
	require.NoError(t, err)
	require.Nil(t, diff, "a file with no working-tree changes yields nil")
}

func TestIntegrationRecents(t *testing.T) {
	ClearStatusCache()
	ClearRecentFilesCache()

	dir := initRepo(t)
	// Committed (tracked) markdown.
	writeFile(t, dir, "committed.md", "# committed\n")
	runGit(t, dir, "add", "committed.md")
	runGit(t, dir, "commit", "-m", "add committed")
	// Untracked markdown.
	writeFile(t, dir, "untracked.md", "# untracked\n")
	// A non-markdown file should be ignored.
	writeFile(t, dir, "notes.txt", "ignore me\n")

	svc := NewService(dir, Options{})
	recents := svc.Recents(30, nil, true, true)

	paths := map[string]bool{}
	for _, r := range recents {
		paths[r.Path] = true
	}
	require.True(t, paths["committed.md"], "tracked .md appears")
	require.True(t, paths["untracked.md"], "untracked .md appears")
	require.False(t, paths["notes.txt"], "non-.md is excluded")

	// Verify untracked flag and that results are sorted newest-first.
	for _, r := range recents {
		if r.Path == "untracked.md" {
			require.True(t, r.Untracked)
		}
		if r.Path == "committed.md" {
			require.False(t, r.Untracked)
			require.NotEmpty(t, r.Hexsha)
		}
	}
}

func TestIntegrationRecentsLimitAndCache(t *testing.T) {
	ClearStatusCache()
	ClearRecentFilesCache()

	dir := initRepo(t)
	writeFile(t, dir, "a.md", "a\n")
	writeFile(t, dir, "b.md", "b\n")
	writeFile(t, dir, "c.md", "c\n")

	svc := NewService(dir, Options{})
	limited := svc.Recents(2, nil, true, true)
	require.Len(t, limited, 2, "limit is honored")

	// A second identical call hits the cache and returns the same slice.
	again := svc.Recents(2, nil, true, true)
	require.Equal(t, limited, again)
}

func TestIntegrationSubdirectoryOfLargerRepo(t *testing.T) {
	ClearStatusCache()
	ClearRecentFilesCache()

	root := initRepo(t)
	writeFile(t, root, "top.md", "top\n")
	writeFile(t, root, "docs/guide.md", "guide v1\n")
	runGit(t, root, "add", ".")
	runGit(t, root, "commit", "-m", "init tree")

	// A service scoped to the docs/ subdirectory of the larger repo.
	subdir := filepath.Join(root, "docs")
	svc := NewService(subdir, Options{})

	// History resolves the subdir file via repo-relative path translation.
	hist := svc.History("guide.md", 10)
	require.Len(t, hist, 1)
	require.Equal(t, "init tree", hist[0].Message)

	// Diff works through the subdir scoping.
	diff, err := svc.FileDiff("guide.md", hist[0].Hexsha)
	require.NoError(t, err)
	require.NotNil(t, diff)
	require.Equal(t, "guide.md", diff.FilePath)

	// Modify the subdir file ⇒ status keyed relative to the subdir.
	writeFile(t, subdir, "guide.md", "guide v2\n")
	status := svc.Status()
	require.Equal(t, "modified", status["guide.md"], "status is keyed relative to the subdir")
	// top.md lives outside the subdir and must be skipped.
	_, ok := status["top.md"]
	require.False(t, ok)
	_, ok = status["../top.md"]
	require.False(t, ok, "paths resolving outside the subdir are skipped")

	// WorkingDiff through the subdir.
	wdiff, err := svc.WorkingDiff("guide.md")
	require.NoError(t, err)
	require.NotNil(t, wdiff)
	require.Equal(t, "working", wdiff.CommitHexsha)

	// Recents within the subdir sees guide.md but not top.md.
	ClearRecentFilesCache()
	recents := svc.Recents(30, nil, true, true)
	paths := map[string]bool{}
	for _, r := range recents {
		paths[r.Path] = true
	}
	require.True(t, paths["guide.md"])
	require.False(t, paths["top.md"], "files outside the subdir are not listed")
}

func TestIntegrationHeadHashAndDirty(t *testing.T) {
	dir := initRepo(t)
	writeFile(t, dir, "f.md", "x\n")
	runGit(t, dir, "add", "f.md")
	runGit(t, dir, "commit", "-m", "c")

	svc := NewService(dir, Options{})
	require.NotEmpty(t, svc.HeadHash(), "short HEAD hash resolves")
	require.False(t, svc.IsDirty(), "clean tree is not dirty")

	writeFile(t, dir, "f.md", "y\n")
	require.True(t, svc.IsDirty(), "modified tree is dirty")
}

func TestIntegrationChildRepoDelegation(t *testing.T) {
	ClearStatusCache()
	ClearRecentFilesCache()

	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git binary not available")
	}
	parent := t.TempDir()

	// Create a child git repo inside a non-git parent.
	child := filepath.Join(parent, "project_a")
	require.NoError(t, os.MkdirAll(child, 0o755))
	runGit(t, child, "-c", "init.defaultBranch=main", "init")
	writeFile(t, child, "readme.md", "child v1\n")
	runGit(t, child, "add", "readme.md")
	runGit(t, child, "commit", "-m", "child commit")

	// The parent is not a git repo.
	svc := NewService(parent, Options{})
	require.Empty(t, svc.workingDir, "parent is not a git repo")

	// History delegates to the child repo via the path prefix.
	hist := svc.History("project_a/readme.md", 10)
	require.Len(t, hist, 1)
	require.Equal(t, "child commit", hist[0].Message)

	// Diff delegates too.
	diff, err := svc.FileDiff("project_a/readme.md", hist[0].Hexsha)
	require.NoError(t, err)
	require.NotNil(t, diff)

	// Recents aggregates the child repo's files with a name prefix.
	recents := svc.Recents(30, nil, true, true)
	paths := map[string]bool{}
	for _, r := range recents {
		paths[r.Path] = true
	}
	require.True(t, paths["project_a/readme.md"], "child file is prefixed with the repo name")
}

func TestIntegrationNonRepoNoChildDegrades(t *testing.T) {
	ClearStatusCache()
	ClearRecentFilesCache()

	dir := t.TempDir() // plain dir, no git
	writeFile(t, dir, "loose.md", "hello\n")

	svc := NewService(dir, Options{})
	require.Empty(t, svc.workingDir)

	// History/status/diffs degrade to empty without panicking.
	require.Empty(t, svc.History("loose.md", 10))
	require.Empty(t, svc.Status())
	require.Empty(t, svc.HeadHash())
	require.False(t, svc.IsDirty())

	diff, err := svc.FileDiff("loose.md", "deadbeef")
	require.NoError(t, err)
	require.Nil(t, diff)

	wdiff, err := svc.WorkingDiff("loose.md")
	require.NoError(t, err)
	require.Nil(t, wdiff)

	// Recents falls back to a filesystem walk and finds the loose markdown.
	recents := svc.Recents(30, nil, true, true)
	require.Len(t, recents, 1)
	require.Equal(t, "loose.md", recents[0].Path)
	require.True(t, recents[0].Untracked)
}

func TestIntegrationLastCommitsBatch(t *testing.T) {
	dir := initRepo(t)
	writeFile(t, dir, "x.md", "x\n")
	writeFile(t, dir, "y.md", "y\n")
	runGit(t, dir, "add", "x.md")
	runGit(t, dir, "commit", "-m", "commit x")
	runGit(t, dir, "add", "y.md")
	runGit(t, dir, "commit", "-m", "commit y")

	svc := NewService(dir, Options{})
	batch := svc.LastCommitsBatch([]string{"x.md", "y.md"})
	require.Len(t, batch, 2)
	require.Equal(t, "commit x", batch["x.md"].Message)
	require.Equal(t, "commit y", batch["y.md"].Message)
	// The batch format includes %ae, so author email is populated.
	require.Equal(t, "tester@example.com", batch["x.md"].AuthorEmail)
}

func TestIntegrationRecentsExcludeDir(t *testing.T) {
	ClearStatusCache()
	ClearRecentFilesCache()

	dir := initRepo(t)
	writeFile(t, dir, "keep.md", "keep\n")
	writeFile(t, dir, "node_modules/skip.md", "skip\n")

	svc := NewService(dir, Options{ExcludeDirs: []string{"node_modules"}})
	recents := svc.Recents(30, nil, true, true)
	paths := map[string]bool{}
	for _, r := range recents {
		paths[r.Path] = true
	}
	require.True(t, paths["keep.md"])
	require.False(t, paths["node_modules/skip.md"], "excluded directory is pruned")
}

// An untracked symlink pointing outside the repository must not have its
// target's contents rendered into a synthetic diff. WorkingDiff reaches
// diffUntrackedFile with a path git's status output vouched for, but git
// vouches for the *link*, not for where it points.
func TestIntegrationWorkingDiffUntrackedSymlinkEscapingRoot(t *testing.T) {
	ClearStatusCache()

	dir := initRepo(t)
	writeFile(t, dir, "page.md", "one\n")
	runGit(t, dir, "add", "page.md")
	runGit(t, dir, "commit", "-m", "c")

	outside := t.TempDir()
	if resolved, err := filepath.EvalSymlinks(outside); err == nil {
		outside = resolved
	}
	const canary = "OUT-OF-ROOT-CANARY"
	require.NoError(t, os.WriteFile(filepath.Join(outside, "secret.md"), []byte(canary+"\n"), 0o600))
	require.NoError(t, os.Symlink(filepath.Join(outside, "secret.md"), filepath.Join(dir, "link.md")))

	ClearStatusCache()
	svc := NewService(dir, Options{})
	diff, err := svc.WorkingDiff("link.md")
	require.NoError(t, err)
	if diff != nil {
		require.NotContains(t, diff.RawDiff, canary, "the link target's contents must not appear in the diff")
	}
}

// TestReadsDoNotTouchTheIndex is the regression for the loop the live watcher
// used to feed itself. `git status` refreshes .git/index as a side effect, so
// every status call this service made looked to the file watcher like a repo
// change, which made the browser ask for status again — an endless stream of
// `files changed … .git/index` with nobody editing anything.
//
// The dirty working tree matters: it is the case where git has something to
// refresh, and so the case where an unguarded status definitely rewrites.
func TestReadsDoNotTouchTheIndex(t *testing.T) {
	ClearStatusCache()
	ClearRecentFilesCache()

	dir := initRepo(t)
	writeFile(t, dir, "README.md", "line one\n")
	runGit(t, dir, "add", "README.md")
	runGit(t, dir, "commit", "-m", "initial commit")
	// Leave the tree dirty so a refresh has work to do.
	writeFile(t, dir, "README.md", "line one\nline two\n")

	idx := filepath.Join(dir, ".git", "index")
	before, err := os.Stat(idx)
	require.NoError(t, err)

	svc := NewService(dir, Options{})
	svc.Status()
	ClearStatusCache()
	svc.Status()
	svc.IsDirty()
	svc.HeadHash()
	svc.Recents(10, []string{".md"}, true, false)

	after, err := os.Stat(idx)
	require.NoError(t, err)
	// os.SameFile, not just ModTime: git replaces the index by renaming a new
	// file over it, which changes its inode. A filesystem with coarse mtime
	// granularity could let a real replacement slip past an mtime-only check
	// by landing in the same tick; identity cannot.
	require.True(t, os.SameFile(before, after),
		"reads must not replace .git/index — that is what made the watcher loop")
	require.Equal(t, before.ModTime(), after.ModTime(),
		"reads must not rewrite .git/index — that is what made the watcher loop")
}

// The walk timeout is reached by configuring it down, never by a big tree.
func TestRecentsReportsAWalkCutOffByItsTimeout(t *testing.T) {
	ClearRecentFilesCache()
	t.Cleanup(ClearRecentFilesCache)
	repo := initRepo(t)
	writeFile(t, repo, "untracked.md", "# u\n")

	var reports []WalkReport
	record := func(r WalkReport) { reports = append(reports, r) }
	svc := NewService(repo, Options{WalkTimeout: time.Nanosecond, OnWalk: record})
	svc.Recents(10, nil, true, true)
	require.Equal(t, []WalkReport{{Gitignored: true, TimedOut: true}}, reports)

	// A walk that finishes says so too, which is what clears the banner once
	// the tree has shrunk or the timeout has been raised.
	ClearRecentFilesCache()
	reports = nil
	svc = NewService(repo, Options{WalkTimeout: 10 * time.Second, OnWalk: record})
	got := svc.Recents(10, nil, true, true)
	require.Equal(t, []WalkReport{{Gitignored: true}}, reports)
	require.Len(t, got, 1)
}

// Each walk says which it was, so that one finishing can only take back its
// own timeout: a reader who hides gitignored files runs a walk of their own
// (--exclude-standard), and a parent of several repositories served as one
// project runs one per child. Before, any walk that finished cleared a
// timeout another had hit.
func TestRecentsSaysWhichWalkEachReportIsFor(t *testing.T) {
	ClearRecentFilesCache()
	t.Cleanup(ClearRecentFilesCache)
	var reports []WalkReport
	record := func(r WalkReport) { reports = append(reports, r) }

	repo := initRepo(t)
	svc := NewService(repo, Options{OnWalk: record})
	svc.Recents(10, nil, true, false)
	require.Equal(t, []WalkReport{{Gitignored: false}}, reports)

	parent := t.TempDir()
	for _, name := range []string{"alpha", "beta"} {
		runGit(t, parent, "-c", "init.defaultBranch=main", "init", "-q", name)
	}
	reports = nil
	NewService(parent, Options{OnWalk: record}).Recents(10, nil, true, true)
	require.ElementsMatch(t, []WalkReport{{Dir: "alpha", Gitignored: true}, {Dir: "beta", Gitignored: true}}, reports)
}

// Only a reader's walk is reported. The server's own last-activity warm walks
// too, always with gitignored files, and nobody sees its result as a list: its
// timeouts told a reader who hides gitignored files, whose own walk had
// finished, that their recents were missing documents.
func TestRecentsUnreportedTellsNoOne(t *testing.T) {
	ClearRecentFilesCache()
	t.Cleanup(ClearRecentFilesCache)
	repo := initRepo(t)
	writeFile(t, repo, "untracked.md", "# u\n")
	var reports []WalkReport
	svc := NewService(repo, Options{WalkTimeout: time.Nanosecond, OnWalk: func(r WalkReport) { reports = append(reports, r) }})
	svc.RecentsUnreported(1, nil, true, true)
	require.Empty(t, reports)

	parent := t.TempDir()
	runGit(t, parent, "-c", "init.defaultBranch=main", "init", "-q", "alpha")
	NewService(parent, Options{WalkTimeout: time.Nanosecond, OnWalk: func(r WalkReport) { reports = append(reports, r) }}).
		RecentsUnreported(1, nil, true, true)
	require.Empty(t, reports, "nor a child's walk, delegated to")
}

// A directory gone from one repository changes that repository's recent files
// and no other's, and in daemon mode every served repository shares the one
// cache. Dropping all of it for one repository's `rm -r` threw away the rest.
func TestClearRecentFilesCacheOfDropsOneRepositorysList(t *testing.T) {
	ClearRecentFilesCache()
	t.Cleanup(ClearRecentFilesCache)
	alpha, beta := initRepo(t), initRepo(t)
	writeFile(t, alpha, "a.md", "# a\n")
	writeFile(t, beta, "b.md", "# b\n")
	alphaSvc, betaSvc := NewService(alpha, Options{}), NewService(beta, Options{})
	paths := func(svc *GitService) []string {
		var out []string
		for _, rf := range svc.RecentsUnreported(10, nil, true, true) {
			out = append(out, rf.Path)
		}
		return out
	}
	require.Equal(t, []string{"a.md"}, paths(alphaSvc))
	require.Equal(t, []string{"b.md"}, paths(betaSvc))

	// Both change on disk; only alpha's cached list is dropped. Named the way
	// the watcher names its root, before symlinks are resolved: on macOS
	// t.TempDir lies under /var, which is one.
	writeFile(t, alpha, "a2.md", "# a2\n")
	writeFile(t, beta, "b2.md", "# b2\n")
	ClearRecentFilesCacheOf(alpha)

	require.ElementsMatch(t, []string{"a.md", "a2.md"}, paths(alphaSvc))
	require.Equal(t, []string{"b.md"}, paths(betaSvc), "beta's list is still the cached one")
}

// A directory that is no repository but holds some, served as one project,
// lists its recent files from those of the repositories inside it. Each of
// theirs was cached too, under its own path, so dropping the directory's list,
// which is all its watcher can name, kept theirs, and the next request put the
// old list together again from them.
func TestClearRecentFilesCacheOfADirectoryOfRepositoriesDropsTheirFilesToo(t *testing.T) {
	ClearRecentFilesCache()
	t.Cleanup(ClearRecentFilesCache)
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git binary not available")
	}
	parent := t.TempDir()
	runGit(t, parent, "-c", "init.defaultBranch=main", "init", "-q", "alpha")
	writeFile(t, parent, "alpha/a.md", "# a\n")
	paths := func() []string {
		var out []string
		for _, rf := range NewService(parent, Options{}).RecentsUnreported(10, nil, true, true) {
			out = append(out, rf.Path)
		}
		return out
	}
	require.Equal(t, []string{"alpha/a.md"}, paths())

	writeFile(t, parent, "alpha/a2.md", "# a2\n")
	ClearRecentFilesCacheOf(parent)
	require.ElementsMatch(t, []string{"alpha/a.md", "alpha/a2.md"}, paths())
}

// The untracked walk prunes the configured excluded directories at the git
// level, not only in the post-filter. Without this argv git descends into
// node_modules and every other dependency tree before Vantage throws the
// results away, which is what saturated the disk.
func TestWalkExcludeArgsPrunesConfiguredDirs(t *testing.T) {
	svc := NewService(t.TempDir(), Options{ExcludeDirs: []string{"node_modules", "dist", ".git"}})
	require.Equal(t,
		[]string{"--exclude=.git", "--exclude=dist", "--exclude=node_modules"},
		svc.walkExcludeArgs())
}

// With no configured directories and ignore files off, there is no argv at all;
// the walk is exactly what it was before.
func TestWalkExcludeArgsEmptyWithoutExclusions(t *testing.T) {
	svc := NewService(t.TempDir(), Options{})
	require.Empty(t, svc.walkExcludeArgs())
}

func TestRecentsSubdirectoryIncludesUntrackedFiles(t *testing.T) {
	ClearRecentFilesCache()
	t.Cleanup(ClearRecentFilesCache)

	root := initRepo(t)
	writeFile(t, root, "root.md", "# root\n")
	writeFile(t, root, "other/outside.md", "# outside\n")
	runGit(t, root, "add", "root.md")
	runGit(t, root, "commit", "-m", "initial commit")

	writeFile(t, root, "sub/note.md", "# note\n")
	writeFile(t, root, "sub/nested/deep.md", "# deep\n")

	depth := 0
	svc := NewService(filepath.Join(root, "sub"), Options{WalkMaxDepth: &depth})
	recents := svc.Recents(10, nil, true, true)

	var paths []string
	for _, rf := range recents {
		paths = append(paths, rf.Path)
	}
	require.Equal(t, []string{"note.md"}, paths, "subdirectory untracked files must be converted to repoPath-relative and respect WalkMaxDepth")
	require.True(t, recents[0].Untracked)
}

func TestSpecialFilenamesInStatusRecentsAndBatch(t *testing.T) {
	ClearStatusCache()
	ClearRecentFilesCache()
	t.Cleanup(ClearStatusCache)
	t.Cleanup(ClearRecentFilesCache)

	repo := initRepo(t)
	specials := []string{
		"café-résumé.md",
		"a -> b.md",
		" leading.md",
	}
	for _, name := range specials {
		writeFile(t, repo, name, "# "+name+"\n")
	}
	writeFile(t, repo, "old-name.md", "# old\n")
	runGit(t, repo, "add", "--all")
	runGit(t, repo, "commit", "-m", "add special files")

	// Modify tracked special files and rename one to a name containing " -> ".
	writeFile(t, repo, "a -> b.md", "# modified\n")
	runGit(t, repo, "mv", "old-name.md", "renamed -> target.md")

	// Untracked special files (non-ASCII UTF-8 and leading/trailing spaces).
	writeFile(t, repo, "untracked café.md", "# untracked utf8\n")
	writeFile(t, repo, "untracked space .md", "# untracked space\n")

	// Staged intent-to-add and staged new file with special name.
	writeFile(t, repo, " staged-ita.md", "# ita\n")
	runGit(t, repo, "add", "-N", " staged-ita.md")

	svc := NewService(repo, Options{})

	status := svc.Status()
	require.Equal(t, "modified", status["a -> b.md"], "Status must not split literal ' -> ' in non-rename paths")
	require.Equal(t, "modified", status["renamed -> target.md"], "Status must key the destination path for renames")
	require.NotContains(t, status, "target.md")
	require.NotContains(t, status, "old-name.md")
	require.Equal(t, "untracked", status["untracked café.md"])
	require.Equal(t, "untracked", status["untracked space .md"])
	require.Equal(t, "added", status[" staged-ita.md"])

	batch := svc.LastCommitsBatch(specials)
	for _, name := range specials {
		c, ok := batch[name]
		require.True(t, ok, "LastCommitsBatch must preserve %q", name)
		require.Equal(t, "add special files", c.Message)
	}

	recents := svc.Recents(20, nil, true, true)
	recentPaths := make([]string, 0, len(recents))
	for _, rf := range recents {
		recentPaths = append(recentPaths, rf.Path)
	}
	for _, want := range []string{
		"café-résumé.md",
		"a -> b.md",
		" leading.md",
		"renamed -> target.md",
		"untracked café.md",
		"untracked space .md",
		" staged-ita.md",
	} {
		require.Contains(t, recentPaths, want)
	}
}

func TestDiffIgnoresUserDiffConfig(t *testing.T) {
	ClearStatusCache()
	t.Cleanup(ClearStatusCache)

	repo := initRepo(t)
	writeFile(t, repo, ".gitattributes", "*.md diff=markdown\n")
	writeFile(t, repo, "doc.md", "line 1\n")
	runGit(t, repo, "add", ".gitattributes", "doc.md")
	runGit(t, repo, "commit", "-m", "initial")

	writeFile(t, repo, "doc.md", "line 2\n")
	runGit(t, repo, "add", "doc.md")
	runGit(t, repo, "commit", "-m", "second")
	headSHA := strings.TrimSpace(runGit(t, repo, "rev-parse", "HEAD"))

	writeFile(t, repo, "doc.md", "line 3\n")

	// Configure hostile diff/fsmonitor settings in the repo config.
	runGit(t, repo, "config", "diff.external", "false")
	runGit(t, repo, "config", "diff.markdown.textconv", "false")
	runGit(t, repo, "config", "color.diff", "always")
	runGit(t, repo, "config", "core.fsmonitor", "/nonexistent/fsmonitor-helper")

	svc := NewService(repo, Options{})

	fd, err := svc.FileDiff("doc.md", headSHA)
	require.NoError(t, err)
	require.NotNil(t, fd, "FileDiff must ignore diff.external and diff.markdown.textconv")
	require.NotContains(t, fd.RawDiff, "\x1b[", "FileDiff must disable color.diff=always")
	require.NotEmpty(t, fd.Hunks)

	wd, err := svc.WorkingDiff("doc.md")
	require.NoError(t, err)
	require.NotNil(t, wd, "WorkingDiff must ignore diff.external and diff.markdown.textconv")
	require.NotContains(t, wd.RawDiff, "\x1b[", "WorkingDiff must disable color.diff=always")
	require.NotEmpty(t, wd.Hunks)
}

func TestHistoryFileDiffWorkingDiffLiteralPathspec(t *testing.T) {
	dir := initRepo(t)
	// Path containing git pathspec magic characters (glob range [1-2] that doesn't match "[1-2]").
	special := "docs/[1-2].md"
	writeFile(t, dir, special, "# v1\n")
	runGit(t, dir, "add", "--", special)
	runGit(t, dir, "commit", "-m", "add bracketed doc")

	writeFile(t, dir, special, "# v2\n")

	svc := NewService(dir, Options{})
	hist := svc.History(special, 10)
	require.Len(t, hist, 1, "History must treat pathspec magic characters literally")

	diff, err := svc.FileDiff(special, hist[0].Hexsha)
	require.NoError(t, err)
	require.NotNil(t, diff, "FileDiff must treat pathspec magic characters literally")

	wd, err := svc.WorkingDiff(special)
	require.NoError(t, err)
	require.NotNil(t, wd, "WorkingDiff must treat pathspec magic characters literally")
}

func TestRecentsSkipsVantageWhenIgnoreFilesDisabled(t *testing.T) {
	ClearRecentFilesCache()
	dir := initRepo(t)
	writeFile(t, dir, "readme.md", "# hi\n")
	writeFile(t, dir, ".vantage/inbox/msg.md", "secret\n")

	svc := NewService(dir, Options{UseIgnoreFiles: false})
	recents := svc.Recents(10, []string{".md"}, true, false)
	for _, rf := range recents {
		require.NotContains(t, rf.Path, ".vantage", ".vantage/ must stay out of Recents even with UseIgnoreFiles: false")
	}
}

func TestRecentsNoRepoAppliesShouldSkipWithChildRepos(t *testing.T) {
	ClearRecentFilesCache()
	parent := t.TempDir()
	child := filepath.Join(parent, "child")
	require.NoError(t, os.MkdirAll(child, 0o755))
	runGit(t, child, "init")
	runGit(t, child, "config", "user.email", "t@example.com")
	runGit(t, child, "config", "user.name", "T")
	writeFile(t, child, "a.md", "# a\n")
	runGit(t, child, "add", "a.md")
	runGit(t, child, "commit", "-m", "init")

	writeFile(t, parent, "loose.md", "# loose\n")
	writeFile(t, parent, ".vantage/inbox.md", "# hidden\n")
	writeFile(t, parent, "excluded/skip.md", "# skip\n")

	svc := NewService(parent, Options{
		UseIgnoreFiles: false,
		ExcludeDirs:    []string{"excluded"},
	})
	recents := svc.Recents(10, []string{".md"}, true, false)
	var paths []string
	for _, rf := range recents {
		paths = append(paths, rf.Path)
	}
	require.Contains(t, paths, "loose.md")
	require.NotContains(t, paths, ".vantage/inbox.md")
	require.NotContains(t, paths, "excluded/skip.md")
}

func TestWorkingDiffStagedOnUnbornBranch(t *testing.T) {
	dir := t.TempDir()
	runGit(t, dir, "init")
	runGit(t, dir, "config", "user.email", "t@example.com")
	runGit(t, dir, "config", "user.name", "T")
	writeFile(t, dir, "staged.md", "# staged\n")
	runGit(t, dir, "add", "staged.md")

	svc := NewService(dir, Options{})
	wd, err := svc.WorkingDiff("staged.md")
	require.NoError(t, err)
	require.NotNil(t, wd, "WorkingDiff must return diff for staged file on unborn branch")
	require.NotEmpty(t, wd.Hunks)
}

func TestRecentsCaseInsensitiveMarkdownExtension(t *testing.T) {
	ClearRecentFilesCache()
	dir := initRepo(t)
	writeFile(t, dir, "README.MD", "# upper\n")

	svc := NewService(dir, Options{})
	recents := svc.Recents(10, []string{".md"}, false, false)
	var paths []string
	for _, rf := range recents {
		paths = append(paths, rf.Path)
	}
	require.Contains(t, paths, "README.MD")
}

func TestRecentsCacheKeySeparatesOptionsAndInvalidatesHierarchy(t *testing.T) {
	ClearRecentFilesCache()
	parent := t.TempDir()
	child := filepath.Join(parent, "child")
	require.NoError(t, os.MkdirAll(child, 0o755))
	runGit(t, child, "init")
	runGit(t, child, "config", "user.email", "t@example.com")
	runGit(t, child, "config", "user.name", "T")
	writeFile(t, child, "a.md", "# a\n")
	runGit(t, child, "add", "a.md")
	runGit(t, child, "commit", "-m", "init")
	writeFile(t, child, "skip/b.md", "# b\n")
	writeFile(t, child, ".vantageignore", "ignored.md\n")
	writeFile(t, child, "ignored.md", "# ig\n")

	svcNoExclude := NewService(child, Options{UseIgnoreFiles: false, ExcludeDirs: []string{}})
	r1 := svcNoExclude.Recents(10, []string{".md"}, false, false)
	svcExcluded := NewService(child, Options{UseIgnoreFiles: true, ExcludeDirs: []string{"skip"}})
	r2 := svcExcluded.Recents(10, []string{".md"}, false, false)
	require.NotEqual(t, len(r1), len(r2), "recentsCache must not collide across UseIgnoreFiles/ExcludeDirs")

	// Parent query caches under parent; clearing child must invalidate parent too.
	svcParent := NewService(parent, Options{})
	_ = svcParent.Recents(10, []string{".md"}, false, false)
	ClearRecentFilesCacheOf(child)
	recentFilesCache.mu.Lock()
	_, parentCached := recentFilesCache.m[svcParent.makeRecentsKey(10, []string{".md"}, false, false)]
	recentFilesCache.mu.Unlock()
	require.False(t, parentCached, "clearing child repo must invalidate parent recents cache")
}

func TestRecentsNegativeLimitAndResolveChildRepoDotDot(t *testing.T) {
	ClearRecentFilesCache()
	parent := t.TempDir()
	sibling := filepath.Join(parent, "sibling")
	require.NoError(t, os.MkdirAll(sibling, 0o755))
	runGit(t, sibling, "init")

	root := filepath.Join(parent, "root")
	require.NoError(t, os.MkdirAll(root, 0o755))
	svc := NewService(root, Options{})

	require.Empty(t, svc.Recents(-1, []string{".md"}, false, false))
	child, rel := svc.resolveChildRepo("../sibling/doc.md")
	require.Nil(t, child, "resolveChildRepo must reject .. traversal")
	require.Empty(t, rel)
}
