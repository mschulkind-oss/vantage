// Package model defines the wire-format DTOs exchanged between the Vantage
// backend and its React frontend. It is the leaf package every other internal
// package imports; it depends only on the standard library.
//
// The frontend (frontend/src/types/index.ts) is the contract authority. JSON
// key names here must match it exactly, and any value the frontend compares or
// branches on must be preserved verbatim. Several encoding choices are
// load-bearing and documented inline:
//
//   - Git/API timestamps are time.Time, emitted as RFC3339; the frontend parses
//     them with new Date(). Review timestamps are different — see below.
//   - Review timestamps (ReviewComment.CreatedAt, ReviewSnapshot.Timestamp,
//     CommentReaction.Timestamp) are JSON numbers: epoch seconds authored
//     client-side as Date.now()/1000 and round-tripped untouched as float64.
//   - DiffLine line numbers are *int with no omitempty: always present, null on
//     the absent side of the diff.
//   - RepoInfo.LastActivity emits explicit null (no omitempty); the frontend
//     branches on its falsiness and its TS type is string|null.
//   - FileNode.HasMarkdown is non-omitempty so a no-markdown directory sends
//     has_markdown:false rather than omitting the key.
//   - Review slices (Comments, Reactions) must marshal as [] rather than
//     null. Construct review values with NewReviewData / NewReviewComment,
//     or initialize those fields to non-nil empties before marshaling.
//     (Snapshots is deprecated legacy tolerance: omitempty, never written.)
package model

import "time"

// GitCommit describes a single commit touching a file. hexsha is the real git
// SHA (40-char) and is strict: the frontend feeds it back as a diff request.
type GitCommit struct {
	Hexsha      string    `json:"hexsha"`
	AuthorName  string    `json:"author_name"`
	AuthorEmail string    `json:"author_email"`
	Date        time.Time `json:"date"`
	Message     string    `json:"message"`
}

type PlanningSnapshot struct {
	Path         string    `json:"path"`
	CommitHexsha string    `json:"commit_hexsha"`
	CommitDate   time.Time `json:"commit_date"`
	Before       string    `json:"before"`
	After        string    `json:"after"`
	BeforeExists bool      `json:"before_exists"`
	AfterExists  bool      `json:"after_exists"`
}

// PlanningSnapshots carries bounded historical source pairs and their limits.
type PlanningSnapshots struct {
	Status          string             `json:"status"`
	CommitsExamined int                `json:"commits_examined"`
	Truncated       bool               `json:"truncated"`
	Reason          string             `json:"reason,omitempty"`
	Snapshots       []PlanningSnapshot `json:"snapshots"`
}

// FileStatus is the git status of a single file: its most recent commit (or
// null when clean/untracked) and a status enum string (or null when clean).
type FileStatus struct {
	LastCommit *GitCommit `json:"last_commit"`
	// GitStatus is one of "modified", "added", "deleted", "untracked", or null.
	GitStatus *string `json:"git_status"`
}

// FileNode is one entry in a file tree. The tree is recursive: directories may
// carry Children, which is omitted (not null) for files and unexpanded dirs.
type FileNode struct {
	Name  string `json:"name"`
	Path  string `json:"path"`
	IsDir bool   `json:"is_dir"`
	// HasMarkdown is non-omitempty: an empty directory must report false so the
	// frontend can hide it.
	HasMarkdown bool `json:"has_markdown"`
	// GitStatus is one of "modified", "added", "deleted", "untracked",
	// "contains_changes", or omitted when clean.
	GitStatus     string      `json:"git_status,omitempty"`
	LastCommit    *GitCommit  `json:"last_commit,omitempty"`
	Children      []*FileNode `json:"children,omitempty"`
	IsSymlink     bool        `json:"is_symlink,omitempty"`
	SymlinkTarget string      `json:"symlink_target,omitempty"`
}

// FileContent is the JSON payload for a readable file. Encoding is "utf-8" or
// "binary"; the frontend compares only against "binary".
type FileContent struct {
	Path     string `json:"path"`
	Content  string `json:"content"`
	Encoding string `json:"encoding"`
}

