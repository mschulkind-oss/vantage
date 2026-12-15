package review

import (
	"fmt"
	"log/slog"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/mschulkind-oss/vantage/internal/model"
)

// cmdDoc is the document used by the command tests. Line 3 holds the first
// paragraph, line 5 the second; blockTextAt canonicalizes (lowercases,
// collapses whitespace) what it captures.
const cmdDoc = "# Title\n\nFirst Paragraph text.\n\nSecond Paragraph HERE.\n"

// anchoredComment builds a comment anchored at sourceLine.
func anchoredComment(id, text string, sourceLine int) model.ReviewComment {
	c := model.NewReviewComment(id, text, 1700000000)
	c.Anchor = &model.CommentAnchor{SourceLine: sourceLine}
	return c
}

func TestAddCommentCreatesReviewAndCapturesBlock(t *testing.T) {
	s := NewStore(t.TempDir())

	data, err := s.AddComment("a.md", "", anchoredComment("c1", "tighten", 3), cmdDoc)
	require.NoError(t, err)
	require.Len(t, data.Comments, 1)
	require.Equal(t, "first paragraph text.", data.Comments[0].CapturedBlock)

	// The command persisted: a fresh Get sees the same comment.
	stored, err := s.Get("a.md", "")
	require.NoError(t, err)
	require.NotNil(t, stored)
	require.Len(t, stored.Comments, 1)
	require.Equal(t, "first paragraph text.", stored.Comments[0].CapturedBlock)
	require.NotNil(t, stored.Comments[0].Reactions, "reactions must round-trip as []")
}

func TestAddCommentAppendsToExistingReview(t *testing.T) {
	s := NewStore(t.TempDir())
	_, err := s.AddComment("a.md", "", anchoredComment("c1", "one", 3), cmdDoc)
	require.NoError(t, err)

	data, err := s.AddComment("a.md", "", anchoredComment("c2", "two", 5), cmdDoc)
	require.NoError(t, err)
	require.Len(t, data.Comments, 2)
	require.Equal(t, "second paragraph here.", data.Comments[1].CapturedBlock)
}

func TestAddCommentAnchorlessCapturesEmpty(t *testing.T) {
	s := NewStore(t.TempDir())
	data, err := s.AddComment("a.md", "", model.NewReviewComment("c1", "doc-level", 1700000000), cmdDoc)
	require.NoError(t, err)
	require.Empty(t, data.Comments[0].CapturedBlock)
}

func TestAddCommentIgnoresClientCapturedBlock(t *testing.T) {
	s := NewStore(t.TempDir())
	c := anchoredComment("c1", "x", 3)
	// CapturedBlock is server-owned: whatever the caller put there is replaced
	// by the capture from the document.
	c.CapturedBlock = "client-supplied lie"
	data, err := s.AddComment("a.md", "", c, cmdDoc)
	require.NoError(t, err)
	require.Equal(t, "first paragraph text.", data.Comments[0].CapturedBlock)
}

func TestEditCommentTextStampsEditedAt(t *testing.T) {
	s := NewStore(t.TempDir())
	_, err := s.AddComment("a.md", "", anchoredComment("c1", "old wording", 3), cmdDoc)
	require.NoError(t, err)

	data, err := s.EditCommentText("a.md", "", "c1", "new wording", cmdDoc)
	require.NoError(t, err)
	require.Equal(t, "new wording", data.Comments[0].Comment)
	require.Greater(t, data.Comments[0].EditedAt, float64(0))
}

func TestEditCommentTextUnknownID(t *testing.T) {
	s := NewStore(t.TempDir())
	_, err := s.AddComment("a.md", "", anchoredComment("c1", "x", 3), cmdDoc)
	require.NoError(t, err)

	_, err = s.EditCommentText("a.md", "", "nope", "text", cmdDoc)
	require.ErrorIs(t, err, ErrCommentNotFound)
}

func TestCommandsOnAbsentReviewReturnNotFound(t *testing.T) {
	s := NewStore(t.TempDir())
	_, err := s.EditCommentText("ghost.md", "", "c1", "x", cmdDoc)
	require.ErrorIs(t, err, ErrCommentNotFound)
	_, err = s.SetResolved("ghost.md", "", "c1", true)
	require.ErrorIs(t, err, ErrCommentNotFound)
	_, err = s.Reply("ghost.md", "", "c1", "", "hi", cmdDoc)
	require.ErrorIs(t, err, ErrCommentNotFound)
	_, err = s.DeleteComment("ghost-delete.md", "", "c1")
	require.ErrorIs(t, err, ErrCommentNotFound)
	_, err = s.DismissMany("ghost.md", "", nil)
	require.ErrorIs(t, err, ErrReviewNotFound)
}

func TestSetResolvedBothWays(t *testing.T) {
	s := NewStore(t.TempDir())
	_, err := s.AddComment("a.md", "", anchoredComment("c1", "x", 3), cmdDoc)
	require.NoError(t, err)

	data, err := s.SetResolved("a.md", "", "c1", true)
	require.NoError(t, err)
	require.True(t, data.Comments[0].Resolved)
	// A dismissal records no reaction — it is not a conversation turn.
	require.Empty(t, data.Comments[0].Reactions)

	data, err = s.SetResolved("a.md", "", "c1", false)
	require.NoError(t, err)
	require.False(t, data.Comments[0].Resolved)
}

