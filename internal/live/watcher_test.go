package live

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

	"github.com/fsnotify/fsnotify"
	"github.com/stretchr/testify/require"

	"github.com/mschulkind-oss/vantage/internal/config"
	gitsvc "github.com/mschulkind-oss/vantage/internal/git"
	"github.com/mschulkind-oss/vantage/internal/ignore"
	"github.com/mschulkind-oss/vantage/internal/model"
	"github.com/mschulkind-oss/vantage/internal/review"
)

// recordAttr returns the value of the named attribute on rec, or nil if the
// record does not carry it.
func recordAttr(rec slog.Record, key string) any {
	var out any
	rec.Attrs(func(a slog.Attr) bool {
		if a.Key == key {
			out = a.Value.Any()
			return false
		}
		return true
	})
	return out
}

// findRecord returns the first captured record whose message equals msg.
func findRecord(recs []slog.Record, msg string) (slog.Record, bool) {
	for _, r := range recs {
		if r.Message == msg {
			return r, true
		}
	}
	return slog.Record{}, false
}

func TestClassify(t *testing.T) {
	tests := []struct {
		name        string
		path        string
		wantKeep    bool
		wantGitFile bool
	}{
		{"markdown kept", "docs/readme.md", true, false},
		{"markdown uppercase ext", "docs/README.MD", true, false},
		{"non-markdown dropped", "src/main.go", false, false},
		{"txt dropped", "notes.txt", false, false},
		{"git index kept", ".git/index", true, true},
		{"git HEAD kept", ".git/HEAD", true, true},
		{"git MERGE_HEAD kept", ".git/MERGE_HEAD", true, true},
		{"git object dropped", ".git/objects/ab/cdef", false, false},
		{"git refs dropped", ".git/refs/heads/main", false, false},
		{"git config dropped", ".git/config", false, false},
		{"git logs HEAD dropped (too deep)", ".git/logs/HEAD", false, false},
		{"md under .git dropped", ".git/notes.md", false, false},
		{"windows separators", `docs\guide.md`, true, false},
		{"root repository config kept", ".vantage.toml", true, false},
		{"nested repository config dropped", "docs/.vantage.toml", false, false},
		{"config backup dropped", ".vantage.toml.bak", false, false},
		{"other toml dropped", "pyproject.toml", false, false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			keep, isGit := classify(tc.path)
			require.Equal(t, tc.wantKeep, keep, "keep")
			require.Equal(t, tc.wantGitFile, isGit, "isGitState")
		})
	}
}

func TestShouldPruneDir(t *testing.T) {
	matcher := ignore.GetMatcher(t.TempDir(), false) // disabled => ignores nothing
	tests := []struct {
		name string
		rel  string
		want bool
	}{
		{"root not pruned", ".", false},
		{"git top level kept", ".git", false},
		{"git objects pruned", ".git/objects", true},
		{"git refs pruned", ".git/refs", true},
		{"git logs pruned", ".git/logs", true},
		{"normal dir kept", "docs", false},
		{"nested dir kept", "docs/guide", false},
		{"vantage top level kept", ".vantage", false},
		{"vantage inbox kept", ".vantage/inbox", false},
		{"vantage other pruned", ".vantage/reviews", true},
		{"vantage inbox subdir pruned", ".vantage/inbox/sub", true},
		// A repository below the root owns its .git: its state files are not
		// the served repository's, and its objects are hundreds of directories.
		{"nested repo git dir pruned", "alpha/.git", true},
		{"nested repo git objects pruned", "alpha/.git/objects", true},
		{"deeply nested repo git dir pruned", "vendor/lib/.git", true},
		{"nested repo work tree kept", "alpha/docs", false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			require.Equal(t, tc.want, shouldPruneDir(tc.rel, matcher))
		})
	}
}

func TestShouldPruneDirUsesWatcherDefaults(t *testing.T) {
	matcher := ignore.NewMatcherWithDefaults(t.TempDir(), false, "", config.DefaultWatcherIgnoreDefaults)
	for _, rel := range []string{".yolo", ".pi", "node_modules", ".venv", "venv", "target", "build", "dist", ".cache", "__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache", ".tox", ".nox", "worktrees", ".worktrees"} {
		t.Run(rel, func(t *testing.T) {
			require.True(t, shouldPruneDir(rel, matcher))
		})
	}
	require.False(t, shouldPruneDir("docs", matcher))
}

func TestShouldPruneDirWatcherDefaultsCanBeUnignored(t *testing.T) {
	root := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(root, ".vantageignore"), []byte("!target/\n"), 0o644))
	matcher := ignore.NewMatcherWithDefaults(root, true, "", []string{"target/"})

	require.False(t, shouldPruneDir("target", matcher), "workspace negation should restore a default-pruned directory")
}

func TestShouldPruneDirFileNegationDoesNotRestoreParent(t *testing.T) {
	root := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(root, ".vantageignore"), []byte("!target/docs/readme.md\n"), 0o644))
	matcher := ignore.NewMatcherWithDefaults(root, true, "", []string{"target/"})

	// The watcher prunes while traversing directories. A file-level negation
	// cannot help unless the parent directory is unignored too.
	require.True(t, shouldPruneDir("target", matcher))
}

func TestShouldPruneDirUseIgnoreFilesFalseKeepsWatcherDefaults(t *testing.T) {
	root := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(root, ".vantageignore"), []byte("!target/\n"), 0o644))
	matcher := ignore.NewMatcherWithDefaults(root, false, "", []string{"target/"})

	require.True(t, shouldPruneDir("target", matcher), "use_ignore_files=false disables files, not watcher defaults")
}

func TestHandleEventPrunesNewWatcherDefaultDirectory(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, ".yolo")
	require.NoError(t, os.MkdirAll(dir, 0o755))
	w, err := NewWatcher(root, "", nil, nil, false, quietLogger())
	require.NoError(t, err)
	called := false
	w.addWatch = func(string) error {
		called = true
		return nil
	}

	w.handleEvent(fsnotify.Event{Name: dir, Op: fsnotify.Create}, newCoalescer(time.Hour, time.Hour, func([]string) {}))

	require.False(t, called, "new generated directories should not be recursively watched")
}

func TestIsInboxPath(t *testing.T) {
	tests := []struct {
		rel  string
		want bool
	}{
		{".vantage/inbox", true},
		{".vantage/inbox/a.jsonl", true},
		{".vantage/inbox/a.jsonl.consuming", true},
		{".vantage", false},
		{".vantage/reviews", false},
		{".vantage/inboxes", false},
		{"docs/a.md", false},
	}
	for _, tc := range tests {
		require.Equal(t, tc.want, isInboxPath(tc.rel), "rel=%q", tc.rel)
	}
}

