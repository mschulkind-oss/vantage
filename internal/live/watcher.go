package live

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	iofs "io/fs"
	"log/slog"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"slices"
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/fsnotify/fsnotify"

	"github.com/mschulkind-oss/vantage/internal/config"
	fssvc "github.com/mschulkind-oss/vantage/internal/fs"
	gitsvc "github.com/mschulkind-oss/vantage/internal/git"
	"github.com/mschulkind-oss/vantage/internal/ignore"
	"github.com/mschulkind-oss/vantage/internal/model"
	"github.com/mschulkind-oss/vantage/internal/perf"
	"github.com/mschulkind-oss/vantage/internal/repoconfig"
	"github.com/mschulkind-oss/vantage/internal/review"
)

const (
	// quietPeriod is how long the watcher waits after the last change before
	// broadcasting, to coalesce rapid bursts (e.g. a branch switch).
	quietPeriod = 100 * time.Millisecond
	// maxWait caps the total batch window so a steady stream of changes still
	// flushes within a bounded time.
	maxWait = 1 * time.Second
	// heartbeatInterval is how often watcher stats are logged so a silently
	// dead inotify thread is visible in the journal.
	heartbeatInterval = 60 * time.Second
	// Inbox retries are independent of the filesystem loop: a missed event,
	// failed watch or slow tree walk must not strand a committed response.
	inboxRetryInterval = 5 * time.Second
)

// gitStateFiles are the one-level .git files whose changes signal a repo-state
// change (commit, merge, checkout, rebase) even when no .md content changed.
var gitStateFiles = map[string]struct{}{
	"index":            {},
	"HEAD":             {},
	"MERGE_HEAD":       {},
	"REBASE_HEAD":      {},
	"CHERRY_PICK_HEAD": {},
}

// classify decides whether a repo-relative path (slash-separated) is relevant
// for live reload. It returns keep=true for Markdown files, for one-level .git
// state files, and for the repository's own `.vantage.toml`, and
// isGitState=true only for the .git state files. Ignore filtering is applied
// separately by the Watcher (classify is pure for testability).
//
// `.vantage.toml` is kept at the root only, which is the one place anything
// reads it: the viewer rescans its planning index when it changes. A copy
// further down — `docs/.vantage.toml` — configures nothing, so it stays dropped.
// Every consumer of the push sees the path; none clears a cache for it.
func classify(rel string) (keep bool, isGitState bool) {
	norm := filepath.ToSlash(rel)
	parts := strings.Split(norm, "/")

	// Only one-level .git state files (.git/<state>) are relevant; deeper
	// paths like .git/logs/HEAD are pruned from the watch set and never kept.
	if len(parts) == 2 && parts[0] == ".git" {
		_, ok := gitStateFiles[parts[1]]
		return ok, ok
	}
	if norm == repoconfig.FileName {
		return true, false
	}
	if strings.HasSuffix(strings.ToLower(norm), ".md") {
		return true, false
	}
	return false, false
}

// shouldPruneDir reports whether a directory (repo-relative, slash-separated)
// should be excluded from the recursive watch set. The .git subtree is pruned
// except for its immediate top level (so one-level state files remain watched);
// a nested repository's .git is pruned whole;
// .vantage is pruned except for its inbox (so review deliveries generate
// events even though the dir is always-ignored elsewhere); ignored/excluded
// directories are pruned via the ignore matcher.
func shouldPruneDir(rel string, matcher *ignore.Matcher) bool {
	norm := filepath.ToSlash(rel)
	if norm == "." || norm == "" {
		return false
	}
	parts := strings.Split(norm, "/")
	// Keep ".git" itself (depth 1) so its state files generate events; prune
	// anything deeper under .git (objects, refs, logs, …).
	if parts[0] == ".git" {
		return len(parts) > 1
	}
	// A .git anywhere below the root belongs to a repository nested inside this
	// one — a clone in a directory of clones, a vendored checkout. Nothing reads
	// its state files (classify keeps only the root's), and its objects, refs
	// and logs are hundreds of directories per repository: watching them is
	// what used to run a parent of many clones out of inotify watches.
	if slices.Contains(parts[1:], ".git") {
		return true
	}
	// Keep ".vantage" and its inbox — checked before the matcher, which
	// always-ignores the dir. Anything deeper is vantage-owned state the
	// watcher has no business in.
	if parts[0] == ".vantage" {
		return len(parts) > 1 && norm != review.InboxRel
	}
	if matcher != nil && matcher.IsIgnored(norm, true) {
		return true
	}
	return false
}

// isInboxPath reports whether a repo-relative slash path is the review inbox
// directory or anything inside it. Inbox events trigger consumption instead of
// the files_changed pipeline (classify would drop them: they are not Markdown).
func isInboxPath(rel string) bool {
	return rel == review.InboxRel || strings.HasPrefix(rel, review.InboxRel+"/")
}