func TestReplyAppendsReactionAndRecaptures(t *testing.T) {
	s := NewStore(t.TempDir())
	_, err := s.AddComment("a.md", "", anchoredComment("c1", "x", 3), cmdDoc)
	require.NoError(t, err)

	// The document changed since the comment was created; the follow-up
	// re-captures because the reviewer is looking at the current text.
	edited := "# Title\n\nRewritten paragraph.\n\nSecond Paragraph HERE.\n"
	// The scanner proves no question unit covers the anchor (a plain note).
	data, err := s.ReplyFrom("a.md", "", "c1", "", "still unclear", scannedDoc(s, edited, map[string]Unit{}), false)
	require.NoError(t, err)

	c := data.Comments[0]
	require.Equal(t, model.OwnershipUnowned, c.Ownership)
	require.Len(t, c.Reactions, 1)
	require.Equal(t, "reviewer", c.Reactions[0].Actor)
	require.Equal(t, "needs_clarification", c.Reactions[0].Kind)
	require.Equal(t, "still unclear", c.Reactions[0].Summary)
	require.Greater(t, c.Reactions[0].Timestamp, float64(0))
	require.Equal(t, "rewritten paragraph.", c.CapturedBlock)
	require.False(t, c.Resolved)
}

func TestReopenReplyClearsResolved(t *testing.T) {
	s := NewStore(t.TempDir())
	_, err := s.AddComment("a.md", "", anchoredComment("c1", "x", 3), cmdDoc)
	require.NoError(t, err)
	_, err = s.SetResolved("a.md", "", "c1", true)
	require.NoError(t, err)

	data, err := s.ReopenReply("a.md", "", "c1", "", "not fixed", cmdDoc)
	require.NoError(t, err)
	require.False(t, data.Comments[0].Resolved)
	require.Len(t, data.Comments[0].Reactions, 1)
	require.Equal(t, "needs_clarification", data.Comments[0].Reactions[0].Kind)
}

func TestDismissManyAllResolvesEveryComment(t *testing.T) {
	s := NewStore(t.TempDir())
	_, err := s.AddComment("a.md", "", anchoredComment("c1", "one", 3), cmdDoc)
	require.NoError(t, err)
	_, err = s.AddComment("a.md", "", anchoredComment("c2", "two", 5), cmdDoc)
	require.NoError(t, err)

	data, err := s.DismissMany("a.md", "", nil)
	require.NoError(t, err)
	for _, c := range data.Comments {
		require.True(t, c.Resolved, "comment %s", c.ID)
		require.Empty(t, c.Reactions, "dismissal must not record reactions")
	}
}

func TestDismissManyByIDsTargetsOnlyListed(t *testing.T) {
	s := NewStore(t.TempDir())
	_, err := s.AddComment("a.md", "", anchoredComment("c1", "one", 3), cmdDoc)
	require.NoError(t, err)
	_, err = s.AddComment("a.md", "", anchoredComment("c2", "two", 5), cmdDoc)
	require.NoError(t, err)

	// Unknown ids are ignored, listed ones resolved, others untouched.
	data, err := s.DismissMany("a.md", "", []string{"c2", "ghost"})
	require.NoError(t, err)
	require.False(t, data.Comments[0].Resolved)
	require.True(t, data.Comments[1].Resolved)
}

func TestDeleteCommentRemoves(t *testing.T) {
	s := NewStore(t.TempDir())
	_, err := s.AddComment("a.md", "", anchoredComment("c1", "one", 3), cmdDoc)
	require.NoError(t, err)
	_, err = s.AddComment("a.md", "", anchoredComment("c2", "two", 5), cmdDoc)
	require.NoError(t, err)

	data, err := s.DeleteComment("a.md", "", "c1")
	require.NoError(t, err)
	require.Len(t, data.Comments, 1)
	require.Equal(t, "c2", data.Comments[0].ID)

	_, err = s.DeleteComment("a.md", "", "c1")
	require.ErrorIs(t, err, ErrCommentNotFound)
}

// --- ApplyResponses ---

// seedForResponses creates a review with one comment anchored at line 3 whose
// captured block is cmdDoc's first paragraph.
func seedForResponses(t *testing.T, s *Store) {
	t.Helper()
	c := model.NewReviewComment("abcd1234", "please fix", 1700000000)
	c.Anchor = &model.CommentAnchor{SourceLine: 3}
	_, err := s.AddComment("a.md", "", c, cmdDoc)
	require.NoError(t, err)
}

