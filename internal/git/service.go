// Package git provides a GitService that shells out to the "git" binary to
// answer the backend's history, status, diff, and recent-files queries.
//
// It never uses an in-process git library: every operation runs the "git" CLI
// with an explicit argument slice (never a shell string), placing user-supplied
// paths after a literal "--" so they cannot be interpreted as flags. The exact
// argv for each operation is a contract — the output parsing depends on it.
//
// Errors degrade to empty results. A git invocation that fails (non-zero exit,
// timeout, missing repo) yields an empty slice, nil, "", or false rather than an
// error: the HTTP layer turns these into 200-with-[] or 404, never a 500.
//
// Two package-level TTL caches back the hottest calls — git status and recent
// files — and each repository's watcher flushes its own entries, via
// ClearStatusCacheOf and ClearRecentFilesCacheOf.
package git

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/sync/errgroup"

	"github.com/mschulkind-oss/vantage/internal/gitenv"
	"github.com/mschulkind-oss/vantage/internal/ignore"
	"github.com/mschulkind-oss/vantage/internal/model"
	"github.com/mschulkind-oss/vantage/internal/pathsafe"
	"github.com/mschulkind-oss/vantage/internal/perf"
)

// emptyTreeSHA is git's well-known empty-tree object. Diffing a root commit
// (one with no parent) against it yields that commit's full contents as
// additions.
const emptyTreeSHA = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"

// shaRe validates a caller-supplied commit identifier before it reaches the git
// CLI. Accepting only 4–40 hex chars keeps arbitrary strings (flags, paths,
// refs) out of the argv.
var shaRe = regexp.MustCompile(`^[0-9a-fA-F]{4,40}$`)

// defaultExtensions is the file-extension filter applied to recent-files
// discovery when the caller does not specify one.
var defaultExtensions = []string{".md"}

// Per-operation timeouts mirror the contract argv table. Recents untracked
// discovery uses the configurable walk timeout instead.
const (
	timeoutDefault = 10 * time.Second
	timeoutStaged  = 5 * time.Second
)

const walkEvidenceFailureLimit = 64

type walkIdentity struct {
	dir        string
	gitignored bool
}

type walkEvidenceEntry struct {
	report   WalkReport
	sequence uint64
}

type walkEvidenceState struct {
	mu                 sync.RWMutex
	sequence           uint64
	lastCompleted      *walkEvidenceEntry
	failures           map[walkIdentity]walkEvidenceEntry
	unretainedFailures int
}

// Options configures a GitService. The zero value is usable: it disables ignore
// files, applies no extra excludes, and uses a 30s walk timeout.
type Options struct {
	// ExcludeDirs names directories pruned from recent-files discovery. When
	// empty, no directory-name exclusions are applied beyond git's own.
	ExcludeDirs []string
	// WalkTimeout bounds the untracked-file discovery subprocess. Zero means
	// the 30s default.
	WalkTimeout time.Duration
	// WalkMaxDepth caps recent-files path depth (number of path separators);
	// nil means unlimited.
	WalkMaxDepth *int
	// UseIgnoreFiles layers the user and workspace .vantageignore files into
	// recent-files discovery (both as git --exclude-from and as a post-filter).
	UseIgnoreFiles bool
	// StopAtRepos makes every repository below repoPath a boundary: its files
	// are never walked and git work is never delegated to it. It is set for
	// the project that holds the Markdown beside a directory of clones, where
	// each clone is served as a project of its own (see
	// docs/reference/serve-clones-directory.md §4.1).
	StopAtRepos bool
	// OnWalk, when set, hears how each untracked-file walk behind a reader's
	// recent files ended (see [WalkReport]) — the one walk here whose cap
	// silently drops results. A walk that failed some other way is not
	// reported, and neither is one for [GitService.RecentsUnreported]. The
	// server turns a timeout into a banner and a later finished walk of the
	// same kind into its removal (see docs/reference/serve-clones-directory.md §7.1).
	OnWalk func(WalkReport)
}

// WalkReport says how one untracked-file walk ended, and which walk it was: a
// walk finishing can only take back its own timeout.
type WalkReport struct {
	// Dir is the directory walked, relative to the service's root: "" for the
	// root's own walk, a child repository's name for one it delegated to.
	Dir string
	// Gitignored is whether the walk included gitignored files — the reader's
	// "show gitignored" setting, which runs a walk of its own.
	Gitignored bool
	// TimedOut is true when WalkTimeout cut the walk off, and false when it
	// finished.
	TimedOut bool
	// Command is a path-free description of the ls-files invocation.
	Command string
	// Elapsed is the wall time of the original ls-files invocation.
	Elapsed time.Duration
	// Timeout is the configured deadline for the original invocation.
	Timeout time.Duration
	// Error is an allowlisted command-failure label; stderr is never retained.
	Error string
	// ShowHidden is the reader's hidden-file visibility setting.
	ShowHidden bool
	// UseIgnoreFiles says whether Vantage ignore files constrained the probe.
	UseIgnoreFiles bool
	// WalkMaxDepth is the configured post-enumeration depth cap, when present.
	WalkMaxDepth *int
	// ExcludeDirCount is the number of configured directory-name exclusions.
	ExcludeDirCount int
	// UnknownFailures counts failed walks whose evidence exceeded the retention cap.
	UnknownFailures int
}

func (o Options) walkTimeout() time.Duration {
	if o.WalkTimeout <= 0 {
		return 30 * time.Second
	}
	return o.WalkTimeout
}

// GitService answers git queries for a single repository root. repoPath is the
// directory the service was constructed for; workingDir is the resolved git
// working tree that contains it (they differ when repoPath is a subdirectory of
// a larger repo). When repoPath is not inside any git repo, workingDir is empty
// and the service falls back to child-repo delegation.
type GitService struct {
	repoPath     string // absolute, cleaned
	workingDir   string // absolute git work tree, or "" when not a repo
	excludeDirs  map[string]struct{}
	opts         Options
	walkEvidence *walkEvidenceState
	walkPrefix   string
}

// canonicalRepoPath is repoPath as a GitService holds it, and keys its cached
// answers by: absolute, clean, and with symlinks resolved.
func canonicalRepoPath(repoPath string) string {
	abs, err := filepath.Abs(repoPath)
	if err != nil {
		abs = repoPath
	}
	abs = filepath.Clean(abs)
	// Canonicalize symlinks so repoPath matches what "git rev-parse
	// --show-toplevel" reports. Without this, a repo under a symlinked path
	// (notably macOS, where t.TempDir/$TMPDIR live under /var -> /private/var)
	// makes every file look like it is outside the work tree, so history,
	// status, and diffs all come back empty.
	if resolved, rerr := filepath.EvalSymlinks(abs); rerr == nil {
		abs = resolved
	}
	return abs
}

