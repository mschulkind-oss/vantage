export interface RepoInfo {
  name: string;
  last_activity: string | null;
  /**
   * Listed ahead of every other project in both sort orders. Only the project
   * holding the Markdown beside a directory of clones sets it; absent means
   * false. See docs/reference/serve-clones-directory.md §4.
   */
  pinned?: boolean;
  /**
   * The loose project's clones: each directory directly inside it that another
   * project serves, by name, mapped to that project's name. The loose project
   * refuses every path inside them, so a link or image from a loose note into
   * one is sent to the clone's own project (see `lib/cloneLinks.ts`). Only the
   * loose project sets it; absent means none.
   */
  clones?: Record<string, string>;
}

export interface FileNode {
  name: string;
  path: string;
  is_dir: boolean;
  has_markdown?: boolean;
  git_status?: string; // 'modified' | 'added' | 'deleted' | 'untracked' | 'contains_changes'
  last_commit?: GitCommit;
  children?: FileNode[];
  is_symlink?: boolean;
  symlink_target?: string | null; // relative path to target (null = broken/external)
}

export interface GitCommit {
  hexsha: string;
  author_name: string;
  author_email: string;
  date: string;
  message: string;
}

export interface FileStatus {
  last_commit: GitCommit | null;
  git_status: string | null; // 'modified' | 'added' | 'deleted' | 'untracked' | null
}

export interface FileContent {
  path: string;
  content: string;
  encoding: string;
}

/**
 * One way a project is being served worse than normal because it is too big
 * for a limit — GET /api/degraded. See docs/reference/serve-clones-directory.md §7.3.
 */
export interface Degradation {
  /** The project's name, "" in single-repo mode. */
  repo: string;
  kind: "watch_limit" | "walk_timeout" | "watcher_failed" | (string & {});
  /** The folder where it starts, "." for the root, when there is one. */
  path?: string;
  count?: number;
  /** The sentence to show: what is degraded and what to change. */
  message: string;
}

export interface WebSocketMessage {
  type:
    | "files_changed"
    | "review_changed"
    | "repos_changed"
    | "starred_changed"
    | "degraded_changed"
    | "hello";
  paths?: string[];
  /** review_changed: the document whose review state changed server-side. */
  path?: string;
  repo?: string;
  /**
   * repos_changed: the repositories the daemon has just started serving
   * (discovered under a configured source dir) and stopped serving (their
   * directories are gone). Informational — the list itself is refetched from
   * /api/repos.
   */
  added?: string[];
  removed?: string[];
  /**
   * files_changed: watched directories removed or renamed away, which name no
   * file of their own. Sent only when there are some.
   */
  removed_dirs?: string[];
  version?: string;
}

/**
 * One bookmark. `repo` is "" in single-repo mode — the same sentinel the API
 * uses everywhere — and the repo name in daemon mode, where a single list spans
 * several repositories. Build a bookmark's link from this field, never from the
 * currently selected repo.
 *
 * `is_dir` records what the target was when it was starred; it drives the icon
 * only, and may be stale if the target changed kind since.
 */
export type StarredSource = "user" | "repo" | "user-config";

export interface StarredEntry {
  repo: string;
  path: string;
  is_dir: boolean;
  starred_at: string;
  /**
   * Where the row came from. `"user"` is one the reader starred; the others are
   * promoted by a config file and are not theirs to remove.
   *
   * Never widen a check for "is this starred" to include the promoted sources —
   * see `isStarred` in `useStarredStore`, which explains what breaks.
   */
  source: StarredSource;
}

export interface RecentFile {
  path: string;
  date: string;
  author_name: string;
  message: string;
  hexsha: string;
  untracked?: boolean;
}

/**
 * One element of `GET /api/recent/all`: a {@link RecentFile} tagged with the
 * project it came from. `repo` is `""` in single-repo mode.
 */
export interface RecentAllFile extends RecentFile {
  repo: string;
}

export interface DiffLine {
  type: "add" | "delete" | "context" | "header";
  content: string;
  old_line_no: number | null;
  new_line_no: number | null;
}

export interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

export interface FileDiff {
  commit_hexsha: string;
  commit_message: string;
  commit_author: string;
  commit_date: string;
  file_path: string;
  hunks: DiffHunk[];
  raw_diff: string;
}

// --- Review mode types ---

/**
 * Legacy: nothing writes snapshots anymore. The type survives only so review
 * files written before snapshots were retired still typecheck when loaded.
 */
export interface ReviewSnapshot {
  id: string;
  content: string;
  timestamp: number;
}

export interface CommentAnchor {
  source_line: number;
  block_text_hash: string;
  /** Char offset within the canonicalized block text. 0 + length=0 = whole-block. */
  selection_offset: number;
  /** Length of the selection within the block; 0 means whole-block. */
  selection_length: number;
}

export type ReactionActor = "agent" | "reviewer";
export type ReactionKind =
  "addressed" | "wont_fix" | "needs_clarification" | "noted";
export type ReplyOutcome = "recorded" | "clarification" | "deferred";