func TestShouldPruneDirHonorsIgnore(t *testing.T) {
	root := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(root, ".vantageignore"), []byte("node_modules/\n"), 0o644))
	matcher := ignore.GetMatcher(root, true)

	require.True(t, shouldPruneDir("node_modules", matcher), "ignored dir should prune")
	require.False(t, shouldPruneDir("src", matcher), "non-ignored dir should not prune")
}

func TestAddRecursiveWarnsAndCountsFailedWatchRegistrations(t *testing.T) {
	root := t.TempDir()
	require.NoError(t, os.MkdirAll(filepath.Join(root, "docs"), 0o755))
	var rec levelRecorder
	w, err := NewWatcher(root, "repoX", nil, nil, false, slog.New(&rec), []string{})
	require.NoError(t, err)
	failPath := filepath.Join(root, "docs")
	w.addWatch = func(path string) error {
		if path == failPath {
			return errors.New("permission denied")
		}
		return nil
	}

	added := w.addRecursive(root)
	w.logStartup(added)

	require.Equal(t, 1, added, "root watch should still be counted")
	r, ok := findRecord(rec.records, "watcher: failed to add watch")
	require.True(t, ok, "failed Add must be visible above debug")
	require.Equal(t, slog.LevelWarn, r.Level)
	require.Equal(t, failPath, recordAttr(r, "path"))

	startup, ok := findRecord(rec.records, "watcher started")
	require.True(t, ok)
	require.EqualValues(t, 1, recordAttr(startup, "watched_dirs"))
	require.EqualValues(t, 1, recordAttr(startup, "watch_failed_dirs"))
}

// kqueueEntryVanished is the error fsnotify's kqueue backend returns when an
// entry of the directory it was asked to watch is deleted after the backend
// read the directory and before it stat'ed the entry, word for word as a macOS
// CI runner logged it.
func kqueueEntryVanished(dir, entry string) error {
	gone := filepath.Join(dir, entry)
	return fmt.Errorf("%q: %w", gone, &os.PathError{Op: "lstat", Path: gone, Err: syscall.ENOENT})
}

// On macOS a request to watch a directory fails when a file inside it is
// deleted while the request is being made, though the directory ends up watched
// all the same, and the watcher used to count it as failed and leave it out of
// its record of watched directories. It is asked for again instead, without
// the half-made watch being dropped first, a bounded number of times; and a
// directory that is itself gone is not asked about again.
func TestRegisterWatchTriesAgainWhenAnEntryVanished(t *testing.T) {
	root := t.TempDir()
	docs := filepath.Join(root, "docs")
	require.NoError(t, os.MkdirAll(docs, 0o755))
	var calls []string
	recording := func(fail func(path string) error) *Watcher {
		calls = nil
		w, err := NewWatcher(root, "", nil, nil, false, quietLogger(), []string{})
		require.NoError(t, err)
		w.addWatch = func(path string) error {
			rel, _ := filepath.Rel(root, path)
			calls = append(calls, "add "+filepath.ToSlash(rel))
			return fail(path)
		}
		w.removeWatch = func(path string) {
			rel, _ := filepath.Rel(root, path)
			calls = append(calls, "remove "+filepath.ToSlash(rel))
		}
		return w
	}

	failures := 1
	w := recording(func(path string) error {
		if path == docs && failures > 0 {
			failures--
			return kqueueEntryVanished(docs, "index.lock")
		}
		return nil
	})
	require.Equal(t, 2, w.addRecursive(root))
	require.Equal(t, []string{"add .", "add docs", "add docs"}, calls,
		"dropping the half-made watch would erase kqueue's record that docs exists, and the next change beside it would announce docs as new")
	require.Zero(t, w.watchFailedDirs)
	require.Contains(t, w.dirs, "docs")

	w = recording(func(path string) error {
		if path == docs {
			return kqueueEntryVanished(docs, "index.lock")
		}
		return nil
	})
	require.Equal(t, 1, w.addRecursive(root), "a directory whose entries never hold still is given up on")
	require.Equal(t, []string{"add .", "add docs", "add docs", "add docs"}, calls)
	require.Equal(t, 1, w.watchFailedDirs)
	require.NotContains(t, w.dirs, "docs")

	w = recording(func(path string) error {
		if path == docs {
			require.NoError(t, os.Remove(docs))
			return fmt.Errorf("add %s: %w", docs, syscall.ENOENT)
		}
		return nil
	})
	require.Equal(t, 1, w.addRecursive(root))
	require.Equal(t, []string{"add .", "add docs"}, calls, "the directory itself went, so there is nothing to ask again")
}

func TestAddRecursiveLogsWatchLimitFailuresAsActionableErrors(t *testing.T) {
	root := t.TempDir()
	var rec levelRecorder
	w, err := NewWatcher(root, "repoX", nil, nil, false, slog.New(&rec), []string{})
	require.NoError(t, err)
	w.goos = "linux" // the wording checked below
	w.addWatch = func(string) error { return errors.New("no space left on device") }

	require.Equal(t, 0, w.addRecursive(root))

	r, ok := findRecord(rec.records, "watcher: failed to add watch; inotify watch limit may be reached — live reload will miss changes under this directory; raise fs.inotify.max_user_watches (e.g. sysctl fs.inotify.max_user_watches=524288)")
	require.True(t, ok, "ENOSPC Add failure should include the same actionable limit hint as async watcher errors")
	require.Equal(t, slog.LevelError, r.Level)
}

// On macOS the limit a refused watch reaches is the open-file limit, and the
// log used to send the user to an inotify setting that does not exist there.
func TestWatchLimitLogsNameThePlatformsLimit(t *testing.T) {
	root := t.TempDir()
	var rec levelRecorder
	w, err := NewWatcher(root, "repoX", nil, nil, false, slog.New(&rec), []string{})
	require.NoError(t, err)
	w.goos = "darwin"
	w.addWatch = func(path string) error { return fmt.Errorf("%q: %w", path, syscall.EMFILE) }

	require.Equal(t, 0, w.addRecursive(root))
	w.handleError(fmt.Errorf("kqueue: %w", syscall.EMFILE))

	advice := "every watched file holds one open, so raise it (on macOS, sysctl kern.maxfilesperproc) or list the biggest folders in .vantageignore"
	_, ok := findRecord(rec.records, "watcher: failed to add watch; open-file limit may be reached — live reload will miss changes under this directory; "+advice)
	require.True(t, ok, "records: %v", rec.records)
	_, ok = findRecord(rec.records, "watcher: open-file limit reached — live reload will miss some changes; "+advice)
	require.True(t, ok, "records: %v", rec.records)
}