// NewService builds a GitService for repoPath. It resolves the enclosing git
// working tree once (via "git rev-parse --show-toplevel"); if repoPath is not
// inside a git repo the service still works in a degraded mode that delegates to
// immediate child repositories.
func NewService(repoPath string, opts Options) *GitService {
	abs := canonicalRepoPath(repoPath)

	excl := make(map[string]struct{}, len(opts.ExcludeDirs))
	for _, d := range opts.ExcludeDirs {
		excl[d] = struct{}{}
	}

	s := &GitService{
		repoPath:     abs,
		excludeDirs:  excl,
		opts:         opts,
		walkEvidence: &walkEvidenceState{failures: map[walkIdentity]walkEvidenceEntry{}},
	}
	s.workingDir = s.resolveWorkingDir()
	return s
}

// resolveWorkingDir returns the absolute git work-tree root containing repoPath,
// or "" if repoPath is not inside a git repository.
func (s *GitService) resolveWorkingDir() string {
	out, err := s.run(s.repoPath, timeoutDefault, "rev-parse", "--show-toplevel")
	if err != nil {
		return ""
	}
	top := strings.TrimSpace(string(out))
	if top == "" {
		return ""
	}
	if abs, aerr := filepath.Abs(top); aerr == nil {
		top = abs
	}
	return spelledAs(s.repoPath, filepath.Clean(top))
}

// spelledAs returns top, a directory that contains path, spelled the way path
// spells it: the ancestor of path, or path itself, that is the same directory.
// It returns top unchanged when path already lies below it as written, or when
// no ancestor is it.
//
// git reports its work tree as the system names it, and on macOS the system
// names a directory in the case it has on disk, while the path Vantage was
// given keeps the case it was typed in: resolving symlinks does not touch case.
// A project served as ~/code/proj when the directory is ~/Code/proj would then
// see every file outside the work tree, the way a symlinked path used to, and
// history, status and diffs would all come back empty.
func spelledAs(path, top string) string {
	if rel, err := filepath.Rel(top, path); err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return top
	}
	topInfo, err := os.Stat(top)
	if err != nil {
		return top
	}
	for dir := path; ; dir = filepath.Dir(dir) {
		if info, err := os.Stat(dir); err == nil && os.SameFile(info, topInfo) {
			return dir
		}
		if filepath.Dir(dir) == dir {
			return top
		}
	}
}

// InWorkTree reports whether repoPath lies inside a git work tree — the
// repository itself or any directory below its root.
func (s *GitService) InWorkTree() bool {
	return s.workingDir != ""
}

// RepoName returns the repository directory's base name.
func (s *GitService) RepoName() string {
	return filepath.Base(s.repoPath)
}

// readOnlyArgs are prepended to every git invocation. --no-optional-locks stops
// git from taking the index lock for operations that only need to read, which
// in practice stops `git status` from rewriting .git/index to refresh its stat
// cache. That rewrite is why this server used to talk to itself: a status call
// touched .git/index, the file watcher saw the write and broadcast
// files_changed, the browser answered by re-fetching status, and the next
// status touched the index again — a loop that never quiesced and that showed
// up as an endless stream of `files changed … paths: .git/index` with nobody
// editing anything. core.quotepath=false keeps non-ASCII UTF-8 paths unquoted,
// and core.fsmonitor=false avoids invoking repository-configured filesystem
// monitor helpers. Every command here is a read, so none of them wants that
// lock; see also the watcher's content-fingerprint gate, which covers the same
// rewrite when some other tool on the machine performs it.
var readOnlyArgs = []string{"--no-optional-locks", "-c", "core.quotepath=false", "-c", "core.fsmonitor=false"}

// run executes "git <args...>" in cwd with the given timeout and returns stdout.
// A non-zero exit, a timeout, or a missing binary is returned as an error; the
// caller is expected to degrade to an empty result. stderr is intentionally
// discarded — git diagnostics never surface to the API.
func (s *GitService) run(cwd string, timeout time.Duration, args ...string) ([]byte, error) {
	defer perf.Default.Track(perf.CategoryGit, "exec:"+gitSubcommand(args), "dir", cwd)()

	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()

	cmd := exec.CommandContext(ctx, "git", append(append([]string{}, readOnlyArgs...), args...)...)
	cmd.Dir = cwd
	cmd.Env = gitenv.Scrubbed()
	var stdout bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = nil
	if err := cmd.Run(); err != nil {
		// A killed process reports "signal: killed"; say why it was killed.
		if ctxErr := ctx.Err(); ctxErr != nil {
			return nil, ctxErr
		}
		return nil, err
	}
	return stdout.Bytes(), nil
}

// gitSubcommand returns the git subcommand from args, skipping any leading
// options. It names one subprocess spawn in the perf report, so time spent in
// `exec:ls-files` is distinguishable from `exec:log` and from the method-level
// operation that wrapped the call.
func gitSubcommand(args []string) string {
	for _, a := range args {
		if !strings.HasPrefix(a, "-") {
			return a
		}
	}
	return "unknown"
}

// repoRelativePath converts path (relative to repoPath) into a path relative to
// the git working tree root, as git commands expect. When repoPath is the work
// tree itself the path is returned unchanged.
func (s *GitService) repoRelativePath(path string) string {
	if s.workingDir == "" {
		return path
	}
	full := filepath.Join(s.repoPath, path)
	rel, err := filepath.Rel(s.workingDir, full)
	if err != nil {
		return path
	}
	return filepath.ToSlash(rel)
}

// resolveChildRepo finds the immediate child repository that owns path and
// returns a service scoped to it plus the child-relative path. It returns nil
// when path has no directory component, or the child directory has no ".git".
// This lets a non-repo parent (e.g. ~/projects) transparently delegate git
// operations to project_a/.git, project_b/.git, etc.
func (s *GitService) resolveChildRepo(path string) (*GitService, string) {
	if s.opts.StopAtRepos {
		return nil, ""
	}
	parts := strings.Split(strings.ReplaceAll(path, "\\", "/"), "/")
	if len(parts) < 2 {
		return nil, ""
	}
	childName := parts[0]
	if childName == "" || childName == "." || childName == ".." {
		return nil, ""
	}
	for _, part := range parts[1:] {
		if part == ".." {
			return nil, ""
		}
	}
	childPath := filepath.Join(s.repoPath, childName)
	if _, err := exec.LookPath("git"); err != nil {
		// Without git the child service can do nothing useful; treat as absent.
		return nil, ""
	}
	if !dirHasGit(childPath) {
		return nil, ""
	}
	child := NewService(childPath, s.opts)
	return child, strings.Join(parts[1:], "/")
}

// History returns up to limit commits touching path, newest first. On any git
// error it returns an empty slice. When repoPath is not a git repo it delegates
// to the owning child repository.
func (s *GitService) History(path string, limit int) []model.GitCommit {
	defer perf.Default.Track(perf.CategoryGit, "get_history")()

	if s.workingDir == "" {
		if child, rel := s.resolveChildRepo(path); child != nil {
			return child.History(rel, limit)
		}
		return []model.GitCommit{}
	}

	out, err := s.run(s.workingDir, timeoutDefault,
		"log",
		"--max-count="+strconv.Itoa(limit),
		"--format=%H%x00%an%x00%ae%x00%ct%x00%s",
		"--",
		":(literal)"+s.repoRelativePath(path),
	)
	if err != nil {
		return []model.GitCommit{}
	}

	commits := []model.GitCommit{}
	for _, line := range strings.Split(strings.TrimSpace(string(out)), "\n") {
		if line == "" {
			continue
		}
		fields := strings.SplitN(line, "\x00", 5)
		if len(fields) < 5 {
			continue
		}
		commits = append(commits, model.GitCommit{
			Hexsha:      fields[0],
			AuthorName:  orUnknown(fields[1]),
			AuthorEmail: fields[2],
			Date:        epochToTime(fields[3]),
			Message:     fields[4],
		})
	}
	return commits
}