func TestApplyResponsesRecordsReactionWithHonestCapture(t *testing.T) {
	s := NewStore(t.TempDir())
	seedForResponses(t, s)

	after := "# Title\n\nFixed paragraph text.\n\nSecond Paragraph HERE.\n"
	data, applied, err := s.ApplyResponses("a.md", "",
		[]ResponseEntry{{ShortID: "abcd", Summary: "Fixed it", Nonce: "n1"}}, after)
	require.NoError(t, err)
	require.Equal(t, 1, applied)

	c := data.Comments[0]
	require.Len(t, c.Reactions, 1)
	r := c.Reactions[0]
	require.Equal(t, "agent", r.Actor)
	require.Equal(t, "addressed", r.Kind)
	require.Equal(t, "Fixed it", r.Summary)
	// before = what the reviewer was looking at when commenting; after = the
	// delivered document's block.
	require.Equal(t, "first paragraph text.", r.BeforeText)
	require.Equal(t, "fixed paragraph text.", r.AfterText)
	require.Equal(t, []string{"n1"}, data.Nonces)

	// Persisted, not just returned.
	stored, err := s.Get("a.md", "")
	require.NoError(t, err)
	require.Len(t, stored.Comments[0].Reactions, 1)
	require.Equal(t, []string{"n1"}, stored.Nonces)
}

func TestApplyResponsesNonceDedupAcrossBatches(t *testing.T) {
	s := NewStore(t.TempDir())
	seedForResponses(t, s)

	entries := []ResponseEntry{{ShortID: "abcd", Summary: "Fixed it", Nonce: "n1"}}
	_, applied, err := s.ApplyResponses("a.md", "", entries, cmdDoc)
	require.NoError(t, err)
	require.Equal(t, 1, applied)

	// A replayed delivery (crash between persist and inbox delete) is a no-op.
	data, applied, err := s.ApplyResponses("a.md", "", entries, cmdDoc)
	require.NoError(t, err)
	require.Equal(t, 0, applied)
	require.Len(t, data.Comments[0].Reactions, 1)
	require.Equal(t, []string{"n1"}, data.Nonces)
}

func TestApplyResponsesSharedNonceWithinBatchAppliesAll(t *testing.T) {
	s := NewStore(t.TempDir())
	seedForResponses(t, s)
	c2 := model.NewReviewComment("ef567890", "also this", 1700000001)
	c2.Anchor = &model.CommentAnchor{SourceLine: 5}
	_, err := s.AddComment("a.md", "", c2, cmdDoc)
	require.NoError(t, err)

	// One batch may share a single nonce across its entries (answers to two
	// comments delivered together). Both must land; the nonce is recorded once.
	entries := []ResponseEntry{
		{ShortID: "abcd", Summary: "Fixed one", Nonce: "batch-nonce"},
		{ShortID: "ef56", Summary: "Fixed two", Nonce: "batch-nonce"},
	}
	data, applied, err := s.ApplyResponses("a.md", "", entries, cmdDoc)
	require.NoError(t, err)
	require.Equal(t, 2, applied)
	require.Len(t, data.Comments[0].Reactions, 1)
	require.Len(t, data.Comments[1].Reactions, 1)
	require.Equal(t, []string{"batch-nonce"}, data.Nonces)

	// A replay of that same batch is then fully deduped.
	_, applied, err = s.ApplyResponses("a.md", "", entries, cmdDoc)
	require.NoError(t, err)
	require.Equal(t, 0, applied)
}

func TestApplyResponsesExactDuplicateEntryInBatchSkipped(t *testing.T) {
	s := NewStore(t.TempDir())
	seedForResponses(t, s)

	// An agent re-appending its identical inbox line lands in one batch; the
	// byte-identical duplicate is applied once. The non-zero Round is load
	// bearing: ResponseEntry is the map key here, so making Round a pointer
	// would silently stop collapsing duplicates.
	e := ResponseEntry{ShortID: "abcd", Summary: "Fixed it", Nonce: "n1", Round: 2}
	data, applied, err := s.ApplyResponses("a.md", "", []ResponseEntry{e, e}, cmdDoc)
	require.NoError(t, err)
	require.Equal(t, 1, applied)
	require.Len(t, data.Comments[0].Reactions, 1)
}

func TestApplyResponsesUnknownShortIDSkippedWithoutConsumingNonce(t *testing.T) {
	s := NewStore(t.TempDir())
	seedForResponses(t, s)

	data, applied, err := s.ApplyResponses("a.md", "",
		[]ResponseEntry{{ShortID: "ffff", Summary: "went nowhere", Nonce: "n1"}}, cmdDoc)
	require.NoError(t, err)
	require.Equal(t, 0, applied)
	require.Empty(t, data.Comments[0].Reactions)
	require.Empty(t, data.Nonces, "a dropped response must not burn its nonce")
}

func TestApplyResponsesAmbiguousShortIDSkipped(t *testing.T) {
	s := NewStore(t.TempDir())
	seedForResponses(t, s)
	c2 := model.NewReviewComment("abcdffff", "second", 1700000001)
	_, err := s.AddComment("a.md", "", c2, cmdDoc)
	require.NoError(t, err)

	_, applied, err := s.ApplyResponses("a.md", "",
		[]ResponseEntry{{ShortID: "abcd", Summary: "which one?", Nonce: "n1"}}, cmdDoc)
	require.NoError(t, err)
	require.Equal(t, 0, applied)
}