// Watcher recursively watches a repository for Markdown and git-state changes,
// coalesces them, invalidates caches, consumes review inbox deliveries, and
// broadcasts files_changed messages through a Manager.
type Watcher struct {
	root     string
	repoName string

	manager *Manager
	store   *review.Store
	matcher *ignore.Matcher
	logger  *slog.Logger

	// mu guards fsw, closed and stats.
	mu sync.Mutex
	// fsw is assigned by Start and read by Close. Both take mu: a Watcher is
	// started from one goroutine and closed from another (Shutdown, or the
	// refresh loop retiring its repository), and those two can overlap.
	fsw *fsnotify.Watcher
	// addWatch registers one directory. It is normally fsw.Add and is replaceable
	// in tests so failed registrations can be exercised without exhausting
	// inotify.
	addWatch func(string) error
	// removeWatch drops one directory's watch. Nil means fsw.Remove; tests
	// replace it to observe which watches are dropped.
	removeWatch func(string)
	// stopAtRepos makes every repository below the root a boundary the watch
	// set never enters; see [Watcher.SetStopAtRepos].
	stopAtRepos bool
	// onDegraded, when set, hears every watch the system's watch limit
	// refused; see [Watcher.SetDegradedHandler].
	onDegraded func(model.Degradation)
	// onActivity, when set, hears every activity-relevant flush (Markdown,
	// removed directories, or .git state) after the recent-files cache is
	// cleared; see [Watcher.SetActivityHandler].
	onActivity func(repo string, changes uint64)
	// watchLimit, when positive, caps how many watches this watcher registers;
	// see [Watcher.SetWatchLimit]. watched counts the ones it has.
	watchLimit int
	watched    int
	// limitFailures counts watches refused by the watch limit, and
	// firstLimitPath is the repo-relative folder the first one was for.
	limitFailures  int
	firstLimitPath string
	// dirs is every directory with a registered watch, by repo-relative slash
	// path, the root excepted. It is what lets a Rename or Remove event be told
	// apart as a directory going away, which by then can no longer be stat'ed.
	dirs map[string]struct{}
	// removedDirs is the directories most recently removed while watched — not
	// renamed — by repo-relative slash path, the newest last, less those a later
	// rename has cleared ([Watcher.forgetRemoved]). It is what tells the last
	// event from a file that was in one apart from an event from a renamed
	// directory's stale watch; see [Watcher.lastWordOfRemoved].
	removedDirs []string
	// closed records a Close that arrived before Start. Without it that Close
	// found a nil fsw, did nothing, and left the watcher running for the life
	// of the process — a repository retired in the same breath as it was
	// discovered would have kept watching a directory that is gone.
	closed bool
	stats  watcherStats
	// loggedStats is the same counters as they were at the previous heartbeat,
	// so logHeartbeat can log the delta while stats keep counting for the
	// watcher's lifetime (see [Watcher.Stats]).
	loggedStats watcherStats
	// changes counts flushed change batches over the watcher's lifetime. The
	// server's activity warm reads it to tell whether anything has happened in a
	// repository since its last recompute, so a quiet repository is not walked.
	changes uint64
	// watchFailedDirs is the lifetime count of directories whose watch could not
	// be registered. It makes startup and heartbeat logs honest when the watcher
	// is only partially armed.
	watchFailedDirs int
	// gitStateFP is the last content fingerprint seen for each watched .git
	// state file, keyed by repo-relative slash path. It is what lets the
	// watcher tell a real repo-state change from a rewrite that changed
	// nothing: `git status` refreshes .git/index by writing a whole new file
	// and renaming it over the old one, and it does that even when the bytes
	// come out identical. Every such rewrite is an fsnotify Write, so without
	// this gate any tool on the machine running `git status` — an editor's git
	// panel polling every second, an agent, a shell — reloads every open
	// browser for nothing.
	gitStateFP map[string]string
	// stamps is the size and modification time of each content path, by
	// repo-relative slash path, as they were at the last event kept for it. It
	// is what tells an attribute change that left the contents alone apart
	// from one that did not; see [Watcher.attributesOnly].
	stamps map[string]fileStamp
	// rescan carries the directories [Watcher.Rescan] hands the event loop.
	rescan chan string
	// inboxWake coalesces delivery notifications for the independent worker.
	inboxWake chan struct{}
	// goos is the platform whose limits the log's advice names: runtime.GOOS,
	// which tests replace to pin one platform's wording on any host.
	goos string
	// files, when set, is the budget of open files this watcher shares with
	// every other in the process; see [Watcher.SetFileBudget]. charged is what
	// it has charged to it for each directory's entries, by repo-relative slash
	// path ("." for the root, which also holds a file for itself), and ownFiles
	// what it holds open for itself.
	files    *FileBudget
	charged  map[string]int
	ownFiles int
}

// watcherStats count the watcher's events over its lifetime; logHeartbeat logs
// the delta since the previous heartbeat so that interval's traffic is visible.
type watcherStats struct {
	eventsTotal    int
	kept           int
	droppedExt     int
	droppedIgnore  int
	droppedOutside int
	droppedSameFP  int
	droppedStale   int
	droppedAttrib  int
}

// NewWatcher constructs a Watcher rooted at the repository at root. repoName is
// echoed in broadcast payloads (empty for single-repo mode). store consumes
// review inbox deliveries; it may be nil to disable that. useIgnoreFiles
// toggles .vantageignore/user-ignore pruning.
// If logger is nil the default slog logger is used.
func NewWatcher(root, repoName string, mgr *Manager, store *review.Store, useIgnoreFiles bool, logger *slog.Logger, watcherIgnoreDefaults ...[]string) (*Watcher, error) {
	if logger == nil {
		logger = slog.Default()
	}
	abs, err := filepath.Abs(root)
	if err != nil {
		return nil, err
	}
	defaults := config.DefaultWatcherIgnoreDefaults
	if len(watcherIgnoreDefaults) > 0 {
		defaults = watcherIgnoreDefaults[0]
	}
	return &Watcher{
		root:       filepath.Clean(abs),
		repoName:   repoName,
		manager:    mgr,
		store:      store,
		matcher:    ignore.GetMatcherWithDefaults(abs, useIgnoreFiles, defaults),
		logger:     logger.With("component", "watcher", "repo", repoName),
		gitStateFP: map[string]string{},
		stamps:     map[string]fileStamp{},
		charged:    map[string]int{},
		dirs:       map[string]struct{}{},
		rescan:     make(chan string, 16),
		inboxWake:  make(chan struct{}, 1),
		goos:       runtime.GOOS,
	}, nil
}

// RepoName is the project name the watcher reports under.
func (w *Watcher) RepoName() string { return w.repoName }

// Rescan asks the running watcher to watch dir, a directory below its root, as
// though it had just been created, reporting the Markdown already inside it.
// It is for a directory that has stopped being a repository while the loose
// project's watcher, which never entered it, heard nothing from inside: the
// server calls it when it retires a clone that lost its .git
// (docs/reference/serve-clones-directory.md §4.2). It does not block; a request the
// loop has no room for is dropped and logged.
func (w *Watcher) Rescan(dir string) {
	select {
	case w.rescan <- dir:
	default:
		w.logger.Warn("watcher: too many directories to rescan at once; skipping one", "path", dir)
	}
}

// rescanDir is [Watcher.Rescan]'s work, run on the event loop: dir is watched
// afresh, and found hears each content path already in it, unless dir is
// outside the root, gone, pruned, already watched, or still a boundary.
func (w *Watcher) rescanDir(dir string, found func(rel string)) {
	rel, err := filepath.Rel(w.root, dir)
	if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return
	}
	if info, err := os.Stat(dir); err != nil || !info.IsDir() {
		return
	}
	if gitsvc.IsWorktree(dir) || (w.stopAtRepos && gitsvc.IsRepoBoundary(dir)) || shouldPruneDir(rel, w.matcher) {
		return
	}
	w.mu.Lock()
	_, watched := w.dirs[filepath.ToSlash(rel)]
	w.mu.Unlock()
	if watched {
		return
	}
	w.watchTree(dir, found)
}

// SetStopAtRepos makes every repository below the root — a directory holding a
// .git directory, or a linked worktree — a boundary the watch set never enters,
// including one that becomes a repository while the watcher runs. It is set for
// the project holding the Markdown beside a directory of clones, whose clones
// each have a watcher of their own (docs/reference/serve-clones-directory.md §4.1).
// Call it before Start.
func (w *Watcher) SetStopAtRepos(stop bool) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.stopAtRepos = stop
}

// SetDegradedHandler registers fn to hear, as a [model.Degradation], every
// watch the system's watch limit refuses — the case where live reload silently
// misses changes, which used to reach only the log. Each call carries the first
// folder refused and the count so far. Call it before Start.
func (w *Watcher) SetDegradedHandler(fn func(model.Degradation)) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.onDegraded = fn
}

// SetActivityHandler registers fn to hear every activity-relevant flush
// (Markdown writes, removed directories, or .git state changes) after the
// watcher advances its change count and clears the repository's recent-files
// cache. Call it before Start.
func (w *Watcher) SetActivityHandler(fn func(repo string, changes uint64)) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.onActivity = fn
}

// SetWatchLimit caps the watches this watcher registers at n (0, the default,
// means no cap of its own): the ones past it fail the way the kernel's
// ENOSPC does, and are reported the same way. It is how a test reaches the
// watch limit without building a tree big enough to exhaust the real one.
// Call it before Start.
func (w *Watcher) SetWatchLimit(n int) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.watchLimit = n
}