// LastCommit returns the most recent commit touching path, or nil if none.
func (s *GitService) LastCommit(path string) *model.GitCommit {
	hist := s.History(path, 1)
	if len(hist) == 0 {
		return nil
	}
	return &hist[0]
}

// LastCommitsBatch returns the most recent commit for each of paths, in a single
// "git log --name-only" walk of the last 500 commits. Paths with no commit in
// that window are absent from the result. Missing-repo parents delegate per
// path to child repositories.
func (s *GitService) LastCommitsBatch(paths []string) map[string]model.GitCommit {
	defer perf.Default.Track(perf.CategoryGit, "get_last_commits_batch")()

	result := map[string]model.GitCommit{}
	if len(paths) == 0 {
		return result
	}
	if s.workingDir == "" {
		for _, p := range paths {
			if child, rel := s.resolveChildRepo(p); child != nil {
				if c := child.LastCommit(rel); c != nil {
					result[p] = *c
				}
			}
		}
		return result
	}

	// Map each git-root-relative path back to the caller's path.
	repoPaths := make(map[string]string, len(paths))
	for _, p := range paths {
		repoPaths[s.repoRelativePath(p)] = p
	}
	remaining := make(map[string]struct{}, len(paths))
	for _, p := range paths {
		remaining[p] = struct{}{}
	}

	out, err := s.run(s.workingDir, timeoutDefault,
		"log",
		"-z",
		"--max-count=500",
		"--format=%x00%H%x00%an%x00%ae%x00%ct%x00%s",
		"--name-only",
	)
	if err != nil {
		return result
	}

	var current *model.GitCommit
	expectFirstFile := false
	tokens := strings.Split(string(out), "\x00")
	for i := 0; i < len(tokens); i++ {
		tok := tokens[i]
		if tok == "" {
			if i+5 < len(tokens) {
				c := model.GitCommit{
					Hexsha:      tokens[i+1],
					AuthorName:  orUnknown(tokens[i+2]),
					AuthorEmail: tokens[i+3],
					Date:        epochToTime(tokens[i+4]),
					Message:     tokens[i+5],
				}
				current = &c
				expectFirstFile = true
				i += 5
			}
			continue
		}
		if current == nil {
			continue
		}
		name := tok
		if expectFirstFile {
			name = strings.TrimPrefix(name, "\n")
			expectFirstFile = false
		}
		orig, ok := repoPaths[name]
		if !ok {
			continue
		}
		if _, still := remaining[orig]; still {
			result[orig] = *current
			delete(remaining, orig)
			if len(remaining) == 0 {
				break
			}
		}
	}
	return result
}

// Status returns the working-directory status of changed files, keyed by their
// path relative to repoPath. Values are one of "untracked", "deleted", "added",
// or "modified". Results are cached for STATUS_CACHE_TTL. On any error it
// returns an empty map.
//
// Status codes are mapped with first-match-wins precedence: "??" ⇒ untracked,
// then any "D" ⇒ deleted, then any "A" ⇒ added, otherwise modified. A rename
// ("R  old -> new") keys the new path. Paths that resolve outside repoPath are
// skipped.
func (s *GitService) Status() map[string]string {
	defer perf.Default.Track(perf.CategoryGit, "get_working_dir_status")()

	if s.workingDir == "" {
		return map[string]string{}
	}

	cacheKey := s.repoPath
	if cached, ok := statusCache.get(cacheKey); ok {
		perf.Default.Count("status_cache_hit")
		slog.Debug("git: status cache hit", "entries", len(cached))
		return cached
	}
	perf.Default.Count("status_cache_miss")

	out, err := s.run(s.workingDir, timeoutDefault, "status", "--porcelain=v1", "-unormal", "-z")
	if err != nil {
		return map[string]string{}
	}

	result := map[string]string{}
	entries := strings.Split(string(out), "\x00")
	for i := 0; i < len(entries); i++ {
		entry := entries[i]
		if len(entry) < 4 {
			continue
		}
		xy := entry[:2]
		filePath := entry[3:]
		// With -z, renames/copies emit "XY new\0old\0": skip the old path.
		if xy[0] == 'R' || xy[0] == 'C' || xy[1] == 'R' || xy[1] == 'C' {
			i++
		}

		rel, ok := s.relToRepoPath(filePath)
		if !ok {
			continue
		}
		result[rel] = statusFromXY(xy)
	}

	statusCache.set(cacheKey, result)
	return result
}

// statusFromXY maps a two-char porcelain status code to a status string with
// first-match-wins precedence.
func statusFromXY(xy string) string {
	switch {
	case xy == "??":
		return "untracked"
	case strings.Contains(xy, "D"):
		return "deleted"
	case strings.Contains(xy, "A"):
		return "added"
	default:
		return "modified"
	}
}

// relToRepoPath converts a git-root-relative path into one relative to repoPath,
// reporting false when it resolves outside repoPath.
func (s *GitService) relToRepoPath(gitRelPath string) (string, bool) {
	full := filepath.Join(s.workingDir, gitRelPath)
	rel, err := filepath.Rel(s.repoPath, full)
	if err != nil {
		return "", false
	}
	rel = filepath.ToSlash(rel)
	if rel == ".." || strings.HasPrefix(rel, "../") {
		return "", false
	}
	return rel, true
}

// FileDiff returns the diff of path at the given commit, or nil when the commit
// does not touch the file or anything fails. commitSHA must already be validated
// by the caller (the HTTP layer rejects non-hex shapes with 400); ValidateSHA is
// also enforced here as defense in depth and to keep arbitrary strings out of
// the argv. A root commit (no parent) is diffed against the empty tree.
func (s *GitService) FileDiff(path, commitSHA string) (*model.FileDiff, error) {
	defer perf.Default.Track(perf.CategoryGit, "get_file_diff")()

	if !ValidateSHA(commitSHA) {
		return nil, ErrInvalidSHA
	}

	if s.workingDir == "" {
		if child, rel := s.resolveChildRepo(path); child != nil {
			return child.FileDiff(rel, commitSHA)
		}
		return nil, nil
	}

	relPath := ":(literal)" + s.repoRelativePath(path)

	// Resolve commit metadata and its parent in one show.
	meta, err := s.run(s.workingDir, timeoutDefault,
		"show", "--no-patch", "--format=%H%x00%s%x00%an%x00%ct", commitSHA)
	if err != nil {
		return nil, nil
	}
	fields := strings.SplitN(strings.TrimSpace(string(meta)), "\x00", 4)
	if len(fields) < 4 {
		return nil, nil
	}
	hexsha, summary, author, ts := fields[0], fields[1], fields[2], fields[3]

	parent := s.parentSHA(commitSHA)

	var rawOut []byte
	if parent != "" {
		rawOut, err = s.run(s.workingDir, timeoutDefault,
			"diff", "--no-ext-diff", "--no-textconv", "--no-color", parent, commitSHA, "--", relPath)
	} else {
		rawOut, err = s.run(s.workingDir, timeoutDefault,
			"diff", "--no-ext-diff", "--no-textconv", "--no-color", emptyTreeSHA, commitSHA, "--", relPath)
	}
	if err != nil {
		return nil, nil
	}
	rawDiff := string(rawOut)
	if rawDiff == "" {
		return nil, nil
	}

	return &model.FileDiff{
		CommitHexsha:  hexsha,
		CommitMessage: summary,
		CommitAuthor:  orUnknown(author),
		CommitDate:    epochToTime(ts),
		FilePath:      path,
		Hunks:         parseDiff(rawDiff),
		RawDiff:       rawDiff,
	}, nil
}