func TestAddRecursivePrunesWorktrees(t *testing.T) {
	root := t.TempDir()
	require.NoError(t, os.MkdirAll(filepath.Join(root, "docs"), 0o755))

	// Nested worktree with arbitrary directory name
	wt := filepath.Join(root, "arbitrary-wt")
	require.NoError(t, os.MkdirAll(wt, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(wt, ".git"), []byte("gitdir: /elsewhere\n"), 0o644))
	require.NoError(t, os.MkdirAll(filepath.Join(wt, "sub"), 0o755))

	w, err := NewWatcher(root, "repoX", nil, nil, false, quietLogger(), []string{})
	require.NoError(t, err)

	var watched []string
	w.addWatch = func(path string) error {
		rel, _ := filepath.Rel(root, path)
		watched = append(watched, filepath.ToSlash(rel))
		return nil
	}

	added := w.addRecursive(root)
	require.Equal(t, 2, added, "should watch root and docs, but prune worktree and its children")
	require.ElementsMatch(t, []string{".", "docs"}, watched)
}

// A directory of clones served as one project used to watch the inside of every
// clone's .git — object directories, refs, logs — because only the root's .git
// was pruned. Those watches are most of what a parent of many repositories
// registers, and they are what runs the kernel's watch limit out.
func TestAddRecursivePrunesNestedGitDirs(t *testing.T) {
	root := t.TempDir()
	for _, dir := range []string{"alpha/docs", "alpha/.git/objects/ab", "alpha/.git/refs/heads", ".git/objects/cd"} {
		require.NoError(t, os.MkdirAll(filepath.Join(root, dir), 0o755))
	}

	w, err := NewWatcher(root, "repoX", nil, nil, false, quietLogger(), []string{})
	require.NoError(t, err)
	var watched []string
	w.addWatch = func(path string) error {
		rel, _ := filepath.Rel(root, path)
		watched = append(watched, filepath.ToSlash(rel))
		return nil
	}

	w.addRecursive(root)
	require.ElementsMatch(t, []string{".", ".git", "alpha", "alpha/docs"}, watched)
}

// The watcher for the Markdown beside a set of clones stops at every
// repository: each clone has a watcher of its own, and a second one over the
// same tree would double every watch and every push.
func TestAddRecursiveStopsAtRepositoriesWhenAsked(t *testing.T) {
	root := t.TempDir()
	for _, dir := range []string{"alpha/.git", "alpha/docs", "drafts/old/.git", "drafts/old/sub", "drafts/new"} {
		require.NoError(t, os.MkdirAll(filepath.Join(root, dir), 0o755))
	}

	record := func(w *Watcher) *[]string {
		var watched []string
		w.addWatch = func(path string) error {
			rel, _ := filepath.Rel(root, path)
			watched = append(watched, filepath.ToSlash(rel))
			return nil
		}
		return &watched
	}

	control, err := NewWatcher(root, "", nil, nil, false, quietLogger(), []string{})
	require.NoError(t, err)
	all := record(control)
	control.addRecursive(root)
	require.Contains(t, *all, "alpha/docs", "control: by default a nested repository's work tree is watched")

	w, err := NewWatcher(root, "", nil, nil, false, quietLogger(), []string{})
	require.NoError(t, err)
	w.SetStopAtRepos(true)
	watched := record(w)
	w.addRecursive(root)
	require.ElementsMatch(t, []string{".", "drafts", "drafts/new"}, *watched)
}

// A clone made inside the loose project's tree after startup is watched from
// the moment its directory appears, before git has written .git into it. The
// .git arriving is what says the directory is a repository, so that is when
// its watches are dropped.
func TestHandleEventDropsADirectoryThatBecomesARepository(t *testing.T) {
	root := t.TempDir()
	w, err := NewWatcher(root, "", nil, nil, false, quietLogger(), []string{})
	require.NoError(t, err)
	w.SetStopAtRepos(true)
	var removed []string
	w.addWatch = func(string) error { return nil }
	w.removeWatch = func(path string) {
		rel, _ := filepath.Rel(root, path)
		removed = append(removed, filepath.ToSlash(rel))
	}
	co := newCoalescer(time.Hour, time.Hour, func([]string) {})
	defer co.stop()

	clone := filepath.Join(root, "clone")
	require.NoError(t, os.MkdirAll(filepath.Join(clone, "docs"), 0o755))
	w.handleEvent(fsnotify.Event{Name: clone, Op: fsnotify.Create}, co)
	require.Contains(t, w.dirs, "clone/docs")

	require.NoError(t, os.MkdirAll(filepath.Join(clone, ".git"), 0o755))
	w.handleEvent(fsnotify.Event{Name: filepath.Join(clone, ".git"), Op: fsnotify.Create}, co)
	require.NotContains(t, w.dirs, "clone")
	require.NotContains(t, w.dirs, "clone/docs")
	require.ElementsMatch(t, []string{"clone", "clone/docs"}, removed)
}

// `git clone` or `git worktree add` can write .git between the walk's boundary
// check and the moment the directory's watch exists, and a .git made then
// sends no event the watcher can hear. So the check is made again once the
// watch is registered, and a directory that became a repository in between is
// dropped rather than watched for good.
func TestWatchTreeDropsADirectoryThatBecameARepositoryWhileItWasRegistered(t *testing.T) {
	root := t.TempDir()
	clone := filepath.Join(root, "clone")
	require.NoError(t, os.MkdirAll(filepath.Join(clone, "docs"), 0o755))
	w, err := NewWatcher(root, "", nil, nil, false, quietLogger(), []string{})
	require.NoError(t, err)
	w.SetStopAtRepos(true)
	var removed []string
	w.addWatch = func(path string) error {
		if path == clone {
			// git gets there first.
			require.NoError(t, os.MkdirAll(filepath.Join(clone, ".git"), 0o755))
		}
		return nil
	}
	w.removeWatch = func(path string) {
		rel, _ := filepath.Rel(root, path)
		removed = append(removed, filepath.ToSlash(rel))
	}

	w.addRecursive(root)
	require.NotContains(t, w.dirs, "clone")
	require.NotContains(t, w.dirs, "clone/docs", "nothing below a repository is watched")
	require.Equal(t, []string{"clone"}, removed)
}

// `git worktree add` opens .git before it writes "gitdir:" into it, so the
// Create event can find the file empty. The Write that follows is what says
// the directory is a worktree.
func TestHandleEventDropsAWorktreeOnceItsGitFileIsWritten(t *testing.T) {
	root := t.TempDir()
	w, err := NewWatcher(root, "", nil, nil, false, quietLogger(), []string{})
	require.NoError(t, err)
	w.SetStopAtRepos(true)
	w.addWatch = func(string) error { return nil }
	var removed []string
	w.removeWatch = func(path string) {
		rel, _ := filepath.Rel(root, path)
		removed = append(removed, filepath.ToSlash(rel))
	}
	co := newCoalescer(time.Hour, time.Hour, func([]string) {})
	defer co.stop()

	wt := filepath.Join(root, "wt")
	require.NoError(t, os.MkdirAll(filepath.Join(wt, "docs"), 0o755))
	w.handleEvent(fsnotify.Event{Name: wt, Op: fsnotify.Create}, co)
	require.Contains(t, w.dirs, "wt/docs")

	gitFile := filepath.Join(wt, ".git")
	require.NoError(t, os.WriteFile(gitFile, nil, 0o644))
	w.handleEvent(fsnotify.Event{Name: gitFile, Op: fsnotify.Create}, co)
	require.Contains(t, w.dirs, "wt", "an empty .git says nothing yet")

	require.NoError(t, os.WriteFile(gitFile, []byte("gitdir: /main/.git/worktrees/wt\n"), 0o644))
	w.handleEvent(fsnotify.Event{Name: gitFile, Op: fsnotify.Write}, co)
	require.NotContains(t, w.dirs, "wt")
	require.NotContains(t, w.dirs, "wt/docs")
	require.ElementsMatch(t, []string{"wt", "wt/docs"}, removed)
}