export interface CommentReaction {
  /**
   * A reviewer reply's id, chosen by the browser that wrote it, so the comment
   * box that wrote it can edit it in place as the reviewer goes on typing.
   * Absent on agent reactions and on replies written before replies had ids.
   */
  id?: string;
  /**
   * When the reviewer last reworded this reply. Like a comment's `edited_at`,
   * a value later than the agent's last answer puts the thread back in the
   * agent's queue. Absent when never edited.
   */
  edited_at?: number;
  actor: ReactionActor;
  kind: ReactionKind;
  summary: string;
  before_text: string;
  after_text: string;
  timestamp: number;
  /**
   * On an agent reaction, the thread's turn count as of the payload the agent
   * was answering — copied from the clipboard payload onto the delivery.  A
   * reaction's position implies which turn it answers, and that implication is
   * wrong for a delivery that lands after the reviewer replied; this records
   * the fact instead of inferring it.  Absent on the paste door and on any
   * delivery predating the field, which reads as "answers the newest turn".
   */
  answers_round?: number;
  /**
   * The root text version the agent said it read when it answered; echoed from
   * its delivery, never filled in by the server.
   */
  root_text_version?: string;
  /**
   * Optional agent reply outcome (`docs/design/answer-publication.md` §3):
   * `"recorded"` | `"clarification"` | `"deferred"`. Absent on legacy
   * deliveries and ordinary prose replies.
   */
  outcome?: ReplyOutcome;
}

/**
 * Whether a reply was written about the root's current wording: derived by the
 * server on every save. `unknown` is a plain fact, not an outcome.
 */
export interface ReplyCoverage {
  reaction_index: number;
  root_text_version?: string;
  covers: "current" | "other" | "unknown";
}

export interface ReviewComment {
  id: string;
  comment: string;
  created_at: number;
  /**
   * When the reviewer last edited `comment`.  Absent on comments that have
   * never been edited.  Compared against the agent's last response timestamp
   * to decide whether the agent has answered the *current* wording.
   */
  edited_at?: number;
  resolved?: boolean;
  anchor?: CommentAnchor | null;
  fallback_text?: string;
  /**
   * Directive id of the planning question the comment was filed on, set at
   * creation and never recaptured on edit. Absent on every older comment.
   */
  question_id?: string;
  /**
   * What the client's scan knew when it bound the comment: sent at create with
   * only `selected_quote` set, returned by the server with the proven values.
   */
  question_evidence?: {
    document_generation?: number;
    document_content_hash?: string;
    unit_fingerprint?: string;
    selected_quote?: string;
  };
  /**
   * Set by the server when a readable scan lacked `question_id`: the only
   * record that the id was ever removed. Never inferred by the client.
   */
  question_absent?: boolean;
  reactions?: CommentReaction[];
  /**
   * Server-captured text of the anchored block as of the comment's creation
   * or last reply/reopen — it becomes a delivered reaction's `before_text`.
   * Written server-side only; never sent by the client.
   */
  captured_block?: string;
  /** Legacy: pre-anchor schema kept the verbatim selection here. */
  selected_text?: string;
  /** The wording's version, new on every text write; absent before sessions. */
  root_text_version?: string;
  /** Per reply: does it cover the current wording (server-derived). */
  reply_coverage?: ReplyCoverage[];
  /**
   * Whether the server could prove the captured block belongs to this
   * comment's question when it last captured it (server-derived; absent on
   * comments that predate it).
   */
  ownership?: "proven" | "unowned" | "unknown";
  /** Why `ownership` is `unknown`, in the server's words (an id, not prose). */
  ownership_reason?: string;
  /**
   * The id this comment was filed under when the server could not prove it
   * at create (server-derived); retried by the automatic bind, never identity.
   */
  requested_question_id?: string;
}

/** `GET /review/evidence`: the reading a bind or create is checked against. */
export interface DocumentEvidence {
  boot_id: string;
  document_generation: number;
  content_hash: string;
  mutation_revision: number;
}

export interface CommentSession {
  id: string;
  comment_id: string;
  state: "open" | "closed";
  outcome?: "kept" | "restored" | "discarded";
  external_text_edit?: boolean;
}

export interface ReviewData {
  file_path: string;
  /** Legacy tolerance only: present on old review files, never written. */
  snapshots?: ReviewSnapshot[];
  comments: ReviewComment[];
  /** Delivery dedup keys, most-recent-last. Server-side only. */
  nonces?: string[];
  /** Ids of comments the reviewer deleted. Server-side only. */
  deleted_ids?: string[];
  /** Increments on every persisted change to the review. */
  mutation_revision?: number;
  /** Persisted comment-editing sessions (planning-ownership.md §6). */
  comment_sessions?: CommentSession[];
}

/**
 * One user color theme: a stylesheet in the reader's themes directory. `id` is
 * the file stem, the URL segment it is served under and the value the browser
 * stores; `name` is what the settings menu shows. The server sets `name` to the
 * id today — a directory listing has nothing else to go on — so that a display
 * name can arrive later without changing the wire format.
 */
export interface ThemeInfo {
  id: string;
  name: string;
  /**
   * Whether the stylesheet declares a `:root.dark` rule. The server reads the
   * file anyway, and only it can tell: `:root` alone applies in both modes, so
   * a theme with no dark half renders its light palette in dark mode instead of
   * failing in any way the reader could attribute to the theme.
   */
  has_dark: boolean;
}

/**
 * The /api/themes response. `default` is the theme id the reader's config.toml
 * names, or `""` for the built-in look — a choice made in the browser outranks
 * it. The built-in themes are not listed: they ship in this bundle.
 *
 * `repo_defaults` is the theme each repository offers its readers, keyed by repo
 * name with `""` for single-repo mode — the same sentinel the bookmarks API
 * uses. It ranks below `default`, because a repository may suggest a palette but
 * the reader's own config decides.
 */
export interface ThemeList {
  default: string;
  repo_defaults: Record<string, string>;
  themes: ThemeInfo[];
}
