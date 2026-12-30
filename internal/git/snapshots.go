package git

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/mschulkind-oss/vantage/internal/gitenv"
	"github.com/mschulkind-oss/vantage/internal/model"
)

const (
	planningCommitLimit = 200
	planningPairLimit   = 200
	planningBlobLimit   = 64 * 1024
	planningTextLimit   = 2 * 1024 * 1024
	planningPathLimit   = 2 * 1024 * 1024
	// planningHistoryWindow is the stage-transition evidence window.
	planningHistoryWindow   = 168 * time.Hour
	planningSnapshotTimeout = 30 * time.Second
)

// planningLogLimit bounds the commit list git may emit. Git is told the exact
// window cutoff, so every line it emits is an eligible commit and the cap
// counts only those; the bound is a variable so a test can shrink it.
var planningLogLimit = 16 * 1024

// planningNow supplies the clock for the window cutoff; a test can fix it.
var planningNow = func() time.Time { return time.Now().UTC() }

type boundedOutput struct {
	bytes.Buffer
	limit     int
	truncated bool
}

func (b *boundedOutput) Write(p []byte) (int, error) {
	remaining := b.limit - b.Len()
	if remaining > 0 {
		if remaining > len(p) {
			remaining = len(p)
		}
		_, _ = b.Buffer.Write(p[:remaining])
	}
	if remaining < len(p) {
		b.truncated = true
	}
	return len(p), nil
}

func (s *GitService) runBounded(cwd string, timeout time.Duration, limit int, args ...string) ([]byte, bool, error) {
	return s.runBoundedCtx(context.Background(), cwd, timeout, limit, args...)
}

func (s *GitService) runBoundedCtx(parent context.Context, cwd string, timeout time.Duration, limit int, args ...string) ([]byte, bool, error) {
	ctx, cancel := context.WithTimeout(parent, timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, "git", append(append([]string{}, readOnlyArgs...), args...)...)
	cmd.Dir = cwd
	cmd.Env = gitenv.Scrubbed()
	out := &boundedOutput{limit: limit}
	cmd.Stdout = struct{ io.Writer }{out}
	if err := cmd.Run(); err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return out.Bytes(), out.truncated, ctxErr
		}
		return out.Bytes(), out.truncated, err
	}
	return out.Bytes(), out.truncated, nil
}

func unavailableSnapshots(reason string) model.PlanningSnapshots {
	return model.PlanningSnapshots{
		Status:    "unavailable",
		Reason:    reason,
		Snapshots: []model.PlanningSnapshot{},
	}
}

func (s *GitService) snapshotSubdirPrefix() (string, bool) {
	repoInTree, err := filepath.Rel(s.workingDir, s.repoPath)
	if err != nil || repoInTree == ".." || strings.HasPrefix(repoInTree, ".."+string(filepath.Separator)) {
		return "", false
	}
	if repoInTree == "." {
		return "", true
	}
	return filepath.ToSlash(repoInTree), true
}

func isObjectHash(s string) bool {
	if len(s) != 40 && len(s) != 64 {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
			return false
		}
	}
	return true
}

// planningLog lists the in-window Markdown commits git reports for the given
// log options. A non-empty reason means the output could not be used.
func (s *GitService) planningLog(ctx context.Context, windowStart time.Time, mode ...string) ([]snapshotCommit, bool, string) {
	prefix, ok := s.snapshotSubdirPrefix()
	if !ok {
		return nil, false, "Local Git history could not be scoped to the served directory."
	}
	args := append([]string{"log"}, mode...)
	args = append(args, "--max-count="+strconv.Itoa(planningCommitLimit+1),
		"--since-as-filter="+windowStart.Format(time.RFC3339), "--format=%H%x00%ct",
		"--")
	if prefix == "" {
		args = append(args, ":(icase)*.md", ":(icase)*.markdown")
	} else {
		args = append(args, ":(icase)"+prefix+"/*.md", ":(icase)"+prefix+"/*.markdown")
	}
	out, cut, err := s.runBoundedCtx(ctx, s.workingDir, timeoutDefault, planningLogLimit, args...)
	if err != nil {
		return nil, false, "Local Git history could not be read."
	}
	if cut {
		// The byte bound may end inside a record. Only complete records are kept.
		if i := bytes.LastIndexByte(out, '\n'); i >= 0 {
			out = out[:i+1]
		} else {
			out = nil
		}
	}
	lines := strings.Split(strings.TrimSuffix(string(out), "\n"), "\n")
	commits := make([]snapshotCommit, 0, len(lines))
	for _, line := range lines {
		if line == "" {
			continue
		}
		fields := strings.SplitN(line, "\x00", 2)
		if len(fields) != 2 || !isObjectHash(fields[0]) {
			return nil, false, "Git returned an unreadable commit list."
		}
		seconds, parseErr := strconv.ParseInt(fields[1], 10, 64)
		if parseErr != nil {
			return nil, false, "Git returned an unreadable commit date."
		}
		date := time.Unix(seconds, 0).UTC()
		if date.Before(windowStart) {
			continue
		}
		commits = append(commits, snapshotCommit{sha: fields[0], date: date})
	}
	return commits, cut, ""
}