// A clone that loses its .git is a plain folder of the loose project again, but
// the loose watcher never watched it and hears nothing from inside it. Rescan
// is how it is told: the directory is watched as though it had just appeared,
// and the Markdown already in it is reported.
func TestRescanWatchesADirectoryThatStoppedBeingARepository(t *testing.T) {
	root := t.TempDir()
	alpha := filepath.Join(root, "alpha")
	require.NoError(t, os.MkdirAll(filepath.Join(alpha, ".git"), 0o755))
	require.NoError(t, os.MkdirAll(filepath.Join(alpha, "docs"), 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(alpha, "docs", "a.md"), []byte("# a\n"), 0o644))
	w, err := NewWatcher(root, "", nil, nil, false, quietLogger(), []string{})
	require.NoError(t, err)
	w.SetStopAtRepos(true)
	w.addWatch = func(string) error { return nil }
	w.addRecursive(root)
	require.NotContains(t, w.dirs, "alpha")

	var reported []string

	// Still a repository: nothing to do.
	w.rescanDir(alpha, func(rel string) { reported = append(reported, rel) })
	require.NotContains(t, w.dirs, "alpha")

	require.NoError(t, os.RemoveAll(filepath.Join(alpha, ".git")))
	w.rescanDir(alpha, func(rel string) { reported = append(reported, rel) })
	require.Contains(t, w.dirs, "alpha")
	require.Contains(t, w.dirs, "alpha/docs")
	require.Equal(t, []string{"alpha/docs/a.md"}, reported)

	// Outside the root, or gone: nothing.
	w.rescanDir(filepath.Join(root, "missing"), func(rel string) { reported = append(reported, rel) })
	w.rescanDir(t.TempDir(), func(rel string) { reported = append(reported, rel) })
	require.Equal(t, []string{"alpha/docs/a.md"}, reported)
}

// A project too big to watch says so where the reader is, not only in the log.
// The limit is configured down rather than reached: a budget of three watches
// over a five-directory tree fails the last two exactly as ENOSPC would.
func TestWatchLimitIsReportedAsADegradation(t *testing.T) {
	root := t.TempDir()
	for _, dir := range []string{"a", "b", "c", "d"} {
		require.NoError(t, os.MkdirAll(filepath.Join(root, dir), 0o755))
	}
	w, err := NewWatcher(root, "big", nil, nil, false, quietLogger(), []string{})
	require.NoError(t, err)
	var reports []model.Degradation
	w.SetDegradedHandler(func(d model.Degradation) { reports = append(reports, d) })
	w.SetWatchLimit(3)
	w.addWatch = func(string) error { return nil }

	require.Equal(t, 3, w.addRecursive(root))
	require.Equal(t, []model.Degradation{
		{Repo: "big", Kind: model.DegradationWatchLimit, Path: "c", Count: 1},
		{Repo: "big", Kind: model.DegradationWatchLimit, Path: "c", Count: 2},
	}, reports, "the first folder that failed, and how many have so far")
}

func TestWatchLimitErrorsFromTheKernelAreReported(t *testing.T) {
	root := t.TempDir()
	w, err := NewWatcher(root, "", nil, nil, false, quietLogger(), []string{})
	require.NoError(t, err)
	var reports []model.Degradation
	w.SetDegradedHandler(func(d model.Degradation) { reports = append(reports, d) })
	w.addWatch = func(string) error { return errors.New("no space left on device") }
	w.addRecursive(root)
	require.Equal(t, []model.Degradation{{Kind: model.DegradationWatchLimit, Path: ".", Count: 1}}, reports)

	// Other failures — a permission error — are not a size problem.
	reports = nil
	w2, err := NewWatcher(root, "", nil, nil, false, quietLogger(), []string{})
	require.NoError(t, err)
	w2.SetDegradedHandler(func(d model.Degradation) { reports = append(reports, d) })
	w2.addWatch = func(string) error { return errors.New("permission denied") }
	w2.addRecursive(root)
	require.Empty(t, reports)
}

// An event-queue overflow (IN_Q_OVERFLOW, governed by fs.inotify.max_queued_events)
// drops some events, but every watch is still in place and live reload goes
// on. It used to be taken for the watch limit, which put up a banner for the
// life of the process saying live reload was off and naming the wrong
// setting.
func TestAnEventOverflowIsNotTheWatchLimit(t *testing.T) {
	root := t.TempDir()
	w, err := NewWatcher(root, "p", nil, nil, false, quietLogger(), []string{})
	require.NoError(t, err)
	var reports []model.Degradation
	w.SetDegradedHandler(func(d model.Degradation) { reports = append(reports, d) })

	w.handleError(fsnotify.ErrEventOverflow)
	w.handleError(fmt.Errorf("read: %w", fsnotify.ErrEventOverflow))
	require.Empty(t, reports)

	// A refused watch that reaches the error channel is still the limit.
	w.handleError(fmt.Errorf("add watch: %w", syscall.ENOSPC))
	require.Equal(t, []model.Degradation{{Repo: "p", Kind: model.DegradationWatchLimit, Count: 1}}, reports)
}

// On macOS and the BSDs, fsnotify's kqueue backend opens a file for every
// watched directory and every file in it, so the watch limit shows up as
// EMFILE rather than ENOSPC. It is the same limit, and reported the same way.
func TestTooManyOpenFilesIsTheWatchLimitWhereEachWatchTakesAFile(t *testing.T) {
	root := t.TempDir()
	w, err := NewWatcher(root, "p", nil, nil, false, quietLogger(), []string{})
	require.NoError(t, err)
	var reports []model.Degradation
	w.SetDegradedHandler(func(d model.Degradation) { reports = append(reports, d) })
	w.addWatch = func(path string) error { return fmt.Errorf("%q: %w", path, syscall.EMFILE) }
	w.addRecursive(root)
	require.Equal(t, []model.Degradation{{Repo: "p", Kind: model.DegradationWatchLimit, Path: ".", Count: 1}}, reports)
}