// parentSHA returns the first-parent SHA of commitSHA, or "" when the commit is
// a root (no parent) or the lookup fails.
func (s *GitService) parentSHA(commitSHA string) string {
	out, err := s.run(s.workingDir, timeoutDefault, "rev-parse", "--verify", "--quiet", commitSHA+"^")
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(out))
}

// WorkingDiff returns the uncommitted diff for path (working tree vs HEAD), or
// nil when the file has no working-tree changes. The returned FileDiff carries
// the sentinel commit metadata the frontend keys on: hexsha "working", message
// "Uncommitted changes (<status>)", author "Working directory". Untracked files
// are rendered as an all-additions diff.
func (s *GitService) WorkingDiff(path string) (*model.FileDiff, error) {
	defer perf.Default.Track(perf.CategoryGit, "get_working_dir_diff")()

	if s.workingDir == "" {
		if child, rel := s.resolveChildRepo(path); child != nil {
			return child.WorkingDiff(rel)
		}
		return nil, nil
	}

	status := s.Status()
	fileStatus, ok := status[path]
	if !ok || fileStatus == "" {
		slog.Debug("git: no working-dir changes", "path", path)
		return nil, nil
	}

	var rawDiff string
	if fileStatus == "untracked" {
		rawDiff = s.diffUntrackedFile(path)
	} else {
		base := "HEAD"
		if s.HeadHash() == "" {
			base = emptyTreeSHA
		}
		out, err := s.run(s.workingDir, timeoutDefault,
			"diff", "--no-ext-diff", "--no-textconv", "--no-color", base, "--", ":(literal)"+s.repoRelativePath(path))
		if err != nil {
			return nil, nil
		}
		rawDiff = string(out)
	}
	if rawDiff == "" {
		return nil, nil
	}

	return &model.FileDiff{
		CommitHexsha:  "working",
		CommitMessage: "Uncommitted changes (" + fileStatus + ")",
		CommitAuthor:  "Working directory",
		CommitDate:    time.Now().UTC(),
		FilePath:      path,
		Hunks:         parseDiff(rawDiff),
		RawDiff:       rawDiff,
	}, nil
}

// diffUntrackedFile renders an untracked file's full contents as an
// all-additions unified diff, mirroring how git would show a new file.
//
// The path arrives vouched for by "git status", but git vouches for the entry,
// not for where it points: an untracked symlink is reported as an untracked
// path, and reading it followed the link to whatever the server process could
// read. So containment is re-proved here through [pathsafe.Resolve] before the
// read, and an escaping path yields no diff at all.
func (s *GitService) diffUntrackedFile(path string) string {
	full, err := pathsafe.Resolve(s.repoPath, path)
	if err != nil {
		slog.Warn("git: refusing to diff a path outside the repository", "path", path, "error", err)
		return ""
	}
	data, err := readFileReplace(full)
	if err != nil {
		return ""
	}
	lines := splitLinesNoTrailing(data)
	var b strings.Builder
	b.WriteString("@@ -0,0 +1," + strconv.Itoa(len(lines)) + " @@")
	for _, line := range lines {
		b.WriteString("\n+")
		b.WriteString(line)
	}
	return b.String()
}

// HeadHash returns the short SHA of HEAD ("git rev-parse --short HEAD"), or ""
// when not a git repo or on error.
func (s *GitService) HeadHash() string {
	if s.workingDir == "" {
		return ""
	}
	out, err := s.run(s.workingDir, timeoutDefault, "rev-parse", "--short", "HEAD")
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(out))
}

// IsDirty reports whether the working tree has any staged, unstaged, or
// untracked changes. It returns false when not a git repo or on error.
func (s *GitService) IsDirty() bool {
	if s.workingDir == "" {
		return false
	}
	out, err := s.run(s.workingDir, timeoutDefault, "status", "--porcelain")
	if err != nil {
		return false
	}
	return strings.TrimSpace(string(out)) != ""
}

// orUnknown returns "Unknown" for an empty author name, matching the original
// fallback the frontend expects.
func orUnknown(s string) string {
	if s == "" {
		return "Unknown"
	}
	return s
}

// epochToTime parses a "%ct" epoch-seconds field into a UTC time. An unparseable
// value yields the zero time, which marshals as the RFC3339 epoch — preferable
// to bubbling an error out of a degrade-to-empty service.
func epochToTime(s string) time.Time {
	n, err := strconv.ParseInt(strings.TrimSpace(s), 10, 64)
	if err != nil {
		return time.Time{}
	}
	return time.Unix(n, 0).UTC()
}

// ---------------------------------------------------------------------------
// SHA validation
// ---------------------------------------------------------------------------

// ErrInvalidSHA is returned by FileDiff when the commit identifier does not
// match the 4–40 hex-character shape. The HTTP layer maps it to a 400.
var ErrInvalidSHA = errors.New("git: invalid commit sha")

// ValidateSHA reports whether s is a syntactically valid commit identifier
// (4–40 hexadecimal characters). The HTTP layer uses it to return 400 before
// the value ever reaches the git CLI.
func ValidateSHA(s string) bool {
	return shaRe.MatchString(s)
}

// ---------------------------------------------------------------------------
// Caches
// ---------------------------------------------------------------------------

// ttlMapCache is a tiny mutex-guarded TTL cache shared across GitService
// instances so multiple tabs hitting the same repo reuse one result.
type ttlMapCache struct {
	mu  sync.Mutex
	ttl time.Duration
	m   map[string]ttlEntry
}

type ttlEntry struct {
	at   time.Time
	data map[string]string
}

func newTTLMapCache(ttl time.Duration) *ttlMapCache {
	return &ttlMapCache{ttl: ttl, m: map[string]ttlEntry{}}
}

func (c *ttlMapCache) get(key string) (map[string]string, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.m[key]
	if !ok || time.Since(e.at) >= c.ttl {
		return nil, false
	}
	return e.data, true
}

func (c *ttlMapCache) set(key string, data map[string]string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.m[key] = ttlEntry{at: time.Now(), data: data}
}

func (c *ttlMapCache) clear() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.m = map[string]ttlEntry{}
}