// DiffLine is one line of a parsed diff. Type is one of "add", "delete",
// "context", "header". OldLineNo/NewLineNo are *int and always present (no
// omitempty): the absent side serializes as null.
type DiffLine struct {
	Type      string `json:"type"`
	Content   string `json:"content"`
	OldLineNo *int   `json:"old_line_no"`
	NewLineNo *int   `json:"new_line_no"`
}

// DiffHunk is a contiguous run of diff lines under a single @@ header.
type DiffHunk struct {
	Header string     `json:"header"`
	Lines  []DiffLine `json:"lines"`
}

// FileDiff is the diff of one file at one commit. CommitHexsha is the real SHA,
// except for working-directory diffs where it is the literal sentinel "working".
type FileDiff struct {
	CommitHexsha  string     `json:"commit_hexsha"`
	CommitMessage string     `json:"commit_message"`
	CommitAuthor  string     `json:"commit_author"`
	CommitDate    time.Time  `json:"commit_date"`
	FilePath      string     `json:"file_path"`
	Hunks         []DiffHunk `json:"hunks"`
	RawDiff       string     `json:"raw_diff"`
}

// RecentFile is a recently changed file. Path and date are the primary fields;
// untracked files carry empty author/message/hexsha and Untracked=true.
type RecentFile struct {
	Path       string    `json:"path"`
	Date       time.Time `json:"date"`
	AuthorName string    `json:"author_name"`
	Message    string    `json:"message"`
	Hexsha     string    `json:"hexsha"`
	Untracked  bool      `json:"untracked,omitempty"`
}

// RepoInfo describes a configured repository for GET /repos. Name is strict:
// the empty string is the single-repo sentinel and is used in URLs and keys.
// LastActivity emits explicit null (no omitempty) because the frontend branches
// on its falsiness and its TS type is string|null.
type RepoInfo struct {
	Name         string     `json:"name"`
	LastActivity *time.Time `json:"last_activity"`
	// Pinned asks the viewer to list this project ahead of the others in
	// every sort order. Only the loose project of a directory of clones sets
	// it (docs/reference/serve-clones-directory.md §4); absent means false.
	Pinned bool `json:"pinned,omitempty"`
	// Clones maps each directory directly inside the loose project's root that
	// another project serves — a clone, or a symlink resolving to one — to
	// that project's name. The loose project refuses every path inside a
	// clone, so the viewer sends a link or image from a loose note into one to
	// the clone's own project instead (docs/reference/serve-clones-directory.md
	// §4.3). Only the loose project sets it; absent means none.
	Clones map[string]string `json:"clones,omitempty"`
}

// Degradation is one way a project is being served worse than normal because
// it is too big for a limit — the term docs/reference/serve-clones-directory.md §2
// defines. GET /api/degraded lists every current one, and the viewer shows them
// in a banner instead of leaving the reader to find a log line.
type Degradation struct {
	// Repo is the project's name ("" in single-repo mode). Strict: the
	// frontend matches it against the project it has open.
	Repo string `json:"repo"`
	// Kind names the limit: [DegradationWatchLimit] or
	// [DegradationWalkTimeout].
	Kind string `json:"kind"`
	// Path is the repo-relative folder where the degradation starts, when
	// there is one ("." for the project root).
	Path string `json:"path,omitempty"`
	// Count is how many folders are affected, for kinds that count.
	Count int `json:"count,omitempty"`
	// Message is the sentence the banner shows: what is degraded and which
	// setting to change.
	Message string `json:"message"`
}

// The kinds of [Degradation].
const (
	// DegradationWatchLimit: the file watcher could not register a watch
	// because the system's watch limit was reached, so live reload misses
	// changes below Path.
	DegradationWatchLimit = "watch_limit"
	// DegradationWalkTimeout: the untracked-file walk behind recent files
	// hit walk_timeout, so recents lack untracked documents.
	DegradationWalkTimeout = "walk_timeout"
	// DegradationWatcherFailed: the project's file watcher could not start
	// at all — the system ran out of watcher instances, say — so live reload
	// is off for the whole project.
	DegradationWatcherFailed = "watcher_failed"
)