// --- coalescer / debounce ---

func TestDebounceReady(t *testing.T) {
	base := time.Unix(1000, 0)
	quiet := 100 * time.Millisecond
	cap := time.Second

	tests := []struct {
		name  string
		first time.Time
		last  time.Time
		now   time.Time
		want  bool
	}{
		{"not quiet yet", base, base.Add(50 * time.Millisecond), base.Add(120 * time.Millisecond), false},
		{"quiet elapsed", base, base, base.Add(100 * time.Millisecond), true},
		{"quiet just short", base, base, base.Add(99 * time.Millisecond), false},
		{"cap reached despite activity", base, base.Add(950 * time.Millisecond), base.Add(time.Second), true},
		{"cap just short and active", base, base.Add(950 * time.Millisecond), base.Add(980 * time.Millisecond), false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			require.Equal(t, tc.want, debounceReady(tc.first, tc.last, tc.now, quiet, cap))
		})
	}
}

// fakeClock drives the coalescer deterministically.
type fakeClock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *fakeClock) now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.t
}

func (c *fakeClock) advance(d time.Duration) {
	c.mu.Lock()
	c.t = c.t.Add(d)
	c.mu.Unlock()
}

func TestCoalescerCoalescesBurstIntoOneFlush(t *testing.T) {
	var (
		mu      sync.Mutex
		batches [][]string
	)
	co := newCoalescer(100*time.Millisecond, time.Second, func(p []string) {
		mu.Lock()
		batches = append(batches, p)
		mu.Unlock()
	})
	clk := &fakeClock{t: time.Unix(2000, 0)}
	co.now = clk.now

	// Three rapid adds within the quiet window — same logical timestamp.
	co.add("a.md")
	co.add("b.md")
	co.add("a.md") // duplicate collapses

	// Move time past the quiet period and let the real AfterFunc timer fire.
	clk.advance(150 * time.Millisecond)

	require.Eventually(t, func() bool {
		mu.Lock()
		defer mu.Unlock()
		return len(batches) == 1
	}, time.Second, 5*time.Millisecond)

	mu.Lock()
	defer mu.Unlock()
	got := append([]string(nil), batches[0]...)
	sort.Strings(got)
	require.Equal(t, []string{"a.md", "b.md"}, got, "duplicate paths coalesce")
}

func TestCoalescerMaxWaitForcesFlush(t *testing.T) {
	var (
		mu      sync.Mutex
		flushed bool
	)
	// Tiny quiet, tiny cap so the real timer fires quickly; we keep "activity"
	// alive by re-adding, and assert the cap still forces a flush.
	co := newCoalescer(40*time.Millisecond, 120*time.Millisecond, func(p []string) {
		mu.Lock()
		flushed = true
		mu.Unlock()
	})
	// Steady stream: an add every 20ms keeps resetting the quiet window, but
	// the 120ms cap must still force a flush.
	done := make(chan struct{})
	go func() {
		defer close(done)
		for i := 0; i < 10; i++ {
			co.add("stream.md")
			time.Sleep(20 * time.Millisecond)
		}
	}()
	<-done

	require.Eventually(t, func() bool {
		mu.Lock()
		defer mu.Unlock()
		return flushed
	}, time.Second, 5*time.Millisecond)
}

func TestCoalescerStopDropsPending(t *testing.T) {
	var fired bool
	co := newCoalescer(50*time.Millisecond, time.Second, func([]string) { fired = true })
	co.add("a.md")
	co.stop()
	// add after stop is a no-op.
	co.add("b.md")
	time.Sleep(120 * time.Millisecond)
	require.False(t, fired, "stopped coalescer must not flush")
}

func TestNewWatcherSetsRoot(t *testing.T) {
	root := t.TempDir()
	m := NewManager(quietLogger(), nil)
	w, err := NewWatcher(root, "myrepo", m, nil, false, quietLogger())
	require.NoError(t, err)
	require.Equal(t, filepath.Clean(root), w.root)
	require.Equal(t, "myrepo", w.repoName)
}

// A repository can be retired between the moment its watcher is created and the
// moment Start gets to run — discovered and deleted inside one refresh period.
// Close used to read a nil fsw there, do nothing, and leave Start to watch a
// directory nobody serves any more.
func TestWatcherCloseBeforeStartStopsIt(t *testing.T) {
	w, err := NewWatcher(t.TempDir(), "gone", NewManager(quietLogger(), nil), nil, false, quietLogger())
	require.NoError(t, err)
	require.NoError(t, w.Close())

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- w.Start(ctx) }()

	select {
	case err := <-done:
		// Returns of its own accord, with the context still live: nothing was
		// watched, so there is nothing to wait for.
		require.NoError(t, err)
	case <-time.After(5 * time.Second):
		t.Fatal("Start kept running after Close")
	}
}

func TestWatcherFlushBroadcastsSortedPaths(t *testing.T) {
	root := t.TempDir()
	m := NewManager(quietLogger(), nil)
	c := m.newTestConn(4)

	w, err := NewWatcher(root, "repoX", m, nil, false, quietLogger())
	require.NoError(t, err)

	w.flush([]string{"z.md", "a.md", "m.md"})

	select {
	case data := <-c.send:
		var msg filesChangedMessage
		require.NoError(t, json.Unmarshal(data, &msg))
		require.Equal(t, "files_changed", msg.Type)
		require.Equal(t, "repoX", msg.Repo)
		require.Equal(t, []string{"a.md", "m.md", "z.md"}, msg.Paths)
	default:
		t.Fatal("flush did not broadcast")
	}
}

func TestWatcherFlushEmptyIsNoop(t *testing.T) {
	root := t.TempDir()
	m := NewManager(quietLogger(), nil)
	c := m.newTestConn(1)
	w, err := NewWatcher(root, "", m, nil, false, quietLogger())
	require.NoError(t, err)
	w.flush(nil)
	require.Len(t, c.send, 0)
}

// --- retired changelog protocol is inert ---

// drainMessages empties the test connection's buffered sends and returns the
// decoded messages.
func drainMessages(t *testing.T, c *conn) []map[string]any {
	t.Helper()
	var out []map[string]any
	for {
		select {
		case data := <-c.send:
			var msg map[string]any
			require.NoError(t, json.Unmarshal(data, &msg))
			out = append(out, msg)
		default:
			return out
		}
	}
}