// SetFileBudget makes the watcher charge the files its watches hold open to b,
// which it shares with every other watcher given b, and refuse a directory whose
// files would overspend it, the way [Watcher.SetWatchLimit] refuses one (see
// [FileBudget]). Call it before Start.
func (w *Watcher) SetFileBudget(b *FileBudget) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.files = b
}

// errWatchBudget is what a registration past [Watcher.SetWatchLimit] or its
// [FileBudget] fails with. It wraps ENOSPC — what inotify says when the real
// limit is reached — so everything that recognizes one recognizes the other.
var errWatchBudget = fmt.Errorf("watch budget spent: %w", syscall.ENOSPC)

// Start begins watching. It adds the recursive watch set, then runs the event
// loop until ctx is canceled or Close is called. Start blocks; run it in its
// own goroutine.
func (w *Watcher) Start(ctx context.Context) error {
	fsw, err := fsnotify.NewWatcher()
	if err != nil {
		return err
	}
	w.mu.Lock()
	if w.closed {
		w.mu.Unlock()
		_ = fsw.Close()
		return nil
	}
	w.fsw = fsw
	w.addWatch = fsw.Add
	if w.files != nil {
		w.files.add(watcherOwnFiles)
		w.ownFiles = watcherOwnFiles
	}
	w.mu.Unlock()
	// Start returns only once fsw is closed, and every file with it.
	defer w.releaseAllFiles()

	ctx, cancel := context.WithCancel(ctx)
	var inboxDone sync.WaitGroup
	if w.store != nil {
		inboxDone.Add(1)
		go func() {
			defer inboxDone.Done()
			w.runInbox(ctx)
		}()
	}
	defer func() {
		cancel()
		inboxDone.Wait()
	}()

	added := w.addRecursive(w.root)
	w.seedGitStateFingerprints()
	w.logStartup(added)

	out := make(chan []string, 1)
	co := newCoalescer(quietPeriod, maxWait, func(paths []string) {
		select {
		case out <- paths:
		case <-ctx.Done():
		}
	})

	heartbeat := time.NewTicker(heartbeatInterval)
	defer heartbeat.Stop()

	errs := w.fsw.Errors
	for {
		select {
		case <-ctx.Done():
			co.stop()
			_ = w.fsw.Close()
			return ctx.Err()

		case paths := <-out:
			w.flush(paths)

		case ev, ok := <-w.fsw.Events:
			if !ok {
				co.stop()
				return nil
			}
			w.handleEvent(ev, co)

		case err, ok := <-errs:
			if !ok {
				errs = nil
				continue
			}
			w.handleError(err)

		case dir := <-w.rescan:
			w.rescanDir(dir, func(found string) {
				w.mu.Lock()
				w.stats.kept++
				w.mu.Unlock()
				co.add(found)
			})

		case <-heartbeat.C:
			w.logHeartbeat()
		}
	}
}

// Close stops watching and releases the inotify handle. It is safe to call once
// Start has returned, to unblock a running Start (which also closes on ctx
// cancellation), and before Start — a Start that runs afterwards returns
// immediately without watching anything.
func (w *Watcher) Close() error {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.closed = true
	if w.fsw == nil {
		return nil
	}
	return w.fsw.Close()
}

// addRecursive walks dir and adds a watch for every surviving directory,
// pruning the .git subtree (except its top level) and ignored directories.
// fsnotify is not recursive, so each directory is added individually. Returns
// the number of directories added.
func (w *Watcher) addRecursive(dir string) int {
	return w.watchTree(dir, nil)
}

// watchTree is [Watcher.addRecursive], also handing found every kept content
// path it walks past — the Markdown files already inside a directory that has
// just appeared.
//
// Those files produce no event of their own. A directory moved into the tree
// arrives whole, as a single Create, and a file written into a new directory
// before its watch exists is never seen by inotify at all. So the walk that
// registers the watches is the only thing that can report them. The watch on a
// directory is registered before the walk reads its entries, so a file written
// in between is found by one or the other, and the coalescer folds the two.
func (w *Watcher) watchTree(dir string, found func(rel string)) int {
	added := 0
	_ = filepath.WalkDir(dir, func(path string, d iofs.DirEntry, err error) error {
		if err != nil {
			// Unreadable entries (permissions, races) are skipped, not fatal.
			if d != nil && d.IsDir() {
				return iofs.SkipDir
			}
			return nil
		}
		if !d.IsDir() {
			if found != nil {
				if rel, relErr := filepath.Rel(w.root, path); relErr == nil {
					if rel = filepath.ToSlash(rel); w.isContent(rel) {
						found(rel)
					}
				}
			}
			return nil
		}
		if path != w.root && (gitsvc.IsWorktree(path) || (w.stopAtRepos && gitsvc.IsRepoBoundary(path))) {
			return iofs.SkipDir
		}
		rel, relErr := filepath.Rel(w.root, path)
		if relErr != nil {
			return nil
		}
		if shouldPruneDir(rel, w.matcher) {
			return iofs.SkipDir
		}
		if addErr := w.registerWatch(path); addErr != nil {
			w.logAddWatchFailure(path, addErr)
			return nil
		}
		// A .git that git wrote between the check above and the watch's
		// registration sent no event this watch could hear, so the check is
		// made again now that anything later will be heard.
		if w.stopAtRepos && path != w.root && gitsvc.IsRepoBoundary(path) {
			gone := w.forgetDir(filepath.ToSlash(rel))
			for _, dir := range gone {
				w.unregisterWatch(filepath.Join(w.root, filepath.FromSlash(dir)))
			}
			w.releaseFiles(gone...)
			return iofs.SkipDir
		}
		added++
		return nil
	})
	return added
}