func TestApplyResponsesEmptyNonceAlwaysApplies(t *testing.T) {
	s := NewStore(t.TempDir())
	seedForResponses(t, s)

	// A missing nonce means "no dedup key": it must neither be recorded nor
	// cause later empty-nonce deliveries to be swallowed.
	for i := 0; i < 2; i++ {
		_, applied, err := s.ApplyResponses("a.md", "",
			[]ResponseEntry{{ShortID: "abcd", Summary: fmt.Sprintf("round %d", i)}}, cmdDoc)
		require.NoError(t, err)
		require.Equal(t, 1, applied)
	}
	data, err := s.Get("a.md", "")
	require.NoError(t, err)
	require.Len(t, data.Comments[0].Reactions, 2)
	require.Empty(t, data.Nonces)
}

func TestApplyResponsesNonceCapDropsOldest(t *testing.T) {
	s := NewStore(t.TempDir())
	seedForResponses(t, s)

	data, err := s.Get("a.md", "")
	require.NoError(t, err)
	for i := 0; i < maxNonces; i++ {
		data.Nonces = append(data.Nonces, fmt.Sprintf("n%03d", i))
	}
	require.NoError(t, s.Save("a.md", "", data))

	got, applied, err := s.ApplyResponses("a.md", "",
		[]ResponseEntry{{ShortID: "abcd", Summary: "one more", Nonce: "fresh"}}, cmdDoc)
	require.NoError(t, err)
	require.Equal(t, 1, applied)
	require.Len(t, got.Nonces, maxNonces)
	require.Equal(t, "n001", got.Nonces[0], "oldest nonce must be dropped")
	require.Equal(t, "fresh", got.Nonces[maxNonces-1])
}

func TestApplyResponsesNoReviewIsNoop(t *testing.T) {
	s := NewStore(t.TempDir())
	data, applied, err := s.ApplyResponses("ghost.md", "",
		[]ResponseEntry{{ShortID: "abcd", Summary: "x", Nonce: "n1"}}, cmdDoc)
	require.NoError(t, err)
	require.Nil(t, data)
	require.Zero(t, applied)

	// No review file was created as a side effect.
	stored, err := s.Get("ghost.md", "")
	require.NoError(t, err)
	require.Nil(t, stored)
}

// TestApplyResponsesContentDedup covers the (id, round, summary) dedup that
// backstops the nonce: an agent re-running its delivery step writes fresh
// nonces, so nonce dedup alone lets the same answer land under the same
// comment again and again.
func TestApplyResponsesContentDedup(t *testing.T) {
	cases := []struct {
		name    string
		batches [][]ResponseEntry
		applied []int // entries applied, per batch
	}{
		{
			// The redelivery: identical answer, identical round, fresh nonce.
			name: "same round and summary is skipped",
			batches: [][]ResponseEntry{
				{{ShortID: "abcd", Summary: "Fixed it", Nonce: "n1", Round: 1}},
				{{ShortID: "abcd", Summary: "Fixed it", Nonce: "n2", Round: 1}},
			},
			applied: []int{1, 0},
		},
		{
			// Not a redelivery: the reviewer pushed back and the agent stands by
			// its answer. Same words, different turn, both must be recorded.
			name: "same summary at a later round applies",
			batches: [][]ResponseEntry{
				{{ShortID: "abcd", Summary: "Fixed it", Nonce: "n1", Round: 1}},
				{{ShortID: "abcd", Summary: "Fixed it", Nonce: "n2", Round: 2}},
			},
			applied: []int{1, 1},
		},
		{
			name: "unknown-round duplicates are skipped",
			batches: [][]ResponseEntry{
				{{ShortID: "abcd", Summary: "Fixed it", Nonce: "n1", Round: RoundUnknown}},
				{{ShortID: "abcd", Summary: "Fixed it", Nonce: "n2", Round: RoundUnknown}},
			},
			applied: []int{1, 0},
		},
		{
			// An absent round is "not stated", not round 0: a delivery that names
			// its round is not the same turn as one that declined to.
			name: "unknown round does not match a stated round",
			batches: [][]ResponseEntry{
				{{ShortID: "abcd", Summary: "Fixed it", Nonce: "n1", Round: RoundUnknown}},
				{{ShortID: "abcd", Summary: "Fixed it", Nonce: "n2", Round: 0}},
			},
			applied: []int{1, 1},
		},
		{
			name: "nonce dedup still catches a replay with a different summary",
			batches: [][]ResponseEntry{
				{{ShortID: "abcd", Summary: "Fixed it", Nonce: "n1", Round: 1}},
				{{ShortID: "abcd", Summary: "Something else entirely", Nonce: "n1", Round: 2}},
			},
			applied: []int{1, 0},
		},
		{
			name: "a different summary at the same round is a separate answer",
			batches: [][]ResponseEntry{
				{{ShortID: "abcd", Summary: "Fixed it", Nonce: "n1", Round: 1}},
				{{ShortID: "abcd", Summary: "Also tightened the wording", Nonce: "n2", Round: 1}},
			},
			applied: []int{1, 1},
		},
		{
			// Summaries compare trimmed: a re-emitted line differing only in
			// padding is the same answer.
			name: "summaries compare whitespace-trimmed",
			batches: [][]ResponseEntry{
				{{ShortID: "abcd", Summary: "Fixed it", Nonce: "n1", Round: 1}},
				{{ShortID: "abcd", Summary: "  Fixed it\t", Nonce: "n2", Round: 1}},
			},
			applied: []int{1, 0},
		},
		{
			// Within one batch, distinct nonces defeat the byte-identical map key,
			// so the content check is what collapses these.
			name: "redelivery inside one batch is collapsed",
			batches: [][]ResponseEntry{{
				{ShortID: "abcd", Summary: "Fixed it", Nonce: "n1", Round: 1},
				{ShortID: "abcd", Summary: "Fixed it", Nonce: "n2", Round: 1},
			}},
			applied: []int{1},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s := NewStore(t.TempDir())
			seedForResponses(t, s)

			total := 0
			for i, batch := range tc.batches {
				data, applied, err := s.ApplyResponses("a.md", "", batch, cmdDoc)
				require.NoError(t, err)
				require.Equalf(t, tc.applied[i], applied, "batch %d applied count", i)
				total += tc.applied[i]
				require.Lenf(t, data.Comments[0].Reactions, total, "batch %d reaction count", i)
			}

			// Persisted, not merely returned: a redelivery that reappears after a
			// restart must still be recognized.
			stored, err := s.Get("a.md", "")
			require.NoError(t, err)
			require.Len(t, stored.Comments[0].Reactions, total)
		})
	}
}