// A saved document carrying a "<!-- changelog -->" block is ordinary prose: the
// retired protocol is neither applied nor warned about. The warning that used to
// fire here was removed because a marker's presence could not distinguish a lost
// turn from one delivered through the inbox seconds later — it fired on every
// save of the document either way, including saves after a successful delivery.
// Only the normal files_changed goes out, and the review is untouched.
func TestWatcherFlushIgnoresChangelogBlock(t *testing.T) {
	root := t.TempDir()
	store := review.NewStore(t.TempDir())
	seedReviewedDoc(t, store, root, "repoX", "docs/a.md", "c1a2b3c4deadbeef")

	// The agent "responded" the retired way: a changelog block in the document,
	// with a bullet that would have resolved to the seeded comment.
	stale := testDoc + "\n<!-- changelog -->\n- [c1a2b3c4] pretended to fix it\n"
	require.NoError(t, os.WriteFile(
		filepath.Join(root, "docs", "a.md"), []byte(stale), 0o644))

	m := NewManager(quietLogger(), nil)
	c := m.newTestConn(8)
	w, err := NewWatcher(root, "repoX", m, store, false, quietLogger())
	require.NoError(t, err)

	w.flush([]string{"docs/a.md"})

	msgs := drainMessages(t, c)
	require.Len(t, msgs, 1, "a changelog block adds no broadcast of its own")
	require.Equal(t, "files_changed", msgs[0]["type"])

	// The bullet was NOT applied: the review is untouched.
	data, err := store.Get("docs/a.md", "repoX")
	require.NoError(t, err)
	require.Len(t, data.Comments, 1)
	require.Empty(t, data.Comments[0].Reactions,
		"the retired protocol must never record a reaction")
}

// --- inbox consumption ---

// seedReviewedDoc writes doc content at rel under root and stores a review for
// it (in repo) with one comment anchored at line 3 of testDoc.
const testDoc = "# Title\n\nBody paragraph text.\n"

func seedReviewedDoc(t *testing.T, store *review.Store, root, repo, rel, commentID string) {
	t.Helper()
	full := filepath.Join(root, filepath.FromSlash(rel))
	require.NoError(t, os.MkdirAll(filepath.Dir(full), 0o755))
	require.NoError(t, os.WriteFile(full, []byte(testDoc), 0o644))
	c := model.NewReviewComment(commentID, "tighten this", 1700000000)
	c.Anchor = &model.CommentAnchor{SourceLine: 3}
	_, err := store.AddComment(rel, repo, c, testDoc)
	require.NoError(t, err)
}

// startWatcher runs w.Start in a goroutine and returns a stop func that
// cancels it and waits for exit.
func startWatcher(t *testing.T, w *Watcher) func() {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		_ = w.Start(ctx)
	}()
	return func() {
		cancel()
		<-done
	}
}

// waitForMessage drains c.send until a message with the wanted type arrives.
func waitForMessage(t *testing.T, c *conn, wantType string) map[string]any {
	t.Helper()
	deadline := time.After(3 * time.Second)
	for {
		select {
		case data := <-c.send:
			var msg map[string]any
			require.NoError(t, json.Unmarshal(data, &msg))
			if msg["type"] == wantType {
				return msg
			}
		case <-deadline:
			t.Fatalf("no %q message arrived", wantType)
		}
	}
}

func TestWatcherStartupLogsInboxState(t *testing.T) {
	// The startup line must spell out the inbox situation so "which inbox is
	// actually being watched" is answerable from the journal — the blind spot
	// that made a delivery into an unwatched directory impossible to diagnose.
	// logStartup is exercised directly (not via Start's goroutine) so the log
	// records are read without racing the event loop.
	t.Run("inbox enabled and present", func(t *testing.T) {
		root := t.TempDir()
		require.NoError(t, os.MkdirAll(review.InboxDir(root), 0o755))
		store := review.NewStore(t.TempDir())
		var rec levelRecorder
		m := NewManager(quietLogger(), nil)
		w, err := NewWatcher(root, "repoX", m, store, false, slog.New(&rec))
		require.NoError(t, err)

		w.logStartup(7)

		r, ok := findRecord(rec.records, "watcher started")
		require.True(t, ok, "startup line must be emitted")
		require.Equal(t, true, recordAttr(r, "inbox_enabled"))
		require.Equal(t, true, recordAttr(r, "inbox_exists"))
		require.Equal(t, review.InboxDir(root), recordAttr(r, "inbox_dir"))
		require.EqualValues(t, 7, recordAttr(r, "watched_dirs"))
	})

	t.Run("inbox disabled and absent", func(t *testing.T) {
		root := t.TempDir()
		var rec levelRecorder
		m := NewManager(quietLogger(), nil)
		w, err := NewWatcher(root, "", m, nil, false, slog.New(&rec))
		require.NoError(t, err)

		w.logStartup(0)

		r, ok := findRecord(rec.records, "watcher started")
		require.True(t, ok, "startup line must be emitted")
		require.Equal(t, false, recordAttr(r, "inbox_enabled"))
		require.Equal(t, false, recordAttr(r, "inbox_exists"))
	})
}

func TestWatcherStartConsumesInboxAndBroadcasts(t *testing.T) {
	root := t.TempDir()
	store := review.NewStore(t.TempDir())
	seedReviewedDoc(t, store, root, "repoX", "docs/a.md", "c1a2b3c4deadbeef")

	// A delivery that landed while the server was down.
	inbox := review.InboxDir(root)
	require.NoError(t, os.MkdirAll(inbox, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(inbox, "docs__a.md.jsonl"),
		[]byte(`{"path":"docs/a.md","id":"c1a2b3c4","summary":"done","nonce":"n1"}`+"\n"), 0o644))

	m := NewManager(quietLogger(), nil)
	c := m.newTestConn(8)
	w, err := NewWatcher(root, "repoX", m, store, false, quietLogger())
	require.NoError(t, err)
	stop := startWatcher(t, w)
	defer stop()

	msg := waitForMessage(t, c, "review_changed")
	require.Equal(t, "repoX", msg["repo"])
	require.Equal(t, "docs/a.md", msg["path"])

	data, err := store.Get("docs/a.md", "repoX")
	require.NoError(t, err)
	require.Len(t, data.Comments[0].Reactions, 1)
	require.Equal(t, "done", data.Comments[0].Reactions[0].Summary)
}

func TestWatcherConsumesInboxFileEvent(t *testing.T) {
	// The inbox dir already exists at startup (so no dir-create event will
	// ever fire); a delivery written later must be consumed purely off its own
	// file event.
	root := t.TempDir()
	store := review.NewStore(t.TempDir())
	seedReviewedDoc(t, store, root, "", "a.md", "c1a2b3c4deadbeef")
	inbox := review.InboxDir(root)
	require.NoError(t, os.MkdirAll(inbox, 0o755))

	m := NewManager(quietLogger(), nil)
	c := m.newTestConn(16)
	w, err := NewWatcher(root, "", m, store, false, quietLogger())
	require.NoError(t, err)
	stop := startWatcher(t, w)
	defer stop()

	// Wait for a probe round-trip first: it proves the event loop is running,
	// which also means the startup inbox sweep has already come up empty — so
	// the delivery below can only land via its own file event.
	probe := filepath.Join(root, "probe.md")
	require.Eventually(t, func() bool {
		require.NoError(t, os.WriteFile(probe, []byte(time.Now().String()), 0o644))
		select {
		case data := <-c.send:
			var msg map[string]any
			require.NoError(t, json.Unmarshal(data, &msg))
			return msg["type"] == "files_changed"
		default:
			return false
		}
	}, 5*time.Second, 150*time.Millisecond)

	require.NoError(t, os.WriteFile(filepath.Join(inbox, "a.md.jsonl"),
		[]byte(`{"path":"a.md","id":"c1a2b3c4","summary":"fixed","nonce":"n1"}`+"\n"), 0o644))
	msg := waitForMessage(t, c, "review_changed")
	require.Equal(t, "a.md", msg["path"])

	data, err := store.Get("a.md", "")
	require.NoError(t, err)
	require.Len(t, data.Comments[0].Reactions, 1)
}