// handleEvent classifies an fsnotify event and either feeds the coalescer a
// kept repo-relative path or, for newly created directories, extends the watch
// set. Removed paths are dropped from accounting by classify.
func (w *Watcher) handleEvent(ev fsnotify.Event, co *coalescer) {
	w.mu.Lock()
	w.stats.eventsTotal++
	w.mu.Unlock()

	if w.fromUnwatchedDir(ev.Name) && !w.lastWordOfRemoved(ev) {
		// A watch on a file that has outlived its directory's: on macOS and the
		// BSDs, a renamed directory's files go on reporting under the old name
		// (see [Watcher.fromUnwatchedDir]). The watch is dropped as well, which
		// gives back the file it holds open. A removed directory's file saying
		// that it is gone too is kept, even when the directory was heard first.
		w.unregisterWatch(ev.Name)
		w.countEntry(ev.Name, -1)
		w.mu.Lock()
		w.stats.droppedStale++
		w.mu.Unlock()
		return
	}
	switch {
	case ev.Has(fsnotify.Create):
		// kqueue has opened the new entry, to watch it.
		w.countEntry(ev.Name, 1)
	case ev.Has(fsnotify.Remove) || ev.Has(fsnotify.Rename):
		// kqueue has dropped the entry's watch, and closed its file.
		w.countEntry(ev.Name, -1)
	}

	// A .git appearing is a directory becoming a repository — `git clone` or
	// `git worktree add` into the tree. When repositories are boundaries, the
	// watches registered under it before git got that far are dropped. A
	// worktree's .git is a file git opens before it writes "gitdir:" into it,
	// so its Create can find it empty, and the Write after is what counts.
	if (ev.Has(fsnotify.Create) || ev.Has(fsnotify.Write)) && filepath.Base(ev.Name) == ".git" {
		parent := filepath.Dir(ev.Name)
		if rel, relErr := filepath.Rel(w.root, parent); relErr == nil && rel != "." && (gitsvc.IsWorktree(parent) || (w.stopAtRepos && gitsvc.IsRepoBoundary(parent))) {
			gone := w.forgetDir(filepath.ToSlash(rel))
			for _, dir := range gone {
				w.unregisterWatch(filepath.Join(w.root, filepath.FromSlash(dir)))
			}
			w.releaseFiles(gone...)
			w.logger.Debug("watcher: directory became a repository; no longer watched", "path", rel)
			return
		}
	}

	// Newly created directories must be added to the (non-recursive) watch set,
	// and the Markdown already inside one reported: nothing else will report it.
	if ev.Has(fsnotify.Create) {
		if info, err := os.Stat(ev.Name); err == nil && info.IsDir() {
			rel, relErr := filepath.Rel(w.root, ev.Name)
			if relErr == nil && !shouldPruneDir(rel, w.matcher) {
				w.watchTree(ev.Name, func(found string) {
					w.mu.Lock()
					w.stats.kept++
					w.mu.Unlock()
					co.add(found)
				})
				// A .vantage or inbox dir appearing after startup may already
				// hold deliveries written before its watch existed.
				if norm := filepath.ToSlash(rel); norm == ".vantage" || isInboxPath(norm) {
					w.requestInbox()
				}
			}
			return
		}
	}

	rel, err := filepath.Rel(w.root, ev.Name)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		w.mu.Lock()
		w.stats.droppedOutside++
		w.mu.Unlock()
		return
	}
	rel = filepath.ToSlash(rel)

	// A watched directory renamed away yields no file paths at all: its files
	// move without an event of their own. It is reported as a removed directory
	// instead, so a consumer holding paths under it can drop them. A removed
	// one is reported the same way, and its files are pushed as well, each by
	// the event of its own removal, which can arrive after the directory's (see
	// [Watcher.lastWordOfRemoved]). The old name can no longer be stat'ed, so
	// the watch set is what says it was a directory.
	if ev.Has(fsnotify.Rename) || ev.Has(fsnotify.Remove) {
		if gone := w.forgetDir(rel); len(gone) > 0 {
			if ev.Has(fsnotify.Rename) {
				// inotify watches follow the inode, and fsnotify names each event
				// by the path it registered, so the watches below a renamed
				// directory would go on reporting its old name. Dropping them
				// lets the new name's Create register them afresh. A removed
				// directory's watches are gone already.
				for _, dir := range gone {
					w.unregisterWatch(filepath.Join(w.root, filepath.FromSlash(dir)))
				}
				// All but the files directly inside the renamed directory: kqueue
				// keeps those open under their old names, until each is dropped
				// as an event from an unwatched directory or the watcher stops.
				w.releaseFiles(slices.DeleteFunc(gone, func(dir string) bool { return dir == rel })...)
				w.forgetRemoved(rel)
			} else {
				w.rememberRemoved(rel)
				w.releaseFiles(gone...)
			}
			if top, _, _ := strings.Cut(rel, "/"); top == ".git" || top == ".vantage" {
				// git's and Vantage's own state: no consumer holds a path there.
				return
			}
			w.mu.Lock()
			w.stats.kept++
			w.mu.Unlock()
			w.logger.Debug("watcher event kept: directory gone", "op", ev.Op.String(), "path", rel)
			co.add(rel + removedDirSuffix)
			return
		}
	}

	// Inbox traffic is consumed immediately; it never enters the coalesced
	// files_changed flow. Consumption's own renames and deletes re-trigger
	// this path, each a cheap pass over an empty directory.
	if isInboxPath(rel) {
		w.mu.Lock()
		w.stats.kept++
		w.mu.Unlock()
		w.logger.Debug("watcher inbox event", "op", ev.Op.String(), "path", rel)
		w.requestInbox()
		return
	}

	keep, isGitState := classify(rel)
	if !keep {
		w.mu.Lock()
		w.stats.droppedExt++
		w.mu.Unlock()
		return
	}
	// A .git state file whose contents are byte-for-byte what they were is not
	// a state change, however many times it is rewritten.
	if isGitState && !w.gitStateDidChange(rel) {
		w.mu.Lock()
		w.stats.droppedSameFP++
		w.mu.Unlock()
		w.logger.Debug("watcher event dropped: git state file rewritten unchanged", "path", rel)
		return
	}
	// Ignore filtering applies to .md content paths. The .git state files and
	// the repository's own config are never user-ignored: they are not content,
	// and a rule meant to hide documents must not stop the viewer hearing that
	// its configuration changed.
	if w.matcher != nil && !strings.HasPrefix(rel, ".git/") && rel != repoconfig.FileName && w.matcher.IsIgnored(rel, false) {
		w.mu.Lock()
		w.stats.droppedIgnore++
		w.mu.Unlock()
		return
	}
	if !isGitState && w.attributesOnly(ev, rel) {
		w.mu.Lock()
		w.stats.droppedAttrib++
		w.mu.Unlock()
		w.logger.Debug("watcher event dropped: attributes changed, contents did not", "path", rel)
		return
	}

	w.mu.Lock()
	w.stats.kept++
	w.mu.Unlock()
	w.logger.Debug("watcher event kept", "op", ev.Op.String(), "path", rel)
	co.add(rel)
}

// fileStamp is what [Watcher.attributesOnly] compares: a file's size and
// modification time, in nanoseconds. The zero value is a file that is not
// there.
type fileStamp struct {
	size    int64
	modTime int64
}