// RepoFile is one entry of GET /files/all: a repo name paired with a
// repo-relative file path. Both fields are strict.
type RepoFile struct {
	Repo string `json:"repo"`
	Path string `json:"path"`
}

// VersionInfo is the payload for GET /version. Both fields are display-only:
// CommitHash is the short HEAD SHA or "unknown".
type VersionInfo struct {
	CommitHash string `json:"commit_hash"`
	IsDirty    bool   `json:"is_dirty"`
}

// RepoInfoResponse is the payload for GET /info: the repo's display name and
// absolute root path (used for display and clipboard).
type RepoInfoResponse struct {
	Name     string `json:"name"`
	RootPath string `json:"root_path"`
}

// ReviewSnapshot is a saved copy of a file's content at a point in time. The
// timestamp is epoch seconds (float64), authored client-side.
//
// Deprecated: nothing writes snapshots anymore. The type survives only so
// legacy review files carrying them still parse (and round-trip) cleanly.
type ReviewSnapshot struct {
	ID        string  `json:"id"`
	Content   string  `json:"content"`
	Timestamp float64 `json:"timestamp"`
}

// CommentAnchor binds a review comment to a Markdown block. The block is
// identified by SourceLine and verified by BlockTextHash.
// SelectionOffset/SelectionLength describe a substring within the block; a
// zero length means the whole block.
//
// SourceLine is a 1-based line in the *file*, frontmatter included — the same
// basis blockTextAt uses to re-capture the block from disk, and the basis the
// rendered DOM's data-source-line reports.
type CommentAnchor struct {
	SourceLine      int    `json:"source_line"`
	BlockTextHash   string `json:"block_text_hash"`
	SelectionOffset int    `json:"selection_offset"`
	SelectionLength int    `json:"selection_length"`
}

// Reply outcomes for CommentReaction.Outcome.
const (
	OutcomeRecorded      = "recorded"
	OutcomeClarification = "clarification"
	OutcomeDeferred      = "deferred"
)

// CommentReaction records an action taken in response to a comment, by either
// the agent (an inbox delivery) or the reviewer. Actor is "agent" or
// "reviewer"; Kind is one of "addressed", "wont_fix", "needs_clarification",
// "noted". Timestamp is epoch seconds (float64).
//
// "noted" is legacy and is no longer written: it recorded the retired reviewer
// "accept" turn, and dismissing a comment is now a flag (Resolved) rather than
// a turn. It stays in the allowed set because review files already on disk
// carry noted reactions and must keep deserializing.
//
// AnswersRound is set only on agent reactions whose delivery named the thread
// round it was written against (the comment's reaction count as of the payload
// the agent read). It exists because a reaction's position in the slice implies
// which turn it answers, and that implication is wrong for a delivery that
// lands after the reviewer posted a follow-up. Absent means "not stated", which
// readers treat as answering the newest turn.
//
// ID and EditedAt belong to a reviewer's reply. ID is chosen by the browser
// that wrote the reply, so the comment box that wrote it can go on editing it
// in place as the reviewer types (docs/reference/comment-autosave.md §5);
// replies written before that carry none, and agent reactions never do.
// EditedAt is when the reviewer last reworded the reply, which, like a
// comment's own EditedAt, puts the thread back in the agent's queue when it is
// later than the agent's last answer. Zero means never edited.
type CommentReaction struct {
	ID           string  `json:"id,omitempty"`
	Actor        string  `json:"actor"`
	Kind         string  `json:"kind"`
	Summary      string  `json:"summary"`
	BeforeText   string  `json:"before_text"`
	AfterText    string  `json:"after_text"`
	Timestamp    float64 `json:"timestamp"`
	EditedAt     float64 `json:"edited_at,omitempty"`
	AnswersRound *int    `json:"answers_round,omitempty"`
	// RootTextVersion is the comment's root_text_version the agent echoed from
	// the payload it read. It is transport evidence only: it is never filled
	// in from the comment's current version on receipt, because the agent may
	// have answered a stale clipboard. Absent means coverage unknown.
	RootTextVersion string `json:"root_text_version,omitempty"`
	// Outcome is the optional reply outcome recorded by an agent delivery:
	// "recorded", "clarification", or "deferred". Absent means legacy/unspecified.
	Outcome string `json:"outcome,omitempty"`
}