// recentsCache is a TTL cache of recent-files results keyed by a struct that
// captures every input that affects the result. It also holds the walks in
// flight, so callers asking for the same list at once share one walk: every
// open tab refetches the list on each push, and a walk can take seconds, so
// without it six tabs ran six identical walks side by side.
type recentsCache struct {
	mu      sync.Mutex
	ttl     time.Duration
	m       map[recentsKey]recentsEntry
	flights map[recentsKey]*recentsFlight
	// gen counts clears. A walk that began before a clear may have read the
	// state the clear was for, so it is neither stored nor joined after one.
	gen uint64
}

// recentsFlight is one walk in progress; done closes once data is set.
type recentsFlight struct {
	done chan struct{}
	data []model.RecentFile
}

// recentsSource says where [recentsCache.load] got its list.
type recentsSource int

const (
	recentsHit    recentsSource = iota // a cached list
	recentsJoined                      // a walk another caller had started
	recentsWalked                      // a walk of this caller's own
)

type recentsKey struct {
	repoPath       string
	limit          int
	extensions     string // sorted, joined, lowercased
	showHidden     bool
	showGitignored bool
	useIgnoreFiles bool
	excludeDirs    string // sorted, joined with "\x00"
	walkMaxDepth   int    // -1 when nil
	stopAtRepos    bool
}

type recentsEntry struct {
	at   time.Time
	data []model.RecentFile
}

func newRecentsCache(ttl time.Duration) *recentsCache {
	return &recentsCache{ttl: ttl, m: map[recentsKey]recentsEntry{}, flights: map[recentsKey]*recentsFlight{}}
}

// covers reports whether k's list holds want's: the same repository and
// filters, and at least as many files. A walk sorts every file it finds before
// it keeps limit of them, so the first files of a longer list are the shorter
// one. That is what lets the activity warm, which asks for one file, read the
// sidebar's thirty when their filters match.
func (k recentsKey) covers(want recentsKey) bool {
	limit := k.limit
	k.limit = want.limit
	return k == want && limit >= want.limit
}

// prefix is data cut to limit files.
func prefix(data []model.RecentFile, limit int) []model.RecentFile {
	if limit <= 0 {
		return []model.RecentFile{}
	}
	if len(data) > limit {
		return data[:limit:limit]
	}
	return data
}

// load returns the list for key: a cached one that covers it while it is
// fresh, else the result of a walk in flight that covers it, else that of
// compute, which it runs and stores.
func (c *recentsCache) load(key recentsKey, compute func() []model.RecentFile) ([]model.RecentFile, recentsSource) {
	c.mu.Lock()
	if e, ok := c.m[key]; ok && time.Since(e.at) < c.ttl {
		c.mu.Unlock()
		return e.data, recentsHit
	}
	for k, e := range c.m {
		if k.covers(key) && time.Since(e.at) < c.ttl {
			c.mu.Unlock()
			return prefix(e.data, key.limit), recentsHit
		}
	}
	for k, f := range c.flights {
		if k.covers(key) {
			c.mu.Unlock()
			<-f.done
			return prefix(f.data, key.limit), recentsJoined
		}
	}
	f := &recentsFlight{done: make(chan struct{})}
	c.flights[key] = f
	gen := c.gen
	c.mu.Unlock()

	defer func() {
		c.mu.Lock()
		if c.flights[key] == f {
			delete(c.flights, key)
		}
		if c.gen == gen {
			c.m[key] = recentsEntry{at: time.Now(), data: f.data}
		}
		c.mu.Unlock()
		close(f.done)
	}()
	f.data = compute()
	return f.data, recentsWalked
}

func (c *recentsCache) clear() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.m = map[recentsKey]recentsEntry{}
	c.flights = map[recentsKey]*recentsFlight{}
	c.gen++
}

// clearRepo drops the entries of the repository at repoPath, a canonical path,
// plus any parent or child repository entries whose aggregated list could
// include it, and keeps every other repository's.
func (c *recentsCache) clearRepo(repoPath string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	sep := string(filepath.Separator)
	for key := range c.m {
		if key.repoPath == repoPath ||
			strings.HasPrefix(key.repoPath, repoPath+sep) ||
			strings.HasPrefix(repoPath, key.repoPath+sep) {
			delete(c.m, key)
		}
	}
	for key := range c.flights {
		if key.repoPath == repoPath ||
			strings.HasPrefix(key.repoPath, repoPath+sep) ||
			strings.HasPrefix(repoPath, key.repoPath+sep) {
			delete(c.flights, key)
		}
	}
	c.gen++
}

const (
	statusCacheTTL = 3 * time.Second
	recentFilesTTL = 30 * time.Second
)

var (
	statusCache      = newTTLMapCache(statusCacheTTL)
	recentFilesCache = newRecentsCache(recentFilesTTL)
)

// ClearStatusCache flushes the shared git-status cache, every repository's.
// The watcher drops only its own repository's, through [ClearStatusCacheOf],
// except when events were dropped and it cannot tell whose changed.
func ClearStatusCache() {
	statusCache.clear()
	slog.Debug("git: status cache cleared")
}

// ClearStatusCacheOf flushes the status cached for the repository at
// repoPath, resolved the way [NewService] resolves its own, and for any
// repository under it. The watcher calls it with its root on every push: in
// daemon mode every served repository shares the cache, and another's status
// did not change.
func ClearStatusCacheOf(repoPath string) {
	root := canonicalRepoPath(repoPath)
	statusCache.mu.Lock()
	defer statusCache.mu.Unlock()
	for key := range statusCache.m {
		if key == root || strings.HasPrefix(key, root+string(filepath.Separator)) {
			delete(statusCache.m, key)
		}
	}
}

// ClearRecentFilesCache flushes the shared recent-files cache, every
// repository's. The watcher drops only its own repository's, through
// [ClearRecentFilesCacheOf]; tests start from an empty cache with this.
func ClearRecentFilesCache() {
	recentFilesCache.clear()
	slog.Debug("git: recent-files cache cleared")
}

// ClearRecentFilesCacheOf flushes the recent files cached for the repository
// at repoPath alone, which is resolved the way [NewService] resolves its own.
// The watcher calls it when its repository's git state changes, or it pushes a
// Markdown file of its repository or a directory of it that went: each changes
// the repository's recent files and no other's, and in daemon mode every served
// repository shares the one cache.
func ClearRecentFilesCacheOf(repoPath string) {
	recentFilesCache.clearRepo(canonicalRepoPath(repoPath))
	slog.Debug("git: recent-files cache cleared for one repository", "repo", repoPath)
}

// sortRecentsDesc sorts recent files by date descending (newest first). Ties are
// resolved by path so the order is deterministic for caching and tests.
func sortRecentsDesc(rf []model.RecentFile) {
	sort.SliceStable(rf, func(i, j int) bool {
		if rf[i].Date.Equal(rf[j].Date) {
			return rf[i].Path < rf[j].Path
		}
		return rf[i].Date.After(rf[j].Date)
	})
}

// userIgnorePath / workspaceIgnorePath name the ignore files layered into the
// git ls-files walk so subtrees are pruned at the C level. They mirror the
// locations the ignore package reads.
const workspaceIgnoreName = ".vantageignore"