// A reviewer reaction is a different turn, not a redelivery, even when it
// quotes the agent's wording back — only agent reactions can dedup a delivery.
func TestApplyResponsesContentDedupIgnoresReviewerReactions(t *testing.T) {
	s := NewStore(t.TempDir())
	seedForResponses(t, s)

	_, err := s.Reply("a.md", "", "abcd1234", "", "Fixed it", cmdDoc)
	require.NoError(t, err)

	data, applied, err := s.ApplyResponses("a.md", "",
		[]ResponseEntry{{ShortID: "abcd", Summary: "Fixed it", Nonce: "n1", Round: RoundUnknown}}, cmdDoc)
	require.NoError(t, err)
	require.Equal(t, 1, applied)
	require.Len(t, data.Comments[0].Reactions, 2)
	require.Equal(t, "agent", data.Comments[0].Reactions[1].Actor)
}

// A dropped duplicate must not burn its nonce: the nonce list is a record of
// deliveries that landed, and recording one for an entry that applied nothing
// would silently swallow a later, genuinely different delivery sharing it.
func TestApplyResponsesContentDuplicateDoesNotRecordNonce(t *testing.T) {
	s := NewStore(t.TempDir())
	seedForResponses(t, s)

	_, applied, err := s.ApplyResponses("a.md", "",
		[]ResponseEntry{{ShortID: "abcd", Summary: "Fixed it", Nonce: "n1", Round: 1}}, cmdDoc)
	require.NoError(t, err)
	require.Equal(t, 1, applied)

	data, applied, err := s.ApplyResponses("a.md", "",
		[]ResponseEntry{{ShortID: "abcd", Summary: "Fixed it", Nonce: "n2", Round: 1}}, cmdDoc)
	require.NoError(t, err)
	require.Zero(t, applied)
	require.Equal(t, []string{"n1"}, data.Nonces)
}

func TestEditCommentTextRecapturesBlock(t *testing.T) {
	s := NewStore(t.TempDir())
	_, err := s.AddComment("a.md", "", anchoredComment("c1", "please tighten", 3), cmdDoc)
	require.NoError(t, err)

	// Round 1: the agent rewrites the anchored block and delivers.
	v2 := strings.Replace(cmdDoc, "First Paragraph text.", "Version two text.", 1)
	_, applied, err := s.ApplyResponses("a.md", "",
		[]ResponseEntry{{ShortID: "c1", Summary: "round one", Nonce: "n1", Round: RoundUnknown}}, v2)
	require.NoError(t, err)
	require.Equal(t, 1, applied)

	// The reviewer rewords the comment while looking at v2 — the same situation
	// a reply puts them in, so the same capture point.
	data, err := s.EditCommentTextFrom("a.md", "", "c1", "still too long", scannedDoc(s, v2, map[string]Unit{}), "")
	require.NoError(t, err)
	require.Equal(t, "version two text.", data.Comments[0].CapturedBlock)

	v3 := strings.Replace(v2, "Version two text.", "Version three text.", 1)
	data, _, err = s.ApplyResponses("a.md", "",
		[]ResponseEntry{{ShortID: "c1", Summary: "round two", Nonce: "n2", Round: RoundUnknown}}, v3)
	require.NoError(t, err)

	r2 := data.Comments[0].Reactions[1]
	require.Equal(t, "version two text.", r2.BeforeText,
		"round two's diff must not span round one's changes")
	require.Equal(t, "version three text.", r2.AfterText)
}