// QuestionEvidence is what the client's shared scan knew when it bound a
// comment to a planning question. The server stores it verbatim; it checks
// only the preconditions that accompany the bind (BindPreconditions), not
// these fields.
type QuestionEvidence struct {
	DocumentGeneration  int64  `json:"document_generation"`
	DocumentContentHash string `json:"document_content_hash"`
	UnitFingerprint     string `json:"unit_fingerprint"`
	SelectedQuote       string `json:"selected_quote"`
}

// ReplyCoverage says, for one agent reaction of a comment, which version of the
// root text it answered, relative to the comment's current RootTextVersion.
// It is derived on every save from the reactions themselves and is transport
// for the client's labels ("reply to discarded wording", "coverage unknown");
// it is not an outcome and is never stored independently of them.
type ReplyCoverage struct {
	// ReactionIndex is the position in the comment's Reactions.
	ReactionIndex int `json:"reaction_index"`
	// RootTextVersion is the version the reaction echoed ("" when it echoed none).
	RootTextVersion string `json:"root_text_version,omitempty"`
	// Covers is "current" (echoed version equals the comment's), "other"
	// (echoed a different version) or "unknown" (echoed none).
	Covers string `json:"covers"`
}

// Ownership states of a comment's captured block (ReviewComment.Ownership).
const (
	OwnershipProven  = "proven"
	OwnershipUnowned = "unowned"
	OwnershipUnknown = "unknown"
)

// Reasons an ownership is unknown (ReviewComment.OwnershipReason).
const (
	ReasonScannerUnavailable = "scanner_unavailable"
	// ReasonScanRefused: the checker is installed but refused the scan (over its limit; its JSON says so, whatever the exit code).
	ReasonScanRefused = "scan_refused"
	// ReasonScannerFailed: the checker ran and crashed, timed out or answered unreadably.
	ReasonScannerFailed = "scanner_failed"
	// ReasonScanRaced: the document changed while the checker scanned it.
	ReasonScanRaced        = "scan_raced"
	ReasonQuestionMoved    = "question_not_at_anchor"
	ReasonAnchorInQuestion = "anchor_in_unbound_question_unit"
)