// attributesOnly reports whether ev, an event for the content path rel,
// changed nothing but rel's attributes, and records rel's size and
// modification time either way.
//
// An attribute change alone is a Chmod event, and something other than an
// edit makes most of them: Spotlight on macOS, backup and antivirus tools,
// anything that sets an extended attribute. fsnotify warns about them, and
// pushing each one reloaded the document for nothing. Not every one can be
// dropped, though. On macOS and the BSDs a file emptied by truncation reports
// an attribute change and nothing else, since the kernel truncates a file by
// setting its attributes, and kqueue says so with NOTE_ATTRIB alone. So a
// Chmod event is dropped only when the size and modification time are what
// they were at the last event kept for rel, and one for a file with no event
// kept yet is kept. A truncation that changes the size also changes the
// modification time, as any change to the contents does.
func (w *Watcher) attributesOnly(ev fsnotify.Event, rel string) bool {
	var now fileStamp
	if info, err := os.Stat(filepath.Join(w.root, filepath.FromSlash(rel))); err == nil {
		now = fileStamp{size: info.Size(), modTime: info.ModTime().UnixNano()}
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	before, seen := w.stamps[rel]
	if now == (fileStamp{}) {
		delete(w.stamps, rel)
	} else {
		w.stamps[rel] = now
	}
	return ev.Op == fsnotify.Chmod && seen && before == now
}

// flush processes a coalesced change set: invalidate caches and broadcast
// files_changed.
func (w *Watcher) flush(batch []string) {
	if len(batch) == 0 {
		return
	}
	changes := w.noteChange()
	paths, removedDirs := splitBatch(batch)
	removedDirs = w.stillAbsent(removedDirs)

	// Every cache below is shared by all the repositories a daemon serves,
	// and a push changes only its own repository's entries.
	gitsvc.ClearStatusCacheOf(w.root)

	// A directory that went away takes its Markdown with it, so which
	// directories hold Markdown has changed although no .md path was pushed.
	hasMarkdown := len(removedDirs) > 0
	hasGitState := false
	for _, p := range paths {
		if strings.HasSuffix(strings.ToLower(p), ".md") {
			hasMarkdown = true
		}
		if _, isState := classify(p); isState {
			hasGitState = true
		}
	}
	if hasMarkdown {
		fssvc.ClearMarkdownDirCacheUnder(w.root)
	}
	// The recent files are cached for half a minute, since working them out
	// reads git's log. A commit or a checkout changes them, a Markdown file
	// written is the newest of them, and a directory that went takes every
	// recent file in it along: the list the viewer refetches on this push
	// would still be the one from before it, and the viewer refetches only on
	// a push, so it would show that list until something else changed. Each
	// changes this repository's list alone, and in daemon mode every served
	// repository shares the cache, so only this one's is dropped. Dropping all
	// of it on every commit anywhere made each push a fresh walk of every
	// repository a tab had open: 7,060 lists over a second in one week.
	if hasGitState || hasMarkdown {
		gitsvc.ClearRecentFilesCacheOf(w.root)
		w.logger.Debug("cleared this repository's recent-files cache", "git_state", hasGitState, "paths", len(paths), "removed_dirs", len(removedDirs))
		w.mu.Lock()
		fn := w.onActivity
		w.mu.Unlock()
		if fn != nil {
			fn(w.repoName, changes)
		}
	}

	msg := filesChangedMessage{Type: "files_changed", Paths: paths, RemovedDirs: removedDirs}
	if w.repoName != "" {
		msg.Repo = w.repoName
	}
	w.logger.Info("files changed", "count", len(paths), "removed_dirs", len(removedDirs))
	w.manager.Broadcast(msg)
}

// Changes returns how many change batches this watcher has flushed. It is
// monotonic for the watcher's lifetime.
func (w *Watcher) Changes() uint64 {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.changes
}

// Stats returns this watcher's lifetime counters as an anonymized snapshot,
// safe to read while the event loop runs. Repos is 1: one watcher serves one
// repository, and the server sums Stats across watchers for the perf report.
// WatchedDirs counts the currently registered directories (the root included),
// so it falls when directories are forgotten as well as rises when new ones are
// watched. The counters are cumulative, unlike the per-heartbeat log.
func (w *Watcher) Stats() perf.WatcherStats {
	w.mu.Lock()
	defer w.mu.Unlock()
	return perf.WatcherStats{
		Repos:           1,
		WatchedDirs:     len(w.dirs) + 1,
		WatchFailedDirs: w.watchFailedDirs,
		EventsTotal:     w.stats.eventsTotal,
		Kept:            w.stats.kept,
		DroppedExt:      w.stats.droppedExt,
		DroppedIgnore:   w.stats.droppedIgnore,
		DroppedOutside:  w.stats.droppedOutside,
		DroppedSameFP:   w.stats.droppedSameFP,
		DroppedStale:    w.stats.droppedStale,
		DroppedAttrib:   w.stats.droppedAttrib,
	}
}

// noteChange records one flushed change batch and returns the updated count.
func (w *Watcher) noteChange() uint64 {
	w.mu.Lock()
	w.changes++
	changes := w.changes
	w.mu.Unlock()
	return changes
}

// stillAbsent keeps the removed directories that are still gone. A directory
// renamed to a name another rename has just taken can be heard under that new
// name as well, as `mv docs/a docs/b` followed by `mv docs/c docs/a` in one
// window: `docs/a` is then removed and present at once. Whatever is under it
// now was not moved away, and reporting it as removed would hide the new
// location of the files under it from every consumer that holds their old one.
func (w *Watcher) stillAbsent(dirs []string) []string {
	kept := dirs[:0]
	for _, dir := range dirs {
		info, err := os.Stat(filepath.Join(w.root, filepath.FromSlash(dir)))
		if err == nil && info.IsDir() {
			continue
		}
		kept = append(kept, dir)
	}
	return kept
}

// removedDirSuffix marks a removed directory in the coalescer's batch, whose
// entries are plain strings. A file path never ends in "/", so the mark cannot
// collide with one, and a directory that goes away twice inside one window is
// folded like any repeated path.
const removedDirSuffix = "/"

// splitBatch separates a coalesced batch into its file paths and its removed
// directories, each sorted and never nil. A removed directory inside another
// removed directory is dropped: `rm -rf docs/old` removes `docs/old/sub` first,
// and naming both says nothing the outer one does not.
func splitBatch(batch []string) (paths, removedDirs []string) {
	paths, removedDirs = []string{}, []string{}
	for _, p := range batch {
		if dir, ok := strings.CutSuffix(p, removedDirSuffix); ok {
			removedDirs = append(removedDirs, dir)
		} else {
			paths = append(paths, p)
		}
	}
	sort.Strings(paths)
	sort.Strings(removedDirs)

	outer := removedDirs[:0]
	for _, dir := range removedDirs {
		inside := false
		for _, o := range outer {
			if strings.HasPrefix(dir, o+"/") {
				inside = true
				break
			}
		}
		if !inside {
			outer = append(outer, dir)
		}
	}
	return paths, outer
}

// filesChangedMessage is the broadcast payload for a coalesced change set.
//
// RemovedDirs names each watched directory that was renamed away or removed,
// by the path it had: everything a consumer holds under it is gone. It is
// omitted when empty, so the message older consumers know is unchanged. A path
// in Paths may lie under a removed directory — a file deleted along with it, or
// one written after the directory was replaced within the window — so a
// consumer drops the directories first and then refreshes each path, whose own
// answer says which it was.
//
// Each content file of a directory that is removed is named in Paths as well,
// however late its removal is heard (see [Watcher.lastWordOfRemoved]), so a
// consumer that reads only Paths still hears of it. A renamed directory's files
// are not: they move without an event of their own, and RemovedDirs is the only
// report of them. Both the planning index and the viewer read it. The viewer
// reloads a document or folder on screen that lay inside a removed directory,
// or, when the pushes it handles together name the Markdown under the
// directory's new name, takes the reader there (frontend/src/lib/removedDirs.ts)
// and asks for the document's review to be filed under its new path
// (POST /review/move). That a file of a renamed directory is never named here
// under its old path is what tells the viewer a renamed document from a
// deleted one.
type filesChangedMessage struct {
	Type        string   `json:"type"`
	Repo        string   `json:"repo,omitempty"`
	Paths       []string `json:"paths"`
	RemovedDirs []string `json:"removed_dirs,omitempty"`
}

// reviewChangedMessage mirrors the server's review_changed push so inbox
// deliveries and API commands look identical to the browser. Repo is
// intentionally not omitempty: the frontend matches it against its current
// repo, and the single-repo sentinel is the empty string, not an absent key.
type reviewChangedMessage struct {
	Type string `json:"type"`
	Repo string `json:"repo"`
	Path string `json:"path"`
}

// (A changelog_ignored push used to live here: the watcher scanned every saved
// .md for a retired-protocol changelog marker and warned that the agent's
// response was lost. It was removed because presence of a marker is not
// evidence of a lost turn — the same warning fired whether the response was
// dropped or delivered perfectly through the inbox seconds later, so it could
// never answer the question it asked. The frontend now derives "an agent is
// working on this document" from files_changed + unanswered comments instead,
// which is a claim the available signals actually support.)

// logStartup emits the watcher's startup line, spelling out the inbox
// situation so "which inbox is actually being watched" is answerable from the
// journal alone. This is the log whose absence made a review delivery that
// landed in an unwatched directory impossible to diagnose: without it, a repo
// that consumes no inbox and a repo whose inbox is watched-but-empty look
// identical. inbox_enabled is whether consumption runs at all (a nil store
// disables it); inbox_dir is the absolute path an agent must write into for
// this repo; inbox_exists is whether that directory is present right now.
func (w *Watcher) logStartup(watchedDirs int) {
	inboxDir := review.InboxDir(w.root)
	inboxExists := false
	if _, err := os.Stat(inboxDir); err == nil {
		inboxExists = true
	}
	w.mu.Lock()
	failedDirs := w.watchFailedDirs
	w.mu.Unlock()
	w.logger.Info("watcher started",
		"root", w.root,
		"watched_dirs", watchedDirs,
		"watch_failed_dirs", failedDirs,
		"inbox_enabled", w.store != nil,
		"inbox_dir", inboxDir,
		"inbox_exists", inboxExists,
	)
}

// requestInbox wakes delivery consumption without blocking filesystem events.
func (w *Watcher) requestInbox() {
	if w.store == nil {
		return
	}
	select {
	case w.inboxWake <- struct{}{}:
	default:
	}
}

// runInbox consumes at startup, on notifications and periodically. Its worker
// is joined by Start: retiring a repository never leaves an inbox consumer behind.
func (w *Watcher) runInbox(ctx context.Context) {
	ticker := time.NewTicker(inboxRetryInterval)
	defer ticker.Stop()
	heartbeat := time.NewTicker(heartbeatInterval)
	defer heartbeat.Stop()
	w.logger.Info("inbox worker started", "inbox_dir", review.InboxDir(w.root),
		"retry_interval_ms", inboxRetryInterval.Milliseconds())
	w.consumeInbox()
	for {
		select {
		case <-ctx.Done():
			return
		case <-w.inboxWake:
			w.consumeInbox()
		case <-ticker.C:
			w.consumeInbox()
		case <-heartbeat.C:
			w.logger.Info("inbox worker heartbeat", "inbox_dir", review.InboxDir(w.root))
		}
	}
}

// consumeInbox drains the repo's review inbox and pushes review_changed for
// every document a delivery mutated, so open browsers reload that review.
// Only the independent inbox worker runs it; missing/empty inboxes are cheap.
func (w *Watcher) consumeInbox() {
	if w.store == nil {
		return
	}
	for _, p := range w.store.ConsumeInbox(w.root, w.repoName) {
		w.logger.Info("review: consumed inbox delivery", "path", p)
		w.manager.Broadcast(reviewChangedMessage{Type: "review_changed", Repo: w.repoName, Path: p})
	}
}

// seedGitStateFingerprints records the current contents of every watched .git
// state file, so the first event after startup is compared against reality
// rather than against nothing. Without it the first `git status` of the session
// always looks like a change.
func (w *Watcher) seedGitStateFingerprints() {
	for name := range gitStateFiles {
		rel := ".git/" + name
		fp := w.fingerprint(rel)
		w.mu.Lock()
		w.gitStateFP[rel] = fp
		w.mu.Unlock()
	}
}

// gitStateDidChange reports whether the .git state file at rel (repo-relative,
// slash-separated) holds different bytes than the last time it was looked at,
// recording the new fingerprint either way. An unreadable file — deleted, or
// caught mid-rename — fingerprints as empty, which differs from any real
// content and so errs towards broadcasting.
func (w *Watcher) gitStateDidChange(rel string) bool {
	fp := w.fingerprint(rel)
	w.mu.Lock()
	defer w.mu.Unlock()
	prev, seen := w.gitStateFP[rel]
	w.gitStateFP[rel] = fp
	return !seen || prev != fp
}

// fingerprint hashes the file at the repo-relative path rel. A missing or
// unreadable file yields "". The files this is used on are git's own state
// files: HEAD and friends are a line long, and .git/index is a few tens of KB
// in a typical repo, so hashing one is cheaper than the WebSocket broadcast and
// the round of API calls it saves.
func (w *Watcher) fingerprint(rel string) string {
	f, err := os.Open(filepath.Join(w.root, filepath.FromSlash(rel)))
	if err != nil {
		return ""
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return ""
	}
	return hex.EncodeToString(h.Sum(nil))
}

// addAttempts is how many times [Watcher.registerWatch] asks for one
// directory's watch while each failure is only a missing path under a directory
// that is still there (see [entryVanished]).
const addAttempts = 3

func (w *Watcher) registerWatch(path string) error {
	w.mu.Lock()
	overBudget := w.watchLimit > 0 && w.watched >= w.watchLimit
	w.mu.Unlock()
	if overBudget {
		return errWatchBudget
	}
	if !w.chargeFiles(path) {
		return errWatchBudget
	}
	// A request that fails leaves its charge in place: on kqueue it can leave
	// the directory's files open, and they stay open until the watcher stops.
	err := w.add(path)
	for attempt := 1; attempt < addAttempts && entryVanished(path, err); attempt++ {
		// The directory is asked for again as it stands, without dropping what
		// the failed request left behind: on kqueue that is a watch on the
		// directory which only needs claiming (see [entryVanished]). Dropping it
		// first also erased the backend's record that the directory exists, which
		// a new request does not restore, so the next change beside it announced
		// it as created, and its whole subtree was walked and pushed again.
		w.logger.Debug("watcher: a path went missing while a directory was being watched; asking again", "path", path, "error", err)
		err = w.add(path)
	}
	if err != nil {
		return err
	}
	w.mu.Lock()
	w.watched++
	w.mu.Unlock()
	if rel, relErr := filepath.Rel(w.root, path); relErr == nil && rel != "." {
		w.mu.Lock()
		w.dirs[filepath.ToSlash(rel)] = struct{}{}
		w.mu.Unlock()
	}
	return nil
}

// chargeFiles charges the files watching the directory at path holds open to
// the watcher's [FileBudget], and reports whether they fit; with no budget they
// always do. kqueue holds a file open for each entry of a watched directory,
// and for the directory itself, which is an entry of its parent's except at the
// root. So a directory costs its entries, and the root one more.
func (w *Watcher) chargeFiles(path string) bool {
	if w.files == nil {
		return true
	}
	entries, _ := os.ReadDir(path)
	n := len(entries)
	rel := "."
	if r, err := filepath.Rel(w.root, path); err == nil {
		rel = filepath.ToSlash(r)
	}
	if rel == "." {
		n++
	}
	if !w.files.take(n) {
		return false
	}
	w.mu.Lock()
	w.charged[rel] += n
	w.mu.Unlock()
	return true
}

// countEntry charges one more file, or one fewer when delta is -1, to the
// directory holding the entry at name: an entry kqueue has started or stopped
// watching since its directory's watch was registered.
func (w *Watcher) countEntry(name string, delta int) {
	if w.files == nil {
		return
	}
	rel, err := filepath.Rel(w.root, name)
	if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return
	}
	dir := path.Dir(filepath.ToSlash(rel))
	w.mu.Lock()
	defer w.mu.Unlock()
	if delta < 0 && w.charged[dir] == 0 {
		return
	}
	w.charged[dir] += delta
	if delta > 0 {
		w.files.add(delta)
	} else {
		w.files.give(-delta)
	}
}