func TestEditAfterDeliveryOutranksItInTheSameSecond(t *testing.T) {
	s := NewStore(t.TempDir())
	_, err := s.AddComment("a.md", "", anchoredComment("c1", "please tighten", 3), cmdDoc)
	require.NoError(t, err)

	data, _, err := s.ApplyResponses("a.md", "",
		[]ResponseEntry{{ShortID: "c1", Summary: "done", Nonce: "n1", Round: RoundUnknown}}, cmdDoc)
	require.NoError(t, err)
	delivered := data.Comments[0].Reactions[0].Timestamp

	data, err = s.EditCommentText("a.md", "", "c1", "still too long", cmdDoc)
	require.NoError(t, err)

	// Both stamps come from the same server clock, and the frontend's pending
	// predicate compares them with a strict ">". At whole-second resolution
	// these two calls tie, and the tie reads as "already answered" — the
	// reviewer's re-queue disappears with no trace.
	require.Greater(t, data.Comments[0].EditedAt, delivered,
		"an edit that follows a delivery must outrank it, not tie with it")
}

func TestApplyResponsesRecordsTheRoundItAnswers(t *testing.T) {
	s := NewStore(t.TempDir())
	seedForResponses(t, s)

	data, _, err := s.ApplyResponses("a.md", "",
		[]ResponseEntry{{ShortID: "abcd", Summary: "answered turn 0", Nonce: "n1", Round: 0}}, cmdDoc)
	require.NoError(t, err)
	require.NotNil(t, data.Comments[0].Reactions[0].AnswersRound)
	require.Equal(t, 0, *data.Comments[0].Reactions[0].AnswersRound,
		"round 0 is a real round, not an absent one")

	// A delivery that names no round records none — an inbox line written
	// without the field keeps behaving exactly as it did before rounds existed.
	data, _, err = s.ApplyResponses("a.md", "",
		[]ResponseEntry{{ShortID: "abcd", Summary: "no round", Nonce: "n2", Round: RoundUnknown}}, cmdDoc)
	require.NoError(t, err)
	require.Nil(t, data.Comments[0].Reactions[1].AnswersRound)
}

func TestAddCommentWithHeldIDEditsItsText(t *testing.T) {
	s := NewStore(t.TempDir())
	_, err := s.AddComment("a.md", "", anchoredComment("c1", "first words", 3), cmdDoc)
	require.NoError(t, err)

	// A retry of the create, carrying the text typed since: one comment, the
	// newer text, and marked edited as an edit would mark it.
	data, err := s.AddComment("a.md", "", anchoredComment("c1", "first words and more", 3), cmdDoc)
	require.NoError(t, err)
	require.Len(t, data.Comments, 1, "a repeated create must not duplicate the comment")
	require.Equal(t, "first words and more", data.Comments[0].Comment)
	require.Greater(t, data.Comments[0].EditedAt, float64(0))

	stored, err := s.Get("a.md", "")
	require.NoError(t, err)
	require.Len(t, stored.Comments, 1)
	require.Equal(t, "first words and more", stored.Comments[0].Comment)
}

func TestAddCommentRepeatedVerbatimChangesNothing(t *testing.T) {
	s := NewStore(t.TempDir())
	_, err := s.AddComment("a.md", "", anchoredComment("c1", "same", 3), cmdDoc)
	require.NoError(t, err)
	_, err = s.SetResolved("a.md", "", "c1", true)
	require.NoError(t, err)

	data, err := s.AddComment("a.md", "", anchoredComment("c1", "same", 3), cmdDoc)
	require.NoError(t, err)
	require.Len(t, data.Comments, 1)
	require.Zero(t, data.Comments[0].EditedAt, "a pure retry is not an edit")
	require.True(t, data.Comments[0].Resolved, "a repeated create changes nothing but the text")
}

func TestReplyWithHeldIDEditsTheReply(t *testing.T) {
	s := NewStore(t.TempDir())
	_, err := s.AddComment("a.md", "", anchoredComment("c1", "x", 3), cmdDoc)
	require.NoError(t, err)

	_, err = s.Reply("a.md", "", "c1", "r1", "half a thought", cmdDoc)
	require.NoError(t, err)
	data, err := s.Reply("a.md", "", "c1", "r1", "half a thought, finished", cmdDoc)
	require.NoError(t, err)

	c := data.Comments[0]
	require.Len(t, c.Reactions, 1, "a repeated reply must not duplicate it")
	require.Equal(t, "r1", c.Reactions[0].ID)
	require.Equal(t, "half a thought, finished", c.Reactions[0].Summary)

	// A reply without an id is appended as it always was.
	data, err = s.Reply("a.md", "", "c1", "", "another", cmdDoc)
	require.NoError(t, err)
	require.Len(t, data.Comments[0].Reactions, 2)
}

