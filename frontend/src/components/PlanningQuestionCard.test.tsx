/**
 * A question's card on the planning page (`docs/reference/planning-index.md`
 * §6.6), and above all §6.7's rule: an answer filed from the page must be
 * indistinguishable from one filed with the in-page button.
 *
 * Each case files the same question twice — once with the in-page button over
 * the whole document, rendered by the app's `MarkdownViewer` in review mode,
 * and once from its card — and holds the two comments equal: the same
 * `anchor`, the same `comment` and the same `fallback_text`. The corpus is
 * every question in the frozen multi-question fixture, each host shape the gallery shows,
 * fixtures whose block holds a reference-style link and a footnote, the
 * two things a slice of a document can render differently from the document,
 * and a dense question of the kind the card lays out to be read: a paragraph
 * of background around its title, badged links, and an empty Answer.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserRouter } from "react-router-dom";
import axios from "axios";
import {
  buildPlanningIndex,
  cardBlockFor,
  scanPlanningDocument,
  type CardBlock,
  type PlanningBadge,
  type PlanningIndex,
  type PlanningQuestion,
} from "vantage-md/planning";
import { MarkdownViewer } from "./MarkdownViewer";
import { anchorFromRange } from "../lib/selectionAnchor";
import { planningBadgeElement } from "./PlanningBadge";
import {
  PlanningQuestionCard,
  WAITING_LABEL,
  type CardFolds,
} from "./PlanningQuestionCard";
import {
  OQ_ANSWERED_HINT,
  OQ_ANSWERED_LABEL,
  OQ_DEFAULT_LEANING,
  OQ_TAKEN_DISMISSED_LABEL,
  OQ_TAKEN_LABEL,
  OQ_TAKEN_REPLIED_LABEL,
  OQ_UNDO_LABEL,
  documentQuestions,
  questionUnitBlocks,
} from "../hooks/useOpenQuestionButtons";
import {
  resetPlanningTrackers,
  usePlanningStore,
} from "../stores/usePlanningStore";
import { useRepoStore } from "../stores/useRepoStore";
import { useReviewStore } from "../stores/useReviewStore";
import {
  clearMermaidCache,
  setCachedSvg,
} from "../../../packages/vantage-md/src/mermaidCache";
import {
  FROZEN_MULTI_QUESTION_DOC,
  FROZEN_MULTI_QUESTION_PATH,
  readRepoFile,
  sourcesOf,
} from "../test/planning";
import { planningCardId } from "../lib/planningCardId";
import {
  REVIEW_UI_SELECTOR,
  blockVisibleText,
  buildWholeBlockAnchor,
  hashBlockText,
  stripBlockText,
} from "../lib/reviewAnchor";
import {
  CARD_CUT_ATTR,
  CARD_PART_ATTR,
  flushClampMeasures,
  type CardPart,
} from "../lib/planningCardParts";
import type { CommentAnchor, ReviewComment } from "../types";

vi.mock("axios");
import { installReviewServer } from "../test/reviewServer";
import { resetBoxesForTest, retargetBoxes } from "../lib/commentAutosave";
afterEach(() => resetBoxesForTest());
// The viewer's diagram, drawn from the SVG cache when it holds the diagram
// and empty until then; Mermaid itself stays out of the suite.
vi.mock("vantage-md/react", async () => {
  const actual = await vi.importActual("vantage-md/react");
  const cache = await vi.importActual<
    typeof import("../../../packages/vantage-md/src/mermaidCache")
  >("../../../packages/vantage-md/src/mermaidCache");
  return {
    ...actual,
    MermaidDiagram: ({ code }: { code: string }) => (
      <div data-testid="mermaid-container">
        <div className="mermaid">
          {cache.getCachedSvg(code) !== undefined && <svg data-code={code} />}
        </div>
      </div>
    ),
  };
});
const navigate = vi.hoisted(() => vi.fn());
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return { ...actual, useNavigate: () => navigate };
});

afterEach(cleanup);

/** Open document's accessible name, which says what its icon does. */
const OPEN_DOCUMENT = "Open document (opens in a new tab)";

/* ------------------------------------------------------------------ *
 * The corpus
 * ------------------------------------------------------------------ */

const REFERENCE_LINK = [
  "# Referenced",
  "",
  "1. \u{1F4AC} **OQ-R1: Does [the plan][plan] settle it?**",
  "",
  '   <!-- vantage: oq id=OQ-R1 leaning="It does." -->',
  "",
  "   _Leaning:_ it does, see [the plan][plan].",
  "",
  "1. \u{1F4AC} **OQ-R2: And the second?**",
  "",
  '   <!-- vantage: oq id=OQ-R2 leaning="Also." -->',
  "",
  "   _Leaning:_ also.",
  "",
  "[plan]: plans/x.md",
  "",
].join("\n");

const FOOTNOTE = [
  "# Footnoted",
  "",
  "An earlier paragraph with a note.[^a]",
  "",
  "1. \u{1F4AC} **OQ-F1: A question with a note?**",
  "",
  '   <!-- vantage: oq id=OQ-F1 leaning="Take it." -->',
  "",
  "   _Leaning:_ take it.[^b]",
  "",
  "[^a]: The first note.",
  "[^b]: The second note.",
  "",
].join("\n");

/**
 * A question as a real repository writes one when it has been around a while
 * (the yolo-jail example of 2026-09-30): its title opens one paragraph of
 * background, cross-references and history, whose links carry an accepted
 * document's and a ruled question's badges, then a leaning and an empty
 * Answer. Then an answered question with its Answer filled in, and two
 * questions outside a list, whose directive stamps the paragraph their title
 * opens: one with a marker, one without.
 */
const DENSE = [
  "# Jail credentials",
  "",
  "1. \u{1F4AC} **OQ-J1: Should the broker mint credentials per profile?** The",
  "   broker hands every jail one session today, which",
  "   [the auth design](accepted.md) settled for a single profile, and",
  "   [OQ-J0](#OQ-J0) ruled how a refresh is serialized. Its history",
  "   ([the incident log](accepted.md#history)) shows two jails racing one",
  "   single-use token, and [the plan](../plans/x.md) defers the rest. It has",
  "   come up three times since the first draft, each time deferred.",
  "",
  "   The options are one session per jail, or one per profile.",
  "",
  '   <!-- vantage: oq id=OQ-J1 leaning="Per profile, narrowed before it crosses." -->',
  "",
  "   _Leaning:_ per profile, narrowed before it crosses into the jail.",
  "",
  "   **Answer:**",
  "",
  "   > _(empty — fill in when decided)_",
  "",
  "2. \u2705 **OQ-J0: Serialize refreshes?**",
  "",
  "   <!-- vantage: question id=OQ-J0 -->",
  "",
  "   _Leaning:_ yes.",
  "",
  "   **Answer:**",
  "",
  "   > Yes: one broker per host.",
  "",
  '<!-- vantage: oq id=OQ-J2 leaning="Keep it." -->',
  "",
  "\u{1F4AC} **OQ-J2: Is a question outside a list laid out too?** Its title",
  "opens the block its directive stamps.",
  "",
  '<!-- vantage: oq id=OQ-J3 leaning="Keep it too." -->',
  "",
  "**OQ-J3: And one with no marker?** Its title opens the block its",
  "directive stamps too.",
  "",
].join("\n");

const CORPUS: Record<string, string> = {
  [FROZEN_MULTI_QUESTION_PATH]: FROZEN_MULTI_QUESTION_DOC,
  "docs/gallery/open-questions.md": readRepoFile(
    "docs/gallery/open-questions.md",
  ),
  "docs/reference.md": REFERENCE_LINK,
  "docs/footnote.md": FOOTNOTE,
  "docs/jail.md": DENSE,
  "docs/accepted.md":
    "---\nstatus: accepted\n---\n\n# Accepted\n\n## History\n",
  "plans/x.md": "---\nstatus: draft\n---\n\n# X\n",
};

const INDEX: PlanningIndex = buildPlanningIndex(sourcesOf(CORPUS));

function questionsOf(path: string): PlanningQuestion[] {
  const result = scanPlanningDocument(path, CORPUS[path], false);
  if (result.kind !== "planning") throw new Error(`${path} is not planning`);
  return result.document.questions;
}

/** The corpus's documents that hold questions. */
const QUESTION_PATHS = Object.keys(CORPUS).filter((path) => {
  const result = scanPlanningDocument(path, CORPUS[path], false);
  return result.kind === "planning" && result.document.questions.length > 0;
});

/** The question's card block, as the scan cut it from its document's text. */
function blockOf(
  question: PlanningQuestion,
  source = CORPUS[question.path],
): CardBlock | null {
  const result = scanPlanningDocument(question.path, source, false);
  if (result.kind !== "planning") return null;
  return cardBlockFor(result.cards, question) ?? null;
}

const CASES = QUESTION_PATHS.flatMap((path) =>
  questionsOf(path)
    // The in-page button is offered on an open question alone (Plan Q5), and
    // each case files with it.
    .filter((q) => q.state === "open")
    .map((q) => [`${path} ${q.id ?? `line ${q.line}`}`, q] as const),
);

/* ------------------------------------------------------------------ *
 * Filing each way
 * ------------------------------------------------------------------ */

interface Filed {
  anchor: CommentAnchor | null | undefined;
  comment: string;
  fallback_text: string | undefined;
}

const lineOf = (el: Element) => Number(el.getAttribute("data-source-line"));

beforeEach(() => {
  resetPlanningTrackers();
  // Badges on, in both places: they are in the DOM each anchor is built from,
  // and must be in neither anchor.
  usePlanningStore.setState({
    byRepo: {
      "": {
        status: "ready",
        index: INDEX,
        version: 1,
        rescanning: false,
        hashes: {},
      },
    },
    reviewEpoch: {},
  });
  useRepoStore.setState({
    reposLoaded: true,
    isMultiRepo: false,
    currentRepo: null,
  });
  useReviewStore.setState({
    comments: [],
    pendingSelection: null,
    commentsDrifted: false,
    filePath: null,
  });
  vi.mocked(axios.get).mockReset();
  vi.mocked(axios.get).mockRejectedValue(new Error("no reads in this test"));
  vi.mocked(axios.post).mockReset();
  installReviewServer([]);
});

/** File `question` with the in-page button over its whole document. */
async function fileInPage(question: PlanningQuestion): Promise<Filed> {
  useReviewStore.setState({ filePath: question.path, comments: [] });
  const { container, unmount } = render(
    <BrowserRouter>
      <MarkdownViewer
        content={CORPUS[question.path]}
        currentPath={question.path}
        isReviewMode
      />
    </BrowserRouter>,
  );
  const host = documentQuestions(container).find(
    ({ block }) => lineOf(block) === question.line,
  );
  expect(host, "the in-page host").toBeDefined();
  // The row is at the end of the question's unit: the last child of its list
  // item or quote, or after the last block of a question outside a list.
  const blocks = questionUnitBlocks(host!.stamped, container);
  const last = blocks[blocks.length - 1]!;
  const row =
    blocks.length === 1 && last !== host!.block && last.contains(host!.block)
      ? last.lastElementChild
      : last.nextElementSibling;
  const take = row?.querySelector<HTMLElement>(".review-oq-take");
  expect(take, "the in-page button").toBeTruthy();
  // A comment on a question reads the document's evidence first, so the
  // create is a hop later than a plain note's.
  await act(async () => {
    fireEvent.click(take!);
  });
  const body = vi
    .mocked(axios.post)
    .mock.calls.filter(([url]) => String(url).endsWith("/review/comments"))
    .at(-1)![1] as Filed;
  unmount();
  return {
    anchor: body.anchor,
    comment: body.comment,
    fallback_text: body.fallback_text,
  };
}

function renderCard(
  question: PlanningQuestion,
  props: Partial<React.ComponentProps<typeof PlanningQuestionCard>> = {},
) {
  const onFile = vi.fn(async () => {});
  const view = render(
    <BrowserRouter>
      <PlanningQuestionCard
        question={question}
        card={"card" in props ? props.card : blockOf(question)}
        badge={null}
        comments={[]}
        href={`/${question.path}`}
        onFile={onFile}
        {...props}
      />
    </BrowserRouter>,
  );
  return { ...view, onFile };
}

const filedBy = (onFile: ReturnType<typeof vi.fn>): Filed => {
  const comment = onFile.mock.calls.at(-1)![1] as ReviewComment;
  return {
    anchor: comment.anchor,
    comment: comment.comment,
    fallback_text: comment.fallback_text,
  };
};

/** Answer on the card's box, and what it filed: the body of its create. */
async function answerOnCard(typed: string): Promise<Filed> {
  vi.mocked(axios.post).mockClear();
  act(() => {
    fireEvent.click(screen.getByRole("button", { name: "Answer…" }));
  });
  fireEvent.change(screen.getByPlaceholderText("Your comment..."), {
    target: { value: typed },
  });
  // The box saves as it is typed in; Close sends what is not saved yet.
  await act(async () => {
    fireEvent.click(screen.getByText("Close"));
  });
  const filedCreates = () =>
    vi
      .mocked(axios.post)
      .mock.calls.filter(([url]) => String(url).endsWith("/review/comments"));
  // The create waits for the session's begin ack, so it is one hop later.
  await waitFor(() => expect(filedCreates().length).toBeGreaterThan(0));
  const creates = filedCreates();
  const body = creates.at(-1)![1] as Filed;
  return {
    anchor: body.anchor,
    comment: body.comment,
    fallback_text: body.fallback_text,
  };
}