// ReviewComment is a single review comment. CreatedAt is epoch seconds
// (float64). Reactions must marshal as [] rather than null — use
// NewReviewComment or initialize it to a non-nil empty slice.
type ReviewComment struct {
	ID        string  `json:"id"`
	Comment   string  `json:"comment"`
	CreatedAt float64 `json:"created_at"`
	// EditedAt is when the reviewer last reworded Comment. It is compared
	// against the agent's last response time to decide whether the agent has
	// answered the comment's current wording. Zero means never edited.
	EditedAt float64 `json:"edited_at,omitempty"`
	Resolved bool    `json:"resolved,omitempty"`
	// Anchor is omitted while a legacy comment has not yet acquired one.
	Anchor       *CommentAnchor `json:"anchor,omitempty"`
	FallbackText string         `json:"fallback_text,omitempty"`
	// QuestionID is the directive id of the planning question the comment was
	// filed on, set once at creation and never recaptured on edit. It lets a
	// listed question own the comment without its line, which moves.
	QuestionID string `json:"question_id,omitempty"`
	// QuestionEvidence is the scan evidence recorded with QuestionID.
	QuestionEvidence *QuestionEvidence `json:"question_evidence,omitempty"`
	// QuestionAbsent is set by the server when an observation whose scan was
	// readable lacked QuestionID: the id's removal history. An unreadable,
	// refused or failed scan never sets it, and the client never infers it. It
	// clears when the id is named again with an equal unit fingerprint, or when
	// the comment is attached to a question.
	QuestionAbsent bool `json:"question_absent,omitempty"`
	// RequestedQuestionID is the id a create asked for when the server could
	// not prove it then (a stale reading, a raced or missing scan): the
	// reader's own choice, kept unbound so a later bind can prove it. Never
	// identity on its own; cleared when the comment is bound.
	RequestedQuestionID string `json:"requested_question_id,omitempty"`
	// Ownership says what the shared scanner proved about who owns the block
	// this comment captured, the last time the capture was considered:
	// OwnershipProven (the question it is bound to holds the anchor),
	// OwnershipUnowned (the anchor lies in no question unit: a plain note) or
	// OwnershipUnknown. OwnershipReason names why it is unknown. Absent means
	// not yet considered. An unknown comment keeps its older capture.
	Ownership       string `json:"ownership,omitempty"`
	OwnershipReason string `json:"ownership_reason,omitempty"`
	// RootTextVersion is an opaque string, new for every write of Comment; a
	// session restore re-adopts the version its baseline held.
	RootTextVersion string `json:"root_text_version,omitempty"`
	// MutationCounter counts the writes of Comment (including restores). It
	// only ever increases.
	MutationCounter int64 `json:"mutation_counter,omitempty"`
	// ReplyCoverage is derived from Reactions on every save; see [ReplyCoverage].
	ReplyCoverage []ReplyCoverage `json:"reply_coverage,omitempty"`
	// CapturedBlock is the canonicalized text of the anchored block at the
	// moment the comment was created or last replied-to/reopened — the text the
	// reviewer was actually looking at. Written server-side only; it becomes an
	// agent reaction's before_text at delivery time.
	CapturedBlock string            `json:"captured_block,omitempty"`
	Reactions     []CommentReaction `json:"reactions"`
	// SelectedText is legacy: the verbatim selection of pre-anchor comments.
	SelectedText string `json:"selected_text,omitempty"`
}

// ReviewData is the full review record persisted for one file. Comments must
// marshal as [] rather than null — use NewReviewData or initialize it to a
// non-nil empty.
type ReviewData struct {
	FilePath string `json:"file_path"`
	// Snapshots is dead weight kept only so legacy review files that carry
	// snapshots still parse and round-trip. Nothing writes it; the frontend
	// tolerates its absence.
	//
	// Deprecated: do not read or write; retained for legacy-file tolerance.
	Snapshots []ReviewSnapshot `json:"snapshots,omitempty"`
	Comments  []ReviewComment  `json:"comments"`
	// Nonces are the delivery dedup keys of agent responses already applied,
	// most-recent-last, capped at 200 (oldest dropped). Stored inside the review
	// so the record survives restarts and is written in the same atomic save as
	// the reactions it guards.
	Nonces []string `json:"nonces,omitempty"`
	// DeletedIDs records every comment id the reviewer deleted, so a create or
	// edit still in flight from the browser cannot resurrect or address the
	// comment after its delete. Ids never expire.
	DeletedIDs []string `json:"deleted_ids,omitempty"`
	// MutationRevision increments on every persisted change to this review and
	// never decreases. With the server boot id and the document's generation it
	// is the coherent-pair evidence (planning-ownership.md §2).
	MutationRevision int64 `json:"mutation_revision,omitempty"`
	// Sessions are the persisted comment-editing sessions (§6), kept without
	// expiry. A closed session keeps only its id, comment and outcome.
	Sessions []CommentSession `json:"comment_sessions,omitempty"`
}

// Comment session states and outcomes.
const (
	SessionOpen   = "open"
	SessionClosed = "closed"

	SessionKept      = "kept"
	SessionRestored  = "restored"
	SessionDiscarded = "discarded"
)