// PlanningSnapshots returns bounded historical Markdown source pairs. Markdown
// is deliberately interpreted by the shared TypeScript scanner, not GitService.
func (s *GitService) PlanningSnapshots() model.PlanningSnapshots {
	ctx, cancel := context.WithTimeout(context.Background(), planningSnapshotTimeout)
	defer cancel()
	return s.PlanningSnapshotsContext(ctx)
}

// PlanningSnapshotsContext is [GitService.PlanningSnapshots] bounded by ctx.
func (s *GitService) PlanningSnapshotsContext(ctx context.Context) model.PlanningSnapshots {
	if s.workingDir == "" {
		return unavailableSnapshots("This repository has no local Git history.")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	if ctx.Err() != nil {
		return unavailableSnapshots("Local Git history inspection timed out.")
	}
	prefix, prefixOK := s.snapshotSubdirPrefix()
	if !prefixOK {
		return unavailableSnapshots("Local Git history could not be scoped to the served directory.")
	}

	// Only Markdown commits in the window are listed, so code commits and older
	// history cannot use up the commit cap. --since-as-filter drops commits
	// older than the cutoff without ending the walk, so a recent commit behind
	// a backdated one is still found.
	//
	// Non-merge commits come from a --full-history walk, which reaches Markdown
	// commits on every merged branch; default simplification would follow only
	// the parent a merge is identical to and drop them. Merges are listed
	// separately with --full-history --diff-merges=first-parent so merges on
	// side branches are reached too, while still listing a merge only when its
	// diff against its first parent (the one the pair walk compares) touches a
	// Markdown file. A merge without such a change never uses up the commit cap.
	windowStart := planningNow().Add(-planningHistoryWindow)
	if windowStart.Nanosecond() != 0 {
		// Git compares whole seconds, so the cutoff is rounded up to the next
		// whole second; Go's eligibility check uses the same threshold.
		windowStart = windowStart.Truncate(time.Second).Add(time.Second)
	}
	windowStart = windowStart.UTC()
	nonMerge, nonMergeCut, reason := s.planningLog(ctx, windowStart, "--full-history", "--no-merges")
	if reason != "" {
		return unavailableSnapshots(reason)
	}
	merges, mergeCut, reason := s.planningLog(ctx, windowStart, "--full-history", "--merges", "--diff-merges=first-parent", "--diff-filter=ACDMRT", "-s")
	if reason != "" {
		return unavailableSnapshots(reason)
	}
	cut := nonMergeCut || mergeCut
	commits := append(nonMerge, merges...)
	sort.SliceStable(commits, func(i, j int) bool {
		return commits[i].date.After(commits[j].date)
	})
	partial := cut || len(commits) > planningCommitLimit
	reason = ""
	if cut {
		addSnapshotReason(&reason, "The local history output exceeded its "+strconv.Itoa(planningLogLimit)+"-byte safety bound; older eligible commits may be missing.")
	}
	if len(commits) > planningCommitLimit {
		addSnapshotReason(&reason, "The local history exceeded the "+strconv.Itoa(planningCommitLimit)+"-commit inspection limit.")
	}
	if len(commits) > planningCommitLimit {
		commits = commits[:planningCommitLimit]
	}
	shallow, _, shallowErr := s.runBoundedCtx(ctx, s.workingDir, timeoutDefault, 64, "rev-parse", "--is-shallow-repository")
	shallowCommits := map[string]struct{}{}
	boundaryKnown := shallowErr == nil
	if shallowErr != nil {
		partial = true
		addSnapshotReason(&reason, "Git could not establish whether local history is shallow.")
	} else if strings.TrimSpace(string(shallow)) == "true" {
		partial = true
		addSnapshotReason(&reason, "The local repository is shallow; older history may be unavailable.")
		var shallowListErr error
		shallowCommits, shallowListErr = s.readShallowCommitsCtx(ctx)
		if shallowListErr != nil {
			boundaryKnown = false
			addSnapshotReason(&reason, "The shallow boundary list was unavailable.")
		}
	}

	result := model.PlanningSnapshots{
		Status:    "complete",
		Snapshots: []model.PlanningSnapshot{},
	}
	textBytes := 0
	consideredPairs := 0
	stop := false
	for _, commit := range commits {
		if stop {
			break
		}
		if ctx.Err() != nil {
			partial, stop = true, true
			addSnapshotReason(&reason, "Local Git history inspection timed out.")
			break
		}
		if !boundaryKnown {
			partial, stop = true, true
			addSnapshotReason(&reason, "Git could not verify whether the first commit is a root or shallow boundary.")
			break
		}
		result.CommitsExamined++
		commitObject, objectCut, objectErr := s.runBoundedCtx(ctx, s.workingDir, timeoutDefault, 64*1024, "cat-file", "commit", commit.sha)
		if objectErr != nil || objectCut {
			partial, stop = true, true
			addSnapshotReason(&reason, "A commit's parent information was unavailable.")
			break
		}
		parents := rawCommitParents(commitObject)
		root := len(parents) == 0
		_, atShallowBoundary := shallowCommits[commit.sha]
		if !root {
			if !isObjectHash(parents[0]) {
				partial, stop = true, true
				addSnapshotReason(&reason, "A commit's first-parent identifier was malformed.")
				break
			}
			if atShallowBoundary {
				partial, stop = true, true
				addSnapshotReason(&reason, "A first parent is unavailable at a shallow boundary.")
				break
			}
			if _, _, parentErr := s.runBoundedCtx(ctx, s.workingDir, timeoutDefault, 1024,
				"cat-file", "-e", parents[0]+"^{commit}"); parentErr != nil {
				partial, stop = true, true
				addSnapshotReason(&reason, "A first parent is unavailable, including at a shallow boundary.")
				break
			}
		}
		var changed []byte
		var changedCut bool
		var err error
		diffArgs := []string{"diff-tree"}
		if root {
			diffArgs = append(diffArgs, "--root", "--no-commit-id", "--name-only", "-r", "-z", "--no-renames", commit.sha)
		} else {
			diffArgs = append(diffArgs, "--no-commit-id", "--name-only", "-r", "-z", "--no-renames", parents[0], commit.sha)
		}
		if prefix != "" {
			diffArgs = append(diffArgs, "--", ":(literal)"+prefix)
		}
		changed, changedCut, err = s.runBoundedCtx(ctx, s.workingDir, timeoutDefault, planningPathLimit, diffArgs...)
		if err != nil {
			partial, stop = true, true
			addSnapshotReason(&reason, "Git could not enumerate a commit's changed paths.")
			break
		}
		if changedCut {
			partial = true
			addSnapshotReason(&reason, "A commit's changed-path list exceeded its inspection limit.")
			if end := bytes.LastIndexByte(changed, 0); end >= 0 {
				changed = changed[:end+1]
			} else {
				changed = nil
			}
		}
		paths := strings.Split(string(changed), "\x00")
		filtered := make([]string, 0, len(paths))
		for _, path := range paths {
			if !markdownSnapshotPath(path) {
				continue
			}
			if local, ok := s.snapshotLocalPath(path); ok {
				filtered = append(filtered, local)
			}
		}
		sort.Slice(filtered, func(i, j int) bool { return codeUnitLess(filtered[i], filtered[j]) })
		for _, localPath := range filtered {
			if ctx.Err() != nil {
				partial = true
				addSnapshotReason(&reason, "Local Git history inspection timed out.")
				stop = true
				break
			}
			if consideredPairs == planningPairLimit {
				partial = true
				addSnapshotReason(&reason, "The history exceeded the "+strconv.Itoa(planningPairLimit)+" source-pair inspection limit.")
				stop = true
				break
			}
			consideredPairs++
			beforeRev := ""
			if !root {
				beforeRev = parents[0]
			}
			before, beforeExists, beforeErr := s.snapshotBlob(ctx, beforeRev, localPath, root)
			after, afterExists, afterErr := s.snapshotBlob(ctx, commit.sha, localPath, false)
			if beforeErr != nil || afterErr != nil {
				partial = true
				if ctx.Err() != nil {
					addSnapshotReason(&reason, "Local Git history inspection timed out.")
					stop = true
					break
				}
				addSnapshotReason(&reason, "A changed source blob was unavailable.")
				continue
			}
			pairBytes := len(before) + len(after)
			if pairBytes+textBytes > planningTextLimit {
				partial = true
				addSnapshotReason(&reason, "The history exceeded the 2 MiB source-text limit.")
				stop = true
				break
			}
			textBytes += pairBytes
			result.Snapshots = append(result.Snapshots, model.PlanningSnapshot{
				Path: localPath, CommitHexsha: commit.sha, CommitDate: commit.date,
				Before: string(before), After: string(after),
				BeforeExists: beforeExists, AfterExists: afterExists,
			})
		}
	}
	if partial {
		result.Status = "partial"
		result.Truncated = true
		result.Reason = reason
	}
	return result
}

func rawCommitParents(commit []byte) []string {
	header := string(commit)
	if end := strings.Index(header, "\n\n"); end >= 0 {
		header = header[:end]
	}
	var parents []string
	for _, line := range strings.Split(header, "\n") {
		if strings.HasPrefix(line, "parent ") {
			parents = append(parents, strings.TrimPrefix(line, "parent "))
		}
	}
	return parents
}

func (s *GitService) readShallowCommitsCtx(ctx context.Context) (map[string]struct{}, error) {
	pathOut, pathCut, err := s.runBoundedCtx(ctx, s.workingDir, timeoutDefault, 4096, "rev-parse", "--git-path", "shallow")
	if err != nil {
		return nil, err
	}
	if pathCut {
		return nil, errors.New("shallow metadata path exceeded its limit")
	}
	path := strings.TrimSpace(string(pathOut))
	if !filepath.IsAbs(path) {
		path = filepath.Join(s.workingDir, path)
	}
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	contents, err := io.ReadAll(io.LimitReader(file, 1024*1024+1))
	if err != nil || len(contents) > 1024*1024 {
		return nil, errors.New("shallow boundary list exceeds 1 MiB")
	}
	result := make(map[string]struct{})
	for _, sha := range strings.Fields(string(contents)) {
		result[sha] = struct{}{}
	}
	return result, nil
}

func addSnapshotReason(reason *string, message string) {
	if *reason == "" {
		*reason = message
		return
	}
	if !strings.Contains(*reason, message) {
		*reason += " " + message
	}
}

func codeUnitLess(a, b string) bool {
	aUnits := utf16.Encode([]rune(a))
	bUnits := utf16.Encode([]rune(b))
	for i := 0; i < len(aUnits) && i < len(bUnits); i++ {
		if aUnits[i] != bUnits[i] {
			return aUnits[i] < bUnits[i]
		}
	}
	return len(aUnits) < len(bUnits)
}

type snapshotCommit struct {
	sha  string
	date time.Time
}

func markdownSnapshotPath(path string) bool {
	if path == "" || strings.HasPrefix(path, "/") || strings.Contains(path, "\\") {
		return false
	}
	for _, part := range strings.Split(path, "/") {
		if part == "" || part == "." || part == ".." {
			return false
		}
	}
	ext := filepath.Ext(path)
	return strings.EqualFold(ext, ".md") || strings.EqualFold(ext, ".markdown")
}

func (s *GitService) snapshotLocalPath(gitPath string) (string, bool) {
	repoInTree, err := filepath.Rel(s.workingDir, s.repoPath)
	if err != nil || repoInTree == ".." || strings.HasPrefix(repoInTree, ".."+string(filepath.Separator)) {
		return "", false
	}
	if repoInTree == "." {
		return gitPath, true
	}
	prefix := filepath.ToSlash(repoInTree) + "/"
	if !strings.HasPrefix(gitPath, prefix) {
		return "", false
	}
	return strings.TrimPrefix(gitPath, prefix), true
}

func (s *GitService) snapshotBlob(ctx context.Context, revision, path string, empty bool) ([]byte, bool, error) {
	if empty {
		return []byte{}, false, nil
	}
	entries, cut, err := s.runBoundedCtx(ctx, s.workingDir, timeoutDefault, 4096,
		"ls-tree", "-z", revision, "--", ":(literal)"+s.repoRelativePath(path))
	if err != nil || cut {
		return nil, false, errUnavailableBlob
	}
	if len(entries) == 0 {
		return []byte{}, false, nil
	}
	entry := strings.SplitN(strings.TrimSuffix(string(entries), "\x00"), "\t", 2)[0]
	fields := strings.Fields(entry)
	if len(fields) != 3 || fields[1] != "blob" || !isObjectHash(fields[2]) {
		return nil, false, errUnavailableBlob
	}
	if fields[0] == "120000" {
		return []byte{}, false, nil
	}
	sizeOut, _, err := s.runBoundedCtx(ctx, s.workingDir, timeoutDefault, 64,
		"cat-file", "-s", fields[2])
	if err != nil {
		return nil, false, errUnavailableBlob
	}
	size, err := strconv.Atoi(strings.TrimSpace(string(sizeOut)))
	if err != nil {
		return nil, false, errUnavailableBlob
	}
	if size > planningBlobLimit {
		// An oversized document contributes only its leading frontmatter, which
		// stage detection reads. Git is stopped once that prefix has arrived.
		prefix, err := s.readBlobPrefix(ctx, fields[2], planningBlobLimit)
		if err != nil {
			return nil, false, errUnavailableBlob
		}
		leading, ok := leadingFrontmatter(prefix)
		if !ok {
			return nil, false, errUnavailableBlob
		}
		return leading, true, nil
	}
	blob, cut, err := s.runBoundedCtx(ctx, s.workingDir, timeoutDefault, planningBlobLimit,
		"cat-file", "blob", fields[2])
	if err != nil || cut || !utf8.Valid(blob) {
		return nil, false, errUnavailableBlob
	}
	return blob, true, nil
}

// readBlobPrefix returns the first limit bytes of a blob. Git is killed once
// they are read, so the rest of the blob is never streamed. A kill after a
// full prefix is an intentional stop, not a read failure.
func (s *GitService) readBlobPrefix(parentCtx context.Context, blob string, limit int) ([]byte, error) {
	ctx, cancel := context.WithTimeout(parentCtx, timeoutDefault)
	defer cancel()
	cmd := exec.CommandContext(ctx, "git", append(append([]string{}, readOnlyArgs...), "cat-file", "blob", blob)...)
	cmd.Dir = s.workingDir
	cmd.Env = gitenv.Scrubbed()
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	prefix, more, readErr := readPrefix(stdout, limit)
	if readErr != nil || more {
		cancel()
	}
	waitErr := cmd.Wait()
	if readErr != nil {
		return nil, readErr
	}
	if more {
		return prefix, nil
	}
	if waitErr != nil {
		return nil, waitErr
	}
	return prefix, nil
}

// readPrefix reads at most limit bytes from r. more reports that r held at
// least limit bytes, so the caller may stop reading.
func readPrefix(r io.Reader, limit int) (prefix []byte, more bool, err error) {
	buf := make([]byte, limit)
	n, err := io.ReadFull(r, buf)
	switch {
	case err == nil:
		return buf, true, nil
	case errors.Is(err, io.EOF), errors.Is(err, io.ErrUnexpectedEOF):
		return buf[:n], false, nil
	default:
		return buf[:n], false, err
	}
}

// leadingFrontmatter returns the part of an oversized document's first
// planningBlobLimit bytes that stage detection reads. A document opening with a
// `---` or `+++` delimiter line keeps its prefix through the closing delimiter
// when that delimiter lies within the prefix; otherwise it keeps the whole
// prefix. The result is trimmed to a whole UTF-8 sequence; a prefix that is not
// UTF-8 is unreadable.
func leadingFrontmatter(prefix []byte) ([]byte, bool) {
	if end := frontmatterEnd(prefix); end > 0 {
		prefix = prefix[:end]
	}
	return utf8Prefix(prefix)
}

// frontmatterEnd returns the offset just past the closing delimiter of a
// frontmatter block that opens the document, or 0 when there is none within
// the prefix.
func frontmatterEnd(prefix []byte) int {
	firstEnd := bytes.IndexByte(prefix, '\n')
	if firstEnd < 0 {
		return 0
	}
	delimiter := strings.TrimSuffix(string(prefix[:firstEnd]), "\r")
	if delimiter != "---" && delimiter != "+++" {
		return 0
	}
	offset := firstEnd + 1
	for offset < len(prefix) {
		next := bytes.IndexByte(prefix[offset:], '\n')
		if next < 0 {
			return 0
		}
		line := strings.TrimSuffix(string(prefix[offset:offset+next]), "\r")
		offset += next + 1
		if line == delimiter {
			return offset
		}
	}
	return 0
}

// utf8Prefix drops a sequence cut at the end of prefix, so that a whole rune
// remains. A prefix that is not UTF-8 is reported as unreadable.
func utf8Prefix(prefix []byte) ([]byte, bool) {
	end := len(prefix)
	for trim := 0; trim < utf8.UTFMax && !utf8.Valid(prefix[:end]); trim++ {
		end--
	}
	if !utf8.Valid(prefix[:end]) {
		return nil, false
	}
	return prefix[:end], true
}

var errUnavailableBlob = snapshotError("unavailable source blob")

type snapshotError string

func (e snapshotError) Error() string { return string(e) }