// walkExcludeArgs returns the argv that prunes recent-files discovery at the C
// level, so git never descends into a dependency or build tree: one --exclude
// per configured [Options.ExcludeDirs] entry, then the layered ignore files
// when they are in use. The names are sorted so the argv is stable. This is
// what keeps `git ls-files --others` from walking node_modules in the first
// place; the post-filter in computeRecents would discard those paths anyway,
// but only after git has read every directory in the tree.
func (s *GitService) walkExcludeArgs() []string {
	names := make([]string, 0, len(s.excludeDirs))
	for name := range s.excludeDirs {
		names = append(names, name)
	}
	sort.Strings(names)
	args := make([]string, 0, 2*len(names)+4)
	for _, name := range names {
		args = append(args, "--exclude="+name)
	}
	if !s.opts.UseIgnoreFiles {
		return args
	}
	if up := ignore.DefaultUserIgnorePath(); up != "" && isFile(up) {
		args = append(args, "--exclude-from", up)
	}
	ws := filepath.Join(s.repoPath, workspaceIgnoreName)
	if isFile(ws) {
		args = append(args, "--exclude-from", ws)
	}
	return args
}

// ---------------------------------------------------------------------------
// Recents
// ---------------------------------------------------------------------------

// Recents returns the most recently changed files across the repository, newest
// first, capped at limit. Tracked and untracked files are merged and sorted
// together by date. Only files whose name ends in one of extensions (default
// [".md"]) are considered. On any error it degrades to whatever it could gather
// (possibly empty). When repoPath is not a git repo, it delegates to child
// repositories.
//
// The three git probes — the recents log, untracked discovery, and the
// intent-to-add status — run concurrently via an errgroup, so wall-clock time is
// roughly the slowest probe rather than their sum. A fourth probe (staged
// names) runs afterward to catch staged-but-never-committed files.
func (s *GitService) Recents(limit int, extensions []string, showHidden, showGitignored bool) []model.RecentFile {
	return s.recents(limit, extensions, showHidden, showGitignored, true, "get_recently_changed_files")
}

// RecentsUnreported is [GitService.Recents] without telling OnWalk how its walks
// ended, for a caller that is no reader: the server's last-activity warm, whose
// result nobody sees as a list of files.
func (s *GitService) RecentsUnreported(limit int, extensions []string, showHidden, showGitignored bool) []model.RecentFile {
	return s.recents(limit, extensions, showHidden, showGitignored, false, "activity_warm_recents")
}

// recents is Recents, reporting its walks to OnWalk only when report is set.
// operation names the perf bucket: a reader's recents and the daemon's activity
// warm run the same code, and folding them into one operation hid a 30s
// background walk inside the latency of a user-facing request.
func (s *GitService) makeRecentsKey(limit int, extLower []string, showHidden, showGitignored bool) recentsKey {
	exts := append([]string(nil), extLower...)
	sort.Strings(exts)
	excl := make([]string, 0, len(s.excludeDirs))
	for d := range s.excludeDirs {
		excl = append(excl, d)
	}
	sort.Strings(excl)
	depth := -1
	if s.opts.WalkMaxDepth != nil {
		depth = *s.opts.WalkMaxDepth
	}
	return recentsKey{
		repoPath:       s.repoPath,
		limit:          limit,
		extensions:     strings.Join(exts, ","),
		showHidden:     showHidden,
		showGitignored: showGitignored,
		useIgnoreFiles: s.opts.UseIgnoreFiles,
		excludeDirs:    strings.Join(excl, "\x00"),
		walkMaxDepth:   depth,
		stopAtRepos:    s.opts.StopAtRepos,
	}
}

func (s *GitService) recents(limit int, extensions []string, showHidden, showGitignored, report bool, operation string) []model.RecentFile {
	defer perf.Default.Track(perf.CategoryGit, operation, "dir", s.repoPath)()

	if limit <= 0 {
		return []model.RecentFile{}
	}
	if len(extensions) == 0 {
		extensions = defaultExtensions
	}
	extLower := make([]string, len(extensions))
	for i, e := range extensions {
		extLower[i] = strings.ToLower(e)
	}

	key := s.makeRecentsKey(limit, extLower, showHidden, showGitignored)
	result, source := recentFilesCache.load(key, func() []model.RecentFile {
		return s.computeRecents(limit, extLower, showHidden, showGitignored, report)
	})
	switch source {
	case recentsHit:
		perf.Default.Count("recent_files_cache_hit")
		slog.Debug("git: recent-files cache hit", "items", len(result))
	case recentsJoined:
		perf.Default.Count("recent_files_walk_joined")
	case recentsWalked:
		perf.Default.Count("recent_files_cache_miss")
	}
	return result
}

// matcher returns the layered ignore matcher for this repo, or nil when ignore
// files are disabled.
func (s *GitService) matcher() *ignore.Matcher {
	if !s.opts.UseIgnoreFiles {
		return nil
	}
	return ignore.GetMatcher(s.repoPath, true)
}

// shouldSkip reports whether a repo-relative path falls under an excluded
// directory or is ignored by the layered ignore files.
func (s *GitService) shouldSkip(rel string, m *ignore.Matcher) bool {
	if ignore.IsAlwaysIgnored(rel) {
		return true
	}
	for _, part := range strings.Split(rel, "/") {
		if _, ok := s.excludeDirs[part]; ok {
			return true
		}
	}
	if m != nil {
		return m.IsIgnored(rel, false)
	}
	return false
}

func (s *GitService) matchesExt(name string, extLower []string) bool {
	lower := strings.ToLower(name)
	for _, e := range extLower {
		if strings.HasSuffix(lower, e) {
			return true
		}
	}
	return false
}