func TestEditReplyRewritesItWhereverItSits(t *testing.T) {
	s := NewStore(t.TempDir())
	seedForResponses(t, s)
	_, err := s.Reply("a.md", "", "abcd1234", "r1", "still unclear", cmdDoc)
	require.NoError(t, err)
	// The agent answers after the reply, so the reply is no longer last.
	data, _, err := s.ApplyResponses("a.md", "",
		[]ResponseEntry{{ShortID: "abcd", Summary: "Clarified", Nonce: "n1", Round: 1}}, cmdDoc)
	require.NoError(t, err)
	answered := data.Comments[0].Reactions[1].Timestamp

	data, err = s.EditReply("a.md", "", "abcd1234", "r1", "still unclear: which paragraph?", cmdDoc)
	require.NoError(t, err)
	reactions := data.Comments[0].Reactions
	require.Len(t, reactions, 2, "an edit appends nothing")
	require.Equal(t, "still unclear: which paragraph?", reactions[0].Summary)
	require.Equal(t, "agent", reactions[1].Actor)
	// The edit outranks the agent's answer, which is what puts the thread
	// back in the agent's queue.
	require.Greater(t, reactions[0].EditedAt, answered)
}

func TestEditReplyRefusesWhatItCannotFind(t *testing.T) {
	s := NewStore(t.TempDir())
	seedForResponses(t, s)
	_, err := s.Reply("a.md", "", "abcd1234", "", "no id", cmdDoc)
	require.NoError(t, err)
	_, _, err = s.ApplyResponses("a.md", "",
		[]ResponseEntry{{ShortID: "abcd", Summary: "Done", Nonce: "n1", Round: 1}}, cmdDoc)
	require.NoError(t, err)

	_, err = s.EditReply("a.md", "", "nope", "r1", "x", cmdDoc)
	require.ErrorIs(t, err, ErrCommentNotFound)
	_, err = s.EditReply("ghost.md", "", "abcd1234", "r1", "x", cmdDoc)
	require.ErrorIs(t, err, ErrCommentNotFound)
	_, err = s.EditReply("a.md", "", "abcd1234", "r1", "x", cmdDoc)
	require.ErrorIs(t, err, ErrReplyNotFound)
	// An empty id names nothing, though a reply without an id is held.
	_, err = s.EditReply("a.md", "", "abcd1234", "", "x", cmdDoc)
	require.ErrorIs(t, err, ErrReplyNotFound)
}

func TestDeleteCommentRecordsIdSoLateWritesAreRefused(t *testing.T) {
	s := NewStore(t.TempDir())

	// Deleting an id that was never stored still records it, and still 404s.
	_, err := s.DeleteComment("a.md", "", "late")
	require.ErrorIs(t, err, ErrCommentNotFound)
	got, err := s.Get("a.md", "")
	require.NoError(t, err)
	require.NotNil(t, got)
	require.Equal(t, []string{"late"}, got.DeletedIDs)

	// A create that arrives after the delete is refused and writes nothing.
	_, err = s.AddComment("a.md", "", anchoredComment("late", "x", 3), cmdDoc)
	require.ErrorIs(t, err, ErrCommentNotFound)
	got, err = s.Get("a.md", "")
	require.NoError(t, err)
	require.Empty(t, got.Comments)

	// Every id-addressed write is refused for a deleted id.
	_, err = s.AddComment("a.md", "", anchoredComment("c1", "one", 3), cmdDoc)
	require.NoError(t, err)
	_, err = s.DeleteComment("a.md", "", "c1")
	require.NoError(t, err)
	_, err = s.EditCommentText("a.md", "", "c1", "new", cmdDoc)
	require.ErrorIs(t, err, ErrCommentNotFound)
	_, err = s.Reply("a.md", "", "c1", "r1", "hi", cmdDoc)
	require.ErrorIs(t, err, ErrCommentNotFound)
	_, err = s.SetResolved("a.md", "", "c1", true)
	require.ErrorIs(t, err, ErrCommentNotFound)

	// The record is persisted, deduplicated, and survives a reload.
	_, err = s.DeleteComment("a.md", "", "c1")
	require.ErrorIs(t, err, ErrCommentNotFound)
	reloaded, err := NewStore(s.Dir()).Get("a.md", "")
	require.NoError(t, err)
	require.Equal(t, []string{"late", "c1"}, reloaded.DeletedIDs)
}

func TestMoveCarriesDeletedIDs(t *testing.T) {
	s := NewStore(t.TempDir())
	_, _ = s.DeleteComment("a.md", "", "gone1")
	_, _ = s.DeleteComment("b.md", "", "gone2")
	_, err := s.AddComment("b.md", "", anchoredComment("c1", "one", 3), cmdDoc)
	require.NoError(t, err)

	moved, ok, err := s.Move("a.md", "b.md", "")
	require.NoError(t, err)
	require.True(t, ok)
	require.ElementsMatch(t, []string{"gone1", "gone2"}, moved.DeletedIDs)

	_, ok, err = s.Move("b.md", "c.md", "")
	require.NoError(t, err)
	require.True(t, ok)
	got, err := s.Get("c.md", "")
	require.NoError(t, err)
	require.ElementsMatch(t, []string{"gone1", "gone2"}, got.DeletedIDs)
}