// CommentSession is one server-held editing session of one comment root. The
// repository and document are the review it lives in.
type CommentSession struct {
	ID        string `json:"id"`
	CommentID string `json:"comment_id"`
	State     string `json:"state"`
	// Outcome is set when State is closed.
	Outcome string `json:"outcome,omitempty"`
	// ExternalTextEdit marks that the root's text was written by something other
	// than this session while it was open; a restore is then refused.
	ExternalTextEdit bool `json:"external_text_edit,omitempty"`
	// Baseline is dropped when the session closes.
	Baseline *SessionBaseline `json:"baseline,omitempty"`
}

// SessionBaseline is the server's snapshot of the root when the session began.
// The client never supplies it.
type SessionBaseline struct {
	// DidNotExist is true for a session that opened a brand-new answer.
	DidNotExist     bool    `json:"did_not_exist,omitempty"`
	Text            string  `json:"text,omitempty"`
	CapturedBlock   string  `json:"captured_block,omitempty"`
	RootTextVersion string  `json:"root_text_version,omitempty"`
	EditedAt        float64 `json:"edited_at,omitempty"`
	// Ownership and OwnershipReason are the verdict that went with Text.
	Ownership       string `json:"ownership,omitempty"`
	OwnershipReason string `json:"ownership_reason,omitempty"`
	// ReplyIDs are the ids of the replies present at open (agent reactions have
	// none); ReactionCount is how many reactions there were.
	ReplyIDs      []string `json:"reply_ids,omitempty"`
	ReactionCount int      `json:"reaction_count,omitempty"`
	// BaselineVersionReactions are the indexes of reactions that carried the
	// baseline root_text_version at open.
	BaselineVersionReactions []int `json:"baseline_version_reactions,omitempty"`
}

// NewReviewData returns a ReviewData for filePath with Comments initialized
// to a non-nil empty, so it marshals comments as [] rather than null. The
// deprecated Snapshots field stays nil (omitted from the JSON).
func NewReviewData(filePath string) *ReviewData {
	return &ReviewData{
		FilePath: filePath,
		Comments: []ReviewComment{},
	}
}

// NewReviewComment returns a ReviewComment with its Reactions slice
// initialized to a non-nil empty, so it marshals as [] rather than null.
func NewReviewComment(id, comment string, createdAt float64) ReviewComment {
	return ReviewComment{
		ID:        id,
		Comment:   comment,
		CreatedAt: createdAt,
		Reactions: []CommentReaction{},
	}
}

// ThemeInfo names one user theme: a stylesheet in the themes directory. ID is
// the file stem, the URL segment it is served under, and the value the frontend
// stores; Name is what the settings menu shows. Name is always the ID today —
// a directory listing has nothing else to go on — and is a field of its own so
// that a display name (a `/* name: … */` header, docs/reference/color-themes.md
// §5) can arrive without changing the wire format.
//
// HasDark says whether the stylesheet declares a dark half (`:root.dark`). A
// theme sets its light palette on `:root`, which applies in *both* modes, so one
// that stops there renders its light colors in dark mode — which reads as a bug
// in the app rather than an omission in the theme. The picker labels such a theme
// instead, and only the server can see the file to tell.
type ThemeInfo struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	HasDark bool   `json:"has_dark"`
}

// ThemeList is the /themes response. Themes is always a non-nil slice so it
// marshals as [] when the directory is empty or absent. Default is the theme id
// the reader's config names, or "" for the built-in look; a choice made in the
// browser outranks it.
//
// RepoDefaults is the theme each repository offers, keyed by repo name ("" in
// single-repo mode), and is the lowest of the three precedence levels: the
// browser's stored choice, then Default, then this. It is always a non-nil map
// for the same reason Themes is a non-nil slice — the frontend indexes it rather
// than checking it first, and `null` would have to be special-cased at every use.
type ThemeList struct {
	Default      string            `json:"default"`
	Themes       []ThemeInfo       `json:"themes"`
	RepoDefaults map[string]string `json:"repo_defaults"`
}