func TestWatcherConsumesInboxCreatedAfterStartup(t *testing.T) {
	root := t.TempDir()
	store := review.NewStore(t.TempDir())
	seedReviewedDoc(t, store, root, "", "a.md", "c1a2b3c4deadbeef")

	m := NewManager(quietLogger(), nil)
	c := m.newTestConn(16)
	w, err := NewWatcher(root, "", m, store, false, quietLogger())
	require.NoError(t, err)
	stop := startWatcher(t, w)
	defer stop()

	// Prove the event loop is live before creating the inbox, otherwise the
	// mkdir below could race the initial watch registration. The probe itself
	// races it, so keep touching the file until an event round-trips.
	probe := filepath.Join(root, "probe.md")
	require.Eventually(t, func() bool {
		require.NoError(t, os.WriteFile(probe, []byte(time.Now().String()), 0o644))
		select {
		case data := <-c.send:
			var msg map[string]any
			require.NoError(t, json.Unmarshal(data, &msg))
			return msg["type"] == "files_changed"
		default:
			return false
		}
	}, 5*time.Second, 150*time.Millisecond)

	// The .vantage/inbox dir did not exist at startup; its creation plus a
	// delivery must still be seen and consumed.
	inbox := review.InboxDir(root)
	require.NoError(t, os.MkdirAll(inbox, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(inbox, "a.md.jsonl"),
		[]byte(`{"path":"a.md","id":"c1a2b3c4","summary":"fixed","nonce":"n1"}`+"\n"), 0o644))

	msg := waitForMessage(t, c, "review_changed")
	require.Equal(t, "", msg["repo"])
	require.Equal(t, "a.md", msg["path"])

	data, err := store.Get("a.md", "")
	require.NoError(t, err)
	require.Len(t, data.Comments[0].Reactions, 1)

	// The consumed delivery file is gone.
	require.Eventually(t, func() bool {
		ents, err := os.ReadDir(inbox)
		return err == nil && len(ents) == 0
	}, 3*time.Second, 10*time.Millisecond)
}

// A document that merely discusses the retired protocol — this project's own
// design docs among them — is ordinary prose, whether or not it is under review.
// TestWatcherFlushIgnoresChangelogBlock covers the reviewed case; nothing about
// the marker is inspected anymore, so there is no gate left to test here.

// TestGitStateDidChangeOnlyOnDifferentContent covers the gate that keeps a
// `git status` from waking every open browser. git refreshes .git/index by
// writing a fresh file and renaming it into place, and it does that even when
// the bytes are identical — which is an fsnotify Write either way.
func TestGitStateDidChangeOnlyOnDifferentContent(t *testing.T) {
	root := t.TempDir()
	require.NoError(t, os.MkdirAll(filepath.Join(root, ".git"), 0o755))
	idx := filepath.Join(root, ".git", "index")
	require.NoError(t, os.WriteFile(idx, []byte("state-one"), 0o644))

	w, err := NewWatcher(root, "", nil, nil, false, slog.New(slog.DiscardHandler))
	require.NoError(t, err)
	w.seedGitStateFingerprints()

	// The rewrite git actually performs: same content, new file.
	require.NoError(t, os.WriteFile(idx, []byte("state-one"), 0o644))
	require.False(t, w.gitStateDidChange(".git/index"), "identical content is not a state change")

	require.NoError(t, os.WriteFile(idx, []byte("state-two"), 0o644))
	require.True(t, w.gitStateDidChange(".git/index"), "different content is a state change")
	require.False(t, w.gitStateDidChange(".git/index"), "and is only reported once")

	// A file that is gone differs from any content, so it still reports.
	require.NoError(t, os.Remove(idx))
	require.True(t, w.gitStateDidChange(".git/index"))
}

// TestGitStateDidChangeUnseenFile guards the seeding: a state file that was not
// there at startup (MERGE_HEAD during a merge) must report on first sight.
func TestGitStateDidChangeUnseenFile(t *testing.T) {
	root := t.TempDir()
	require.NoError(t, os.MkdirAll(filepath.Join(root, ".git"), 0o755))
	w, err := NewWatcher(root, "", nil, nil, false, slog.New(slog.DiscardHandler))
	require.NoError(t, err)
	w.seedGitStateFingerprints()

	require.NoError(t, os.WriteFile(filepath.Join(root, ".git", "MERGE_HEAD"), []byte("abc\n"), 0o644))
	require.True(t, w.gitStateDidChange(".git/MERGE_HEAD"))
}

// TestWatcherDropsUnchangedGitStateEvent is the same gate seen from the event
// loop: a Write on an unchanged .git/index reaches the coalescer as nothing,
// while a real edit still does.
func TestWatcherDropsUnchangedGitStateEvent(t *testing.T) {
	root := t.TempDir()
	require.NoError(t, os.MkdirAll(filepath.Join(root, ".git"), 0o755))
	idx := filepath.Join(root, ".git", "index")
	require.NoError(t, os.WriteFile(idx, []byte("same"), 0o644))

	w, err := NewWatcher(root, "", nil, nil, false, slog.New(slog.DiscardHandler))
	require.NoError(t, err)
	// .git/index is heard through the watch on .git, as it is when running.
	w.addWatch = func(string) error { return nil }
	w.addRecursive(root)
	w.seedGitStateFingerprints()

	var flushed []string
	co := newCoalescer(time.Hour, time.Hour, func(p []string) { flushed = append(flushed, p...) })
	defer co.stop()

	require.NoError(t, os.WriteFile(idx, []byte("same"), 0o644))
	w.handleEvent(fsnotify.Event{Name: idx, Op: fsnotify.Write}, co)

	w.mu.Lock()
	dropped := w.stats.droppedSameFP
	w.mu.Unlock()
	require.Equal(t, 1, dropped, "unchanged rewrite should be counted as dropped")

	require.NoError(t, os.WriteFile(idx, []byte("different"), 0o644))
	w.handleEvent(fsnotify.Event{Name: idx, Op: fsnotify.Write}, co)

	w.mu.Lock()
	kept := w.stats.kept
	w.mu.Unlock()
	require.Equal(t, 1, kept, "a real state change is kept")
}