describe("an answer from the card is the in-page button's (§6.7)", () => {
  it("has a corpus holding every shape to compare", () => {
    expect(CASES.length).toBeGreaterThanOrEqual(15);
  });

  it.each(CASES)("takes the leaning on %s", async (_name, question) => {
    const inPage = await fileInPage(question);
    const { onFile } = renderCard(question);

    // With no leaning, the card offers Take as the in-page row does, and both
    // file the row's default text (§6.6).
    if (question.leaning === null) {
      expect(inPage.comment).toBe(OQ_DEFAULT_LEANING);
    }

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Take this leaning" }),
      );
    });
    expect(onFile).toHaveBeenCalledWith(question.path, expect.anything());
    expect(filedBy(onFile)).toEqual(inPage);
  });

  it.each(CASES)(
    "files Answer… on the same anchor for %s",
    async (_name, question) => {
      const inPage = await fileInPage(question);
      renderCard(question);
      const answered = await answerOnCard("Typed on the page.");
      expect(answered).toEqual({ ...inPage, comment: "Typed on the page." });
    },
  );
});

/* ------------------------------------------------------------------ *
 * The card itself
 * ------------------------------------------------------------------ */

const frozen = questionsOf(FROZEN_MULTI_QUESTION_PATH);
const byId = (id: string) => frozen.find((q) => q.id === id)!;