// computeRecents does the uncached work of Recents.
func (s *GitService) computeRecents(limit int, extLower []string, showHidden, showGitignored, report bool) []model.RecentFile {
	if s.workingDir == "" {
		return s.recentsNoRepo(limit, extLower, showHidden, showGitignored, report)
	}

	m := s.matcher()
	extGlobs := make([]string, len(extLower))
	for i, e := range extLower {
		extGlobs[i] = ":(icase)*" + e
	}
	excludeFrom := s.walkExcludeArgs()

	var logOut, untrackedOut, statusOut string
	g := new(errgroup.Group)
	g.Go(func() error {
		logOut = s.recentsLog()
		return nil
	})
	g.Go(func() error {
		untrackedOut = s.recentsUntracked(extGlobs, excludeFrom, showHidden, showGitignored, report)
		return nil
	})
	g.Go(func() error {
		statusOut = s.recentsStatusITA()
		return nil
	})
	_ = g.Wait() // workers never return errors; they degrade to "".

	var results []model.RecentFile
	seen := map[string]struct{}{}

	// 1. Untracked files from git ls-files --others -z.
	for _, name := range strings.Split(untrackedOut, "\x00") {
		if name == "" {
			continue
		}
		rel, ok := s.relToRepoPath(name)
		if !ok {
			continue
		}
		if s.shouldSkip(rel, m) {
			continue
		}
		if !showHidden && hasHiddenParent(rel) {
			continue
		}
		if s.opts.WalkMaxDepth != nil && strings.Count(rel, "/") > *s.opts.WalkMaxDepth {
			continue
		}
		rf, ok := s.recentFileStat(rel, true)
		if !ok {
			continue
		}
		results = append(results, rf)
		seen[rel] = struct{}{}
	}

	// 2. Intent-to-add files (in index, no commit; absent from --others).
	for _, rel := range s.intentToAddPaths(statusOut) {
		if _, dup := seen[rel]; dup {
			continue
		}
		if !s.matchesExt(rel, extLower) {
			continue
		}
		if s.shouldSkip(rel, m) {
			continue
		}
		if !showHidden && hasHiddenParent(rel) {
			continue
		}
		rf, ok := s.recentFileStat(rel, true)
		if !ok {
			continue
		}
		results = append(results, rf)
		seen[rel] = struct{}{}
	}

	// 3. Tracked files from the recents log (4-field format: no %ae).
	results = append(results, s.recentsFromLog(logOut, extLower, showHidden, m, seen)...)

	// 4. Staged-but-never-committed files.
	for _, rel := range s.recentsStaged() {
		if _, dup := seen[rel]; dup {
			continue
		}
		if !s.matchesExt(rel, extLower) {
			continue
		}
		if s.shouldSkip(rel, m) {
			continue
		}
		if !showHidden && hasHiddenParent(rel) {
			continue
		}
		rf, ok := s.recentFileStat(rel, true)
		if !ok {
			continue
		}
		results = append(results, rf)
		seen[rel] = struct{}{}
	}

	sortRecentsDesc(results)
	if limit <= 0 {
		return []model.RecentFile{}
	}
	if len(results) > limit {
		results = results[:limit]
	}
	if results == nil {
		results = []model.RecentFile{}
	}
	return results
}

// recentsLog runs the recents log probe. NOTE: this format intentionally DROPS
// %ae — it has four NUL-separated fields (hash, author, ct, subject), unlike the
// history/batch format which has five. Do not unify them.
func (s *GitService) recentsLog() string {
	out, err := s.run(s.workingDir, timeoutDefault,
		"log",
		"-z",
		"--max-count=50",
		"--format=%x00%H%x00%an%x00%ct%x00%s",
		"--name-only",
		"--diff-filter=ACDMR",
	)
	if err != nil {
		return ""
	}
	return string(out)
}

// recentsUntracked runs git ls-files --others to discover untracked files
// matching the extension globs. It uses the configurable walk timeout because
// this probe walks the whole working tree.
func (s *GitService) recentsUntracked(extGlobs, excludeFrom []string, showHidden, showGitignored, report bool) string {
	args := []string{"ls-files", "--others", "-z"}
	if !showGitignored {
		args = append(args, "--exclude-standard")
	}
	args = append(args, excludeFrom...)
	args = append(args, "--")
	args = append(args, extGlobs...)
	timeout := s.opts.walkTimeout()
	started := time.Now()
	out, err := s.run(s.workingDir, timeout, args...)
	if report {
		walk := WalkReport{Gitignored: showGitignored, Command: describeWalkCommand(append(append([]string{}, readOnlyArgs...), args...)), Elapsed: time.Since(started), Timeout: timeout, ShowHidden: showHidden, UseIgnoreFiles: s.opts.UseIgnoreFiles, WalkMaxDepth: copyDepth(s.opts.WalkMaxDepth), ExcludeDirCount: len(s.excludeDirs)}
		if err == nil {
			s.reportWalk(walk)
		} else {
			if errors.Is(err, context.DeadlineExceeded) {
				walk.TimedOut = true
				walk.Error = "timeout"
			} else {
				walk.Error = "git_command_failed"
			}
			s.recordWalk(walk)
			if walk.TimedOut && s.opts.OnWalk != nil {
				s.notifyWalk(walk)
			}
		}
	}
	if err != nil {
		return ""
	}
	return string(out)
}

func copyDepth(depth *int) *int {
	if depth == nil {
		return nil
	}
	v := *depth
	return &v
}

func describeWalkCommand(args []string) string {
	parts := []string{"git"}
	for i := 0; i < len(args); i++ {
		arg := args[i]
		if arg == "--exclude-from" {
			parts = append(parts, "--exclude-from", "<configured ignore file>")
			i++
			continue
		}
		if strings.HasPrefix(arg, "--exclude-from=") {
			parts = append(parts, "--exclude-from=<configured ignore file>")
			continue
		}
		if strings.HasPrefix(arg, "--exclude=") && filepath.IsAbs(strings.TrimPrefix(arg, "--exclude=")) {
			parts = append(parts, "--exclude=<configured exclusion>")
			continue
		}
		if filepath.IsAbs(arg) {
			parts = append(parts, "<configured path>")
			continue
		}
		if strings.ContainsAny(arg, " \t\"'") {
			parts = append(parts, strconv.Quote(arg))
		} else {
			parts = append(parts, arg)
		}
	}
	return strings.Join(parts, " ")
}

func (s *GitService) reportWalk(report WalkReport) {
	s.recordWalk(report)
	s.notifyWalk(report)
}

func (s *GitService) notifyWalk(report WalkReport) {
	if s.opts.OnWalk != nil {
		// The server keys timeouts by these legacy identity fields; keeping the
		// evidence-only fields out of the callback lets a matching success clear it.
		s.opts.OnWalk(WalkReport{Dir: report.Dir, Gitignored: report.Gitignored, TimedOut: report.TimedOut})
	}
}

func (s *GitService) recordWalk(report WalkReport) {
	if s.walkPrefix != "" {
		report.Dir = path.Join(s.walkPrefix, report.Dir)
	}
	copy := report
	copy.WalkMaxDepth = copyDepth(report.WalkMaxDepth)
	identity := walkIdentity{dir: copy.Dir, gitignored: copy.Gitignored}
	s.walkEvidence.mu.Lock()
	defer s.walkEvidence.mu.Unlock()
	s.walkEvidence.sequence++
	entry := walkEvidenceEntry{report: copy, sequence: s.walkEvidence.sequence}
	if copy.TimedOut || copy.Error != "" {
		if _, exists := s.walkEvidence.failures[identity]; exists || len(s.walkEvidence.failures) < walkEvidenceFailureLimit {
			s.walkEvidence.failures[identity] = entry
		} else {
			s.walkEvidence.unretainedFailures++
		}
		return
	}
	delete(s.walkEvidence.failures, identity)
	s.walkEvidence.lastCompleted = &entry
}

// LastWalkReport returns the latest known outstanding failure ahead of the
// latest completion. It performs no filesystem or Git work.
func (s *GitService) LastWalkReport() (WalkReport, bool) {
	if s.walkEvidence == nil {
		return WalkReport{}, false
	}
	s.walkEvidence.mu.RLock()
	defer s.walkEvidence.mu.RUnlock()
	var latest *walkEvidenceEntry
	for _, entry := range s.walkEvidence.failures {
		if latest == nil || entry.sequence > latest.sequence {
			candidate := entry
			latest = &candidate
		}
	}
	if latest == nil {
		latest = s.walkEvidence.lastCompleted
	}
	if latest == nil {
		return WalkReport{}, false
	}
	copy := latest.report
	copy.WalkMaxDepth = copyDepth(latest.report.WalkMaxDepth)
	copy.UnknownFailures = s.walkEvidence.unretainedFailures
	return copy, true
}