// Changes counts flushed change batches, which is the signal the server's
// activity warm reads to decide whether a repository needs walking again. An
// empty batch is a no-op and must not advance it.
func TestWatcherChangesCountsFlushedBatches(t *testing.T) {
	root := t.TempDir()
	m := NewManager(quietLogger(), nil)
	w, err := NewWatcher(root, "repoX", m, nil, false, quietLogger())
	require.NoError(t, err)

	require.Zero(t, w.Changes())
	w.flush(nil)
	require.Zero(t, w.Changes(), "an empty batch is not a change")

	w.flush([]string{"a.md"})
	w.flush([]string{"b.md"})
	require.Equal(t, uint64(2), w.Changes())
}

func TestWatcherActivityHandler(t *testing.T) {
	gitsvc.ClearRecentFilesCache()
	t.Cleanup(gitsvc.ClearRecentFilesCache)

	root := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(root, "a.md"), []byte("# a\n"), 0o644))
	svc := gitsvc.NewService(root, gitsvc.Options{})
	recents := func() []string {
		var out []string
		for _, rf := range svc.RecentsUnreported(10, nil, true, true) {
			out = append(out, rf.Path)
		}
		return out
	}
	require.Equal(t, []string{"a.md"}, recents())

	m := NewManager(quietLogger(), nil)
	w, err := NewWatcher(root, "repoX", m, nil, false, quietLogger())
	require.NoError(t, err)

	// A nil handler is a safe no-op.
	w.flush([]string{"a.md"})
	require.Equal(t, uint64(1), w.Changes())

	type call struct {
		repo    string
		changes uint64
		recents []string
		current uint64
	}
	var calls []call
	w.SetActivityHandler(func(repo string, changes uint64) {
		// Calling w.Changes() here also verifies w.mu is not held.
		calls = append(calls, call{
			repo:    repo,
			changes: changes,
			recents: recents(),
			current: w.Changes(),
		})
	})

	// Empty and .vantage.toml-only flushes do not invoke the handler.
	w.flush(nil)
	require.Empty(t, calls)
	w.flush([]string{".vantage.toml"})
	require.Empty(t, calls)
	require.Equal(t, uint64(2), w.Changes())

	// Markdown write: cache is cleared before the handler runs.
	require.NoError(t, os.WriteFile(filepath.Join(root, "b.md"), []byte("# b\n"), 0o644))
	w.flush([]string{"b.md"})
	require.Len(t, calls, 1)
	require.Equal(t, "repoX", calls[0].repo)
	require.Equal(t, uint64(3), calls[0].changes)
	require.Equal(t, uint64(3), calls[0].current)
	require.ElementsMatch(t, []string{"a.md", "b.md"}, calls[0].recents)

	// Removed directory: invokes handler with monotonic change count.
	w.flush([]string{"docs/"})
	require.Len(t, calls, 2)
	require.Equal(t, "repoX", calls[1].repo)
	require.Equal(t, uint64(4), calls[1].changes)
	require.Equal(t, uint64(4), calls[1].current)

	// .git state change: invokes handler with monotonic change count.
	w.flush([]string{".git/HEAD"})
	require.Len(t, calls, 3)
	require.Equal(t, "repoX", calls[2].repo)
	require.Equal(t, uint64(5), calls[2].changes)
	require.Equal(t, uint64(5), calls[2].current)

	// Resetting to nil is a safe no-op.
	w.SetActivityHandler(nil)
	w.flush([]string{"c.md"})
	require.Len(t, calls, 3)
	require.Equal(t, uint64(6), w.Changes())
}

func TestCoalescerStopWaitsForInFlightEmit(t *testing.T) {
	entered := make(chan struct{})
	release := make(chan struct{})
	var afterStop atomic.Bool
	var stopped atomic.Bool

	co := newCoalescer(10*time.Millisecond, time.Second, func([]string) {
		close(entered)
		<-release
		if stopped.Load() {
			afterStop.Store(true)
		}
	})
	co.add("a.md")
	<-entered

	done := make(chan struct{})
	go func() {
		co.stop()
		stopped.Store(true)
		close(done)
	}()

	time.Sleep(30 * time.Millisecond)
	close(release)
	<-done
	require.False(t, afterStop.Load(), "stop() must wait for in-flight emit to finish")
}

func TestWatcherKeepsDotDotPrefixFilenameAndPrunesWorktreeWhenStopAtReposFalse(t *testing.T) {
	root := t.TempDir()
	m := NewManager(quietLogger(), nil)
	w, err := NewWatcher(root, "repo", m, nil, false, quietLogger())
	require.NoError(t, err)
	// stopAtRepos is false by default.
	require.False(t, w.stopAtRepos)

	var flushed []string
	var mu sync.Mutex
	co := newCoalescer(time.Hour, time.Hour, func(p []string) {
		mu.Lock()
		flushed = append(flushed, p...)
		mu.Unlock()
	})
	defer co.stop()

	// ..notes.md must not be dropped as outside root.
	w.handleEvent(fsnotify.Event{Name: filepath.Join(root, "..notes.md"), Op: fsnotify.Write}, co)
	co.mu.Lock()
	_, ok := co.pending["..notes.md"]
	co.mu.Unlock()
	require.True(t, ok, "..notes.md must be kept, not dropped as outside root")

	// Live git worktree add (.git file with gitdir:) must be pruned even when stopAtRepos == false.
	wtDir := filepath.Join(root, "wt")
	require.NoError(t, os.MkdirAll(wtDir, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(wtDir, ".git"), []byte("gitdir: /tmp/main/.git/worktrees/wt\n"), 0o644))
	w.mu.Lock()
	w.dirs["wt"] = struct{}{}
	w.mu.Unlock()

	w.handleEvent(fsnotify.Event{Name: filepath.Join(wtDir, ".git"), Op: fsnotify.Write}, co)
	w.mu.Lock()
	_, stillWatched := w.dirs["wt"]
	w.mu.Unlock()
	require.False(t, stillWatched, "live worktree must be pruned even when stopAtRepos == false")
}

func TestWatcherForgetDirDecrementsWatchedCount(t *testing.T) {
	root := t.TempDir()
	m := NewManager(quietLogger(), nil)
	w, err := NewWatcher(root, "repo", m, nil, false, quietLogger())
	require.NoError(t, err)

	w.mu.Lock()
	w.dirs["a"] = struct{}{}
	w.dirs["a/b"] = struct{}{}
	w.dirs["c"] = struct{}{}
	w.watched = 3
	w.mu.Unlock()

	gone := w.forgetDir("a")
	require.Equal(t, []string{"a", "a/b"}, gone)
	w.mu.Lock()
	require.Equal(t, 1, w.watched)
	w.mu.Unlock()
}