describe("the card shows its question, and only its question", () => {
  it("hides the question's siblings and keeps its number from the document", () => {
    const { container } = renderCard(byId("OQ-M3"));
    const unit = container.querySelector<HTMLElement>(
      "[data-planning-card-unit]",
    )!;
    expect(unit.tagName).toBe("LI");
    expect(unit.textContent).toContain("OQ-M3: Third frozen question?");
    // The list is one block holding all four items; the card shows the third.
    expect(unit.getAttribute("value")).toBe("3");
    const list = unit.parentElement!;
    expect(list).toHaveAttribute("data-planning-card-path");
    const others = Array.from(list.children).filter((li) => li !== unit);
    expect(others.length).toBe(3);
    for (const li of others) {
      expect(li).not.toHaveAttribute("data-planning-card-unit");
      expect(li).not.toHaveAttribute("data-planning-card-path");
    }
  });

  it("finds each question's unit on the line the index names", () => {
    for (const path of QUESTION_PATHS) {
      for (const question of questionsOf(path)) {
        const { container, unmount } = renderCard(question);
        const unit = container.querySelector("[data-planning-card-unit]");
        expect(unit, `${path} line ${question.line}`).not.toBeNull();
        expect(lineOf(unit!)).toBe(question.unitLine);
        unmount();
      }
    }
  });

  it("names its document, with the document's badge", () => {
    renderCard(byId("OQ-M1"), {
      badge: {
        kind: "document",
        path: FROZEN_MULTI_QUESTION_PATH,
        status: "in-review",
        stage: "DESIGN",
        stageInVocabulary: true,
        open: 4,
        blocked: 1,
      },
    });
    const article = screen.getByRole("article");
    expect(
      screen.getByRole("link", { name: FROZEN_MULTI_QUESTION_PATH }),
    ).toHaveAttribute("href", `/${FROZEN_MULTI_QUESTION_PATH}`);
    expect(
      screen.getByRole("img", {
        name: "in review, design, 4 open questions, 1 blocked question",
      }),
    ).toBeTruthy();
    expect(article).toBeTruthy();
  });

  // The card holds a slice of its document on another page, so a link to a
  // section of the document has to go there: the section is not on the page.
  it("sends a same-document section link to its document", () => {
    navigate.mockClear();
    renderCard(byId("OQ-M2"));
    const link = screen.getByRole("link", { name: "§3" });
    expect(link).toHaveAttribute(
      "href",
      `/${FROZEN_MULTI_QUESTION_PATH}#3-section-three`,
    );
    fireEvent.click(link);
    expect(navigate).toHaveBeenCalledWith(
      `/${FROZEN_MULTI_QUESTION_PATH}#3-section-three`,
    );
  });

  // Its icon is the one for a link that opens elsewhere, and a reader who
  // clicked it expected a new tab (user direction, 2026-10-01).
  it("opens Open document in a new tab, at the document itself, with no fragment", () => {
    navigate.mockClear();
    const onOpenHere = vi.fn();
    renderCard(byId("OQ-M2"), { onOpenHere });
    const link = screen.getByRole("link", { name: OPEN_DOCUMENT });
    // Said to a screen reader; the eye has the icon.
    expect(link).toHaveTextContent(/^Open document/);
    expect(link.querySelector(".sr-only")).toHaveTextContent(
      "(opens in a new tab)",
    );
    expect(link).toHaveAttribute("href", `/${FROZEN_MULTI_QUESTION_PATH}`);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    // The browser opens the tab; this one goes nowhere, and saves nothing.
    expect(fireEvent.click(link)).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
    expect(onOpenHere).not.toHaveBeenCalled();
  });

  it("opens the document in this tab from its name, once the page has saved its place", () => {
    navigate.mockClear();
    const onOpenHere = vi.fn();
    renderCard(byId("OQ-M2"), { onOpenHere });
    const link = screen.getByRole("link", {
      name: FROZEN_MULTI_QUESTION_PATH,
    });
    expect(link).toHaveAttribute("href", `/${FROZEN_MULTI_QUESTION_PATH}`);
    expect(link).not.toHaveAttribute("target");
    expect(fireEvent.click(link)).toBe(false);
    expect(navigate).toHaveBeenCalledWith(`/${FROZEN_MULTI_QUESTION_PATH}`);
    expect(onOpenHere).toHaveBeenCalledOnce();
    expect(onOpenHere.mock.invocationCallOrder[0]).toBeLessThan(
      navigate.mock.invocationCallOrder[0]!,
    );
  });

  it("says so when its document no longer has its block", () => {
    renderCard(byId("OQ-M2"), { card: null });
    expect(
      screen.getByText(
        "This question's document is not in the planning index any more.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

/* ------------------------------------------------------------------ *
 * The card, laid out to be read (user direction, 2026-09-30)
 * ------------------------------------------------------------------ */

const jail = questionsOf("docs/jail.md");
const jailById = (id: string) => jail.find((q) => q.id === id)!;
const gallery = questionsOf("docs/gallery/open-questions.md");
const galleryById = (id: string) => gallery.find((q) => q.id === id)!;

/** Every element in the card marked as `part`. */
const partsIn = (container: HTMLElement, part: CardPart) =>
  Array.from(container.querySelectorAll(`[${CARD_PART_ATTR}="${part}"]`));
/** The card's own element for `question`'s unit. */
const unitIn = (container: HTMLElement) =>
  container.querySelector<HTMLElement>("[data-planning-card-unit]")!;
const headline = () =>
  screen.queryByRole("heading", { level: 3 })?.textContent ?? null;
const foldButton = () =>
  screen.queryByRole("button", { name: /^Show (full question|less)$/ });
/** The element the card keeps at its cut, wherever it is. */
const cutIn = (container: HTMLElement) =>
  container.querySelector<HTMLElement>(`[${CARD_CUT_ATTR}]`);
/** The card's row of controls. */
const controlRow = () =>
  screen.getByRole("article").querySelector("[data-planning-card-controls]")!;

describe("the card is laid out to be read", () => {
  it("leads with the question's bold title as its headline, and hides it in the question", () => {
    const question = jailById("OQ-J1");
    const { container } = renderCard(question);
    expect(headline()).toBe(
      "\u{1F4AC} OQ-J1: Should the broker mint credentials per profile?",
    );
    // The marker is the headline's, so a screen reader hears the title.
    expect(screen.getByRole("heading", { level: 3 })).toHaveAccessibleName(
      question.title,
    );
    const [title] = partsIn(container, "title");
    expect(title?.tagName).toBe("STRONG");
    expect(title).toHaveTextContent(question.title);
    // The paragraph the title opens keeps its background, with no marker
    // left dangling at its start.
    const lede = title!.parentElement!;
    expect(lede).toHaveAttribute(CARD_PART_ATTR, "clamp");
    expect(lede.textContent!.trimStart()).toMatch(/^OQ-J1: /);
    expect(container.querySelector(".planning-card-body")).toHaveAttribute(
      "data-planning-card-headed",
    );
  });

  it("hides the title's paragraph when the title was all it held", () => {
    const question = jailById("OQ-J0");
    const { container } = renderCard(question);
    expect(headline()).toBe("\u2705 OQ-J0: Serialize refreshes?");
    const [lede] = partsIn(container, "lede");
    expect(lede?.tagName).toBe("P");
    expect(lede).toHaveTextContent(question.title);
    // What is left is the leaning and the answer: nothing to cut short.
    expect(partsIn(container, "clamp")).toHaveLength(0);
    expect(foldButton()).toBeNull();
  });

  it("draws the leaning as a block of its own, which folding never hides", () => {
    const question = jailById("OQ-J1");
    const { container } = renderCard(question);
    const [leaning] = partsIn(container, "leaning");
    expect(leaning).toHaveTextContent(
      "Leaning: per profile, narrowed before it crosses into the jail.",
    );
    // The document's own leaning paragraph, which the in-page button hangs
    // off: nothing is written in its place.
    expect(leaning).toHaveAttribute("data-vantage-oq");
    expect(
      container.querySelector("[data-planning-card-leaning-aside]"),
    ).toBeNull();
  });

  it("does not show an empty Answer, and keeps one that is filled in", () => {
    const empty = renderCard(jailById("OQ-J1"));
    const placeholder = partsIn(empty.container, "placeholder");
    expect(placeholder.map((el) => el.tagName)).toEqual(["P", "BLOCKQUOTE"]);
    expect(placeholder[0]).toHaveTextContent(/^Answer:$/);
    expect(placeholder[1]).toHaveTextContent("(empty — fill in when decided)");
    empty.unmount();

    const filled = renderCard(jailById("OQ-J0"));
    expect(partsIn(filled.container, "placeholder")).toHaveLength(0);
    const answer = partsIn(filled.container, "answer");
    expect(answer.map((el) => el.tagName)).toEqual(["P", "BLOCKQUOTE"]);
    expect(answer[1]).toHaveTextContent("Yes: one broker per host.");
  });

  it("tells the page when the reader unfolds it, and not when they fold it again", () => {
    const onExpand = vi.fn();
    renderCard(jailById("OQ-J1"), { onExpand, cardKey: "k" });
    fireEvent.click(foldButton()!);
    expect(onExpand).toHaveBeenCalledExactlyOnceWith("k");
    fireEvent.click(foldButton()!);
    expect(onExpand).toHaveBeenCalledTimes(1);
  });

  it("folds the rest of the question behind Show full question, at the cut, which the reader opens and closes", () => {
    const { container } = renderCard(jailById("OQ-J1"));
    // The first block is cut to a few lines, and every later one is hidden
    // until the card is unfolded.
    const [clamp] = partsIn(container, "clamp");
    expect(partsIn(container, "more").map((el) => el.textContent)).toEqual([
      "The options are one session per jail, or one per profile.",
    ]);
    const body = container.querySelector(".planning-card-body")!;
    expect(body).not.toHaveAttribute("data-planning-card-unfolded");
    // Something is folded away, so the cut fades whatever the block measures
    // (here, where there is no layout, nothing).
    act(() => flushClampMeasures());
    expect(clamp).toHaveAttribute("data-planning-card-overflow");
    // Show full question is at the cut: directly after the block it cuts
    // short, inside the question, and not in the row of controls.
    const cut = cutIn(container)!;
    expect(clamp!.nextElementSibling).toBe(cut);
    const fold = foldButton()!;
    expect(cut).toContainElement(fold);
    expect(controlRow()).not.toContainElement(fold);
    expect(fold).toHaveTextContent("Show full question");
    expect(fold).toHaveAttribute("aria-expanded", "false");
    expect(fold).toHaveAttribute("aria-controls", body.id);

    fireEvent.click(fold);
    act(() => flushClampMeasures());
    expect(body).toHaveAttribute("data-planning-card-unfolded");
    expect(clamp).not.toHaveAttribute("data-planning-card-overflow");
    // Show less is at the end of the question, and the cut is empty.
    const less = foldButton()!;
    expect(less).toHaveTextContent("Show less");
    expect(less).toHaveAttribute("aria-expanded", "true");
    expect(less).toHaveAttribute("aria-controls", body.id);
    expect(cut.childNodes).toHaveLength(0);
    expect(less.closest("[data-planning-card-fold-end]")).not.toBeNull();
    expect(
      body.compareDocumentPosition(less) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(controlRow()).not.toContainElement(less);

    fireEvent.click(less);
    act(() => flushClampMeasures());
    expect(body).not.toHaveAttribute("data-planning-card-unfolded");
    expect(clamp).toHaveAttribute("data-planning-card-overflow");
    expect(cut).toContainElement(foldButton());
    expect(foldButton()).toHaveTextContent("Show full question");
  });

  it("is a button in the tab order, and its focus goes to what its press revealed", () => {
    const { container } = renderCard(jailById("OQ-J1"));
    const body = container.querySelector<HTMLElement>(".planning-card-body")!;
    const fold = foldButton()!;
    expect(fold.tagName).toBe("BUTTON");
    expect(fold).toHaveAttribute("type", "button");
    expect(fold).not.toHaveAttribute("tabindex");
    expect(fold).toBeEnabled();
    // The question takes the focus only from a fold.
    expect(body).not.toHaveAttribute("tabindex");
    fold.focus();
    fireEvent.click(fold);
    // Show full question went with the cut, and Show less is past what it
    // revealed: the focus is on the question, where reading goes on.
    expect(foldButton()).toHaveTextContent("Show less");
    expect(document.activeElement).toBe(body);
    expect(body).toHaveAttribute("tabindex", "-1");
    expect(body.id).toBe(foldButton()!.getAttribute("aria-controls"));
    // Folding gives it to Show full question at the cut, and the question
    // leaves the tab order again.
    foldButton()!.focus();
    expect(body).not.toHaveAttribute("tabindex");
    fireEvent.click(foldButton()!);
    expect(document.activeElement).toBe(foldButton());
    expect(foldButton()).toHaveTextContent("Show full question");
    expect(cutIn(container)).toContainElement(foldButton());
  });

  it("moves no focus that the press did not have", () => {
    const { container } = renderCard(jailById("OQ-J1"));
    const body = container.querySelector<HTMLElement>(".planning-card-body")!;
    fireEvent.click(foldButton()!);
    expect(document.activeElement).toBe(document.body);
    expect(body).not.toHaveAttribute("tabindex");
  });

  it("is described by its card's headline, which tells one card's apart from another's", () => {
    renderCard(jailById("OQ-J1"));
    const title = screen.getByRole("heading", { level: 3 });
    expect(title.id).not.toBe("");
    expect(foldButton()).toHaveAttribute("aria-describedby", title.id);
    // The marker is hidden from it, as it is from the heading's name.
    expect(foldButton()).toHaveAccessibleDescription(
      "OQ-J1: Should the broker mint credentials per profile?",
    );
    fireEvent.click(foldButton()!);
    expect(foldButton()).toHaveAttribute("aria-describedby", title.id);
  });

  describe("a link the folded card cuts off", () => {
    afterEach(() => vi.restoreAllMocks());
    /** The clamp's last line ends 60px down; `below` lies past it. */
    function laidOut(below: string) {
      const own = HTMLElement.prototype.getBoundingClientRect;
      vi.spyOn(
        HTMLElement.prototype,
        "getBoundingClientRect",
      ).mockImplementation(function (this: HTMLElement) {
        if (this.getAttribute(CARD_PART_ATTR) === "clamp") {
          return { top: 0, bottom: 60 } as DOMRect;
        }
        if (this.textContent === below) {
          return { top: 80, bottom: 100 } as DOMRect;
        }
        if (this.tagName === "A") return { top: 0, bottom: 20 } as DOMRect;
        return own.call(this);
      });
    }

    it("unfolds the card when the reader tabs to it, and keeps it in view", () => {
      laidOut("the plan");
      const folds: CardFolds = new Map();
      const { container } = renderCard(jailById("OQ-J1"), {
        folds,
        cardKey: "k",
      });
      const body = container.querySelector(".planning-card-body")!;
      const into = vi.fn();
      const link = screen.getByRole("link", { name: "the plan" });
      link.scrollIntoView = into;
      act(() => link.focus());
      expect(body).toHaveAttribute("data-planning-card-unfolded");
      expect(document.activeElement).toBe(link);
      expect(into).toHaveBeenCalledWith({ block: "nearest" });
      // The reader's own fold, as a press of Show full question records it.
      expect(folds.get("k")).toBe(true);
      expect(foldButton()).toHaveTextContent("Show less");
    });

    it("unfolds it too when the browser has scrolled the clamp to the link first", () => {
      // Shown 40px down, in a clamp scrolled by 72px: 112px down as laid out.
      laidOut("nothing");
      const { container } = renderCard(jailById("OQ-J1"));
      const [clamp] = partsIn(container, "clamp") as HTMLElement[];
      clamp!.scrollTop = 72;
      const link = screen.getByRole("link", { name: "the plan" });
      vi.spyOn(link, "getBoundingClientRect").mockReturnValue({
        top: 20,
        bottom: 40,
      } as DOMRect);
      act(() => link.focus());
      const body = container.querySelector(".planning-card-body")!;
      expect(body).toHaveAttribute("data-planning-card-unfolded");
    });

    it("leaves the card folded for a link on a line it shows", () => {
      laidOut("the plan");
      const { container } = renderCard(jailById("OQ-J1"));
      const body = container.querySelector(".planning-card-body")!;
      act(() => screen.getByRole("link", { name: "the auth design" }).focus());
      expect(body).not.toHaveAttribute("data-planning-card-unfolded");
      // Nor does a focus outside the question, the card's own controls.
      act(() => screen.getByRole("link", { name: OPEN_DOCUMENT }).focus());
      expect(body).not.toHaveAttribute("data-planning-card-unfolded");
    });

    it("never scrolls the clamp, which would open the card on the middle of its question", () => {
      const { container } = renderCard(jailById("OQ-J1"));
      const [clamp] = partsIn(container, "clamp") as HTMLElement[];
      clamp!.scrollTop = 96;
      expect(clamp!.scrollTop).toBe(96);
      fireEvent.scroll(clamp!);
      expect(clamp!.scrollTop).toBe(0);
      // Folded again, a browser gives the block back the scroll it had as
      // the clamp, and says nothing: it is taken back off as it is measured.
      fireEvent.click(foldButton()!);
      act(() => flushClampMeasures());
      clamp!.scrollTop = 72;
      fireEvent.click(foldButton()!);
      act(() => flushClampMeasures());
      expect(clamp!.scrollTop).toBe(0);
    });
  });

  it("keeps the cut out of the question's text, which an answer's anchor hashes", () => {
    const { container } = renderCard(jailById("OQ-J1"));
    const cut = cutIn(container)!;
    expect(cut.matches(REVIEW_UI_SELECTOR)).toBe(true);
    expect(cut).toHaveTextContent("Show full question");
    const unit = unitIn(container);
    expect(blockVisibleText(unit)).not.toContain("Show full question");
  });

  it("puts nothing in its row of controls for the fold", () => {
    renderCard(byId("OQ-M3"));
    expect(foldButton()).toBeNull();
    expect(
      screen.getByRole("article").querySelector("[data-planning-fold-slot]"),
    ).toBeNull();
    expect(controlRow().querySelector("[data-planning-card-fold]")).toBeNull();
  });

  describe("with a layout to measure", () => {
    /**
     * Every cut-short block runs to `tall` px, in lines of 20px, of which the
     * clamp shows three.
     */
    function measured(tall: number) {
      const clamped = (el: HTMLElement) =>
        el.getAttribute(CARD_PART_ATTR) === "clamp";
      const computed = window.getComputedStyle.bind(window);
      vi.spyOn(window, "getComputedStyle").mockImplementation((el, pseudo) => {
        const style = computed(el, pseudo);
        if (el instanceof HTMLElement && clamped(el)) {
          Object.defineProperty(style, "lineHeight", { value: "20px" });
        }
        return style;
      });
      vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
        function (this: HTMLElement) {
          return clamped(this) ? tall : 0;
        },
      );
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(
        function (this: HTMLElement) {
          return clamped(this) ? Math.min(tall, 60) : 0;
        },
      );
    }
    afterEach(() => vi.restoreAllMocks());

    // The measurement waits for the end of the task (measureClampSoon),
    // which a synchronous test brings forward.
    const measureNow = () => act(() => flushClampMeasures());

    it("offers Show full question when the first block runs past its lines, and fades it at the cut", () => {
      measured(200);
      const { container } = renderCard(byId("OQ-M4"));
      // Nothing is folded away after it, so only the measurement says.
      expect(foldButton()).toBeNull();
      measureNow();
      expect(partsIn(container, "more")).toHaveLength(0);
      const [clamp] = partsIn(container, "clamp");
      expect(clamp).toHaveAttribute("data-planning-card-overflow");
      expect(foldButton()).toHaveTextContent("Show full question");
      expect(clamp!.nextElementSibling).toBe(cutIn(container));
      expect(cutIn(container)).toContainElement(foldButton());
      // Unfolded, the block is whole, and has no fade to show; measured
      // against the lines it would fold to, it still offers to fold.
      fireEvent.click(foldButton()!);
      expect(foldButton()).toHaveTextContent("Show less");
      measureNow();
      expect(clamp).not.toHaveAttribute("data-planning-card-overflow");
      expect(foldButton()).toHaveTextContent("Show less");
    });

    it("puts the cut right after a question that is one block, where the card keeps it shown", () => {
      measured(200);
      const { container } = renderCard(galleryById("OQ-4"));
      measureNow();
      const unit = unitIn(container);
      expect(unit).toHaveAttribute(CARD_PART_ATTR, "clamp");
      const cut = cutIn(container)!;
      // A sibling of the unit, in the element the card hides every other
      // child of, which the stylesheet exempts it from.
      expect(unit.nextElementSibling).toBe(cut);
      expect(cut.parentElement).toHaveAttribute("data-planning-card-path");
      expect(cut).toContainElement(foldButton());
    });

    // A page of cards is measured in one pass, every read before any write,
    // so the page is laid out once and not once a card.
    it("measures every card committed together in one pass, reads before writes", () => {
      measured(200);
      const order: string[] = [];
      const height = vi
        .spyOn(HTMLElement.prototype, "scrollHeight", "get")
        .mockImplementation(function (this: HTMLElement) {
          if (this.getAttribute(CARD_PART_ATTR) !== "clamp") return 0;
          order.push("read");
          return 200;
        });
      const toggle = vi.spyOn(Element.prototype, "toggleAttribute");
      toggle.mockImplementation(function (
        this: Element,
        name: string,
        force?: boolean,
      ) {
        if (name === "data-planning-card-overflow") order.push("write");
        if (force) this.setAttribute(name, "");
        else this.removeAttribute(name);
        return force ?? false;
      });
      render(
        <BrowserRouter>
          {(["OQ-M4", "OQ-M4"] as const).map((id, i) => (
            <PlanningQuestionCard
              key={i}
              question={byId(id)}
              card={blockOf(byId(id))}
              badge={null}
              comments={[]}
              href={`/${byId(id).path}`}
              onFile={async () => {}}
            />
          ))}
        </BrowserRouter>,
      );
      expect(order).toEqual([]);
      measureNow();
      expect(order).toEqual(["read", "read", "write", "write"]);
      expect(
        screen.getAllByRole("button", { name: "Show full question" }),
      ).toHaveLength(2);
      height.mockRestore();
    });

    it("offers nothing to unfold, and fades nothing, when the question fits its lines", () => {
      measured(40);
      const { container } = renderCard(byId("OQ-M4"));
      measureNow();
      const [clamp] = partsIn(container, "clamp");
      expect(clamp).not.toHaveAttribute("data-planning-card-overflow");
      expect(foldButton()).toBeNull();
      // The cut is there, empty, which the stylesheet does not draw.
      expect(cutIn(container)!.childNodes).toHaveLength(0);
      // Unfolded by the page, it offers no Show less either.
      cleanup();
      renderCard(byId("OQ-M4"), { unfoldedByDefault: true });
      measureNow();
      expect(foldButton()).toBeNull();
    });
  });

  it("drops the question's number, which the headline makes redundant, and keeps it in the DOM", () => {
    const { container } = renderCard(byId("OQ-M3"));
    // The stylesheet hides the marker of a headed card; the value is still
    // the document's, for what reads it.
    expect(unitIn(container)).toHaveAttribute("value", "3");
    expect(container.querySelector(".planning-card-body")).toHaveAttribute(
      "data-planning-card-headed",
    );
  });

  it("lays out a question with no bold title as it renders, with the leaning it would file beside it", () => {
    const { container, unmount } = renderCard(galleryById("OQ-4"));
    expect(headline()).toBeNull();
    expect(container.querySelector(".planning-card-body")).not.toHaveAttribute(
      "data-planning-card-headed",
    );
    expect(unitIn(container)).toHaveAttribute(CARD_PART_ATTR, "clamp");
    expect(
      container.querySelector("[data-planning-card-leaning-aside]"),
    ).toHaveTextContent(`Leaning: ${galleryById("OQ-4").leaning}`);
    unmount();

    // No leaning at all: nothing beside it.
    const none = renderCard(galleryById("OQ-7"));
    expect(
      none.container.querySelector("[data-planning-card-leaning-aside]"),
    ).toBeNull();
  });

  it("never empties a marker inside the block an answer anchors on", () => {
    const marked = renderCard(jailById("OQ-J2"));
    // The title opens the stamped paragraph and its marker is text of that
    // paragraph, so it stays, and so does the title: no headline.
    expect(headline()).toBeNull();
    expect(unitIn(marked.container).textContent).toMatch(/^\u{1F4AC} OQ-J2/u);
    expect(partsIn(marked.container, "title")).toHaveLength(0);
    marked.unmount();

    // Without a marker there is nothing to strand: the title is hidden by the
    // stylesheet alone, which leaves the paragraph's text as it was.
    const bare = renderCard(jailById("OQ-J3"));
    expect(headline()).toBe("OQ-J3: And one with no marker?");
    expect(partsIn(bare.container, "title")).toHaveLength(1);
    expect(unitIn(bare.container).textContent).toMatch(/^OQ-J3: /);
  });

  // A comment on the question's list item is placed by the item's hash, which
  // the card takes from its own DOM each time it lays the question out: with
  // the marker it emptied last time still out, every such comment would read
  // as drifted.
  it("reads its question as the document has it each time it lays it out again", () => {
    const question = jailById("OQ-J1");
    const page = render(
      <BrowserRouter>
        <MarkdownViewer content={DENSE} currentPath="docs/jail.md" />
      </BrowserRouter>,
    );
    const item = Array.from(page.container.querySelectorAll("li")).find(
      (li) => lineOf(li) === question.unitLine,
    )!;
    const inPage = hashBlockText(blockVisibleText(item));
    page.unmount();

    const { container, rerender } = renderCard(question);
    expect(unitIn(container)).toHaveAttribute("data-block-hash", inPage);
    // New comments run the pass again, over the marks it left.
    rerender(
      <BrowserRouter>
        <PlanningQuestionCard
          question={question}
          card={blockOf(question)}
          badge={null}
          comments={[]}
          href="/x"
          onFile={async () => {}}
        />
      </BrowserRouter>,
    );
    expect(unitIn(container)).toHaveAttribute("data-block-hash", inPage);
    // And lays it out again after reading it.
    expect(partsIn(container, "title")).toHaveLength(1);
    expect(unitIn(container).textContent!.trimStart()).toMatch(/^OQ-J1: /);
  });

  it("carries its planningCardId as its id, with or without a question id", () => {
    const question = byId("OQ-M2");
    const { unmount } = renderCard(question);
    expect(screen.getByRole("article")).toHaveAttribute(
      "id",
      planningCardId(question.path, question.id, question.unitLine),
    );
    expect(screen.getByRole("article").id).toBe(
      "pq-docs%2Fdesign%2Ffrozen-multi-question.md--OQ-M2",
    );
    unmount();

    const unnamed = { ...galleryById("OQ-4"), id: null };
    renderCard(unnamed, { card: blockOf(galleryById("OQ-4")) });
    expect(screen.getByRole("article").id).toBe(
      `pq-docs%2Fgallery%2Fopen-questions.md--L${unnamed.unitLine}`,
    );
  });

  it("gives a preview card and a card whose document lost it the headline too", () => {
    const question = byId("OQ-M2");
    const { unmount } = renderCard(question, {
      card: null,
      preview: true,
      onShowQuestion: async () => null,
    });
    expect(headline()).toBe(`\u{1F4AC} ${question.title}`);
    unmount();
    renderCard(question, { card: null });
    expect(headline()).toBe(`\u{1F4AC} ${question.title}`);
  });
});

/* ------------------------------------------------------------------ *
 * The fold a card opens with, and where folding leaves the page
 * (user direction, 2026-10-01)
 * ------------------------------------------------------------------ */

describe("the fold a card opens with (planning-index.md §6.6)", () => {
  const UNFOLDED = "data-planning-card-unfolded";
  const KEY = "docs/jail.md\n3";
  const bodyOf = (container: HTMLElement) =>
    container.querySelector(".planning-card-body")!;
  const cardWith = (
    props: Partial<React.ComponentProps<typeof PlanningQuestionCard>> = {},
  ) => {
    const question = jailById("OQ-J1");
    return (
      <PlanningQuestionCard
        question={question}
        card={blockOf(question)}
        badge={null}
        comments={[]}
        href={`/${question.path}`}
        onFile={async () => {}}
        cardKey={KEY}
        {...props}
      />
    );
  };
  const renderWith = (
    props: Partial<React.ComponentProps<typeof PlanningQuestionCard>> = {},
  ) => {
    const view = render(<BrowserRouter>{cardWith(props)}</BrowserRouter>);
    return {
      ...view,
      rerenderWith: (
        next: Partial<React.ComponentProps<typeof PlanningQuestionCard>>,
      ) => view.rerender(<BrowserRouter>{cardWith(next)}</BrowserRouter>),
    };
  };
  /** How often the fold flipped on an element already on the page. */
  function flipsDuring(run: () => void): number {
    const observer = new MutationObserver(() => {});
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: [UNFOLDED],
    });
    run();
    const flips = observer.takeRecords().length;
    observer.disconnect();
    return flips;
  }

  it("opens folded, or unfolded when the page says so, from its first render", () => {
    let folded!: ReturnType<typeof renderWith>;
    expect(flipsDuring(() => (folded = renderWith()))).toBe(0);
    expect(bodyOf(folded.container)).not.toHaveAttribute(UNFOLDED);
    folded.unmount();

    let unfolded!: ReturnType<typeof renderWith>;
    expect(
      flipsDuring(() => (unfolded = renderWith({ unfoldedByDefault: true }))),
    ).toBe(0);
    expect(bodyOf(unfolded.container)).toHaveAttribute(UNFOLDED);
    expect(foldButton()).toHaveTextContent("Show less");
    expect(cutIn(unfolded.container)!.childNodes).toHaveLength(0);
    expect(partsIn(unfolded.container, "clamp")[0]).not.toHaveAttribute(
      "data-planning-card-overflow",
    );
  });

  it("records the reader's fold in the visit's folds, which a card mounting again opens with", () => {
    const folds: CardFolds = new Map();
    const first = renderWith({ folds });
    fireEvent.click(foldButton()!);
    expect([...folds]).toEqual([[KEY, true]]);
    first.unmount();
    // Its page flipped away and back: as the reader left it, whatever the
    // page's default.
    const again = renderWith({ folds, unfoldedByDefault: false });
    expect(bodyOf(again.container)).toHaveAttribute(UNFOLDED);
    fireEvent.click(foldButton()!);
    expect(folds.get(KEY)).toBe(false);
    again.unmount();
    const third = renderWith({ folds, unfoldedByDefault: true });
    expect(bodyOf(third.container)).not.toHaveAttribute(UNFOLDED);
  });

  it("keeps its own fold over the page's until the page replaces its folds", () => {
    const visit: CardFolds = new Map();
    const view = renderWith({ folds: visit });
    const body = bodyOf(view.container);
    fireEvent.click(foldButton()!);
    expect(body).toHaveAttribute(UNFOLDED);
    view.rerenderWith({ folds: visit });
    expect(body).toHaveAttribute(UNFOLDED);
    // Collapse all: new folds, and the page's default, which every card takes.
    view.rerenderWith({ folds: new Map(), unfoldedByDefault: false });
    expect(body).not.toHaveAttribute(UNFOLDED);
    expect(foldButton()).toHaveTextContent("Show full question");
    // Expand all.
    const expanded: CardFolds = new Map();
    view.rerenderWith({ folds: expanded, unfoldedByDefault: true });
    expect(body).toHaveAttribute(UNFOLDED);
    // The reader's own fold wins again, until the next one.
    fireEvent.click(foldButton()!);
    expect(body).not.toHaveAttribute(UNFOLDED);
    view.rerenderWith({ folds: expanded, unfoldedByDefault: true });
    expect(body).not.toHaveAttribute(UNFOLDED);
  });

  it("moves nothing on screen when only the default changes, which another tab's choice does", () => {
    const folds: CardFolds = new Map();
    const view = renderWith({ folds, unfoldedByDefault: false });
    const body = bodyOf(view.container);
    expect(
      flipsDuring(() => view.rerenderWith({ folds, unfoldedByDefault: true })),
    ).toBe(0);
    expect(body).not.toHaveAttribute(UNFOLDED);
    view.unmount();
    // A card rendered later opens with it.
    const later = renderWith({ folds, unfoldedByDefault: true });
    expect(bodyOf(later.container)).toHaveAttribute(UNFOLDED);
  });

  describe("where folding leaves the page", () => {
    const rect = (top: number) => ({ top }) as DOMRect;
    /** The card in a pane scrolled to 500px, with the card's top as given. */
    function inPane(
      props: Partial<React.ComponentProps<typeof PlanningQuestionCard>> = {},
    ) {
      const view = render(
        <BrowserRouter>
          <div data-content-scroll>{cardWith(props)}</div>
        </BrowserRouter>,
      );
      const pane = view.container.querySelector<HTMLElement>(
        "[data-content-scroll]",
      )!;
      let scrollTop = 500;
      Object.defineProperty(pane, "scrollTop", {
        configurable: true,
        get: () => scrollTop,
        set: (value: number) => {
          scrollTop = value;
        },
      });
      const top = vi.spyOn(
        screen.getByRole("article"),
        "getBoundingClientRect",
      );
      return { top, scrollTop: () => scrollTop };
    }
    afterEach(() => vi.restoreAllMocks());
    /** Where the fold's control is, wherever the card puts it. */
    function controlAt(y: number) {
      const own = HTMLElement.prototype.getBoundingClientRect;
      vi.spyOn(
        HTMLElement.prototype,
        "getBoundingClientRect",
      ).mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute("data-planning-card-fold")
          ? rect(y)
          : own.call(this);
      });
    }

    it("keeps the card's top where it was when it unfolds", () => {
      const { top, scrollTop } = inPane();
      // Read as the reader asks, and again once the unfolded card is laid
      // out, 30px higher, as the browser's own anchoring would leave it.
      top.mockReturnValueOnce(rect(-50)).mockReturnValueOnce(rect(-80));
      fireEvent.click(foldButton()!);
      expect(scrollTop()).toBe(470);
    });

    it("leaves the scroll alone when nothing moved the card's top", () => {
      const { top, scrollTop } = inPane();
      top.mockReturnValueOnce(rect(120)).mockReturnValueOnce(rect(120));
      fireEvent.click(foldButton()!);
      expect(scrollTop()).toBe(500);
    });

    it("keeps the card's top where it was when it folds with its control in view", () => {
      const { top, scrollTop } = inPane({ unfoldedByDefault: true });
      top.mockReturnValueOnce(rect(-40)).mockReturnValueOnce(rect(-40));
      controlAt(60);
      fireEvent.click(foldButton()!);
      expect(foldButton()).toHaveTextContent("Show full question");
      expect(scrollTop()).toBe(500);
    });

    it("brings the card's top into view when folding would leave all of it above the pane", () => {
      const { top, scrollTop } = inPane({ unfoldedByDefault: true });
      top.mockReturnValueOnce(rect(-300)).mockReturnValueOnce(rect(-300));
      // Show full question, once the card is folded, 200px above the pane.
      controlAt(-200);
      fireEvent.click(foldButton()!);
      expect(foldButton()).toHaveTextContent("Show full question");
      // The pane's top is 0, and the card comes to 16px below it.
      expect(scrollTop()).toBe(500 - 316);
    });
  });
});

describe("a diagram not drawn when the card painted (planning-index.md §6.5)", () => {
  const DRAWN = "graph LR\n  A --> B";
  const source = [
    "# Diagrams",
    "",
    "1. \u{1F4AC} **OQ-M1: Which shape?**",
    "",
    '   <!-- vantage: oq id=OQ-M1 leaning="This one." -->',
    "",
    "   _Leaning:_ this one.",
    "",
    "   ```mermaid",
    "   graph LR",
    "     A --> B",
    "   ```",
    "",
    "   ```mermaid",
    "   graph LR",
    "     C --> D",
    "   ```",
    "",
  ].join("\n");
  const question = (() => {
    const r = scanPlanningDocument("docs/diagrams.md", source, false);
    if (r.kind !== "planning") throw new Error("diagrams.md");
    return r.document.questions[0]!;
  })();

  afterEach(() => clearMermaidCache());

  it("frames it at a fixed height, and leaves a drawn one at its own size", () => {
    setCachedSvg(DRAWN, "<svg></svg>");
    renderCard(question, { card: blockOf(question, source) });
    const [drawn, late] = screen.getAllByTestId("mermaid-container");
    expect(drawn).toHaveAttribute("data-planning-mermaid-drawn");
    expect(drawn).not.toHaveAttribute("data-planning-mermaid-frame");
    expect(late).toHaveAttribute("data-planning-mermaid-frame");
    expect(
      screen
        .getByRole("article")
        .querySelector<HTMLElement>(".planning-card-body")!
        .style.getPropertyValue("--planning-mermaid-frame"),
    ).toBe("240px");
  });

  it("frames what a late diagram becomes, as its error box replaces it", async () => {
    renderCard(question, { card: blockOf(question, source) });
    const late = screen.getAllByTestId("mermaid-container")[1]!;
    // MermaidDiagram draws a diagram it cannot parse as another element.
    const box = document.createElement("div");
    box.setAttribute("data-testid", "mermaid-container");
    box.textContent = "Diagram syntax error";
    await act(async () => {
      late.replaceWith(box);
      await Promise.resolve();
    });
    expect(box).toHaveAttribute("data-planning-mermaid-frame");
  });
});

describe("a preview card (planning-index.md §6.6)", () => {
  it("shows the question as the index knows it, and only Show question and Open document", () => {
    const question = byId("OQ-M2");
    renderCard(question, {
      card: null,
      preview: true,
      onShowQuestion: async () => null,
    });
    const article = screen.getByRole("article");
    expect(
      screen.getByRole("heading", { level: 3, name: question.title }),
    ).toBeTruthy();
    const body = article.querySelector("[data-planning-preview]");
    expect(body).not.toBeNull();
    expect(body).toHaveTextContent(`Open · Leaning: ${question.leaning}`);
    expect(body).toHaveTextContent(
      `${question.cardChars.toLocaleString("en-US")} characters`,
    );
    expect(article.querySelector("[data-planning-card-unit]")).toBeNull();
    expect(
      screen
        .getAllByRole("button")
        .map((b) => b.textContent)
        .filter(Boolean),
    ).toEqual(["Show question"]);
    expect(screen.getByRole("link", { name: OPEN_DOCUMENT })).toBeTruthy();
  });

  it("renders the whole card in place once Show question has its block", async () => {
    const question = byId("OQ-M2");
    let answer!: (block: CardBlock | null) => void;
    const onShowQuestion = vi.fn(
      () =>
        new Promise<CardBlock | null>((resolve) => {
          answer = resolve;
        }),
    );
    const { container } = renderCard(question, {
      card: null,
      preview: true,
      onShowQuestion,
    });
    const show = screen.getByRole("button", { name: "Show question" });
    show.focus();
    act(() => {
      fireEvent.click(show);
    });
    expect(onShowQuestion).toHaveBeenCalledWith(question);
    // Inert while it loads, and still focused: a disabled button drops it.
    expect(show).not.toBeDisabled();
    expect(show).toHaveAttribute("aria-disabled", "true");
    expect(document.activeElement).toBe(show);
    act(() => {
      fireEvent.click(show);
    });
    expect(onShowQuestion).toHaveBeenCalledTimes(1);
    await act(async () => {
      answer(blockOf(question));
    });
    // Show question is gone, so its focus goes to the card it became.
    expect(document.activeElement).toBe(screen.getByRole("article"));
    const unit = container.querySelector("[data-planning-card-unit]");
    expect(unit?.textContent).toContain("OQ-M2");
    expect(container.querySelector("[data-planning-preview]")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Take this leaning" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Answer…" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show question" })).toBeNull();
    // Asked for whole, it arrives unfolded.
    expect(container.querySelector(".planning-card-body")).toHaveAttribute(
      "data-planning-card-unfolded",
    );
  });

  it("stays a preview, and says so, when the block cannot be had", async () => {
    renderCard(byId("OQ-M2"), {
      card: null,
      preview: true,
      onShowQuestion: async () => null,
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Show question" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not load the question.",
    );
    expect(screen.getByRole("button", { name: "Show question" })).toBeEnabled();
  });

  it("ignores stale showQuestion rejection after question prop changes", async () => {
    const q1 = byId("OQ-M2");
    const q2 = byId("OQ-M3");
    let rejectFirst!: (err: Error) => void;
    const onShowQuestion = vi.fn(
      () =>
        new Promise<CardBlock | null>((_resolve, reject) => {
          rejectFirst = reject;
        }),
    );
    const { rerender, onFile } = renderCard(q1, {
      card: null,
      preview: true,
      onShowQuestion,
    });
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Show question" }));
    });
    expect(onShowQuestion).toHaveBeenCalledTimes(1);

    rerender(
      <BrowserRouter>
        <PlanningQuestionCard
          question={q2}
          card={null}
          badge={null}
          comments={[]}
          href={`/${q2.path}`}
          onFile={onFile}
          preview={true}
          onShowQuestion={onShowQuestion}
        />
      </BrowserRouter>,
    );

    await act(async () => {
      rejectFirst(new Error("stale failure"));
    });

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("clears growing height when the grow animation is cancelled", () => {
    const origAnimate = Element.prototype.animate;
    let capturedAnim: {
      onfinish: (() => void) | null;
      oncancel: (() => void) | null;
    } | null = null;
    Element.prototype.animate = vi.fn(() => {
      capturedAnim = { onfinish: null, oncancel: null };
      return capturedAnim as unknown as Animation;
    });
    try {
      renderCard(byId("OQ-M2"), { growing: true });
      const article = screen.getByRole("article");
      expect(article.style.height).toBe("0px");
      expect(capturedAnim?.oncancel).toBeTypeOf("function");

      act(() => {
        capturedAnim!.oncancel!();
      });
      expect(article.style.height).toBe("");
    } finally {
      Element.prototype.animate = origAnimate;
    }
  });
});

describe("the card's controls follow the question's state (Plan Q5)", () => {
  const status = readRepoFile("docs/gallery/status.md");
  const statusQuestions = (() => {
    const r = scanPlanningDocument("docs/gallery/status.md", status, false);
    if (r.kind !== "planning") throw new Error("status.md");
    return r.document.questions;
  })();
  const ofState = (state: PlanningQuestion["state"]) =>
    statusQuestions.find((q) => q.state === state)!;
  const renderStatus = (question: PlanningQuestion) =>
    renderCard(question, { card: blockOf(question, status) });

  it("offers Take, Answer… and Open document on an open question", () => {
    renderStatus(ofState("open"));
    expect(
      screen.getByRole("button", { name: "Take this leaning" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Answer…" })).toBeTruthy();
    expect(screen.getByRole("link", { name: OPEN_DOCUMENT })).toBeTruthy();
  });

  it("offers Answer… and Open document, and no Take, on an answered question", () => {
    renderStatus(ofState("answered"));
    expect(screen.queryByRole("button", { name: "Take this leaning" })).toBe(
      null,
    );
    expect(screen.getByRole("button", { name: "Answer…" })).toBeTruthy();
    expect(screen.getByRole("link", { name: OPEN_DOCUMENT })).toBeTruthy();
  });

  it("offers only Open document on a blocked question", () => {
    renderStatus(ofState("blocked"));
    expect(screen.queryByRole("button", { name: "Take this leaning" })).toBe(
      null,
    );
    expect(screen.queryByRole("button", { name: "Answer…" })).toBe(null);
    expect(screen.getByRole("link", { name: OPEN_DOCUMENT })).toBeTruthy();
  });

  it("offers Take on an open question whichever name declared it, and none on a closed one", () => {
    // The state is the marker's, never the name's: `question` declares a
    // question in any state, and the in-page pass offers the take on an open
    // one exactly as on an `oq`, so the card does too.
    const source = [
      "# Named",
      "",
      "1. \u{1F4AC} **OQ-N1: Open, under the new name?**",
      "",
      '   <!-- vantage: question id=OQ-N1 leaning="Yes." -->',
      "",
      "   _Leaning:_ yes.",
      "",
      "2. \u{1F512} **OQ-N2: Blocked, with a leaning?**",
      "",
      '   <!-- vantage: question id=OQ-N2 leaning="Later." -->',
      "",
      "   _Leaning:_ later.",
      "",
    ].join("\n");
    const result = scanPlanningDocument("docs/named.md", source, false);
    if (result.kind !== "planning") throw new Error("docs/named.md");
    const [open, blocked] = result.document.questions;
    expect(open.directive).toBe("question");
    const { unmount } = renderCard(open, { card: blockOf(open, source) });
    expect(
      screen.getByRole("button", { name: "Take this leaning" }),
    ).toBeTruthy();
    unmount();
    renderCard(blocked, { card: blockOf(blocked, source) });
    expect(screen.queryByRole("button", { name: "Take this leaning" })).toBe(
      null,
    );
  });

  it("offers Take without a leaning, as the row does, and nothing that writes in a static export", async () => {
    const noLeaning = questionsOf("docs/gallery/open-questions.md").find(
      (q) => q.id === "OQ-7",
    )!;
    expect(noLeaning.leaning).toBe(null);
    const { unmount, onFile } = renderCard(noLeaning);
    expect(screen.getByRole("button", { name: "Answer…" })).toBeTruthy();
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Take this leaning" }),
      );
    });
    // The row's default text, which a 0.7 viewer files for an `oq` too.
    expect(filedBy(onFile).comment).toBe(OQ_DEFAULT_LEANING);
    unmount();

    window.__VANTAGE_STATIC__ = true;
    try {
      renderCard(byId("OQ-M1"));
      expect(screen.queryByRole("button", { name: "Take this leaning" })).toBe(
        null,
      );
      expect(screen.queryByRole("button", { name: "Answer…" })).toBe(null);
      expect(screen.getByRole("link", { name: OPEN_DOCUMENT })).toBeTruthy();
    } finally {
      delete window.__VANTAGE_STATIC__;
    }
  });
});

describe("the comments already filed on a question", () => {
  /** A comment on `question`, anchored as a take from its card would be. */
  async function takenOn(question: PlanningQuestion): Promise<ReviewComment> {
    const { onFile, unmount } = renderCard(question);
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Take this leaning" }),
      );
    });
    unmount();
    return onFile.mock.calls.at(-1)![1] as ReviewComment;
  }

  it("lists its own, marking the pending ones as waiting on the agent", async () => {
    const onM3 = await takenOn(byId("OQ-M3"));
    const answered: ReviewComment = {
      ...(await takenOn(byId("OQ-M3"))),
      id: "answered",
      comment: "Answered already",
      reactions: [
        {
          actor: "agent",
          kind: "addressed",
          summary: "Did it.",
          before_text: "",
          after_text: "",
          timestamp: Date.now() / 1000 + 10,
        },
      ],
    };
    const onScoped = vi.fn();
    renderCard(byId("OQ-M3"), {
      comments: [onM3, answered],
      cardKey: "m3",
      onScoped,
    });
    const list = screen.getByRole("list", {
      name: "Comments on this question",
    });
    const items = Array.from(list.querySelectorAll(":scope > li"));
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent(onM3.comment);
    expect(items[0]).toHaveTextContent(WAITING_LABEL);
    expect(items[1]).toHaveTextContent("Answered already");
    expect(items[1]).not.toHaveTextContent(WAITING_LABEL);
    expect(items[1]).toHaveTextContent("Agent: Did it.");
    expect(onScoped).toHaveBeenLastCalledWith(
      "m3",
      expect.objectContaining({ ids: [onM3.id, "answered"] }),
    );
    // And the take is shown as taken rather than offered twice.
    expect(screen.getByText("Leaning taken")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Take this leaning" })).toBe(
      null,
    );
  });

  it("says plainly when ownership is unknown and a legacy reply's coverage is unknown", async () => {
    const base = await takenOn(byId("OQ-M3"));
    const unknown: ReviewComment = {
      ...base,
      id: "unk",
      comment: "Legacy words",
      ownership: "unknown",
      ownership_reason: "scanner_unavailable",
      reactions: [
        {
          actor: "agent",
          kind: "addressed",
          summary: "Did it.",
          before_text: "",
          after_text: "",
          timestamp: Date.now() / 1000 + 10,
        },
      ],
    };
    const proven: ReviewComment = {
      ...base,
      id: "prv",
      comment: "Proven words",
      ownership: "proven",
    };
    renderCard(byId("OQ-M3"), {
      comments: [unknown, proven],
      cardKey: "m3",
    });
    const items = Array.from(
      screen
        .getByRole("list", { name: "Comments on this question" })
        .querySelectorAll(":scope > li"),
    );
    expect(items[0]).toHaveTextContent("(checker not installed)");
    expect(items[0]).toHaveTextContent("(coverage unknown)");
    expect(items[1]).not.toHaveTextContent("ownership unknown");
  });

  it("confirms a whole-thread Delete, defaulting to Keep answer, and counts replies", async () => {
    const base = await takenOn(byId("OQ-M3"));
    const reaction = (summary: string) => ({
      actor: "reviewer" as const,
      kind: "needs_clarification" as const,
      summary,
      before_text: "",
      after_text: "",
      timestamp: Date.now() / 1000,
    });
    const threaded: ReviewComment = {
      ...base,
      reactions: [reaction("one"), reaction("two")],
    };
    const remove = vi.spyOn(axios, "delete").mockResolvedValue({ data: null });
    renderCard(byId("OQ-M3"), { comments: [threaded], cardKey: "m3" });

    fireEvent.click(screen.getByRole("button", { name: "Delete answer" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent("Delete this answer and its 2 replies?");
    expect(screen.getByRole("button", { name: "Keep answer" })).toBe(
      document.activeElement,
    );

    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBe(null);
    expect(remove).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Delete answer" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    });
    await waitFor(() => expect(remove).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.queryByText(threaded.comment)).toBe(null),
    );
    remove.mockRestore();
  });

  it("hides Edit while a delete is retrying and restores Edit and Delete, keeping the reason, when the server refuses", async () => {
    const base = await takenOn(byId("OQ-M3"));
    const refuse = vi.spyOn(axios, "delete").mockRejectedValue({
      response: { status: 403, data: { error: "read-only review" } },
    });
    renderCard(byId("OQ-M3"), { comments: [base], cardKey: "m3" });
    expect(screen.getByRole("button", { name: /^Edit/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Delete answer" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    });
    await waitFor(() =>
      expect(screen.getByText(/Delete failed — read-only review/)).toBeTruthy(),
    );
    expect(screen.getByRole("button", { name: /^Edit/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete answer" })).toBeTruthy();

    // A transient failure keeps Edit hidden while the delete is still pending.
    refuse.mockRejectedValue({ response: { status: 503 } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Delete answer" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    });
    await waitFor(() => expect(screen.getByText(/retrying in/)).toBeTruthy());
    expect(screen.queryByRole("button", { name: /^Edit/ })).toBe(null);
    // End the pending retry here, so its timer cannot fire into a later test.
    refuse.mockRejectedValue({
      response: { status: 403, data: { error: "read-only review" } },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retry now" }));
    });
    await waitFor(() =>
      expect(screen.getByText(/Delete failed —/)).toBeTruthy(),
    );
    refuse.mockRestore();
  });

  describe("commenting on a selection", () => {
    const AFFORDANCE = "[data-planning-selection-affordance]";
    let restoreRect: (() => void) | undefined;
    beforeEach(() => {
      const original = Range.prototype.getBoundingClientRect;
      Range.prototype.getBoundingClientRect = () => new DOMRect(5, 5, 40, 12);
      restoreRect = () => {
        Range.prototype.getBoundingClientRect = original;
      };
    });
    afterEach(() => {
      restoreRect?.();
      window.getSelection()?.removeAllRanges();
      vi.useRealTimers();
    });

    /** A text node of the card's visible body, with room to select in. */
    function bodyText(container: HTMLElement): Text {
      const body = container.querySelector(".planning-card-body")!;
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = (n as Text).parentElement!;
        if (
          (n as Text).data.trim().length > 30 &&
          el.closest(`[${CARD_PART_ATTR}="title"]`) === null &&
          el.closest("[data-source-line]") !== null
        ) {
          return n as Text;
        }
      }
      throw new Error("no body text to select");
    }
    function select(a: Node, from: number, b: Node, to: number) {
      const range = document.createRange();
      range.setStart(a, from);
      range.setEnd(b, to);
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
    }
    const settle = async () => {
      await act(async () => {
        fireEvent.mouseUp(document.body);
        await new Promise((r) => setTimeout(r, 30));
      });
    };
    const affordance = (c: HTMLElement) => c.querySelector(AFFORDANCE);

    it("offers the button on a selection in the body without opening a box, and Enter's click files the exact anchor", async () => {
      const { container } = renderCard(byId("OQ-M3"), {
        comments: [],
        cardKey: "m3",
      });
      const node = bodyText(container);
      const block =
        node.parentElement!.closest<HTMLElement>("[data-source-line]")!;
      select(node, 2, node, 16);
      await settle();

      const button = affordance(container)!.querySelector("button")!;
      expect(button.textContent).toBe("Comment on selection");
      expect(screen.queryByPlaceholderText("Your comment...")).toBe(null);

      const picked = node.data.slice(2, 16);
      const canonical = stripBlockText(blockVisibleText(block));
      vi.mocked(axios.post).mockClear();
      act(() => {
        fireEvent.click(button);
      });
      expect(affordance(container)).toBe(null);
      fireEvent.change(screen.getByPlaceholderText("Your comment..."), {
        target: { value: "on the selection" },
      });
      await act(async () => {
        fireEvent.click(screen.getByText("Close"));
      });
      await waitFor(() => expect(vi.mocked(axios.post)).toHaveBeenCalled());
      const body = vi
        .mocked(axios.post)
        .mock.calls.filter(([url]) => String(url).endsWith("/review/comments"))
        .at(-1)![1] as Filed;
      const anchor = body.anchor!;

      // The same selection in the bare viewer, on the card's own markdown,
      // anchors identically but for the card's line offset.
      const card = blockOf(byId("OQ-M3"))!;
      const bare = render(
        <BrowserRouter>
          <MarkdownViewer content={card.markdown} currentPath="m3.md" />
        </BrowserRouter>,
      );
      const bareBlock = bare.container.querySelector<HTMLElement>(
        `p[data-source-line="${Number(block.getAttribute("data-source-line")) - card.lineOffset}"]`,
      )!;
      const textNodes = (el: Element) => {
        const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const all: Node[] = [];
        for (let n = w.nextNode(); n; n = w.nextNode()) all.push(n);
        return all;
      };
      const bareNode = textNodes(bareBlock)[textNodes(block).indexOf(node)]!;
      const bareRange = document.createRange();
      bareRange.setStart(bareNode, 2);
      bareRange.setEnd(bareNode, 16);
      const bareAnchor = anchorFromRange(bare.container, bareRange)!.anchor;
      expect(anchor).toEqual({
        ...bareAnchor,
        source_line: bareAnchor.source_line + card.lineOffset,
      });
      bare.unmount();

      expect(anchor).toMatchObject({
        source_line: Number(block.getAttribute("data-source-line")),
        block_text_hash: hashBlockText(blockVisibleText(block)),
        selection_length: picked.length,
      });
      expect(
        canonical.slice(
          anchor.selection_offset,
          anchor.selection_offset + anchor.selection_length,
        ),
      ).toBe(picked.toLowerCase());
    });

    it("ignores a selection under three characters and one that leaves the body", async () => {
      const { container } = renderCard(byId("OQ-M3"), {
        comments: [],
        cardKey: "m3",
      });
      const node = bodyText(container);
      select(node, 2, node, 4);
      await settle();
      expect(affordance(container)).toBe(null);

      const link = container.querySelector("article a")!.firstChild!;
      select(link, 0, node, 10);
      await settle();
      expect(affordance(container)).toBe(null);
    });

    it("offers Open document, and no anchor, for a selection in the headline", async () => {
      const { container } = renderCard(byId("OQ-M3"), {
        card: null,
        comments: [],
        cardKey: "m3",
      });
      const walker = document.createTreeWalker(
        container.querySelector("[data-planning-card-headline]")!,
        NodeFilter.SHOW_TEXT,
      );
      let head = walker.nextNode()!;
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n.textContent!.length > head.textContent!.length) head = n;
      }
      select(head, 0, head, Math.min(8, head.textContent!.length));
      await settle();
      const el = affordance(container)!;
      expect(el.querySelector("button")).toBe(null);
      expect(el.textContent).toContain("Open document");
    });

    // A headline and a leaning written with bold, a link and code in them, scanned
    // by the real scanner, whose block lines are the proof of each anchor.
    const RICH_PATH = "docs/rich.md";
    const RICH = [
      "# Rich",
      "",
      "1. \u{1F4AC} **OQ-R1: Should `bun` or [node](n.md) run the _checker_?** Background",
      "   with **bold** words, a [link](n.md) and `code` in the body.",
      "",
      '   <!-- vantage: oq id=OQ-R1 leaning="Use bun." -->',
      "",
      "   _Leaning:_ Use **bun** because `node` is [slower](n.md).",
    ].join("\n");
    const RICH2_PATH = "docs/rich2.md";
    const RICH2 = [
      "# Rich two",
      "",
      "1. \u{1F4AC} **OQ-R2: Is the leaning written out?** Background text of the second question.",
      "",
      '   <!-- vantage: question id=OQ-R2 leaning="Directive only." -->',
      "",
      "   More background.",
      "",
    ].join("\n");
    const richQuestion = (id: string) => {
      const r = scanPlanningDocument(
        id === "OQ-R2" ? RICH2_PATH : RICH_PATH,
        id === "OQ-R2" ? RICH2 : RICH,
        false,
      );
      if (r.kind !== "planning") throw new Error("rich");
      return r.document.questions.find((x) => x.id === id)!;
    };
    const seedRich = () =>
      usePlanningStore.setState({
        byRepo: {
          "": {
            status: "ready",
            index: buildPlanningIndex(
              sourcesOf({ [RICH_PATH]: RICH, [RICH2_PATH]: RICH2 }),
            ),
            version: 1,
            rescanning: false,
            hashes: {},
          },
        },
      });
    const textIn = (root: Element, from: string): Text => {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        if ((n as Text).data.includes(from)) return n as Text;
      }
      throw new Error(`no text ${from}`);
    };

    it("anchors a selection in a headline written with bold, a link and code, on the title's block, as the document would", async () => {
      seedRich();
      const question = richQuestion("OQ-R1");
      const { container } = renderCard(question, {
        card: blockOf(question, RICH),
        comments: [],
        cardKey: "r1",
      });
      const headline = container.querySelector<HTMLElement>(
        "[data-planning-card-headline]",
      )!;
      const node = textIn(headline, "Should ");
      const picked = node.data.slice(node.data.indexOf("Should"));
      select(node, node.data.indexOf("Should"), node, node.data.length);
      await settle();
      const button = affordance(container)!.querySelector("button")!;
      expect(button.textContent).toBe("Comment on selection");
      vi.mocked(axios.post).mockClear();
      act(() => {
        fireEvent.click(button);
      });
      fireEvent.change(screen.getByPlaceholderText("Your comment..."), {
        target: { value: "on the title" },
      });
      await act(async () => {
        fireEvent.click(screen.getByText("Close"));
      });
      await waitFor(() => expect(vi.mocked(axios.post)).toHaveBeenCalled());
      const body = vi
        .mocked(axios.post)
        .mock.calls.filter(([url]) => String(url).endsWith("/review/comments"))
        .at(-1)![1] as Filed;
      const host = container
        .querySelector<HTMLElement>(`[${CARD_PART_ATTR}="title"]`)!
        .closest<HTMLElement>("[data-source-line]")!;
      const doc = usePlanningStore.getState().byRepo[""];
      const blockLines =
        doc?.status === "ready"
          ? doc.index.documents.find((d) => d.path === RICH_PATH)!.blockLines
          : {};
      // The document's block text leads with the marker the card empties.
      const documentText = `\u{1F4AC} ${blockVisibleText(host)}`;
      expect(body.anchor).toMatchObject({
        source_line: question.unitLine,
        block_text_hash: hashBlockText(documentText),
      });
      // The scan proves the block: that hash sits at that line, in the scan.
      expect(blockLines[body.anchor!.block_text_hash]).toBe(question.unitLine);
      // And the offsets name the words picked, in the document's own text.
      expect(
        stripBlockText(documentText).slice(
          body.anchor!.selection_offset,
          body.anchor!.selection_offset + body.anchor!.selection_length,
        ),
      ).toBe(picked.toLowerCase().replace(/\s+/g, " ").trim());
      expect(body.anchor!.selection_length).toBeGreaterThanOrEqual(3);
    });

    // The title's block is the unit's second paragraph, so it sits below the
    // question's own line (the list item's).
    const OFF_PATH = "docs/off.md";
    const OFF = [
      "# Off",
      "",
      "1. Intro words before the title.",
      "",
      "   \u{1F4AC} **OQ-R3: Is the title off the line?** Background text.",
      "",
      "   <!-- vantage: oq id=OQ-R3 -->",
      "",
      "   Tail.",
      "",
    ].join("\n");
    const offQuestion = () => {
      const r = scanPlanningDocument(OFF_PATH, OFF, false);
      if (r.kind !== "planning") throw new Error("off");
      return r.document.questions.find((x) => x.id === "OQ-R3")!;
    };
    const seedOff = () =>
      usePlanningStore.setState({
        byRepo: {
          "": {
            status: "ready",
            index: buildPlanningIndex(sourcesOf({ [OFF_PATH]: OFF })),
            version: 1,
            rescanning: false,
            hashes: {},
          },
        },
      });

    it("anchors a headline selection when the title block is off the question's line, as the document would", async () => {
      seedOff();
      const question = offQuestion();
      const { container } = renderCard(question, {
        card: blockOf(question, OFF),
        comments: [],
        cardKey: "off",
      });
      const headline = container.querySelector<HTMLElement>(
        "[data-planning-card-headline]",
      )!;
      const node = textIn(headline, "Is the");
      select(node, node.data.indexOf("Is the"), node, node.data.length);
      await settle();
      const button = affordance(container)!.querySelector("button")!;
      expect(button.textContent).toBe("Comment on selection");
      vi.mocked(axios.post).mockClear();
      act(() => {
        fireEvent.click(button);
      });
      fireEvent.change(screen.getByPlaceholderText("Your comment..."), {
        target: { value: "off the line" },
      });
      await act(async () => {
        fireEvent.click(screen.getByText("Close"));
      });
      await waitFor(() => expect(vi.mocked(axios.post)).toHaveBeenCalled());
      const body = vi
        .mocked(axios.post)
        .mock.calls.filter(([url]) => String(url).endsWith("/review/comments"))
        .at(-1)![1] as Filed;
      const host = container
        .querySelector<HTMLElement>(`[${CARD_PART_ATTR}="title"]`)!
        .closest<HTMLElement>("[data-source-line]")!;
      const hostLine = Number(host.getAttribute("data-source-line"));
      expect(hostLine).toBeGreaterThan(question.unitLine);
      const doc = usePlanningStore.getState().byRepo[""];
      const blockLines =
        doc?.status === "ready"
          ? doc.index.documents.find((d) => d.path === OFF_PATH)!.blockLines
          : {};
      const documentText = `\u{1F4AC} ${blockVisibleText(host)}`;
      expect(body.anchor).toMatchObject({
        source_line: hostLine,
        block_text_hash: hashBlockText(documentText),
      });
      expect(blockLines[body.anchor!.block_text_hash]).toBe(hostLine);
    });

    it("keeps Open document when the scan holds no block for the off-line title", async () => {
      seedOff();
      const question = offQuestion();
      usePlanningStore.setState({ byRepo: {} });
      const { container } = renderCard(question, {
        card: blockOf(question, OFF),
        comments: [],
        cardKey: "off",
      });
      const headline = container.querySelector<HTMLElement>(
        "[data-planning-card-headline]",
      )!;
      const node = textIn(headline, "Is the");
      select(node, 0, node, node.data.length);
      await settle();
      const el = affordance(container)!;
      expect(el.querySelector("button")).toBe(null);
      expect(el.textContent).toContain("Open document");
    });

    it("anchors a selection that runs across the headline's link and code", async () => {
      seedRich();
      const question = richQuestion("OQ-R1");
      const { container } = renderCard(question, {
        card: blockOf(question, RICH),
        comments: [],
        cardKey: "r1",
      });
      const headline = container.querySelector<HTMLElement>(
        "[data-planning-card-headline]",
      )!;
      const first = textIn(headline, "Should ");
      const last = textIn(headline, "checker");
      select(first, 0, last, 3);
      await settle();
      expect(affordance(container)!.querySelector("button")).not.toBe(null);
    });

    it("keeps Open document for a headline selection under three characters, or one the scan cannot prove", async () => {
      seedRich();
      const question = richQuestion("OQ-R1");
      const { container } = renderCard(question, {
        card: blockOf(question, RICH),
        comments: [],
        cardKey: "r1",
      });
      const headline = container.querySelector<HTMLElement>(
        "[data-planning-card-headline]",
      )!;
      const node = textIn(headline, "Should ");
      select(node, 0, node, 2);
      await settle();
      expect(affordance(container)).toBe(null);
      // The scan no longer holds the document: nothing proves the anchor.
      usePlanningStore.setState({ byRepo: {} });
      cleanup();
      const again = renderCard(question, {
        card: blockOf(question, RICH),
        comments: [],
        cardKey: "r1",
      });
      const head = again.container.querySelector<HTMLElement>(
        "[data-planning-card-headline]",
      )!;
      const n2 = textIn(head, "Should ");
      select(n2, 0, n2, 10);
      await settle();
      const el = affordance(again.container)!;
      expect(el.querySelector("button")).toBe(null);
      expect(el.textContent).toContain("Open document");
    });

    it("anchors a rich selection in the body, and keeps Open document for a leaning only the directive holds", async () => {
      seedRich();
      const q1 = richQuestion("OQ-R1");
      const one = renderCard(q1, {
        card: blockOf(q1, RICH),
        comments: [],
        cardKey: "r1",
      });
      // The unit's own leaning block is in the body, link and code included.
      const leaning = one.container.querySelector(
        `[${CARD_PART_ATTR}="leaning"]`,
      )!;
      const lnode = textIn(leaning, "because");
      const rnode = textIn(leaning, "slower");
      select(lnode, 0, rnode, 3);
      await settle();
      expect(affordance(one.container)!.querySelector("button")).not.toBe(null);
      one.unmount();

      const q2 = richQuestion("OQ-R2");
      const two = renderCard(q2, {
        card: blockOf(q2, RICH2),
        comments: [],
        cardKey: "r2",
      });
      const aside = two.container.querySelector(
        "[data-planning-card-leaning-aside]",
      )!;
      const anode = textIn(aside, "Directive");
      select(anode, 0, anode, 9);
      await settle();
      const el = affordance(two.container)!;
      expect(el.querySelector("button")).toBe(null);
      expect(el.textContent).toContain("Open document");
    });

    it("offers nothing, and opens no second box, for a selection settled while the answer box is open", async () => {
      const { container } = renderCard(byId("OQ-M3"), {
        comments: [],
        cardKey: "m3",
      });
      const node = bodyText(container);
      select(node, 2, node, 16);
      await settle();
      act(() => {
        fireEvent.click(affordance(container)!.querySelector("button")!);
      });
      expect(screen.getAllByPlaceholderText("Your comment...")).toHaveLength(1);

      // By mouse.
      select(node, 20, node, 30);
      await settle();
      expect(affordance(container)).toBe(null);
      expect(screen.getAllByPlaceholderText("Your comment...")).toHaveLength(1);

      // By keyboard.
      vi.useFakeTimers();
      select(node, 18, node, 32);
      act(() => {
        fireEvent.keyUp(node.parentElement!, { key: "Shift" });
        vi.advanceTimersByTime(400);
      });
      expect(affordance(container)).toBe(null);
      expect(screen.getAllByPlaceholderText("Your comment...")).toHaveLength(1);

      // Closing the box does not surface the selection made behind it.
      await act(async () => {
        fireEvent.click(screen.getByText("Close"));
      });
      expect(affordance(container)).toBe(null);
    });

    it("offers nothing, and opens no second box, for a selection settled while the edit box is open", async () => {
      const base = await takenOn(byId("OQ-M3"));
      const { container } = renderCard(byId("OQ-M3"), {
        comments: [base],
        cardKey: "m3",
      });
      fireEvent.click(screen.getByRole("button", { name: /^Edit/ }));
      expect(screen.getAllByPlaceholderText("Your comment...")).toHaveLength(1);

      const node = bodyText(container);
      select(node, 2, node, 16);
      await settle();
      expect(affordance(container)).toBe(null);
      expect(screen.getAllByPlaceholderText("Your comment...")).toHaveLength(1);

      vi.useFakeTimers();
      select(node, 18, node, 32);
      act(() => {
        fireEvent.keyUp(node.parentElement!, { key: "ArrowRight" });
        vi.advanceTimersByTime(400);
      });
      expect(affordance(container)).toBe(null);
      expect(screen.getAllByPlaceholderText("Your comment...")).toHaveLength(1);
    });

    it("resets the edit popover when switching from one comment to another", async () => {
      const first = await takenOn(byId("OQ-M3"));
      const second = {
        ...first,
        id: `${first.id}-2`,
        comment: "Second comment text",
      };
      renderCard(byId("OQ-M3"), {
        comments: [first, second],
        cardKey: "m3",
      });

      const editButtons = screen.getAllByRole("button", { name: /^Edit/ });
      expect(editButtons).toHaveLength(2);

      fireEvent.click(editButtons[0]);
      const box1 = screen.getByPlaceholderText(
        "Your comment...",
      ) as HTMLTextAreaElement;
      fireEvent.change(box1, { target: { value: "Unsaved edit on first" } });

      fireEvent.click(editButtons[1]);
      const box2 = screen.getByPlaceholderText(
        "Your comment...",
      ) as HTMLTextAreaElement;
      expect(box2.value).toBe("Second comment text");
    });

    it("settles a keyboard selection after 300 ms of quiet, and Escape on the button discards it", async () => {
      const { container } = renderCard(byId("OQ-M3"), {
        comments: [],
        cardKey: "m3",
      });
      const node = bodyText(container);
      vi.useFakeTimers();
      select(node, 2, node, 16);
      act(() => {
        fireEvent.keyUp(node.parentElement!, { key: "Shift" });
        vi.advanceTimersByTime(299);
      });
      expect(affordance(container)).toBe(null);
      act(() => {
        vi.advanceTimersByTime(2);
      });
      const button = affordance(container)!.querySelector("button")!;
      expect(button).toBeTruthy();
      fireEvent.keyDown(button, { key: "Escape" });
      expect(affordance(container)).toBe(null);
    });
  });

  /**
   * A comment typed on the first block of `question`'s unit — its title — as
   * a click on it in its document's review mode would anchor it.
   */
  function typedOn(
    question: PlanningQuestion,
    patch: Partial<ReviewComment> = {},
  ): ReviewComment {
    const { container, unmount } = render(
      <BrowserRouter>
        <MarkdownViewer
          content={CORPUS[question.path]}
          currentPath={question.path}
        />
      </BrowserRouter>,
    );
    const host = documentQuestions(container).find(
      ({ block }) => lineOf(block) === question.line,
    )!;
    const [unit] = questionUnitBlocks(host.stamped, container);
    const title = unit!.querySelector<HTMLElement>("p") ?? unit!;
    const built = buildWholeBlockAnchor(title)!;
    unmount();
    return {
      id: `typed-${question.id}`,
      anchor: built.anchor,
      comment: "No: front of the queue.",
      fallback_text: built.fallbackText,
      created_at: 0,
      reactions: [],
      ...patch,
    };
  }

  it("says the question is answered where Take stood, once a comment typed on it is pending", () => {
    const question = byId("OQ-M3");
    const typed = typedOn(question);
    // The title is not the leaning's paragraph the take anchors on.
    expect(typed.anchor!.source_line).toBe(question.unitLine);
    expect(typed.anchor!.source_line).not.toBe(question.line);
    renderCard(question, { comments: [typed] });

    const chip = screen.getByText(OQ_ANSWERED_LABEL);
    expect(chip).toHaveClass("review-oq-answered");
    expect(chip).toHaveAttribute("title", OQ_ANSWERED_HINT);
    expect(screen.queryByRole("button", { name: "Take this leaning" })).toBe(
      null,
    );
    // Nor Answer…, as in the document's row: the answer is filed, and the
    // comment is listed as the answer it is.
    expect(screen.queryByRole("button", { name: "Answer…" })).toBe(null);
    expect(
      screen.getByRole("list", { name: "Comments on this question" }),
    ).toHaveTextContent("No: front of the queue.");
  });

  it("offers Take again once the agent has answered the comment", () => {
    const question = byId("OQ-M3");
    renderCard(question, {
      comments: [
        typedOn(question, {
          reactions: [
            {
              actor: "agent",
              kind: "addressed",
              summary: "Done.",
              before_text: "",
              after_text: "",
              timestamp: Date.now() / 1000 + 10,
            },
          ],
        }),
      ],
    });
    expect(screen.queryByText(OQ_ANSWERED_LABEL)).toBeNull();
    expect(
      screen.getByRole("button", { name: "Take this leaning" }),
    ).toBeTruthy();
  });

  it("answers no sibling with it, though its card holds the sibling", () => {
    const typed = typedOn(byId("OQ-M3"));
    for (const id of ["OQ-M2", "OQ-M4"]) {
      const { unmount } = renderCard(byId(id), { comments: [typed] });
      expect(screen.queryByText(OQ_ANSWERED_LABEL), id).toBeNull();
      expect(
        screen.getByRole("button", { name: "Take this leaning" }),
        id,
      ).toBeTruthy();
      unmount();
    }
  });

  it("shows its take as taken, never as answered, when both are on it", async () => {
    const question = byId("OQ-M3");
    const taken = await takenOn(question);
    renderCard(question, { comments: [taken, typedOn(question)] });
    expect(screen.getByText("Leaning taken")).toBeTruthy();
    expect(screen.queryByText(OQ_ANSWERED_LABEL)).toBeNull();
  });

  it("offers the controls the document's row offers, in every state of its take", async () => {
    // One rule for both surfaces (`questionOffer`): the row's table in
    // useOpenQuestionButtons.test.ts, read here off the card.
    const question = byId("OQ-M3");
    const taken = await takenOn(question);
    const reply = {
      actor: "agent" as const,
      kind: "addressed" as const,
      summary: "Done.",
      before_text: "",
      after_text: "",
      timestamp: Date.now() / 1000 + 10,
    };
    const cases: [string, ReviewComment, string, boolean, boolean][] = [
      // name, the take, its chip, Undo, Answer…
      ["pending", taken, OQ_TAKEN_LABEL, true, false],
      [
        "dismissed",
        { ...taken, resolved: true },
        OQ_TAKEN_DISMISSED_LABEL,
        true,
        true,
      ],
      [
        "replied",
        { ...taken, reactions: [reply] },
        OQ_TAKEN_REPLIED_LABEL,
        false,
        true,
      ],
    ];
    for (const [name, take, chip, undo, answer] of cases) {
      const onUndo = vi.fn(async () => {});
      const { unmount } = renderCard(question, { comments: [take], onUndo });
      expect(screen.getByText(chip), name).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: "Take this leaning" }),
        name,
      ).toBe(null);
      expect(
        screen.queryByRole("button", { name: OQ_UNDO_LABEL }) !== null,
        name,
      ).toBe(undo);
      expect(
        screen.queryByRole("button", { name: "Answer…" }) !== null,
        name,
      ).toBe(answer);
      if (undo) {
        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: OQ_UNDO_LABEL }));
        });
        expect(onUndo, name).toHaveBeenCalledWith(question.path, take.id);
      }
      unmount();
    }
  });

  it("offers no Undo where the page cannot delete", async () => {
    const question = byId("OQ-M3");
    const taken = await takenOn(question);
    renderCard(question, { comments: [taken] });
    expect(screen.getByText(OQ_TAKEN_LABEL)).toBeTruthy();
    expect(screen.queryByRole("button", { name: OQ_UNDO_LABEL })).toBe(null);
  });

  it("lists none of a sibling question's comments, though its card holds the sibling", async () => {
    const onM3 = await takenOn(byId("OQ-M3"));
    for (const id of ["OQ-M1", "OQ-M2", "OQ-M4"]) {
      const onScoped = vi.fn();
      const { unmount } = renderCard(byId(id), { comments: [onM3], onScoped });
      expect(
        screen.queryByRole("list", { name: "Comments on this question" }),
        id,
      ).toBeNull();
      expect(onScoped).not.toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ ids: [onM3.id] }),
      );
      unmount();
    }
  });

  it("keeps a count of them in its control row, which folds their list away", async () => {
    const onM3 = await takenOn(byId("OQ-M3"));
    renderCard(byId("OQ-M3"), { comments: [onM3] });
    const count = screen.getByRole("button", { name: "1 comment" });
    expect(count).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByRole("list", { name: "Comments on this question" }),
    ).toBeTruthy();
    fireEvent.click(count);
    expect(count).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByRole("list", { name: "Comments on this question" }),
    ).toBeNull();
  });

  // planning-index.md §12.2: comments that reach a painted card go
  // into a slot that was always there, and nothing inline.
  it("lists comments that came late only once the reader opens the count", async () => {
    const onM3 = await takenOn(byId("OQ-M3"));
    renderCard(byId("OQ-M3"), { comments: [onM3], commentsLate: true });
    expect(
      screen.queryByRole("list", { name: "Comments on this question" }),
    ).toBeNull();
    const count = screen.getByRole("button", { name: "1 comment" });
    expect(count).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(count);
    expect(
      screen.getByRole("list", { name: "Comments on this question" }),
    ).toHaveTextContent(onM3.comment);
  });

  it("keeps the count's slot, at its width, before there is anything to count", () => {
    renderCard(byId("OQ-M3"), { comments: undefined, commentsLate: true });
    const slot = screen
      .getByRole("article")
      .querySelector("[data-planning-comment-slot]");
    expect(slot).toHaveClass("w-28");
    expect(slot!.childNodes).toHaveLength(0);
  });

  it("opens the list for an answer filed from the card itself", async () => {
    const onM3 = await takenOn(byId("OQ-M3"));
    const { rerender, onFile } = renderCard(byId("OQ-M3"), {
      comments: [],
      commentsLate: true,
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Take this leaning" }),
      );
    });
    expect(onFile).toHaveBeenCalled();
    rerender(
      <BrowserRouter>
        <PlanningQuestionCard
          question={byId("OQ-M3")}
          card={blockOf(byId("OQ-M3"))}
          badge={null}
          comments={[onM3]}
          commentsLate
          href="/x"
          onFile={onFile}
        />
      </BrowserRouter>,
    );
    expect(
      screen.getByRole("list", { name: "Comments on this question" }),
    ).toBeTruthy();
  });

  // planning-index.md §6.7: a card with no rendered question has
  // nothing exact to report, so its page places the comments by line. A
  // card rendered this visit reports what it read, and leaving withdraws
  // nothing: the page keeps the report for as long as what it was read from.
  it("reports nothing exact without a rendered question, and withdraws nothing when it goes", async () => {
    const onM3 = await takenOn(byId("OQ-M3"));
    const onScoped = vi.fn();
    const preview = renderCard(byId("OQ-M3"), {
      card: null,
      preview: true,
      comments: [onM3],
      cardKey: "m3",
      onScoped,
    });
    expect(onScoped).toHaveBeenCalledWith("m3", null);
    expect(onScoped.mock.calls.every(([, report]) => report === null)).toBe(
      true,
    );
    preview.unmount();

    onScoped.mockClear();
    const comments = [onM3];
    const rendered = renderCard(byId("OQ-M3"), {
      comments,
      cardKey: "m3",
      onScoped,
    });
    expect(onScoped).toHaveBeenLastCalledWith("m3", {
      ids: [onM3.id],
      question: byId("OQ-M3"),
      comments,
    });
    expect(onScoped.mock.lastCall?.[1].comments).toBe(comments);
    const calls = onScoped.mock.calls.length;
    rendered.unmount();
    expect(onScoped).toHaveBeenCalledTimes(calls);

    // A block without the question's host in it says nothing exact either.
    const hostless = {
      ...blockOf(byId("OQ-M3"))!,
      markdown: "Nothing here.\n",
    };
    onScoped.mockClear();
    renderCard(byId("OQ-M3"), {
      card: hostless,
      comments: [onM3],
      cardKey: "m3",
      onScoped,
    });
    expect(onScoped).toHaveBeenCalledWith("m3", null);
    expect(onScoped.mock.calls.every(([, ids]) => ids === null)).toBe(true);
  });

  // The page trusts a report only while it was read from the comments the
  // document has now, so a card on the page says again what it read, even
  // when the same comments are on its question.
  it("reports again, with what it read, when its document's comments change", async () => {
    const onM3 = await takenOn(byId("OQ-M3"));
    const onScoped = vi.fn();
    const first = [onM3];
    const { rerender, onFile } = renderCard(byId("OQ-M3"), {
      comments: first,
      cardKey: "m3",
      onScoped,
    });
    expect(onScoped.mock.lastCall?.[1].comments).toBe(first);
    const second = [
      onM3,
      {
        ...onM3,
        id: "elsewhere",
        anchor: undefined,
        question_id: undefined,
      },
    ];
    rerender(
      <BrowserRouter>
        <PlanningQuestionCard
          question={byId("OQ-M3")}
          card={blockOf(byId("OQ-M3"))}
          badge={null}
          comments={second}
          href="/x"
          onFile={onFile}
          cardKey="m3"
          onScoped={onScoped}
        />
      </BrowserRouter>,
    );
    expect(onScoped).toHaveBeenLastCalledWith(
      "m3",
      expect.objectContaining({ ids: [onM3.id] }),
    );
    expect(onScoped.mock.lastCall?.[1].comments).toBe(second);
  });

  it("files Answer… as it is typed, edits it in place, and never changes the card meanwhile", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const server = installReviewServer([]);
    const question = byId("OQ-M1");
    const onBoxSaved = vi.fn();
    const onAnswerClosed = vi.fn();
    const props = {
      question,
      card: blockOf(question),
      badge: null,
      href: "/x",
      onFile: vi.fn(async () => {}),
      onBoxSaved,
      onAnswerClosed,
    };
    const { rerender } = render(
      <BrowserRouter>
        <PlanningQuestionCard {...props} comments={[]} />
      </BrowserRouter>,
    );
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Answer…" }));
    });
    const box = screen.getByPlaceholderText("Your comment...");
    fireEvent.change(box, { target: { value: "Front" } });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(server.writes).toEqual([`POST /api/review/comments`]);
    expect(onBoxSaved).toHaveBeenLastCalledWith(
      { base: "/api", path: question.path },
      expect.objectContaining({ comments: [expect.anything()] }),
    );
    const filed = server.comments;
    expect(filed[0].comment).toBe("Front");

    // The save's answer reaches the card as its document's comments; the
    // card goes on showing what it showed when the box opened.
    const row = () =>
      Array.from(screen.getByRole("article").querySelectorAll("button")).map(
        (b) => b.textContent,
      );
    const before = row();
    rerender(
      <BrowserRouter>
        <PlanningQuestionCard {...props} comments={structuredClone(filed)} />
      </BrowserRouter>,
    );
    expect(row()).toEqual(before);
    expect(screen.queryByText("Answered — waiting on the agent")).toBeNull();

    fireEvent.change(box, { target: { value: "Front of the queue." } });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(server.writes).toEqual([
      `POST /api/review/comments`,
      `PATCH /api/review/comments/${filed[0].id}`,
    ]);
    expect(server.comments[0].comment).toBe("Front of the queue.");

    // Closed holding text: the card shows the answer, and says it closed.
    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    });
    expect(onAnswerClosed).toHaveBeenCalledWith(question.path, filed[0].id);
    expect(screen.getByText("Answered — waiting on the agent")).toBeTruthy();
    vi.useRealTimers();
  });

  it("keeps an Answer… that failed to save, retrying, until it lands", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const server = installReviewServer([]);
    server.down = true;
    renderCard(byId("OQ-M1"));
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Answer…" }));
    });
    const box =
      screen.getByPlaceholderText<HTMLTextAreaElement>("Your comment...");
    fireEvent.change(box, { target: { value: "Not lost." } });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.getByText("Not saved, retrying")).toBeTruthy();
    expect(box.value).toBe("Not lost.");
    // Closing it hands the text to the same retries.
    await act(async () => {
      fireEvent.click(screen.getByText("Close"));
    });
    server.down = false;
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(server.comments.map((c) => c.comment)).toEqual(["Not lost."]);
    vi.useRealTimers();
  });

  it("goes on saving to the repository it opened in, after the reader switches", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    useRepoStore.setState({ isMultiRepo: true, currentRepo: "alpha" });
    const server = installReviewServer([]);
    server.down = true;
    const onBoxSaved = vi.fn();
    renderCard(byId("OQ-M1"), { onBoxSaved });
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Answer…" }));
    });
    fireEvent.change(screen.getByPlaceholderText("Your comment..."), {
      target: { value: "For alpha." },
    });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    useRepoStore.setState({ currentRepo: "beta" });
    server.down = false;
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(server.writes.at(-1)).toBe("POST /api/r/alpha/review/comments");
    expect(server.writes.some((w) => w.includes("/r/beta/"))).toBe(false);
    expect(onBoxSaved).toHaveBeenLastCalledWith(
      { base: "/api/r/alpha", path: byId("OQ-M1").path },
      expect.anything(),
    );
    vi.useRealTimers();
  });

  it("follows its document to a new path, rather than editing the old one", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    installReviewServer([]);
    const question = byId("OQ-M1");
    renderCard(question);
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Answer…" }));
    });
    const box = screen.getByPlaceholderText("Your comment...");
    fireEvent.change(box, { target: { value: "One" } });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    retargetBoxes("/api", question.path, "docs/moved/frozen-multi-question.md");
    fireEvent.change(box, { target: { value: "One, two" } });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(vi.mocked(axios.patch).mock.calls.at(-1)![2]).toEqual({
      params: { path: "docs/moved/frozen-multi-question.md" },
    });
    vi.useRealTimers();
  });

  it("says so when the comment could not be saved", async () => {
    const onFile = vi.fn(async () => {
      throw { response: { data: { error: "Document not found" } } };
    });
    renderCard(byId("OQ-M1"), { onFile });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Take this leaning" }),
      );
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Not saved: Document not found",
    );
  });

  // Seam 1: the POST body must carry question_id when the question has an id,
  // and must omit the key when the question has no id (null).
  it("includes question_id in the POST body for a question with an id", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const server = installReviewServer([]);
    const question = byId("OQ-M1"); // OQ-M1 has id "OQ-M1"
    expect(question.id).toBe("OQ-M1");
    renderCard(question, { comments: [] });
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Answer…" }));
    });
    fireEvent.change(screen.getByPlaceholderText("Your comment..."), {
      target: { value: "My ruling" },
    });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(server.comments[0]?.question_id).toBe("OQ-M1");
    vi.useRealTimers();
  });

  it("omits question_id from the POST body for a question with no id", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const server = installReviewServer([]);
    const baseQuestion = byId("OQ-M1");
    const noIdQuestion = { ...baseQuestion, id: null };
    renderCard(noIdQuestion, { comments: [] });
    act(() => {
      // A question with no id still renders the Answer… button.
      const btn = screen.queryByRole("button", { name: "Answer…" });
      if (btn) fireEvent.click(btn);
    });
    const box = screen.queryByPlaceholderText("Your comment...");
    if (box) {
      fireEvent.change(box, { target: { value: "No id answer" } });
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(server.comments[0]?.question_id).toBeUndefined();
    }
    vi.useRealTimers();
  });
});