// releaseFiles gives back to the budget everything charged for each of dirs,
// directories whose watches are gone.
func (w *Watcher) releaseFiles(dirs ...string) {
	if w.files == nil {
		return
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	for _, dir := range dirs {
		w.files.give(w.charged[dir])
		delete(w.charged, dir)
	}
}

// releaseAllFiles gives back everything this watcher charged, once it has
// stopped and closed its kqueue.
func (w *Watcher) releaseAllFiles() {
	if w.files == nil {
		return
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	total := w.ownFiles
	for _, n := range w.charged {
		total += n
	}
	w.files.give(total)
	clear(w.charged)
	w.ownFiles = 0
}

// add asks for one directory's watch, once.
func (w *Watcher) add(path string) error {
	switch {
	case w.addWatch != nil:
		return w.addWatch(path)
	case w.fsw == nil:
		return errors.New("watcher is not started")
	default:
		return w.fsw.Add(path)
	}
}

// entryVanished reports whether err, from asking to watch the directory at
// path, is a missing path while the directory itself is still there.
//
// On macOS and the BSDs that is an entry inside the directory going away in the
// middle of the request. fsnotify's kqueue backend registers the directory,
// reads its entries, and then stats each one it read, and it fails the whole
// request when one was deleted in between: git's index.lock, an editor's
// temporary file, the probe file `git init` writes into .git. The directory is
// watched all the same, since the backend keeps the registration, and the
// deletion that failed the request is itself a change to the directory, which
// makes the backend read it again and watch every entry it had not reached,
// announcing each as created, so the Markdown among them is pushed once as
// changed although it is not. So a second request, which finds the directory
// already watched and returns at once, is all that is missing. Before one was
// made, the failure cost only the watcher's own record of the directory: it was
// logged and counted as failed, and left out of [Watcher.dirs], so it was never
// reported as removed when it went.
//
// On Linux inotify never reads the directory, so a missing path is the
// directory's own, and one that is there again is simply watched afresh.
func entryVanished(path string, err error) bool {
	if err == nil || !errors.Is(err, iofs.ErrNotExist) {
		return false
	}
	info, statErr := os.Lstat(path)
	return statErr == nil && info.IsDir()
}

// fromUnwatchedDir reports whether the event path name lies in a directory
// below the root that is not watched, and is not itself a watched directory.
//
// Such an event comes from a watch that has outlived the directory's own. On
// macOS and the BSDs fsnotify's kqueue backend holds a watch on every file in a
// watched directory, and a watch follows its file, under the name it was
// registered with. When a directory is renamed the backend drops only the
// directory's own watch, and the watcher's request to drop the rest names a
// directory the backend no longer knows. So after `mv docs/old docs/new` an
// edit to docs/new/a.md was heard twice, once as the docs/old/a.md that no
// longer exists. On Linux events come from the directory's watch, which is gone
// once the rename is handled, so only one already queued can arrive this way.
func (w *Watcher) fromUnwatchedDir(name string) bool {
	rel, err := filepath.Rel(w.root, name)
	if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return false
	}
	rel = filepath.ToSlash(rel)
	parent := path.Dir(rel)
	if parent == "." {
		return false
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	_, parentWatched := w.dirs[parent]
	_, isWatchedDir := w.dirs[rel]
	return !parentWatched && !isWatchedDir
}

// removedDirsKept is how many directories [Watcher.removedDirs] holds at most.
// Each is needed only briefly, because every file in a directory is gone before
// the directory can be removed, so its files' last events are queued already
// when the directory's own is read. The cap bounds the list, which otherwise
// only a rename shortens ([Watcher.forgetRemoved]).
const removedDirsKept = 64

// rememberRemoved records rel, a watched directory that has just been removed,
// in [Watcher.removedDirs] in place of any directory inside it that is there
// already, dropping the oldest record once there are [removedDirsKept].
func (w *Watcher) rememberRemoved(rel string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.removedDirs = slices.DeleteFunc(w.removedDirs, func(dir string) bool {
		return dir == rel || strings.HasPrefix(dir, rel+"/")
	})
	w.removedDirs = append(w.removedDirs, rel)
	if over := len(w.removedDirs) - removedDirsKept; over > 0 {
		w.removedDirs = slices.Delete(w.removedDirs, 0, over)
	}
}

// forgetRemoved drops from [Watcher.removedDirs] the record of rel, a watched
// directory just renamed away, and that of any directory it is inside. Either
// means rel was made after that removal, and a file directly inside rel goes on
// reporting under rel's name after the rename, as every renamed directory's
// file does (see [Watcher.fromUnwatchedDir]): the record would keep that stale
// event. A record of a directory inside rel is left to the cap: no file directly
// inside rel lies below it.
//
// Forgetting loses nothing. Each file's last event from the removal was queued
// before its directory was removed, so before rel could be made, watched and
// renamed. kqueue hands events over in the order each watch's first was
// queued, and rel's rename is reported by a watch registered after rel was
// made, so it is heard after them. Being watched again is no such sign: after
// `rm -rf docs/gone && mkdir docs/gone`, docs/gone's Create can be heard before
// a late removal of docs/gone/sub/b.md, which still needs the record.
func (w *Watcher) forgetRemoved(rel string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.removedDirs = slices.DeleteFunc(w.removedDirs, func(dir string) bool {
		return dir == rel || strings.HasPrefix(rel, dir+"/")
	})
}

// lastWordOfRemoved reports whether ev, an event from a directory that is not
// watched, is the last a file sends: a Remove or a Rename, of a file that was in
// one of [Watcher.removedDirs] or in a directory below one.
//
// A directory can be removed only once it is empty, so each of its files was
// removed or moved out first. On Linux that is also the order they are heard
// in. On macOS and the BSDs it need not be. kqueue keeps one event per watch
// and adds each change to the one already queued, so a directory's removal
// joins the event queued by the first of its entries to go, ahead of the files
// that went after that one. When `rm -rf docs/gone` removes docs/gone/sub before
// docs/gone/a.md, docs/gone is gone, and no longer watched, by the time a.md's
// removal is heard. That event is the only report of a.md's path, which the
// viewer needs (see [filesChangedMessage]), and unlike an event from a renamed
// directory's file, it names the file by the path it had.
func (w *Watcher) lastWordOfRemoved(ev fsnotify.Event) bool {
	if !ev.Has(fsnotify.Remove) && !ev.Has(fsnotify.Rename) {
		return false
	}
	rel, err := filepath.Rel(w.root, ev.Name)
	if err != nil {
		return false
	}
	parent := path.Dir(filepath.ToSlash(rel))
	w.mu.Lock()
	defer w.mu.Unlock()
	return slices.ContainsFunc(w.removedDirs, func(dir string) bool {
		return parent == dir || strings.HasPrefix(parent, dir+"/")
	})
}

// unregisterWatch drops the watch on one directory, if there still is one. A
// failure is not interesting: it means the kernel or fsnotify dropped it first.
func (w *Watcher) unregisterWatch(path string) {
	w.mu.Lock()
	fsw, remove := w.fsw, w.removeWatch
	w.mu.Unlock()
	if remove != nil {
		remove(path)
		return
	}
	if fsw != nil {
		_ = fsw.Remove(path)
	}
}

// forgetDir removes rel and every watched directory below it from the watch
// set's record, returning what it removed — nothing when rel was not a watched
// directory.
func (w *Watcher) forgetDir(rel string) []string {
	w.mu.Lock()
	defer w.mu.Unlock()
	if _, ok := w.dirs[rel]; !ok {
		return nil
	}
	gone := []string{rel}
	delete(w.dirs, rel)
	for dir := range w.dirs {
		if strings.HasPrefix(dir, rel+"/") {
			gone = append(gone, dir)
			delete(w.dirs, dir)
		}
	}
	w.watched = max(0, w.watched-len(gone))
	sort.Strings(gone)
	return gone
}

// isContent reports whether a repo-relative slash path is one the watcher
// pushes as changed content: kept by classify, not a .git state file, not
// inbox traffic, and not ignored.
func (w *Watcher) isContent(rel string) bool {
	keep, isGitState := classify(rel)
	if !keep || isGitState || isInboxPath(rel) {
		return false
	}
	return rel == repoconfig.FileName || w.matcher == nil || !w.matcher.IsIgnored(rel, false)
}

func (w *Watcher) logAddWatchFailure(path string, err error) {
	w.mu.Lock()
	w.watchFailedDirs++
	w.mu.Unlock()
	if isWatchLimitError(err) {
		rel := "."
		if r, relErr := filepath.Rel(w.root, path); relErr == nil {
			rel = filepath.ToSlash(r)
		}
		w.reportWatchLimit(rel)
		w.logger.Error("watcher: failed to add watch; "+watchLimitName(w.goos)+" may be reached — live reload will miss changes under this directory; "+
			watchLimitAdvice(w.goos),
			"path", path, "error", err)
		return
	}
	w.logger.Warn("watcher: failed to add watch", "path", path, "error", err)
}

// handleError surfaces an fsnotify error, adding a hint for the common inotify
// watch-exhaustion case (ENOSPC) which otherwise manifests as live reload
// silently failing for some files.
func (w *Watcher) handleError(err error) {
	if errors.Is(err, fsnotify.ErrEventOverflow) {
		// Too many events queued at once (inotify's IN_Q_OVERFLOW): some were
		// dropped, but every watch is still in place and live reload goes on.
		// What the dropped ones said is unknown, so every cache one of them
		// could have invalidated is dropped, and the next fetch reads afresh.
		gitsvc.ClearStatusCache()
		gitsvc.ClearRecentFilesCache()
		fssvc.ClearMarkdownDirCache()
		w.logger.Warn("watcher: too many changes at once; some events were dropped, so a page may be stale until its next change or reload. "+
			"On Linux, fs.inotify.max_queued_events sets how many can queue", "error", err)
		return
	}
	if isWatchLimitError(err) {
		w.reportWatchLimit("")
		w.logger.Error("watcher: "+watchLimitName(w.goos)+" reached — live reload will miss some changes; "+
			watchLimitAdvice(w.goos),
			"error", err)
		return
	}
	w.logger.Warn("watcher error", "error", err)
}

// reportWatchLimit counts one watch refused by the watch limit — for the
// folder rel, or "" when the kernel did not say which — and tells the
// degradation handler, if there is one.
func (w *Watcher) reportWatchLimit(rel string) {
	w.mu.Lock()
	w.limitFailures++
	if w.firstLimitPath == "" {
		w.firstLimitPath = rel
	}
	d := model.Degradation{
		Repo:  w.repoName,
		Kind:  model.DegradationWatchLimit,
		Path:  w.firstLimitPath,
		Count: w.limitFailures,
	}
	fn := w.onDegraded
	w.mu.Unlock()
	if fn != nil {
		fn(d)
	}
}

// watchLimitName names, for a log line, the limit a refused watch reached on
// goos: inotify's count of watches on Linux, and elsewhere the open-file limit,
// since kqueue, on macOS and the BSDs, holds a file open for every watched
// directory and every file in it.
func watchLimitName(goos string) string {
	if goos == "linux" {
		return "inotify watch limit"
	}
	return "open-file limit"
}

// watchLimitAdvice is what a log line tells the user to do about
// [watchLimitName] on goos.
func watchLimitAdvice(goos string) string {
	if goos == "linux" {
		return "raise fs.inotify.max_user_watches (e.g. sysctl fs.inotify.max_user_watches=524288)"
	}
	return "every watched file holds one open, so raise it (on macOS, sysctl kern.maxfilesperproc) or list the biggest folders in .vantageignore"
}

// isWatchLimitError reports whether err is the system refusing a watch because
// its limit is reached: ENOSPC from inotify, or — from kqueue, on macOS and
// the BSDs, which opens a file for every watched directory and every file in
// it — EMFILE or ENFILE. An event-queue overflow is not one (see
// [Watcher.handleError]).
func isWatchLimitError(err error) bool {
	return errors.Is(err, syscall.ENOSPC) || strings.Contains(err.Error(), "no space left") ||
		errors.Is(err, syscall.EMFILE) || errors.Is(err, syscall.ENFILE)
}

// logHeartbeat emits the traffic since the previous heartbeat so a stalled
// watcher is distinguishable from a quiet one. The cumulative watcherStats are
// preserved for [Watcher.Stats]; only the logged baseline advances.
func (w *Watcher) logHeartbeat() {
	w.mu.Lock()
	s := w.stats
	prev := w.loggedStats
	w.loggedStats = s
	failedDirs := w.watchFailedDirs
	w.mu.Unlock()
	w.logger.Info("watcher heartbeat",
		"events", s.eventsTotal-prev.eventsTotal,
		"watch_failed_dirs", failedDirs,
		"kept", s.kept-prev.kept,
		"dropped_ext", s.droppedExt-prev.droppedExt,
		"dropped_ignore", s.droppedIgnore-prev.droppedIgnore,
		"dropped_outside", s.droppedOutside-prev.droppedOutside,
		"dropped_same_content", s.droppedSameFP-prev.droppedSameFP,
		"dropped_unwatched_dir", s.droppedStale-prev.droppedStale,
		"dropped_attributes_only", s.droppedAttrib-prev.droppedAttrib,
	)
}
