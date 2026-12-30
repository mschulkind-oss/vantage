/**
 * The table of contents panel and the outline collection behind it.
 *
 * The outline is read out of the rendered DOM rather than re-derived from the
 * Markdown source, so the fixtures here are shaped like what `MarkdownViewer`
 * actually emits: an `id` on every heading and a literal `#` anchor link inside
 * it. That anchor is why `headingText` exists — plain `textContent` on a
 * rendered heading reads "#Overview".
 *
 * The Open Question fixtures are shaped like what `rehypeVantageDirectives`
 * emits for the layout the convention prescribes, and the shape is the point: the
 * directive sits *between* the question's title and its leaning, so the element
 * carrying `data-vantage-oq` and the `id` is the **leaning** paragraph while the
 * title is a sibling. A label read off the stamped element reads "Leaning: …" for
 * every entry in the column, which is the failure these fixtures exist to catch.
 */

import React, { useRef } from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { TableOfContents } from "./TableOfContents";
import {
  activeEntryId,
  collectOutline,
  measureEntryOffsets,
  questionLabel,
  tallyQuestions,
  tallySentence,
  type OutlineEntry,
} from "../hooks/useDocumentOutline";
import { useOpenQuestionButtons } from "../hooks/useOpenQuestionButtons";
import { renderMarkdown } from "vantage-md";
import { readRepoFile } from "../test/planning";

/** A rendered document, as `MarkdownViewer` leaves it in the DOM. */
function documentHTML(): string {
  return `
    <h1 id="title" class="group relative"><a href="#title" class="heading-anchor">#</a>Title</h1>
    <p>Intro</p>
    <h2 id="first" class="group relative"><a href="#first" class="heading-anchor">#</a>First section</h2>
    <h3 id="nested" class="group relative"><a href="#nested" class="heading-anchor">#</a>Nested</h3>
    <h2 id="second" class="group relative"><a href="#second" class="heading-anchor">#</a>Second section</h2>
    <h2>Unlinkable</h2>
  `;
}

/**
 * One Open Question, in the list layout the convention prescribes.
 *
 * `data-source-line` on every block is not decoration: `documentQuestions`
 * resolves the block a review comment would anchor to, and a block without a
 * source line is not anchorable at all — so a fixture missing it yields no
 * question, no button and no entry, for a reason that has nothing to do with the
 * code under test. The renderer stamps it on every block.
 */
function questionHTML(
  id: string,
  marker: string,
  title: string,
  line = 1,
): string {
  return `
    <li data-source-line="${line}">
      <p data-source-line="${line}">${marker} <strong>${title}</strong> Some stakes.</p>
      <p data-source-line="${line + 2}" data-vantage-oq="true" data-vantage-leaning="A leaning." ${id ? `id="${id}"` : ""}><em>Leaning:</em> a leaning.</p>
    </li>
  `;
}

/** A design document: headings, then an Open Questions list under one of them. */
function documentWithQuestionsHTML(): string {
  return `
    <h1 id="title" class="group relative"><a href="#title" class="heading-anchor">#</a>Title</h1>
    <h2 id="open-questions" class="group relative"><a href="#open-questions" class="heading-anchor">#</a>Open questions</h2>
    <ol>
      ${questionHTML("OQ-1", "💬", "OQ-1: Does the emoji carry enough weight next to a chip?", 10)}
      ${questionHTML("OQ-2", "✅", "OQ-2: Should an answered question look different?", 20)}
    </ol>
    <h2 id="ledger" class="group relative"><a href="#ledger" class="heading-anchor">#</a>Decision Ledger</h2>
  `;
}