// recentsStatusITA runs the intent-to-add status probe (-uno: no untracked
// enumeration, just the index).
func (s *GitService) recentsStatusITA() string {
	out, err := s.run(s.workingDir, timeoutDefault, "status", "--porcelain=v1", "-uno", "-z")
	if err != nil {
		return ""
	}
	return string(out)
}

// recentsStaged returns repoPath-relative names of staged files
// ("git diff --cached --name-only -z").
func (s *GitService) recentsStaged() []string {
	out, err := s.run(s.workingDir, timeoutStaged, "diff", "--cached", "--name-only", "-z")
	if err != nil {
		return nil
	}
	var paths []string
	for _, name := range strings.Split(string(out), "\x00") {
		if name == "" {
			continue
		}
		if rel, ok := s.relToRepoPath(name); ok {
			paths = append(paths, rel)
		}
	}
	return paths
}

// intentToAddPaths extracts repoPath-relative paths of intent-to-add files
// (" A" status) from a NUL-delimited porcelain status output.
func (s *GitService) intentToAddPaths(statusOutput string) []string {
	var paths []string
	entries := strings.Split(statusOutput, "\x00")
	for i := 0; i < len(entries); i++ {
		entry := entries[i]
		if len(entry) < 4 {
			continue
		}
		xy := entry[:2]
		if xy[0] == 'R' || xy[0] == 'C' || xy[1] == 'R' || xy[1] == 'C' {
			i++
		}
		if xy != " A" {
			continue
		}
		if rel, ok := s.relToRepoPath(entry[3:]); ok {
			paths = append(paths, rel)
		}
	}
	return paths
}

// recentsFromLog parses the recents log output into tracked RecentFiles,
// skipping anything already seen, hidden (when showHidden is false), excluded,
// ignored, or missing on disk. seen is updated in place.
func (s *GitService) recentsFromLog(
	logOut string,
	extLower []string,
	showHidden bool,
	m *ignore.Matcher,
	seen map[string]struct{},
) []model.RecentFile {
	var out []model.RecentFile
	var cur *logInfo
	addFile := func(name string) {
		if cur == nil || name == "" {
			return
		}
		rel, ok := s.relToRepoPath(name)
		if !ok {
			return
		}
		if s.shouldSkip(rel, m) {
			return
		}
		if !s.matchesExt(rel, extLower) {
			return
		}
		if !showHidden && hasHiddenParent(rel) {
			return
		}
		if _, dup := seen[rel]; dup {
			return
		}
		info, ok := statRegularNonSymlink(filepath.Join(s.repoPath, rel))
		if !ok {
			return
		}
		seen[rel] = struct{}{}
		out = append(out, model.RecentFile{
			Path:       rel,
			Date:       info.ModTime().UTC(),
			AuthorName: orUnknown(cur.author),
			Message:    cur.message,
			Hexsha:     cur.hexsha,
			Untracked:  false,
		})
	}

	if strings.HasPrefix(logOut, "\x00") {
		expectFirstFile := false
		tokens := strings.Split(logOut, "\x00")
		for i := 0; i < len(tokens); i++ {
			tok := tokens[i]
			if tok == "" {
				if i+4 < len(tokens) {
					cur = &logInfo{
						hexsha:  tokens[i+1],
						author:  tokens[i+2],
						ct:      tokens[i+3],
						message: tokens[i+4],
					}
					expectFirstFile = true
					i += 4
				}
				continue
			}
			name := tok
			if expectFirstFile {
				name = strings.TrimPrefix(name, "\n")
				expectFirstFile = false
			}
			addFile(name)
		}
		return out
	}

	for _, line := range strings.Split(logOut, "\n") {
		if line == "" {
			continue
		}
		if strings.Contains(line, "\x00") {
			fields := strings.SplitN(line, "\x00", 4)
			if len(fields) >= 4 {
				cur = &logInfo{
					hexsha:  fields[0],
					author:  fields[1],
					ct:      fields[2],
					message: fields[3],
				}
			}
			continue
		}
		addFile(line)
	}
	return out
}

type logInfo struct {
	hexsha  string
	author  string
	ct      string
	message string
}

// recentFileStat stats an untracked candidate and builds its RecentFile, or
// reports false when the path is missing, not a regular file, or a symlink.
func (s *GitService) recentFileStat(rel string, untracked bool) (model.RecentFile, bool) {
	info, ok := statRegularNonSymlink(filepath.Join(s.repoPath, rel))
	if !ok {
		return model.RecentFile{}, false
	}
	return model.RecentFile{
		Path:      rel,
		Date:      info.ModTime().UTC(),
		Untracked: untracked,
	}, true
}

// recentsNoRepo handles the recents query when repoPath is not itself a git
// repo: it aggregates immediate child repositories' recents (prefixing their
// paths) plus loose .md files at the top level and in non-git subdirectories.
func (s *GitService) recentsNoRepo(limit int, extLower []string, showHidden, showGitignored, report bool) []model.RecentFile {
	m := s.matcher()
	childRepos := s.discoverChildRepos()

	var results []model.RecentFile
	if len(childRepos) > 0 {
		seen := map[string]struct{}{}
		childNames := map[string]struct{}{}
		for _, c := range childRepos {
			childNames[filepath.Base(c)] = struct{}{}
		}
		for _, childPath := range childRepos {
			name := filepath.Base(childPath)
			childOpts := s.opts
			onWalk := s.opts.OnWalk
			childOpts.OnWalk = func(r WalkReport) {
				r.Dir = path.Join(name, r.Dir)
				if onWalk != nil {
					onWalk(r)
				}
			}
			child := NewService(childPath, childOpts)
			child.walkEvidence = s.walkEvidence
			child.walkPrefix = path.Join(s.walkPrefix, name)
			prefix := name + "/"
			// Worked out afresh rather than cached under the child's own path:
			// this list is cached whole, under this directory's, which is all
			// its watcher can name when it drops it.
			for _, rf := range child.computeRecents(limit, extLower, showHidden, showGitignored, report) {
				rf.Path = prefix + rf.Path
				results = append(results, rf)
				seen[rf.Path] = struct{}{}
			}
		}
		for _, rf := range s.looseMarkdown(extLower, childNames, seen) {
			if s.shouldSkip(rf.Path, m) {
				continue
			}
			results = append(results, rf)
		}
	} else {
		// Truly no git: walk for matching files, all untracked.
		for _, rf := range s.looseMarkdown(extLower, nil, map[string]struct{}{}) {
			if s.shouldSkip(rf.Path, m) {
				continue
			}
			results = append(results, rf)
		}
	}

	sortRecentsDesc(results)
	if limit <= 0 {
		return []model.RecentFile{}
	}
	if len(results) > limit {
		results = results[:limit]
	}
	if results == nil {
		results = []model.RecentFile{}
	}
	return results
}