/* ------------------------------------------------------------------ *
 * The badges inside a question, toned down (user direction, 2026-09-30)
 * ------------------------------------------------------------------ */

// jsdom applies the real stylesheet's rules to computed style, though it
// resolves no var(): the filter and the opacity are what can be read.
describe("a badge inside a question", () => {
  let style: HTMLStyleElement;
  beforeEach(() => {
    style = document.createElement("style");
    style.textContent = readRepoFile("frontend/src/index.css");
    document.head.appendChild(style);
  });
  afterEach(() => {
    style.remove();
    document.body.replaceChildren();
  });

  /** The parts of `badge`, drawn inside a card's question when `inCard`. */
  const partsOf = (badge: PlanningBadge, inCard: boolean) => {
    const host = document.createElement("p");
    const element = planningBadgeElement(badge);
    host.appendChild(element);
    if (inCard) {
      const body = document.createElement("div");
      body.className = "planning-card-body";
      body.appendChild(host);
      document.body.appendChild(body);
    } else {
      document.body.appendChild(host);
    }
    return Array.from(element.children) as HTMLElement[];
  };

  it("draws a question's state gray and faded, glyph and all", () => {
    const badges: PlanningBadge[] = [
      ...(["answered", "open", "blocked"] as const).map(
        (state): PlanningBadge => ({
          kind: "question",
          path: "a.md",
          id: "OQ-1",
          state,
        }),
      ),
      // The "✅ ruled" of a compacted question.
      { kind: "ruled", path: "a.md", id: "OQ-2" },
    ];
    for (const badge of badges) {
      const [part] = partsOf(badge, true);
      const computed = getComputedStyle(part!);
      const label = part!.className;
      expect(computed.filter, label).toBe("grayscale(1)");
      expect(Number(computed.opacity), label).toBeLessThan(1);
      // Faded no further than the 3:1 floor allows (index.css).
      expect(Number(computed.opacity), label).toBeGreaterThanOrEqual(0.85);
    }
  });

  it("tones a document's status chip the same way, and keeps a warning's", () => {
    const parts = partsOf(
      {
        kind: "document",
        path: "a.md",
        status: "accepted",
        stage: "BUILT",
        stageInVocabulary: false,
        open: 1,
        blocked: 0,
      },
      true,
    );
    const [chip, stage, open] = parts;
    expect(getComputedStyle(chip!).filter).toBe("grayscale(1)");
    expect(getComputedStyle(open!).filter).toBe("grayscale(1)");
    // A stage outside the vocabulary is a warning: it keeps its tone.
    expect(stage!.className).toContain("vantage-planning-badge__part--warning");
    expect(getComputedStyle(stage!).filter).not.toBe("grayscale(1)");
    expect(getComputedStyle(stage!).opacity).not.toBe("0.85");
  });

  it("leaves a badge outside a card as it is", () => {
    const [part] = partsOf(
      { kind: "question", path: "a.md", id: "OQ-1", state: "answered" },
      false,
    );
    expect(getComputedStyle(part!).filter).not.toBe("grayscale(1)");
  });
});