function Harness({
  open = true,
  html = documentHTML(),
}: {
  open?: boolean;
  html?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div>
      <TableOfContents containerRef={ref} open={open} route="/doc.md" />
      <div ref={ref} dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}

/** An entry for the measuring tests, which care only about id and element. */
function entryFor(el: HTMLElement, kind: OutlineEntry["kind"]): OutlineEntry {
  return {
    kind,
    id: el.id,
    text: el.textContent ?? "",
    marker: "",
    status: null,
    level: 1,
    element: el,
  };
}

describe("collectOutline", () => {
  it("reads level, id and text from headings, dropping the anchor link", () => {
    const container = document.createElement("div");
    container.innerHTML = documentHTML();

    expect(
      collectOutline(container).map(({ kind, id, text, level }) => ({
        kind,
        id,
        text,
        level,
      })),
    ).toEqual([
      { kind: "heading", id: "title", text: "Title", level: 1 },
      { kind: "heading", id: "first", text: "First section", level: 2 },
      { kind: "heading", id: "nested", text: "Nested", level: 3 },
      { kind: "heading", id: "second", text: "Second section", level: 2 },
    ]);
  });

  it("skips a heading with no id, which nothing could link to", () => {
    const container = document.createElement("div");
    container.innerHTML = documentHTML();
    expect(collectOutline(container).map((e) => e.text)).not.toContain(
      "Unlinkable",
    );
  });

  it("does not invent headings from a fenced code block", () => {
    // The rendered form of ```\n# not a heading\n``` — text, not an <h1>.
    const container = document.createElement("div");
    container.innerHTML = `<pre><code># not a heading</code></pre>`;
    expect(collectOutline(container)).toEqual([]);
  });

  it("lists a tagged question in document order, between the headings", () => {
    const container = document.createElement("div");
    container.innerHTML = documentWithQuestionsHTML();

    expect(collectOutline(container).map((e) => [e.kind, e.id])).toEqual([
      ["heading", "title"],
      ["heading", "open-questions"],
      ["question", "OQ-1"],
      ["question", "OQ-2"],
      ["heading", "ledger"],
    ]);
  });

  it("reads the title and marker from the question, not from the stamped leaning", () => {
    const container = document.createElement("div");
    container.innerHTML = documentWithQuestionsHTML();
    const [first] = collectOutline(container).filter(
      (e) => e.kind === "question",
    );

    expect(first.text).toBe(
      "OQ-1: Does the emoji carry enough weight next to a chip?",
    );
    expect(first.marker).toBe("💬");
    // The trap: the element carrying the id is the leaning paragraph.
    expect(first.text).not.toMatch(/Leaning/);
  });

  it("shows the state the document wrote, not one assumed from the directive", () => {
    // A question may keep its directive after being answered — the gallery does
    // exactly that, deliberately. The column must not call it open.
    const container = document.createElement("div");
    container.innerHTML = documentWithQuestionsHTML();
    const questions = collectOutline(container).filter(
      (e) => e.kind === "question",
    );

    expect(questions.map((q) => [q.marker, q.status])).toEqual([
      ["💬", "open"],
      ["✅", "settled"],
    ]);
  });

  it("points at the enclosing item, not at the stamped leaning paragraph", () => {
    // One element does two jobs — the scroll target and what the active
    // highlight measures — and it has to be the item for both. Measuring the
    // leaning while scrolling to the item puts them ~90px apart, which made
    // clicking a question highlight the *previous* entry.
    const container = document.createElement("div");
    container.innerHTML = documentWithQuestionsHTML();
    const [first] = collectOutline(container).filter(
      (e) => e.kind === "question",
    );

    expect(first.element.tagName).toBe("LI");
    expect(first.element.querySelector("[data-vantage-oq]")).toBeTruthy();
    // The id it links to still belongs to the paragraph inside.
    expect(first.element.id).toBe("");
    expect(first.id).toBe("OQ-1");
  });

  it("nests a question one step under the heading it falls beneath", () => {
    const container = document.createElement("div");
    container.innerHTML = documentWithQuestionsHTML();
    const byId = new Map(collectOutline(container).map((e) => [e.id, e.level]));

    expect(byId.get("open-questions")).toBe(2);
    expect(byId.get("OQ-1")).toBe(3);
  });

  it("puts a question before any heading at the top level", () => {
    const container = document.createElement("div");
    container.innerHTML = `<ol>${questionHTML("OQ-9", "💬", "OQ-9: Asked before anything else?")}</ol>`;
    expect(collectOutline(container).map((e) => e.level)).toEqual([1]);
  });

  it("lists a question whose directive carried no id, with nothing to link to", () => {
    // The set has to match the buttons: `documentQuestions` renders one for
    // this question, so a column that dropped it would disagree with the page.
    const container = document.createElement("div");
    container.innerHTML = `<ol>${questionHTML("", "💬", "OQ-8: Unanchored?")}</ol>`;
    const [entry] = collectOutline(container);

    expect(entry.kind).toBe("question");
    expect(entry.id).toBe("");
  });

  it("omits a stamped block that hosts no button", () => {
    // A `pre` is anchorable and the plugin stamps it, but it can host no button.
    // An entry leading there would promise an action that is not on offer.
    const container = document.createElement("div");
    container.innerHTML = `<pre data-source-line="1" data-vantage-oq="true" id="OQ-5"><code>fenced</code></pre>`;
    expect(collectOutline(container)).toEqual([]);
  });

  it("lists a question written as a heading as a question, not as a heading", () => {
    // `<!-- vantage: oq -->` above a heading stamps the heading, which hosts the
    // button and takes the question's id. Listed as a heading, it was the one
    // answerable question the column left out: the gallery's `OQ-6` rendered
    // seven buttons against a column of six, and a planning index counting from
    // source could not agree with it (docs/reference/planning-index.md §3.3).
    const container = document.createElement("div");
    container.innerHTML = `
      <h2 id="on-a-heading" class="group relative"><a href="#on-a-heading" class="heading-anchor">#</a>On a heading</h2>
      <h3 id="OQ-6" class="group relative" data-source-line="7" data-vantage-oq="true" data-vantage-leaning="A leaning."><a href="#OQ-6" class="heading-anchor">#</a>A question as a heading</h3>
      <p data-source-line="9">Its body.</p>
    `;

    expect(
      collectOutline(container).map(({ kind, id, text, level }) => ({
        kind,
        id,
        text,
        level,
      })),
    ).toEqual([
      { kind: "heading", id: "on-a-heading", text: "On a heading", level: 2 },
      {
        kind: "question",
        id: "OQ-6",
        text: "A question as a heading",
        level: 3,
      },
    ]);
  });

  it("counts one question when two directives resolve to one block", () => {
    const container = document.createElement("div");
    container.innerHTML = `
      <ol>
        <li data-source-line="1" data-vantage-oq="true" id="OQ-7">
          <p data-source-line="1" data-vantage-oq="true" data-vantage-leaning="A leaning.">💬 <strong>OQ-7: Stamped twice?</strong></p>
        </li>
      </ol>
    `;
    expect(
      collectOutline(container).filter((e) => e.kind === "question"),
    ).toHaveLength(1);
  });
});

describe("questionLabel", () => {
  it("falls back to the question's own text when there is no bold title", () => {
    const container = document.createElement("div");
    container.innerHTML = `<p data-vantage-oq="true" id="OQ-4">💬 A question written as a bare paragraph.</p>`;
    const stamped = container.querySelector<HTMLElement>("[data-vantage-oq]")!;

    expect(questionLabel(stamped)).toEqual({
      marker: "💬",
      text: "💬 A question written as a bare paragraph.",
    });
  });

  it("reads a heading's marker without the heading's hover anchor", () => {
    // Every rendered heading opens with a literal `#` link, so its text read
    // raw is "#🔒 …" and the marker would carry the `#`.
    const container = document.createElement("div");
    container.innerHTML = `<h3 id="OQ-9" data-source-line="1" data-vantage-oq="true"><a href="#OQ-9" class="heading-anchor">#</a>🔒 Blocked on the build</h3>`;
    const stamped = container.querySelector<HTMLElement>("[data-vantage-oq]")!;

    expect(questionLabel(stamped)).toEqual({
      marker: "🔒",
      text: "🔒 Blocked on the build",
    });
  });

  it("reads a bold-titled heading's marker without the hover anchor", () => {
    const container = document.createElement("div");
    container.innerHTML = `<h3 id="OQ-H2" data-source-line="1" data-vantage-oq="true"><a href="#OQ-H2" class="heading-anchor">#</a>💬 <strong>OQ-H2: A bold heading?</strong></h3>`;
    const stamped = container.querySelector<HTMLElement>("[data-vantage-oq]")!;

    expect(questionLabel(stamped)).toEqual({
      marker: "💬",
      text: "OQ-H2: A bold heading?",
    });
  });

  it("keeps both markers of a deferred question", () => {
    const container = document.createElement("div");
    container.innerHTML = `
      <li>
        <p>💬 🤷 <strong>OQ-B5: How much payload budget?</strong></p>
        <p data-vantage-oq="true" id="OQ-B5">A leaning.</p>
      </li>
    `;
    const stamped = container.querySelector<HTMLElement>("[data-vantage-oq]")!;

    expect(questionLabel(stamped).marker).toBe("💬 🤷");
  });

  it("flattens a title the author wrapped across source lines", () => {
    // The newline is real — it is in the Markdown — and it reaches the `title`
    // tooltip and the accessible name, both of which are single-line surfaces.
    const container = document.createElement("div");
    container.innerHTML = `
      <li>
        <p>💬 <strong>OQ-B2: Does the proactive line ask the agent to write, or only to
read?</strong></p>
        <p data-source-line="3" data-vantage-oq="true" id="OQ-B2">A leaning.</p>
      </li>
    `;
    const stamped = container.querySelector<HTMLElement>("[data-vantage-oq]")!;

    expect(questionLabel(stamped).text).toBe(
      "OQ-B2: Does the proactive line ask the agent to write, or only to read?",
    );
  });

  it("ignores a bold run that is not a question title", () => {
    const container = document.createElement("div");
    container.innerHTML = `
      <li>
        <p><strong>Note:</strong> not a title.</p>
        <p>💬 <strong>OQ-3: The real title?</strong></p>
        <p data-vantage-oq="true" id="OQ-3">A leaning.</p>
      </li>
    `;
    const stamped = container.querySelector<HTMLElement>("[data-vantage-oq]")!;

    expect(questionLabel(stamped).text).toBe("OQ-3: The real title?");
  });
});

describe("tallyQuestions", () => {
  /**
   * A question entry in `status`, which with `oneClick` is all the tally
   * reads. An open or unmarked one offers a take unless told otherwise, as an
   * `oq` does.
   */
  function q(
    status: OutlineEntry["status"],
    oneClick = status === "open" || status === null,
  ): OutlineEntry {
    return {
      kind: "question",
      id: "OQ-1",
      text: "A question?",
      marker: "",
      status,
      oneClick,
      level: 2,
      element: document.createElement("li"),
    };
  }

  it("counts only questions, and only states that occur", () => {
    const heading = { ...q(null), kind: "heading" as const, oneClick: false };
    expect(
      tallyQuestions([heading, q("open"), q("open"), q("blocked")]),
    ).toEqual([
      { status: "open", glyph: "💬", count: 2, oneClick: 2 },
      { status: "blocked", glyph: "🔒", count: 1, oneClick: 0 },
    ]);
  });

  it("keeps the convention's order, whatever order the document used", () => {
    expect(
      tallyQuestions([q("blocked"), q(null), q("settled"), q("open")]).map(
        (t) => t.status,
      ),
    ).toEqual(["open", "settled", "blocked", null]);
  });

  it("gives an unmarked question a neutral glyph rather than borrowing one", () => {
    expect(tallyQuestions([q(null)])).toEqual([
      { status: null, glyph: "•", count: 1, oneClick: 1 },
    ]);
  });

  it("is empty for a document with no questions", () => {
    expect(tallyQuestions([])).toEqual([]);
  });

  it("says how many can be answered in one click, then the split", () => {
    // The one-click part is the bit a reader cannot see: an open question is
    // not merely listed, it can be answered without typing.
    expect(tallySentence(tallyQuestions([q("open")]))).toBe(
      "1 question here can be answered in one click",
    );
    expect(tallySentence(tallyQuestions([q("open"), q(null)]))).toBe(
      "2 questions here can be answered in one click — 1 open, 1 unmarked",
    );
    expect(tallySentence(tallyQuestions([q("open"), q("settled")]))).toBe(
      "2 questions here — 1 open, 1 answered; 1 can be answered in one click",
    );
  });

  // Plan Q5: review mode offers no take on a ✅ or 🔒 question, so the column,
  // which still lists them, must not claim they can be answered in one click.
  it("claims one click only for the questions that offer it (Q5)", () => {
    expect(tallySentence(tallyQuestions([q("settled")]))).toBe(
      "1 answered question here",
    );
    expect(tallySentence(tallyQuestions([q("blocked"), q("blocked")]))).toBe(
      "2 blocked questions here",
    );
    expect(tallySentence(tallyQuestions([q("settled"), q("blocked")]))).toBe(
      "2 questions here — 1 answered, 1 blocked",
    );
  });

  // Only an `oq` offers the take: an open question a `question` directive
  // declares has no button, so the column must not promise one either.
  it("claims no click for an open question declared with `question`", () => {
    expect(tallySentence(tallyQuestions([q("open", false)]))).toBe(
      "1 open question here",
    );
    expect(tallySentence(tallyQuestions([q("open"), q("open", false)]))).toBe(
      "2 open questions here; 1 can be answered in one click",
    );
  });
});

describe("measureEntryOffsets", () => {
  /**
   * jsdom has no layout engine, so a plain node's `getBoundingClientRect`
   * and `offsetParent` are stubbed by hand here to stand in for what a real
   * browser would compute — a rendered heading at some position, or one
   * `display: none` has taken out of flow.
   */
  function stubRendered(el: HTMLElement, top: number) {
    el.getBoundingClientRect = () => ({ top }) as unknown as DOMRect;
    Object.defineProperty(el, "offsetParent", {
      configurable: true,
      get: () => document.body,
    });
  }
  function stubHidden(el: HTMLElement) {
    el.getBoundingClientRect = () => ({ top: 0 }) as unknown as DOMRect;
    Object.defineProperty(el, "offsetParent", {
      configurable: true,
      get: () => null,
    });
  }

  it("measures each entry's offset from the container's top", () => {
    const container = document.createElement("div");
    stubRendered(container, 0);
    const h1 = document.createElement("h1");
    h1.id = "a";
    stubRendered(h1, 140);
    container.append(h1);

    expect(measureEntryOffsets(container, [entryFor(h1, "heading")])).toEqual([
      { id: "a", top: 140 },
    ]);
  });

  it("measures the entry's own element, not another with the same id", () => {
    // A collision this is specifically guarding against: id="root" also names
    // the app's own mount point, which sits outside — and, in document order,
    // before — the content container. Holding the element is what makes a
    // global lookup impossible rather than merely avoided.
    const outer = document.createElement("div");
    outer.id = "root";
    stubRendered(outer, 999);
    document.body.append(outer);

    const container = document.createElement("div");
    stubRendered(container, 0);
    const heading = document.createElement("h1");
    heading.id = "root";
    stubRendered(heading, 64);
    container.append(heading);
    document.body.append(container);

    try {
      expect(
        measureEntryOffsets(container, [entryFor(heading, "heading")]),
      ).toEqual([{ id: "root", top: 64 }]);
    } finally {
      outer.remove();
      container.remove();
    }
  });

  it("excludes an entry that is not rendered (a closed collapsed section)", () => {
    const container = document.createElement("div");
    stubRendered(container, 0);
    const visible = document.createElement("h1");
    visible.id = "visible";
    stubRendered(visible, 50);
    const hidden = document.createElement("h2");
    hidden.id = "hidden";
    stubHidden(hidden);
    container.append(visible, hidden);

    expect(
      measureEntryOffsets(container, [
        entryFor(visible, "heading"),
        entryFor(hidden, "heading"),
      ]),
    ).toEqual([{ id: "visible", top: 50 }]);
  });

  it("skips an entry with no id, which the active tracker cannot name", () => {
    const container = document.createElement("div");
    stubRendered(container, 0);
    const p = document.createElement("p");
    stubRendered(p, 20);
    container.append(p);

    expect(measureEntryOffsets(container, [entryFor(p, "question")])).toEqual(
      [],
    );
  });

  it("tracks a question alongside the headings", () => {
    const container = document.createElement("div");
    stubRendered(container, 0);
    const heading = document.createElement("h2");
    heading.id = "open-questions";
    stubRendered(heading, 40);
    const question = document.createElement("p");
    question.id = "OQ-1";
    stubRendered(question, 80);
    container.append(heading, question);

    expect(
      measureEntryOffsets(container, [
        entryFor(heading, "heading"),
        entryFor(question, "question"),
      ]),
    ).toEqual([
      { id: "open-questions", top: 40 },
      { id: "OQ-1", top: 80 },
    ]);
  });
});

describe("activeEntryId", () => {
  it("is the last entry at or above the band", () => {
    expect(
      activeEntryId([
        { id: "a", top: -400 },
        { id: "b", top: -20 },
        { id: "c", top: 500 },
      ]),
    ).toBe("b");
  });

  it("is the first entry when the reader is above all of them", () => {
    expect(
      activeEntryId([
        { id: "a", top: 300 },
        { id: "b", top: 900 },
      ]),
    ).toBe("a");
  });

  it("is null with no entries", () => {
    expect(activeEntryId([])).toBeNull();
  });
});

/**
 * A single real JSX heading, not `dangerouslySetInnerHTML`: re-rendering this
 * with a new `text`/`id` goes through React's own reconciler, which patches
 * the existing DOM node's `id` attribute and text node in place rather than
 * replacing it — exactly what live reload does to a heading whose position
 * in the tree is unchanged, and exactly the case a MutationObserver
 * listening only for childList mutations cannot see.
 */
function LiveHeading({ text, id }: { text: string; id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div>
      <TableOfContents containerRef={ref} open route="/doc.md" />
      <div ref={ref}>
        <h2 id={id}>{text}</h2>
      </div>
    </div>
  );
}

/**
 * A paragraph that gains its `oq` directive in place, which is what editing a
 * document to add one does: React patches `data-vantage-oq` onto the element
 * that is already there rather than replacing it, so nothing about the mutation
 * is a childList record.
 */
function LiveQuestion({ tagged }: { tagged: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div>
      <TableOfContents containerRef={ref} open route="/doc.md" />
      <div ref={ref}>
        <h2 id="questions">Questions</h2>
        <ul>
          <li data-source-line="1">
            <p data-source-line="1">
              💬 <strong>OQ-1: Newly tagged?</strong>
            </p>
            <p
              data-source-line="3"
              id={tagged ? "OQ-1" : undefined}
              data-vantage-oq={tagged ? "true" : undefined}
              data-vantage-leaning={tagged ? "A leaning." : undefined}
            >
              A leaning.
            </p>
          </li>
        </ul>
      </div>
    </div>
  );
}

describe("TableOfContents", () => {
  beforeEach(() => {
    // jsdom has no MutationObserver callback scheduling worth waiting on here;
    // the initial scan is what these assertions are about.
    vi.stubGlobal(
      "requestAnimationFrame",
      (cb: FrameRequestCallback) =>
        setTimeout(() => cb(0), 0) as unknown as number,
    );
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders nothing when closed", () => {
    render(<Harness open={false} />);
    expect(screen.queryByTestId("table-of-contents")).toBeNull();
  });

  it("lists the document's headings when open", () => {
    render(<Harness />);
    expect(screen.getByTestId("table-of-contents")).toBeTruthy();
    expect(screen.getByRole("link", { name: "First section" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Nested" })).toBeTruthy();
  });

  it("indents by depth, relative to the document's shallowest heading", () => {
    render(<Harness />);
    const h1 = screen.getByRole("link", { name: "Title" });
    const h2 = screen.getByRole("link", { name: "First section" });
    const h3 = screen.getByRole("link", { name: "Nested" });
    expect(h1.style.paddingLeft).toBe("8px");
    expect(h2.style.paddingLeft).toBe("20px");
    expect(h3.style.paddingLeft).toBe("32px");
  });

  it("scrolls to a heading and puts it in the URL", () => {
    const replaceState = vi.spyOn(window.history, "replaceState");
    render(<Harness />);

    act(() => {
      fireEvent.click(screen.getByRole("link", { name: "Second section" }));
    });

    expect(replaceState).toHaveBeenCalledWith(null, "", "#second");
    replaceState.mockRestore();
  });

  // In a static export the route is the URL's fragment, so a bare `#second`
  // would replace it: "Copy link" on an entry, or the address bar after a
  // click, opened the export's front page instead of this document.
  it("names the document in its links and the URL in a static export", () => {
    window.__VANTAGE_STATIC__ = true;
    const replaceState = vi.spyOn(window.history, "replaceState");
    try {
      render(<Harness />);
      const entry = screen.getByRole("link", { name: "Second section" });
      expect(entry).toHaveAttribute("href", "#/doc.md#second");

      act(() => {
        fireEvent.click(entry);
      });
      expect(replaceState).toHaveBeenCalledWith(null, "", "#/doc.md#second");
    } finally {
      replaceState.mockRestore();
      delete window.__VANTAGE_STATIC__;
    }
  });

  it("carries no surface of its own — no panel, border or background", () => {
    render(<Harness />);
    const toc = screen.getByTestId("table-of-contents");
    const classes = `${toc.className} ${toc.querySelector("nav")?.className ?? ""}`;
    expect(classes).not.toMatch(/\bbg-|\bborder\b|\bborder-[rltb]\b|shadow/);
  });

  it("picks up a heading whose text and id changed in place", async () => {
    const { rerender } = render(
      <LiveHeading text="Old Heading" id="old-heading" />,
    );
    await screen.findByRole("link", { name: "Old Heading" });

    act(() => {
      rerender(<LiveHeading text="New Heading" id="new-heading" />);
    });

    await screen.findByRole("link", { name: "New Heading" });
    expect(screen.queryByRole("link", { name: "New Heading" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "New Heading" })).toHaveAttribute(
      "href",
      "#new-heading",
    );
  });

  it("says so when the document has no headings", () => {
    function Empty() {
      const ref = useRef<HTMLDivElement>(null);
      return (
        <div>
          <TableOfContents containerRef={ref} open route="/doc.md" />
          <div ref={ref}>
            <p>Just prose.</p>
          </div>
        </div>
      );
    }
    render(<Empty />);
    expect(screen.getByText("No headings in this document.")).toBeTruthy();
  });

  it("lists a question, addressing its anchor so the link can be copied", () => {
    render(<Harness html={documentWithQuestionsHTML()} />);
    const entries = screen.getAllByTestId("toc-question");

    expect(entries).toHaveLength(2);
    expect(entries[0]).toHaveAttribute("href", "#OQ-1");
  });

  it("says the state in words for a reader who cannot see the emoji", () => {
    render(<Harness html={documentWithQuestionsHTML()} />);

    expect(
      screen.getByRole("link", {
        name: "Open question: OQ-1: Does the emoji carry enough weight next to a chip?",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", {
        name: "Answered question: OQ-2: Should an answered question look different?",
      }),
    ).toBeTruthy();
  });

  it("tallies the questions by state, and says nothing at zero", () => {
    // The fixture holds one open question and one answered one, so a single
    // "💬 2" would claim two rulings are outstanding when only one is.
    const { unmount } = render(<Harness html={documentWithQuestionsHTML()} />);
    const tally = screen.getByTestId("toc-question-count");
    expect(tally.textContent?.replace(/\s+/g, " ")).toBe("💬 1✅ 1");
    expect(tally.getAttribute("title")).toBe(
      "2 questions here — 1 open, 1 answered; 1 can be answered in one click",
    );
    unmount();

    render(<Harness />);
    expect(screen.queryByTestId("toc-question-count")).toBeNull();
  });

  it("counts no one-click answer in the tally in static mode", () => {
    window.__VANTAGE_STATIC__ = true;
    try {
      render(<Harness html={documentWithQuestionsHTML()} />);
      const tally = screen.getByTestId("toc-question-count");
      expect(tally.textContent?.replace(/\s+/g, " ")).toBe("💬 1✅ 1");
      expect(tally.getAttribute("title")).toBe(
        "2 questions here — 1 open, 1 answered",
      );
      expect(tally.getAttribute("aria-label")).toBe(
        "2 questions here — 1 open, 1 answered",
      );
    } finally {
      delete window.__VANTAGE_STATIC__;
    }
  });

  it("scrolls to the question, not to the leaning the anchor sits on", () => {
    render(<Harness html={documentWithQuestionsHTML()} />);
    const item = document.querySelector("li")!;
    const scrollIntoView = vi.fn();
    item.scrollIntoView = scrollIntoView;

    act(() => {
      fireEvent.click(screen.getAllByTestId("toc-question")[0]);
    });

    // The enclosing item is what moves into view — the title is inside it, and
    // the stamped leaning paragraph is not the thing the reader is looking for.
    expect(scrollIntoView).toHaveBeenCalled();
  });

  it("picks up a question tagged in place, with no childList mutation", async () => {
    const { rerender } = render(<LiveQuestion tagged={false} />);
    await screen.findByRole("link", { name: "Questions" });
    expect(screen.queryAllByTestId("toc-question")).toHaveLength(0);

    act(() => {
      rerender(<LiveQuestion tagged />);
    });

    await vi.waitFor(() =>
      expect(screen.queryAllByTestId("toc-question")).toHaveLength(1),
    );
  });
});

/**
 * Plan Q5 (`docs/reference/planning-index.md` §6.6): review mode offers Take this
 * leaning on open questions only, and the column is not filtered with it. Over
 * the gallery's status page, rendered through the real chain, with the button
 * pass running on the same container as the column.
 */
describe("the column beside review mode's buttons (Q5)", () => {
  function WithButtons({ html }: { html: string }) {
    const ref = useRef<HTMLDivElement>(null);
    useOpenQuestionButtons(ref, [], true, html, vi.fn(), vi.fn());
    return (
      <div>
        <TableOfContents containerRef={ref} open route="/doc.md" />
        <div ref={ref} dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    );
  }

  it("lists all three questions with their states, where only the open one has a button", async () => {
    const { html } = await renderMarkdown(
      readRepoFile("docs/gallery/status.md"),
    );
    render(<WithButtons html={html} />);

    const entries = await screen.findAllByTestId("toc-question");
    expect(entries.map((entry) => entry.getAttribute("href"))).toEqual([
      "#OQ-1",
      "#OQ-2",
      "#OQ-3",
    ]);
    expect(
      screen.getByRole("link", {
        name: "Answered question: OQ-2: Should an answered question look different from an open one?",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", {
        name: "Blocked question: OQ-3: Is a blocked question distinguishable from a merely open one?",
      }),
    ).toBeTruthy();
    expect(document.querySelectorAll(".review-oq-take")).toHaveLength(1);
    expect(screen.getByTestId("toc-question-count").getAttribute("title")).toBe(
      "3 questions here — 1 open, 1 answered, 1 blocked; 1 can be answered in one click",
    );
  });

  it("preserves Cmd/Ctrl+click on TOC links for opening in a new tab", async () => {
    const { html } = await renderMarkdown("# Intro\n\nBody.");
    function Harness() {
      const ref = useRef<HTMLDivElement>(null);
      return (
        <div>
          <TableOfContents containerRef={ref} open route="/doc.md" />
          <div ref={ref} dangerouslySetInnerHTML={{ __html: html }} />
        </div>
      );
    }
    render(<Harness />);
    const link = await screen.findByRole("link", { name: "Intro" });
    const ev = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
    });
    expect(link.dispatchEvent(ev)).toBe(true);
  });
});