func TestApplyResponsesOutcomeValidationAndUnboundPersistence(t *testing.T) {
	rec := captureSlog(t)
	s := NewStore(t.TempDir())
	seedForResponses(t, s)
	c2 := anchoredComment("ef567890", "sibling unbound", 5)
	_, err := s.AddComment("a.md", "", c2, cmdDoc)
	require.NoError(t, err)

	entries := []ResponseEntry{
		{ShortID: "abcd", Summary: "recorded", Nonce: "n1", Round: 0, Outcome: model.OutcomeRecorded},
		{ShortID: "abcd", Summary: "clarify", Nonce: "n2", Round: 0, Outcome: model.OutcomeClarification},
		{ShortID: "abcd", Summary: "defer", Nonce: "n3", Round: 0, Outcome: model.OutcomeDeferred},
		{ShortID: "abcd", Summary: "empty", Nonce: "n4", Round: 0, Outcome: ""},
		{ShortID: "abcd", Summary: "unknown", Nonce: "n5", Round: 0, Outcome: "bogus"},
		{ShortID: "ef56", Summary: "sibling", Nonce: "n6", Round: 0, Outcome: model.OutcomeRecorded},
	}

	data, applied, err := s.ApplyResponses("a.md", "", entries, cmdDoc)
	require.NoError(t, err)
	require.Equal(t, 6, applied)
	require.True(t, rec.hasRecord(slog.LevelWarn, "outcome"),
		"unknown non-empty outcome must log via slog.Warn")

	require.Len(t, data.Comments[0].Reactions, 5)
	require.Equal(t, model.OutcomeRecorded, data.Comments[0].Reactions[0].Outcome)
	require.Equal(t, model.OutcomeClarification, data.Comments[0].Reactions[1].Outcome)
	require.Equal(t, model.OutcomeDeferred, data.Comments[0].Reactions[2].Outcome)
	require.Equal(t, "", data.Comments[0].Reactions[3].Outcome)
	require.Equal(t, "", data.Comments[0].Reactions[4].Outcome)

	// Unbound comment persists the valid outcome without fabricating question_id.
	require.Equal(t, "", data.Comments[1].QuestionID)
	require.Len(t, data.Comments[1].Reactions, 1)
	require.Equal(t, model.OutcomeRecorded, data.Comments[1].Reactions[0].Outcome)
}

func TestApplyResponsesOutcomeContentDedupAndNonceRetries(t *testing.T) {
	cases := []struct {
		name    string
		batches [][]ResponseEntry
		applied []int
	}{
		{
			name: "changing outcome on same round and summary lands",
			batches: [][]ResponseEntry{
				{{ShortID: "abcd", Summary: "Working on it", Nonce: "n1", Round: 1, Outcome: model.OutcomeDeferred}},
				{{ShortID: "abcd", Summary: "Working on it", Nonce: "n2", Round: 1, Outcome: model.OutcomeRecorded}},
			},
			applied: []int{1, 1},
		},
		{
			name: "identical outcome on same round and summary is deduped",
			batches: [][]ResponseEntry{
				{{ShortID: "abcd", Summary: "Working on it", Nonce: "n1", Round: 1, Outcome: model.OutcomeRecorded}},
				{{ShortID: "abcd", Summary: "Working on it", Nonce: "n2", Round: 1, Outcome: model.OutcomeRecorded}},
			},
			applied: []int{1, 0},
		},
		{
			name: "unknown outcome normalized to absent dedups against absent outcome",
			batches: [][]ResponseEntry{
				{{ShortID: "abcd", Summary: "Fixed it", Nonce: "n1", Round: 1, Outcome: ""}},
				{{ShortID: "abcd", Summary: "Fixed it", Nonce: "n2", Round: 1, Outcome: "invalid"}},
			},
			applied: []int{1, 0},
		},
		{
			name: "absent outcome supersedes earlier deferred on same round and summary",
			batches: [][]ResponseEntry{
				{{ShortID: "abcd", Summary: "Wait", Nonce: "n1", Round: 1, Outcome: model.OutcomeDeferred}},
				{{ShortID: "abcd", Summary: "Wait", Nonce: "n2", Round: 1, Outcome: ""}},
			},
			applied: []int{1, 1},
		},
		{
			name: "nonce retry is still a no-op even when outcome differs",
			batches: [][]ResponseEntry{
				{{ShortID: "abcd", Summary: "Wait", Nonce: "n1", Round: 1, Outcome: model.OutcomeDeferred}},
				{{ShortID: "abcd", Summary: "Wait", Nonce: "n1", Round: 1, Outcome: model.OutcomeRecorded}},
			},
			applied: []int{1, 0},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s := NewStore(t.TempDir())
			seedForResponses(t, s)

			total := 0
			for i, batch := range tc.batches {
				data, applied, err := s.ApplyResponses("a.md", "", batch, cmdDoc)
				require.NoError(t, err)
				require.Equalf(t, tc.applied[i], applied, "batch %d applied count", i)
				total += tc.applied[i]
				require.Len(t, data.Comments[0].Reactions, total)
			}
		})
	}
}
