package git

import (
	"bytes"
	"context"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// commitSnapshotAt commits everything in dir with the given author and
// committer date, so a test can place history inside or outside the window.
func commitSnapshotAt(t *testing.T, dir, message string, when time.Time) string {
	t.Helper()
	runGit(t, dir, "add", ".")
	cmd := exec.Command("git", "commit", "-q", "-m", message)
	cmd.Dir = dir
	stamp := when.Format(time.RFC3339)
	cmd.Env = append(gitEnv(), "GIT_AUTHOR_DATE="+stamp, "GIT_COMMITTER_DATE="+stamp)
	out, err := cmd.CombinedOutput()
	require.NoErrorf(t, err, "git commit: %s", out)
	return strings.TrimSpace(runGit(t, dir, "rev-parse", "HEAD"))
}

// countingReader reports how many bytes were pulled from it.
type countingReader struct {
	r    io.Reader
	read int
}

func (c *countingReader) Read(p []byte) (int, error) {
	n, err := c.r.Read(p)
	c.read += n
	return n, err
}

func commitSnapshot(t *testing.T, dir, message string) string {
	t.Helper()
	runGit(t, dir, "add", ".")
	runGit(t, dir, "commit", "-m", message)
	return strings.TrimSpace(runGit(t, dir, "rev-parse", "HEAD"))
}

func TestPlanningSnapshotsDistinguishesVerifiedRootAndStageTransition(t *testing.T) {
	repo := initRepo(t)
	writeFile(t, repo, "docs/a.md", "---\nstage: SKETCH\n---\n")
	root := commitSnapshot(t, repo, "add planning document")
	writeFile(t, repo, "docs/a.md", "---\nstage: DECIDED\n---\n")
	transition := commitSnapshot(t, repo, "change saved stage")

	result := NewService(repo, Options{}).PlanningSnapshots()
	require.Equal(t, "complete", result.Status)
	require.False(t, result.Truncated)
	require.Len(t, result.Snapshots, 2)
	require.Equal(t, transition, result.Snapshots[0].CommitHexsha)
	require.Equal(t, "---\nstage: SKETCH\n---\n", result.Snapshots[0].Before)
	require.Equal(t, "---\nstage: DECIDED\n---\n", result.Snapshots[0].After)
	require.Equal(t, root, result.Snapshots[1].CommitHexsha)
	require.False(t, result.Snapshots[1].BeforeExists, "verified root has an empty prior tree")
}

func TestPlanningSnapshotsDoesNotTreatShallowBoundaryAsRoot(t *testing.T) {
	repo := initRepo(t)
	writeFile(t, repo, "docs/a.md", "---\nstage: SKETCH\n---\n")
	commitSnapshot(t, repo, "first")
	writeFile(t, repo, "docs/a.md", "---\nstage: DECIDED\n---\n")
	shallow := commitSnapshot(t, repo, "second")
	gitDir := strings.TrimSpace(runGit(t, repo, "rev-parse", "--git-dir"))
	require.NoError(t, os.WriteFile(filepath.Join(repo, gitDir, "shallow"), []byte(shallow+"\n"), 0o644))

	result := NewService(repo, Options{}).PlanningSnapshots()
	require.Equal(t, "partial", result.Status)
	require.True(t, result.Truncated)
	require.Contains(t, result.Reason, "shallow boundary")
	require.Empty(t, result.Snapshots)
}

func TestPlanningSnapshotsReportsUnavailableForNonGitRepository(t *testing.T) {
	dir := t.TempDir()
	result := NewService(dir, Options{}).PlanningSnapshots()
	require.Equal(t, "unavailable", result.Status)
	require.NotEmpty(t, result.Reason)
	require.NotNil(t, result.Snapshots)
	require.Empty(t, result.Snapshots)
}

func TestPlanningSnapshotsBoundsBlobAndTotalBytes(t *testing.T) {
	repo := initRepo(t)
	writeFile(t, repo, "docs/large.md", strings.Repeat("x", planningBlobLimit+1))
	for i := 0; i < 45; i++ {
		writeFile(t, repo, filepath.Join("docs", strings.Repeat("a", i)+"-source.md"), "---\nstage: SKETCH\n---\n"+strings.Repeat("x", planningBlobLimit-128))
	}
	commitSnapshot(t, repo, "bounded sources")

	result := NewService(repo, Options{}).PlanningSnapshots()
	require.Equal(t, "partial", result.Status)
	require.True(t, result.Truncated)
	for _, pair := range result.Snapshots {
		require.LessOrEqual(t, len(pair.Before)+len(pair.After), planningBlobLimit*2)
		require.LessOrEqual(t, len(pair.Before), planningBlobLimit)
		require.LessOrEqual(t, len(pair.After), planningBlobLimit)
	}
	var total int
	for _, pair := range result.Snapshots {
		total += len(pair.Before) + len(pair.After)
	}
	require.LessOrEqual(t, total, planningTextLimit)
	require.Less(t, len(result.Snapshots), 45, "the total source-text cap should stop the batch")
}

func TestPlanningSnapshotsKeepsOnlyFrontmatterOfOversizedDocument(t *testing.T) {
	repo := initRepo(t)
	frontmatter := "---\nstage: DECIDED\n---\n"
	writeFile(t, repo, "docs/large.md", frontmatter+strings.Repeat("body line\n", 2*planningBlobLimit/10))
	commitSnapshot(t, repo, "add large document")

	result := NewService(repo, Options{}).PlanningSnapshots()
	require.Equal(t, "complete", result.Status)
	require.False(t, result.Truncated)
	require.Len(t, result.Snapshots, 1)
	require.Equal(t, frontmatter, result.Snapshots[0].After)
	require.True(t, result.Snapshots[0].AfterExists)
}

func TestPlanningSnapshotsKeepsLeadingPrefixOfOversizedBodylessDocument(t *testing.T) {
	repo := initRepo(t)
	writeFile(t, repo, "docs/large.md", strings.Repeat("x", planningBlobLimit+1))
	commitSnapshot(t, repo, "add oversized source")

	result := NewService(repo, Options{}).PlanningSnapshots()
	require.Equal(t, "complete", result.Status)
	require.Len(t, result.Snapshots, 1)
	require.Len(t, result.Snapshots[0].After, planningBlobLimit)
}

func TestReadPrefixStopsAtLimit(t *testing.T) {
	source := &countingReader{r: bytes.NewReader(make([]byte, 1024*1024))}
	prefix, more, err := readPrefix(source, planningBlobLimit)
	require.NoError(t, err)
	require.True(t, more)
	require.Len(t, prefix, planningBlobLimit)
	require.Equal(t, planningBlobLimit, source.read, "reader must not consume the rest of the blob")
}

func TestRunBoundedRetainsNoMoreThanItsLimit(t *testing.T) {
	repo := initRepo(t)
	writeFile(t, repo, "docs/large.md", strings.Repeat("y", 100*1024))
	sha := commitSnapshot(t, repo, "large")
	blob := strings.TrimSpace(runGit(t, repo, "rev-parse", sha+":docs/large.md"))

	out, cut, err := NewService(repo, Options{}).runBounded(repo, timeoutDefault, 1024, "cat-file", "blob", blob)
	require.NoError(t, err)
	require.True(t, cut)
	require.Len(t, out, 1024)
}

func TestPlanningSnapshotsIgnoresHistoryOutsideWindowForCap(t *testing.T) {
	repo := initRepo(t)
	old := time.Now().UTC().Add(-170 * time.Hour)
	writeFile(t, repo, "docs/a.md", "---\nstage: SKETCH\n---\n")
	commitSnapshotAt(t, repo, "initial", old)
	for i := 0; i < planningCommitLimit; i++ {
		writeFile(t, repo, "docs/a.md", "---\nstage: stage-"+strconv.Itoa(i)+"\n---\n")
		commitSnapshotAt(t, repo, "buffered update", old)
	}
	writeFile(t, repo, "docs/a.md", "---\nstage: DECIDED\n---\n")
	commitSnapshot(t, repo, "recent transition")

	result := NewService(repo, Options{}).PlanningSnapshots()
	require.Equal(t, "complete", result.Status)
	require.False(t, result.Truncated)
	require.Equal(t, 1, result.CommitsExamined)
	require.Len(t, result.Snapshots, 1)
}

func TestPlanningSnapshotsCapsCommitCount(t *testing.T) {
	repo := initRepo(t)
	writeFile(t, repo, "docs/a.md", "---\nstage: SKETCH\n---\n")
	commitSnapshot(t, repo, "initial")
	for i := 0; i < planningCommitLimit+1; i++ {
		writeFile(t, repo, "docs/a.md", "---\nstage: stage-"+strconv.Itoa(i)+"\n---\n")
		commitSnapshot(t, repo, "stage update")
	}

	result := NewService(repo, Options{}).PlanningSnapshots()
	require.Equal(t, "partial", result.Status)
	require.Equal(t, planningCommitLimit, result.CommitsExamined)
	require.Contains(t, result.Reason, strconv.Itoa(planningCommitLimit)+"-commit inspection limit")
	require.Len(t, result.Snapshots, planningCommitLimit)
}

func TestPlanningSnapshotsCapsPairsDeterministically(t *testing.T) {
	repo := initRepo(t)
	for i := 0; i < planningPairLimit+1; i++ {
		writeFile(t, repo, filepath.Join("docs", strings.Repeat("a", 3)+string(rune('a'+i%26))+"-"+strings.Repeat("x", i)+".md"), "---\nstage: SKETCH\n---\n")
	}
	commitSnapshot(t, repo, "many files")
	result := NewService(repo, Options{}).PlanningSnapshots()
	require.Equal(t, "partial", result.Status)
	require.Len(t, result.Snapshots, planningPairLimit)
	paths := make([]string, 0, len(result.Snapshots))
	for _, pair := range result.Snapshots {
		paths = append(paths, pair.Path)
	}
	require.True(t, sort.StringsAreSorted(paths))
}

func TestPlanningSnapshotsFindsRecentCommitBehindBackdatedCommits(t *testing.T) {
	repo := initRepo(t)
	now := time.Now().UTC()
	writeFile(t, repo, "docs/a.md", "---\nstage: SKETCH\n---\n")
	commitSnapshotAt(t, repo, "recent root", now.Add(-3*time.Hour))
	for i := 0; i < 3; i++ {
		writeFile(t, repo, "docs/a.md", "---\nstage: backdated-"+strconv.Itoa(i)+"\n---\n")
		commitSnapshotAt(t, repo, "backdated", now.Add(-400*time.Hour))
	}
	writeFile(t, repo, "docs/a.md", "---\nstage: DECIDED\n---\n")
	commitSnapshotAt(t, repo, "recent transition", now.Add(-time.Hour))

	result := NewService(repo, Options{}).PlanningSnapshots()
	require.Equal(t, "complete", result.Status)
	require.Equal(t, 2, result.CommitsExamined)
	require.Len(t, result.Snapshots, 2)
}

func TestPlanningSnapshotsBufferCommitsDoNotExhaustLogBound(t *testing.T) {
	repo := initRepo(t)
	now := time.Now().UTC()
	writeFile(t, repo, "docs/a.md", "---\nstage: SKETCH\n---\n")
	commitSnapshotAt(t, repo, "eligible ancestor", now.Add(-3*time.Hour))
	for i := 0; i < 120; i++ {
		writeFile(t, repo, "docs/a.md", "---\nstage: old-"+strconv.Itoa(i)+"\n---\n")
		commitSnapshotAt(t, repo, "older than window", now.Add(-170*time.Hour))
	}
	writeFile(t, repo, "docs/a.md", "---\nstage: DECIDED\n---\n")
	commitSnapshotAt(t, repo, "recent transition", now.Add(-time.Hour))

	saved := planningLogLimit
	planningLogLimit = 1024
	t.Cleanup(func() { planningLogLimit = saved })

	result := NewService(repo, Options{}).PlanningSnapshots()
	require.Equal(t, "complete", result.Status)
	require.False(t, result.Truncated)
	require.Equal(t, 2, result.CommitsExamined)
	require.Len(t, result.Snapshots, 2)
}

func TestPlanningSnapshotsBufferCommitsDoNotDisplaceEligibleAtCap(t *testing.T) {
	repo := initRepo(t)
	now := time.Now().UTC()
	writeFile(t, repo, "docs/a.md", "---\nstage: SKETCH\n---\n")
	commitSnapshotAt(t, repo, "eligible root", now.Add(-5*time.Hour))
	for i := 0; i < planningCommitLimit-1; i++ {
		writeFile(t, repo, "docs/a.md", "---\nstage: stage-"+strconv.Itoa(i)+"\n---\n")
		commitSnapshotAt(t, repo, "eligible update", now.Add(-4*time.Hour))
	}
	for i := 0; i < 50; i++ {
		writeFile(t, repo, "docs/a.md", "---\nstage: old-"+strconv.Itoa(i)+"\n---\n")
		commitSnapshotAt(t, repo, "former buffer", now.Add(-170*time.Hour))
	}

	result := NewService(repo, Options{}).PlanningSnapshots()
	require.Equal(t, "complete", result.Status)
	require.False(t, result.Truncated)
	require.Equal(t, planningCommitLimit, result.CommitsExamined)
}

func TestPlanningSnapshotsCutoffIsWholeSecondForGitAndGo(t *testing.T) {
	repo := initRepo(t)
	// The cutoff is 2026-12-13T12:00:00.5Z; rounded up it is 12:00:01 and is the
	// first eligible second. The commit at 12:00:00 is outside the window.
	now := time.Date(2026, 12, 20, 12, 0, 0, 500_000_000, time.UTC)
	saved := planningNow
	planningNow = func() time.Time { return now }
	t.Cleanup(func() { planningNow = saved })

	writeFile(t, repo, "docs/a.md", "---\nstage: SKETCH\n---\n")
	commitSnapshotAt(t, repo, "before cutoff", time.Date(2026, 12, 13, 12, 0, 0, 0, time.UTC))
	writeFile(t, repo, "docs/a.md", "---\nstage: SHAPED\n---\n")
	commitSnapshotAt(t, repo, "first eligible second", time.Date(2026, 12, 13, 12, 0, 1, 0, time.UTC))
	writeFile(t, repo, "docs/a.md", "---\nstage: DECIDED\n---\n")
	commitSnapshotAt(t, repo, "recent", time.Date(2026, 12, 20, 11, 0, 0, 0, time.UTC))

	result := NewService(repo, Options{}).PlanningSnapshots()
	require.Equal(t, "complete", result.Status)
	require.Equal(t, 2, result.CommitsExamined)
}

func TestPlanningSnapshotsByteBoundKeepsCompleteRecordsAndDisclosesSeparately(t *testing.T) {
	repo := initRepo(t)
	now := time.Now().UTC()
	writeFile(t, repo, "docs/a.md", "---\nstage: SKETCH\n---\n")
	commitSnapshotAt(t, repo, "root", now.Add(-5*time.Hour))
	for i := 0; i < 4; i++ {
		writeFile(t, repo, "docs/a.md", "---\nstage: stage-"+strconv.Itoa(i)+"\n---\n")
		commitSnapshotAt(t, repo, "update", now.Add(-time.Duration(4-i)*time.Hour))
	}

	// Each record is 40 hex digits, NUL, a 10-digit date and a newline: 52 bytes.
	// The bound keeps two whole records and cuts the third in its middle.
	saved := planningLogLimit
	planningLogLimit = 2*52 + 20
	t.Cleanup(func() { planningLogLimit = saved })

	result := NewService(repo, Options{}).PlanningSnapshots()
	require.Equal(t, "partial", result.Status)
	require.Equal(t, 2, result.CommitsExamined)
	require.NotEqual(t, "unavailable", result.Status)
	require.Contains(t, result.Reason, "safety bound")
	require.NotContains(t, result.Reason, "commit inspection limit")
}

func TestPlanningSnapshotsMergesWithoutMarkdownChangeDoNotUseCommitCap(t *testing.T) {
	repo := initRepo(t)
	now := time.Now().UTC()
	writeFile(t, repo, "docs/a.md", "---\nstage: SKETCH\n---\n")
	root := commitSnapshotAt(t, repo, "root", now.Add(-5*time.Hour))
	runGit(t, repo, "checkout", "-q", "-b", "side")
	writeFile(t, repo, "docs/a.md", "---\nstage: OLDER BRANCH\n---\n")
	side := commitSnapshotAt(t, repo, "older markdown change", now.Add(-6*time.Hour))
	runGit(t, repo, "checkout", "-q", "main")

	// Each merge keeps the first parent's tree, so its first-parent diff is
	// empty, yet it differs from the second parent. These merges must not use
	// up the commit cap; the eligible Markdown commits stay visible.
	stamp := now.Add(-4 * time.Hour).Format(time.RFC3339)
	cur := root
	for i := 0; i < planningCommitLimit+5; i++ {
		cmd := exec.Command("git", "commit-tree", "-p", cur, "-p", side, "-m", "merge "+strconv.Itoa(i), cur+"^{tree}")
		cmd.Dir = repo
		cmd.Env = append(gitEnv(), "GIT_AUTHOR_DATE="+stamp, "GIT_COMMITTER_DATE="+stamp)
		out, err := cmd.CombinedOutput()
		require.NoErrorf(t, err, "git commit-tree: %s", out)
		cur = strings.TrimSpace(string(out))
	}
	runGit(t, repo, "update-ref", "refs/heads/main", cur)

	result := NewService(repo, Options{}).PlanningSnapshots()
	require.Equal(t, "complete", result.Status)
	require.False(t, result.Truncated)
	// The root and the side-branch change are both eligible; the merges are not.
	require.Equal(t, 2, result.CommitsExamined)
	require.Len(t, result.Snapshots, 2)
	require.Equal(t, side, result.Snapshots[1].CommitHexsha)
}

func TestPlanningSnapshotsKeepsMergedBranchTransitionsThatRevertBeforeMerge(t *testing.T) {
	repo := initRepo(t)
	now := time.Now().UTC()
	writeFile(t, repo, "docs/a.md", "---\nstage: SKETCH\n---\n")
	commitSnapshotAt(t, repo, "root", now.Add(-5*time.Hour))
	runGit(t, repo, "checkout", "-q", "-b", "side")
	writeFile(t, repo, "docs/a.md", "---\nstage: SHAPED\n---\n")
	change := commitSnapshotAt(t, repo, "stage change", now.Add(-4*time.Hour))
	writeFile(t, repo, "docs/a.md", "---\nstage: SKETCH\n---\n")
	revert := commitSnapshotAt(t, repo, "stage revert", now.Add(-3*time.Hour))
	runGit(t, repo, "checkout", "-q", "main")
	// The merge's tree equals main's, so its first-parent diff has no Markdown change.
	runGit(t, repo, "merge", "-q", "--no-ff", "-m", "merge side", "side")

	result := NewService(repo, Options{}).PlanningSnapshots()
	require.Equal(t, "complete", result.Status)
	require.False(t, result.Truncated)
	require.Equal(t, 3, result.CommitsExamined)
	shas := make([]string, 0, len(result.Snapshots))
	for _, pair := range result.Snapshots {
		shas = append(shas, pair.CommitHexsha)
	}
	require.Contains(t, shas, change)
	require.Contains(t, shas, revert)
}

func TestPlanningSnapshotsEmptyWindowBehindShallowBoundaryIsNotComplete(t *testing.T) {
	source := initRepo(t)
	now := time.Now().UTC()
	writeFile(t, source, "docs/a.md", "---\nstage: SKETCH\n---\n")
	commitSnapshotAt(t, source, "recent ancestor", now.Add(-3*time.Hour))
	writeFile(t, source, "docs/a.md", "---\nstage: DECIDED\n---\n")
	commitSnapshotAt(t, source, "backdated tip", now.Add(-400*time.Hour))

	// The clone holds only the backdated tip. Its recent ancestor lies beyond
	// the shallow boundary, so an empty window must not be reported complete.
	clone := filepath.Join(t.TempDir(), "clone")
	runGit(t, source, "clone", "-q", "--depth", "1", "file://"+source, clone)

	result := NewService(clone, Options{}).PlanningSnapshots()
	require.Equal(t, "partial", result.Status)
	require.Contains(t, result.Reason, "shallow")
	require.Empty(t, result.Snapshots)
}

func TestPlanningSnapshotsKeepsSideBranchMergeTransition(t *testing.T) {
	repo := initRepo(t)
	now := time.Now().UTC()
	writeFile(t, repo, "docs/a.md", "---\nstage: SKETCH\n---\n")
	commitSnapshotAt(t, repo, "root", now.Add(-6*time.Hour))

	// Create a side branch `feature` that merges `sub` and introduces a stage
	// change directly in the side-branch merge commit (e.g. conflict resolution),
	// then merge `feature` into `main` where `main` already has the same tree
	// via another edit so only the side-branch merge records the transition.
	runGit(t, repo, "checkout", "-q", "-b", "feature")
	writeFile(t, repo, "code.txt", "feature\n")
	commitSnapshotAt(t, repo, "feature code", now.Add(-5*time.Hour))
	runGit(t, repo, "checkout", "-q", "-b", "sub")
	writeFile(t, repo, "sub.txt", "sub\n")
	commitSnapshotAt(t, repo, "sub code", now.Add(-4*time.Hour))
	runGit(t, repo, "checkout", "-q", "feature")
	runGit(t, repo, "merge", "-q", "--no-ff", "--no-commit", "sub")
	writeFile(t, repo, "docs/a.md", "---\nstage: DECIDED\n---\n")
	sideMerge := commitSnapshotAt(t, repo, "side merge sets DECIDED", now.Add(-3*time.Hour))

	runGit(t, repo, "checkout", "-q", "main")
	writeFile(t, repo, "docs/a.md", "---\nstage: DECIDED\n---\n")
	commitSnapshotAt(t, repo, "main sets DECIDED", now.Add(-2*time.Hour))
	runGit(t, repo, "merge", "-q", "--no-ff", "-m", "merge feature", "feature")

	result := NewService(repo, Options{}).PlanningSnapshots()
	require.Equal(t, "complete", result.Status)
	require.False(t, result.Truncated)
	shas := make([]string, 0, len(result.Snapshots))
	for _, pair := range result.Snapshots {
		shas = append(shas, pair.CommitHexsha)
	}
	require.Contains(t, shas, sideMerge)
}

func TestPlanningSnapshotsSubdirectoryScoping(t *testing.T) {
	repo := initRepo(t)
	now := time.Now().UTC()
	planningNow = func() time.Time { return now }
	t.Cleanup(func() { planningNow = time.Now })

	writeFile(t, repo, "other/outside.md", "outside\n")
	commitSnapshotAt(t, repo, "outside commit", now.Add(-2*time.Hour))
	writeFile(t, repo, "sub/inside.md", "---\nstage: DRAFTED\n---\n")
	commitSnapshotAt(t, repo, "inside commit", now.Add(-1*time.Hour))

	subdir := filepath.Join(repo, "sub")
	result := NewService(subdir, Options{}).PlanningSnapshots()
	require.Equal(t, "complete", result.Status)
	require.Equal(t, 1, result.CommitsExamined, "must only examine commits touching the served subdirectory")
	require.Len(t, result.Snapshots, 1)
	require.Equal(t, "inside.md", result.Snapshots[0].Path)
}

func TestPlanningSnapshotsContextCancellation(t *testing.T) {
	repo := initRepo(t)
	now := time.Now().UTC()
	planningNow = func() time.Time { return now }
	t.Cleanup(func() { planningNow = time.Now })

	writeFile(t, repo, "a.md", "a\n")
	commitSnapshotAt(t, repo, "commit", now.Add(-1*time.Hour))

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	result := NewService(repo, Options{}).PlanningSnapshotsContext(ctx)
	require.Equal(t, "unavailable", result.Status)
}

func TestPlanningSnapshotsSkipsSymlinkBlob(t *testing.T) {
	repo := initRepo(t)
	now := time.Now().UTC()
	planningNow = func() time.Time { return now }
	t.Cleanup(func() { planningNow = time.Now })

	writeFile(t, repo, "real.md", "---\nstage: DRAFTED\n---\n")
	require.NoError(t, os.Symlink("real.md", filepath.Join(repo, "link.md")))
	commitSnapshotAt(t, repo, "commit with symlink", now.Add(-1*time.Hour))

	result := NewService(repo, Options{}).PlanningSnapshots()
	require.Equal(t, "complete", result.Status)
	require.False(t, result.Truncated)
	for _, snap := range result.Snapshots {
		if snap.Path == "link.md" {
			require.False(t, snap.AfterExists, "symlink mode 120000 must be skipped by snapshotBlob")
			require.Empty(t, snap.After)
		}
	}
}

func TestIsObjectHashSupportsSHA1AndSHA256(t *testing.T) {
	require.True(t, isObjectHash(strings.Repeat("a", 40)))
	require.True(t, isObjectHash(strings.Repeat("b", 64)))
	require.False(t, isObjectHash(strings.Repeat("c", 39)))
	require.False(t, isObjectHash(strings.Repeat("d", 63)))
	require.False(t, isObjectHash(strings.Repeat("z", 40)))
}