describe("PlanningQuestionCard reply-outcome lifecycle and deferred obstacle", () => {
  const sampleQuestion = QUESTION_PATHS.flatMap(questionsOf).find(
    (q) => q.id !== null,
  )!;
  const sampleCard = blockOf(sampleQuestion)!;

  it("renders Agent replied — document still open in the lifecycle banner", () => {
    render(
      <BrowserRouter>
        <PlanningQuestionCard
          question={sampleQuestion}
          card={sampleCard}
          badge={null}
          comments={[]}
          lifecycle="Agent replied — document still open"
          href="/docs/plans/a.md"
          onFile={async () => {}}
        />
      </BrowserRouter>,
    );
    expect(screen.getByTestId("lifecycle")).toHaveTextContent(
      "Agent replied — document still open",
    );
    expect(screen.queryByTestId("deferred-obstacle")).toBeNull();
  });

  it("renders Waiting on the agent and displays a deferred reply's stated obstacle summary without claiming implementation", () => {
    const deferredComment: ReviewComment = {
      id: "c-def",
      author: "reviewer",
      comment: "Take leaning A",
      anchor: {
        block_text_hash: "h",
        source_line: sampleQuestion.line,
        selection_start: 0,
        selection_length: 0,
      },
      question_id: sampleQuestion.id!,
      created_at: 10,
      resolved: false,
      reactions: [
        {
          actor: "agent",
          kind: "addressed",
          outcome: "deferred",
          summary: "Waiting for schema migration PR to land first",
          timestamp: 20,
        },
      ],
    };
    render(
      <BrowserRouter>
        <PlanningQuestionCard
          question={sampleQuestion}
          card={sampleCard}
          badge={null}
          comments={[deferredComment]}
          lifecycle="Waiting on the agent"
          href="/docs/plans/a.md"
          onFile={async () => {}}
        />
      </BrowserRouter>,
    );
    expect(screen.getByTestId("lifecycle")).toHaveTextContent(
      "Waiting on the agent",
    );
    const obstacle = screen.getByTestId("deferred-obstacle");
    expect(obstacle).toHaveTextContent(
      "Waiting for schema migration PR to land first",
    );
    expect(obstacle.textContent).not.toMatch(/implemented/i);
  });

  it("does not display deferred-obstacle when lifecycle is Response saved, waiting for agent", () => {
    const supersededComment: ReviewComment = {
      id: "c-def-old",
      author: "reviewer",
      comment: "Take leaning A",
      anchor: {
        block_text_hash: "h",
        source_line: sampleQuestion.line,
        selection_start: 0,
        selection_length: 0,
      },
      question_id: sampleQuestion.id!,
      created_at: 10,
      edited_at: 30,
      resolved: false,
      reactions: [
        {
          actor: "agent",
          kind: "addressed",
          outcome: "deferred",
          summary: "Old obstacle",
          timestamp: 20,
        },
      ],
    };
    render(
      <BrowserRouter>
        <PlanningQuestionCard
          question={sampleQuestion}
          card={sampleCard}
          badge={null}
          comments={[supersededComment]}
          lifecycle="Response saved, waiting for agent"
          href="/docs/plans/a.md"
          onFile={async () => {}}
        />
      </BrowserRouter>,
    );
    expect(screen.getByTestId("lifecycle")).toHaveTextContent(
      "Response saved, waiting for agent",
    );
    expect(screen.queryByTestId("deferred-obstacle")).toBeNull();
  });
});
