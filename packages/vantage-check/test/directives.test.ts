import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { renderMarkdown } from "../../vantage-md/src/renderMarkdown.js";
import { STYLE_GUIDE } from "../../vantage-md/src/styleGuide.js";
import { QUESTION_SHAPE } from "../../vantage-md/src/planning/leaning.js";
import { parseConfig } from "../src/core/config.js";
import {
  unknownKeyMessage,
  unknownNameMessage,
  unknownValueMessage,
} from "../src/rules/directives.js";
import type { Settings } from "../src/core/settings.js";
import { checkTree, makeTree, ruleIds } from "./helpers.js";

/**
 * The `vantage/*` family: Vantage's own directives, checked with the viewer's
 * own parser.
 *
 * Every expectation here was measured by running the real chain — the same
 * `renderMarkdown` the app uses — and several tests assert the render and the
 * finding together, so the checker's claim about a document and the document's
 * actual fate cannot drift apart.
 */

const one = async (markdown: string) =>
  checkTree(makeTree({ "index.md": markdown }));

const check = async (markdown: string) => ruleIds(await one(markdown));

/** The rendered HTML of a fixture, through the viewer's own pipeline. */
const render = async (markdown: string) =>
  (await renderMarkdown(markdown)).html;

describe("vantage/* on documents that are right", () => {
  // The test that has to hold. Everything else in this file is about a document
  // that is wrong; a checker whose default output on good markup is noise is a
  // checker nobody leaves switched on.
  it("says nothing about directives that work", async () => {
    const markdown = [
      "<!-- vantage: section tone=warning emphasis=strong badge=stale -->",
      "",
      "## Migration path",
      "",
      "The steps below predate the rewrite.",
      "",
      "<!-- vantage: block tone=important -->",
      "",
      "Every delivery carries a nonce.",
      "",
      "<!-- vantage: section collapsed=true -->",
      "",
      "## Appendix B",
      "",
      "1. **OQ-9: Queue position on re-entry.**",
      "",
      '   <!-- vantage: question id=OQ-9 leaning="Back of the queue — it might interact." -->',
      "",
      "   _Leaning:_ Back of the queue.",
      "",
    ].join("\n");

    expect(await check(markdown)).toEqual([]);

    // And the same document really does stamp: a silent checker over markup
    // that silently does nothing would pass this test too.
    const html = await render(markdown);
    expect(html).toContain('data-vantage-tone="warning"');
    expect(html).toContain('data-vantage-badge="stale"');
    expect(html).toContain('data-vantage-tone="important"');
    expect(html).toContain('data-vantage-question="true"');
    expect(html).toContain('data-vantage-collapse-toggle="1"');
  });

  it("is silent on a directive in a fence, in backticks, or indented", async () => {
    // Structural, not a filter: `checkDirectives` visits mdast `html` nodes, and
    // a fenced block, a 4-space-indented line and inline code are `code` and
    // `inlineCode` nodes. This is what keeps the rule off this repo's own
    // documentation, which is full of directive examples.
    const markdown = [
      "# Examples",
      "",
      "```markdown",
      "<!-- vantage: sektion tone=purple -->",
      "```",
      "",
      "    <!-- vantage: alsobogus badge=nope -->",
      "",
      "Prose with `<!-- vantage: bogus -->` in it.",
      "",
    ].join("\n");

    expect(await check(markdown)).toEqual([]);
  });

  // The vitest default is 5s, and this test runs the whole checker over a real
  // reference document. The pre-commit gate runs this suite beside the
  // self-check, so on a busy machine it needs headroom it does not need alone.
  it("is silent on the reference doc it was written from", async () => {
    // Coupled on purpose: `just _self-check` runs the built binary over `docs/`,
    // so a rule that fires on a fenced example turns the gate red. This catches
    // that in `npm test` instead of in the slow binary build.
    const repo = resolve(import.meta.dirname, "../../..");
    const report = await checkTree(repo, ["docs/reference/inline-markup.md"]);

    expect(report.filesChecked).toBe(1);
    expect(
      report.findings.filter((finding) => finding.rule.startsWith("vantage/")),
    ).toEqual([]);
  }, 60_000);

  it("is silent on the directive examples the style guide tells agents to write", async () => {
    // The checker and the guide are one contract: an example an agent is told to
    // copy has to pass the rules the same agent's document is judged by.
    const examples = [...STYLE_GUIDE.matchAll(/```markdown\n([\s\S]*?)```/g)]
      .map((match) => match[1] ?? "")
      .filter((body) => body.includes("vantage:"));

    expect(examples.length).toBeGreaterThanOrEqual(2);
    for (const example of examples) {
      expect(await check(example)).toEqual([]);
    }
  });

  it("is silent on the frontmatter examples the doc and the guide tell agents to copy", async () => {
    // The `markdown` fences above are only half of what an agent copies. A
    // ```yaml fence carrying `vantage:` is a whole document — frontmatter is the
    // first bytes of the file — and the reference doc's own example once shipped
    // `status-chip: true` with no `status:` key to inherit, which is a
    // `vantage/status-chip-stale` warning on every document that copied it. The
    // doc gate cannot see it: a fenced example is code to the checker.
    const repo = resolve(import.meta.dirname, "../../..");
    const design = await readFile(
      resolve(repo, "docs/reference/inline-markup.md"),
      "utf8",
    );

    const examples = [design, STYLE_GUIDE].flatMap((source) =>
      [...source.matchAll(/```yaml\n([\s\S]*?)```/g)]
        .map((match) => match[1] ?? "")
        .filter((body) => body.includes("vantage:")),
    );

    expect(examples.length).toBeGreaterThanOrEqual(2);
    for (const example of examples) {
      expect(await check(example)).toEqual([]);
    }
  });

  it("treats a question's id and leaning as free text, quotes and dashes included", async () => {
    expect(
      await check(
        [
          "1. **OQ-B1: whether to re-run it**",
          "",
          '   <!-- vantage: question id=OQ-B1 leaning="Back of the queue — the fix might interact." -->',
          "",
          "   _Leaning:_ later.",
          "",
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  it("accepts a directive that wraps onto a second line", async () => {
    const markdown = [
      "<!-- vantage: section",
      "     tone=warning -->",
      "",
      "## Head",
      "",
      "body",
      "",
    ].join("\n");

    expect(await check(markdown)).toEqual([]);
    expect(await render(markdown)).toContain('data-vantage-tone="warning"');
  });

  it("ignores comments that are not ours", async () => {
    for (const comment of [
      "<!-- TODO: rewrite this -->",
      "<!-- v: section tone=warning -->",
      "<!--- vantage: section tone=warning -->",
    ]) {
      expect(await check(`${comment}\n\npara\n`)).toEqual([]);
    }
  });
});

describe("vantage/unterminated", () => {
  it("reports the comment that eats the rest of the file", async () => {
    const markdown = "# Title\n\n<!-- vantage: section tone=warning\n\nprose\n";
    const report = await one(markdown);

    expect(ruleIds(report)).toEqual(["vantage/unterminated"]);
    expect(report.findings[0]?.severity).toBe("error");
    expect(report.findings[0]?.line).toBe(3);
    expect(report.findings[0]?.column).toBe(1);
    expect(report.findings[0]?.message).toContain("disappears from the page");

    // The measured consequence, pinned beside the finding: the prose is gone.
    const html = await render(markdown);
    expect(html).toContain("Title");
    expect(html).not.toContain("prose");
  });

  it("reports `--!>`, which closes the comment but not the HTML block", async () => {
    const markdown = "<!-- vantage: block tone=note --!>\n\n## Head\n\n- a\n";
    const report = await one(markdown);

    expect(ruleIds(report)).toEqual(["vantage/unterminated"]);
    expect(report.findings[0]?.message).toContain("`--!>`");

    // Measured: the heading and the list arrive as literal text.
    const html = await render(markdown);
    expect(html).toContain("## Head");
    expect(html).not.toContain("<h2");
  });

  it("says nothing when a later `-->` in the same node closes the block", async () => {
    // parse5 splits this into two comments and the directive stamps normally,
    // so calling the `--!>` a defect here would be a false finding.
    const markdown = "<!-- vantage: block tone=note --!><!-- x -->\n\npara\n";

    expect(await check(markdown)).toEqual([]);
    expect(await render(markdown)).toContain('data-vantage-tone="note"');
  });

  it("finds a directive after somebody else's `--!>` comment", async () => {
    expect(
      await check("<!-- a --!><!-- vantage: block tone=purple -->\n\np\n"),
    ).toEqual(["vantage/unknown-value"]);
  });

  it("stays quiet about an unterminated comment that is not ours", async () => {
    expect(await check("# T\n\n<!-- just a note\n\nprose\n")).toEqual([]);
  });
});

describe("vantage/malformed", () => {
  const malformed = [
    "<!-- vantage: -->",
    "<!-- vantage: Section -->",
    "<!-- vantage: section tone -->",
    "<!-- vantage: section tone='x' -->",
    "<!-- vantage: section tone=note vantage: block -->",
    "<!-- vantage: section tone=notebadge=x -->",
    "<!-- vantage: section bad(paren)=x -->",
    "<!-- vantage: section tone= -->",
  ];

  it.each(malformed)("reports %s once, with a reason", async (comment) => {
    const report = await one(`${comment}\n\npara\n`);

    expect(ruleIds(report)).toEqual(["vantage/malformed"]);
    expect(report.findings[0]?.severity).toBe("error");
    expect(report.findings[0]?.message.endsWith(".")).toBe(true);
    expect(report.findings[0]?.message.length).toBeGreaterThan(80);
  });

  it("reports a `-->` inside a quoted value, which truncates the comment", async () => {
    // Measured: the comment ends at the first `-->`, so ` b" -->` leaks into
    // the page as literal text and the directive never parses.
    const markdown = '<!-- vantage: question leaning="a --> b" -->\n\npara\n';

    expect(await check(markdown)).toEqual(["vantage/malformed"]);
    expect(await render(markdown)).toContain('b" -->');
  });
});

describe("vantage/unknown-*", () => {
  it("drops the whole directive for an unknown name, and reports once", async () => {
    const report = await one(
      "<!-- vantage: callout tone=warning badge=stale -->\n\n## H\n",
    );

    expect(ruleIds(report)).toEqual(["vantage/unknown-name"]);
    expect(report.findings[0]?.column).toBe(15);
    expect(report.findings[0]?.message).toContain(
      "`section`, `block`, `oq`, `question` or `fallback`",
    );
  });

  it("drops one key and keeps its siblings", async () => {
    const report = await one(
      "<!-- vantage: section tone=warning bogus=zzz badge=stale -->\n\n## H\n",
    );

    expect(ruleIds(report)).toEqual(["vantage/unknown-key"]);
    expect(report.findings[0]?.column).toBe(36);
    expect(report.findings[0]?.message).toContain("`section` accepts");
  });

  it("reports `id` on `section`, which belongs to a question alone", async () => {
    expect(await check("<!-- vantage: section id=OQ-9 -->\n\n## H\n")).toEqual([
      "vantage/unknown-key",
    ]);
  });

  it("reports a value outside the closed set, naming every token", async () => {
    const report = await one("<!-- vantage: section tone=purple -->\n\n## H\n");

    expect(ruleIds(report)).toEqual(["vantage/unknown-value"]);
    expect(report.findings[0]?.column).toBe(28);
    for (const tone of [
      "note",
      "tip",
      "important",
      "warning",
      "caution",
      "muted",
    ]) {
      expect(report.findings[0]?.message).toContain(`\`${tone}\``);
    }
  });

  // checker-version-skew.md §6.2. An unknown name can be a typo or markup from
  // a newer Vantage than this checker, so each message says what a viewer at
  // the checker's own version does with it, and the advice keeps both cases
  // apart. No upgrade command: upgrading silences the finding whether or not
  // the reader's viewer renders the markup.
  it.each([
    ["<!-- vantage: callout -->\n\n## H\n", "vantage/unknown-name", "callout"],
    [
      "<!-- vantage: section bogus=zzz -->\n\n## H\n",
      "vantage/unknown-key",
      "bogus",
    ],
    [
      "<!-- vantage: section tone=purple -->\n\n## H\n",
      "vantage/unknown-value",
      "purple",
    ],
  ])(
    "says what this version's viewer does with %j, and to keep it if it is newer",
    async (markdown, rule, token) => {
      const report = await one(markdown);
      const [finding] = report.findings;

      expect(ruleIds(report)).toEqual([rule]);
      // Running from source is a development build.
      expect(finding?.message).toContain(
        "a viewer from this development build drops",
      );
      expect(finding?.detail).toBe(
        `If \`${token}\` is a typo, fix it. If it comes from a newer Vantage, don't remove it: this repository's readers need that version, and a newer vantage-check checks it.`,
      );
      expect(`${finding?.message} ${finding?.detail}`).not.toMatch(
        /uvx|@latest|upgrade|install/i,
      );
    },
  );

  it("names the release whose viewer it describes", () => {
    expect(unknownNameMessage("callout", "0.8.0")).toBe(
      "`callout` is not a directive name, so a Vantage 0.8.0 viewer drops the whole directive and nothing is styled. It knows `section`, `block`, `oq`, `question` or `fallback`.",
    );
    expect(unknownKeyMessage("section", "bogus", ["tone"], "0.8.0")).toBe(
      "`bogus` is not a key `section` accepts, so a Vantage 0.8.0 viewer drops that pair while the directive's other keys still apply. `section` accepts `tone`.",
    );
    expect(unknownValueMessage("tone", "purple", ["note"], "0.8.0")).toMatch(
      /^`purple` is not a value `tone` accepts, so a Vantage 0\.8\.0 viewer drops that pair and nothing is styled\. `tone` accepts `note`\./,
    );
  });

  it("reports the P2 attack shape as one unknown value, never a crash", async () => {
    const markdown =
      '<!-- vantage: section tone="url(https://evil/x)" -->\n\n## H\n';

    expect(await check(markdown)).toEqual(["vantage/unknown-value"]);
    expect(await render(markdown)).not.toContain("evil");
  });

  it("reports both comments in one html node, at their own columns", async () => {
    const report = await one(
      "<!-- vantage: section tone=purple --> <!-- vantage: block badge=zzz -->\n\n# h\n",
    );

    expect(ruleIds(report)).toEqual([
      "vantage/unknown-value",
      "vantage/unknown-value",
    ]);
    expect(report.findings.map((finding) => finding.column)).toEqual([28, 65]);
  });

  it("numbers findings by their line in the file, frontmatter included", async () => {
    const report = await one(
      [
        "---",
        'title: "Doc"',
        "---",
        "",
        "<!-- vantage: section tone=purple -->",
        "",
        "## H",
        "",
      ].join("\n"),
    );

    expect(report.findings[0]?.line).toBe(5);
  });
});

describe("vantage/duplicate-key", () => {
  it("warns on the second one, which is the one that wins", async () => {
    const report = await one(
      "<!-- vantage: section tone=note tone=warning -->\n\n## H\n",
    );

    expect(ruleIds(report)).toEqual(["vantage/duplicate-key"]);
    expect(report.findings[0]?.severity).toBe("warning");
    expect(report.findings[0]?.column).toBe(33);
    expect(report.findings[0]?.message).toContain("in this directive");
  });

  /**
   * The scope is the *run*, because that is what merges. `stampRun` folds every
   * directive up to the target into one key map with last-key-wins, whether the
   * two keys were written in one comment or in two — so the byte-identical
   * intent has to get the byte-identical finding. This is the case an author is
   * most likely to write by accident and least likely to spot: the value that
   * loses is in a different comment from the value that wins.
   */
  it("warns across a run, where the merge is the same last-key-wins", async () => {
    for (const [markdown, line] of [
      // Two nodes on consecutive lines.
      [
        "<!-- vantage: section tone=note -->\n<!-- vantage: section tone=warning -->\n\n## H\n\nbody\n",
        2,
      ],
      // A blank line between them, which the merge does not care about.
      [
        "<!-- vantage: section tone=note -->\n\n<!-- vantage: section tone=warning -->\n\n## H\n\nbody\n",
        3,
      ],
      // `section` then `block`: both feed the one style map, so `tone` collides.
      [
        "<!-- vantage: section tone=note -->\n<!-- vantage: block tone=warning -->\n\n## H\n\nbody\n",
        2,
      ],
    ] as const) {
      const report = await one(markdown);

      expect(ruleIds(report)).toEqual(["vantage/duplicate-key"]);
      expect(report.findings[0]?.severity).toBe("warning");
      expect(report.findings[0]?.line).toBe(line);
      // The later key: the one that wins, and the one the author has to move.
      const source = markdown.split("\n")[line - 1] as string;
      expect(report.findings[0]?.column).toBe(source.indexOf("tone=") + 1);
      expect(report.findings[0]?.message).toContain(
        "in this run of directives",
      );
    }

    // And the value that wins is the later one, exactly as the finding says.
    const html = await render(
      "<!-- vantage: section tone=note -->\n<!-- vantage: section tone=warning -->\n\n## H\n\nbody\n",
    );
    expect(html).toContain('data-vantage-tone="warning"');
    expect(html).not.toContain('data-vantage-tone="note"');
  });

  it("warns on two directives inside one comment node", async () => {
    // One line, so hast sees one html node and the rule already has both
    // segments in hand: nothing about two positions to work around here.
    const markdown =
      "<!-- vantage: section tone=note --><!-- vantage: section tone=warning -->\n\n## H\n\nbody\n";
    const report = await one(markdown);

    expect(ruleIds(report)).toEqual(["vantage/duplicate-key"]);
    expect(report.findings[0]?.line).toBe(1);
    expect(report.findings[0]?.column).toBe(
      markdown.indexOf("tone=warning") + 1,
    );
  });

  it("warns on a question key a later question directive in the run overrides", async () => {
    const report = await one(
      [
        "1. **OQ-1: x**",
        "",
        '   <!-- vantage: question id=OQ-1 leaning="first" -->',
        '   <!-- vantage: question leaning="second" -->',
        "",
        "   _Leaning:_ y",
        "",
      ].join("\n"),
    );

    expect(ruleIds(report)).toEqual(["vantage/duplicate-key"]);
    expect(report.findings[0]?.line).toBe(4);
  });

  it("keeps the two merge families apart", async () => {
    // A question has its own map in `stampRun`, so a question key never
    // collides with a `section` key — and `leaning` is not a key `section` has
    // at all.
    expect(
      await check(
        [
          "1. **OQ-1: x**",
          "",
          "   <!-- vantage: section tone=note -->",
          '   <!-- vantage: question id=OQ-1 leaning="x" -->',
          "",
          "   _Leaning:_ y",
          "",
        ].join("\n"),
      ),
    ).toEqual([]);
  });
});

describe("vantage/orphan", () => {
  it("warns when nothing follows the directive", async () => {
    const report = await one(
      "# T\n\npara\n\n<!-- vantage: block tone=note -->\n",
    );

    expect(ruleIds(report)).toEqual(["vantage/orphan"]);
    expect(report.findings[0]?.severity).toBe("warning");
    expect(report.findings[0]?.message).toContain("Nothing follows");
  });

  it("says nothing when the target is only separated by things that vanish", async () => {
    // A definition produces no HTML, a footnote definition is hoisted to the end
    // of the document, and a plain comment stays a comment: in all three the
    // paragraph really is the directive's target. Measured.
    for (const between of [
      "[ref]: ./x.md",
      "[^a]: note text",
      "<!-- TODO -->",
    ]) {
      const root = makeTree({
        "index.md": `<!-- vantage: block tone=note -->\n\n${between}\n\npara\n`,
        "x.md": "# X\n",
      });

      expect(ruleIds(await checkTree(root))).toEqual([]);
    }
  });

  it("says nothing about two directives that merge onto one heading", async () => {
    const markdown = [
      "<!-- vantage: section tone=note -->",
      "<!-- vantage: section badge=wip -->",
      "",
      "## H",
      "",
      "body",
      "",
    ].join("\n");

    expect(await check(markdown)).toEqual([]);
    const html = await render(markdown);
    expect(html).toContain('data-vantage-tone="note"');
    expect(html).toContain('data-vantage-badge="wip"');
  });

  it("warns once when a run of directives reaches the end of the file", async () => {
    expect(
      await check(
        "para\n\n<!-- vantage: section tone=note --><!-- vantage: block badge=wip -->\n",
      ),
    ).toEqual(["vantage/orphan"]);
  });

  it("warns about an inline directive, naming what it is inside", async () => {
    const report = await one(
      "Text with <!-- vantage: block tone=tip --> *emph* mid.\n",
    );

    expect(ruleIds(report)).toEqual(["vantage/orphan"]);
    expect(report.findings[0]?.message).toContain("inline, inside a paragraph");
    expect(report.findings[0]?.column).toBe(11);
  });

  it("warns about a directive in a table cell", async () => {
    expect(
      await check(
        "| a | b |\n| - | - |\n| <!-- vantage: block tone=note --> x | y |\n",
      ),
    ).toEqual(["vantage/orphan"]);
  });

  it("warns when text follows the directive inside the same HTML block", async () => {
    const markdown = "<!-- vantage: block tone=note --> trailing\n\npara\n";
    const report = await one(markdown);

    expect(ruleIds(report)).toEqual(["vantage/orphan"]);
    expect(report.findings[0]?.message).toContain("same HTML block");
    // Measured: the trailing text blocks the run, so the paragraph is untouched.
    expect(await render(markdown)).not.toContain("data-vantage");
  });

  it("says nothing about a directive inside a block of raw HTML", async () => {
    // mdast sees one opaque `html` node; hast sees the comment with a real `<p>`
    // sibling and stamps it. Guessing from mdast would invent a finding.
    const markdown =
      "<div>\n<!-- vantage: block tone=note -->\n<p>x</p>\n</div>\n";

    expect(await check(markdown)).toEqual([]);
    expect(await render(markdown)).toContain('data-vantage-tone="note"');
  });

  it("says nothing about a directive inside a block quote", async () => {
    // The plugin walks the whole tree, resolving inside each parent, so this
    // stamps the quoted paragraph. A root-only checker would call it an orphan.
    const markdown = "> <!-- vantage: block tone=note -->\n>\n> quoted para\n";

    expect(await check(markdown)).toEqual([]);
    expect(await render(markdown)).toContain('data-vantage-tone="note"');
  });

  it("warns about a question directive above a list, where no button can be rendered", async () => {
    const markdown =
      "<!-- vantage: question id=OQ-1 -->\n\n- item one\n- item two\n";
    const report = await one(markdown);

    expect(ruleIds(report)).toEqual(["vantage/orphan"]);
    expect(report.findings[0]?.message).toContain("bulleted list");
    expect(report.findings[0]?.message).toContain(
      "Indent it inside the list item",
    );
    // Measured: `ul` is not a tag the review system can anchor on, so the
    // plugin stamps nothing at all.
    expect(await render(markdown)).not.toContain("data-vantage-question");
  });

  it("warns about a question directive above a horizontal rule", async () => {
    expect(await check("<!-- vantage: question -->\n\n---\n\npara\n")).toEqual([
      "vantage/orphan",
    ]);
  });

  it("says nothing about a question directive above a quote or a heading", async () => {
    for (const target of ["> quoted", "## H"]) {
      const markdown = `<!-- vantage: question -->\n\n${target}\n`;
      expect(await check(markdown)).toEqual([]);
      expect(await render(markdown)).toContain('data-vantage-question="true"');
    }
  });

  // D5: the checker's answer has to be the app's answer. `pre` and `table` are
  // anchor-capable — a comment can be anchored on either — but neither can host
  // the button (`OQ_HOST_TAGS` in `useOpenQuestionButtons`), so the directive
  // stamps and no affordance ever appears. That is exactly the silence this
  // family exists to break.
  it("warns about a question directive above a code block, which cannot host a button", async () => {
    const markdown = "<!-- vantage: question -->\n\n```ts\nconst x = 1;\n```\n";
    const report = await one(markdown);

    expect(ruleIds(report)).toEqual(["vantage/orphan"]);
    expect(report.findings[0]?.message).toContain("code block");
    expect(report.findings[0]?.message).toContain(
      "put the directive above the paragraph",
    );
    // Measured: the stamp lands, which is why nothing else says a word.
    expect(await render(markdown)).toContain('data-vantage-question="true"');
  });

  it("warns about a question directive above a table, which cannot host a button", async () => {
    const markdown =
      "<!-- vantage: question -->\n\n| a | b |\n| - | - |\n| 1 | 2 |\n";
    const report = await one(markdown);

    expect(ruleIds(report)).toEqual(["vantage/orphan"]);
    expect(report.findings[0]?.message).toContain("table");
    expect(await render(markdown)).toContain('data-vantage-question="true"');
  });

  it("does not offer `code block` or `table` as legal question hosts", async () => {
    // The message enumerated both while the button refused both, so a reader of
    // the finding was told the shape that does not work is the fix.
    const report = await one("<!-- vantage: question -->\n\n- item\n");

    expect(report.findings[0]?.message).not.toContain("code block");
    expect(report.findings[0]?.message).not.toContain("table");
  });

  it("says nothing about a style directive above a `$$` math block", async () => {
    // This used to be a finding, and the finding used to be right: a display
    // formula is a `<pre>` when the plugin runs, gets stamped, and was then
    // *replaced* by `rehype-katex` with a `<span class="katex-display">` that
    // carried nothing. `rehypeVantageMathStamps` copies the stamp across the
    // replacement now, so the directive styles what it says it styles — and the
    // render assertion is what ties this rule to that fact rather than to a
    // belief about it.
    const markdown = "<!-- vantage: block tone=note -->\n\n$$\nE = mc^2\n$$\n";

    expect(await check(markdown)).toEqual([]);
    expect(await render(markdown)).toContain('data-vantage-tone="note"');
  });

  it("still warns about a question directive above a `$$` math block, which hosts no button", async () => {
    // The formula is stamped; what it cannot do is hold the button. The two
    // target lists differ for exactly this kind of case.
    const report = await one(
      "<!-- vantage: question -->\n\n$$\nE = mc^2\n$$\n",
    );

    expect(ruleIds(report)).toEqual(["vantage/orphan"]);
    expect(report.findings[0]?.message).toContain("`$$` math block");
  });

  it("warns about a directive in a tight list item", async () => {
    const markdown = "- one\n  <!-- vantage: block tone=note -->\n  two\n";
    const report = await one(markdown);

    expect(ruleIds(report)).toEqual(["vantage/orphan"]);
    expect(report.findings[0]?.message).toContain("no blank lines");
    // Measured: a tight item's paragraphs lose their `<p>`, so there is nothing
    // to stamp — the whole reason A6's authoring form has the blank lines.
    expect(await render(markdown)).not.toContain("data-vantage");
  });

  it("says nothing about the same item once it has blank lines", async () => {
    const markdown = "- one\n\n  <!-- vantage: block tone=note -->\n\n  two\n";

    expect(await check(markdown)).toEqual([]);
    expect(await render(markdown)).toContain('data-vantage-tone="note"');
  });

  it("says nothing about a heading target inside a tight list item", async () => {
    // Only paragraphs lose their wrapper, so this one really does stamp.
    const markdown = "- x\n  <!-- vantage: block tone=note -->\n  # h\n";

    expect(await check(markdown)).toEqual([]);
    expect(await render(markdown)).toContain('data-vantage-tone="note"');
  });
});

describe("the `fallback` directive", () => {
  const DRAWING = [
    "# Drawing",
    "",
    "<div>",
    '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" role="img" aria-label="A dot">',
    '  <circle cx="10" cy="10" r="5" fill="currentColor"/>',
    "</svg>",
    "</div>",
    "",
    "<!-- vantage: fallback -->",
    "",
    "This drawing needs Vantage 0.8 or later.",
    "",
  ].join("\n");

  it("says nothing about a fallback beside a drawing, which Vantage withholds", async () => {
    expect(await check(DRAWING)).toEqual([]);
    expect(await render(DRAWING)).not.toContain("needs Vantage");
  });

  it("says nothing about a fallback above any block it withholds", async () => {
    for (const block of [
      "- a list",
      "> a quote",
      "```text\n+---+\n```",
      "| a |\n| - |\n| 1 |",
      "$$\nx^2\n$$",
      "---",
    ]) {
      const markdown = `Kept.\n\n<!-- vantage: fallback -->\n\n${block}\n`;
      expect(await check(markdown), block).toEqual([]);
      expect(await render(markdown), block).toBe(
        (await render("Kept.\n")).trimEnd() + "\n",
      );
    }
  });

  it("warns about a fallback above a heading, which Vantage shows", async () => {
    const markdown = "<!-- vantage: fallback -->\n\n## Kept\n\nBody.\n";
    const report = await one(markdown);

    expect(ruleIds(report)).toEqual(["vantage/orphan"]);
    expect(report.findings[0]?.message).toContain(
      "A fallback block is never a heading",
    );
    expect(await render(markdown)).toContain("Kept</h2>");
  });

  it("warns about a directive merged onto a fallback block, which goes with it", async () => {
    const markdown = [
      "<!-- vantage: block tone=note -->",
      '<!-- vantage: question id=OQ-1 leaning="Yes." -->',
      "<!-- vantage: fallback -->",
      "",
      "Withheld.",
      "",
      "Next.",
      "",
    ].join("\n");
    const report = await one(markdown);

    expect(ruleIds(report)).toEqual(["vantage/orphan"]);
    expect(report.findings[0]?.message).toContain("`block` or `question`");
    expect(report.findings[0]?.line).toBe(1);
    expect(await render(markdown)).not.toContain("data-vantage-");
  });

  it("reports a key, since `fallback` takes none, and still withholds", async () => {
    const markdown = "<!-- vantage: fallback for=svg -->\n\nWithheld.\n";
    const report = await one(markdown);

    expect(ruleIds(report)).toEqual(["vantage/unknown-key"]);
    expect(report.findings[0]?.message).toContain("`fallback` takes no keys.");
    expect(await render(markdown)).not.toContain("Withheld");
  });

  it("still checks the links in a fallback block, which GitHub shows", async () => {
    expect(
      await check("<!-- vantage: fallback -->\n\n[The drawing](chart.svg)\n"),
    ).toEqual(["link/missing-target"]);
  });

  // Raw HTML is read by the element it opens with. The list of what a
  // fallback withholds is notation, frozen once released, so a raw block off
  // it is a warning to rewrite, never a case for widening the list later.
  it.each([
    ["an <img>", '<img src="chart.png" alt="The chart" width="300">', "img"],
    [
      "a <figure>",
      '<figure><img src="chart.png" alt="The chart"><figcaption>Needs 0.8</figcaption></figure>',
      "figure",
    ],
    [
      "a <details>",
      "<details><summary>The chart</summary>Needs 0.8.</details>",
      "details",
    ],
  ])(
    "warns about a fallback above %s, which Vantage shows",
    async (_name, block, tag) => {
      const markdown = `Kept.\n\n<!-- vantage: fallback -->\n\n${block}\n\nAfter.\n`;
      const report = await one(markdown);
      expect(ruleIds(report)).toEqual(["vantage/orphan"]);
      const message = report.findings[0]?.message ?? "";
      expect(message).toContain(`a raw \`<${tag}>\``);
      expect(message).toContain(
        "Vantage shows it beside what it stands in for",
      );
      expect(message).toContain("Wrap it in a `<div>`");
      expect(await render(markdown)).toContain(`<${tag}`);
    },
  );

  it("warns about one on the same line as the raw block, too", async () => {
    const report = await one(
      'Kept.\n\n<!-- vantage: fallback --><img src="chart.png" alt="x">\n',
    );
    expect(ruleIds(report)).toEqual(["vantage/orphan"]);
    expect(report.findings[0]?.message).toContain("a raw `<img>`");
  });

  it("says nothing about a fallback above a raw block it withholds, blank lines inside or not", async () => {
    for (const block of [
      '<div>\n<img src="chart.png" alt="The chart">\n</div>',
      "<div>\n\n[The drawing](https://example.com/chart.svg)\n\n</div>",
      "<p>A paragraph in HTML.</p>",
      "<table><tr><td>1</td></tr></table>",
    ]) {
      const markdown = `Kept.\n\n<!-- vantage: fallback -->\n\n${block}\n`;
      expect(await check(markdown), block).toEqual([]);
      expect(await render(markdown), block).toBe(
        (await render("Kept.\n")).trimEnd() + "\n",
      );
    }
  });

  it("warns about a fallback above a raw heading, as above a Markdown one", async () => {
    const report = await one("<!-- vantage: fallback -->\n\n<h2>Kept</h2>\n");
    expect(ruleIds(report)).toEqual(["vantage/orphan"]);
    expect(report.findings[0]?.message).toContain(
      "A fallback block is never a heading",
    );
  });

  it("says what a misplaced fallback leaves on the page, not that nothing is styled", async () => {
    for (const markdown of [
      "Inline <!-- vantage: fallback --> here.\n",
      "Kept.\n\n<!-- vantage: fallback -->\n",
      "- one\n  <!-- vantage: fallback -->\n  two\n- three\n",
    ]) {
      const report = await one(markdown);
      expect(ruleIds(report), markdown).toEqual(["vantage/orphan"]);
      const message = report.findings[0]?.message ?? "";
      expect(message, markdown).toContain(
        "the fallback withholds nothing, so Vantage shows the block it was meant to withhold",
      );
      expect(message, markdown).not.toContain("styl");
    }
  });
});

describe("vantage/list-split", () => {
  it("reports a directive between two numbered items", async () => {
    const markdown =
      "9. Question nine\n\n<!-- vantage: question -->\n\n10. Question ten\n";
    const report = await one(markdown);

    expect(ruleIds(report)).toEqual(["vantage/list-split"]);
    expect(report.findings[0]?.severity).toBe("error");
    expect(report.findings[0]?.line).toBe(3);
    expect(report.findings[0]?.message).toContain("numbered list");

    // Measured: two `<ol>`s where deleting the comment gives one.
    const html = await render(markdown);
    expect(html).toContain('<ol start="9"');
    expect(html).toContain('<ol start="10"');
    expect(
      await render(markdown.replace("<!-- vantage: question -->\n\n", "")),
    ).not.toContain('start="10"');
  });

  it("reports a directive between two bulleted items", async () => {
    const report = await one(
      "- one\n\n<!-- vantage: block tone=note -->\n\n- two\n",
    );

    expect(ruleIds(report)).toEqual(["vantage/list-split"]);
    expect(report.findings[0]?.message).toContain("bulleted list");
  });

  it("says nothing when the two lists would have been separate anyway", async () => {
    // Different markers are two lists in CommonMark whatever sits between them,
    // so the comment changes nothing and a finding would be a false one.
    expect(
      await check("- one\n\n<!-- vantage: block tone=note -->\n\n* two\n"),
    ).toEqual([]);
    expect(
      await check("1. one\n\n<!-- vantage: block tone=note -->\n\n1) two\n"),
    ).toEqual([]);
  });

  it("says nothing about a directive after a list", async () => {
    expect(
      await check(
        "- one\n- two\n\n<!-- vantage: block tone=note -->\n\npara\n",
      ),
    ).toEqual([]);
  });

  it("prefers the placement finding over the orphan it also causes", async () => {
    // A question between numbered items attaches to the second `<ol>`, which is not
    // anchor-capable, so both rules have something to say. One mistake, one fix,
    // one finding.
    expect(
      await check("1. one\n\n<!-- vantage: question -->\n\n2. two\n"),
    ).toEqual(["vantage/list-split"]);
  });
});

/**
 * The general form of the same defect: D1 says the document renders as if the
 * markup were not there, and the way to check that is to *take it away*. Each
 * case below asserts the finding and the measured HTML difference together, so
 * the rule cannot drift from the thing it claims about the page.
 */
describe("vantage/block-split", () => {
  /** The rendered HTML with the directive line, and with it deleted. */
  const bothWays = async (markdown: string, directive: string) => [
    await render(markdown),
    await render(markdown.replace(`${directive}\n`, "")),
  ];

  it("reports a directive between two rows of a table", async () => {
    const directive = "<!-- vantage: block tone=note -->";
    const markdown = `| a | b |\n| - | - |\n| 1 | 2 |\n${directive}\n| 3 | 4 |\n`;
    const report = await one(markdown);

    expect(ruleIds(report)).toEqual(["vantage/block-split"]);
    expect(report.findings[0]?.severity).toBe("error");
    expect(report.findings[0]?.line).toBe(4);
    expect(report.findings[0]?.message).toContain("table");
    expect(report.findings[0]?.message).toContain("put the directive above");

    // Measured: the table ends after row 1 and the rest is literal prose — text
    // the plain document does not contain anywhere (D8).
    const [withIt, withoutIt] = await bothWays(markdown, directive);
    expect(withIt).toContain("| 3 | 4 |");
    expect(withoutIt).not.toContain("| 3 | 4 |");
    // Matched without the opening tag's attributes: cells carry a
    // `data-source-line` of their own now, so review comments can anchor to one.
    expect(withoutIt).toMatch(/<td[^>]*>3<\/td>/);
  });

  it("reports a directive that cuts one paragraph in two", async () => {
    const directive = "<!-- vantage: block tone=note -->";
    const markdown = `some prose\n${directive}\nmore prose\n`;
    const report = await one(markdown);

    expect(ruleIds(report)).toEqual(["vantage/block-split"]);
    expect(report.findings[0]?.message).toContain("paragraph");

    const [withIt, withoutIt] = await bothWays(markdown, directive);
    expect(withIt.match(/<p\b/g)).toHaveLength(2);
    expect(withoutIt.match(/<p\b/g)).toHaveLength(1);
  });

  it("reports a directive that cuts one block quote in two", async () => {
    const directive = "<!-- vantage: block tone=note -->";
    const markdown = `> quoted one\n${directive}\n> quoted two\n`;
    const report = await one(markdown);

    expect(ruleIds(report)).toEqual(["vantage/block-split"]);
    expect(report.findings[0]?.message).toContain("block quote");

    const [withIt, withoutIt] = await bothWays(markdown, directive);
    expect(withIt.match(/<blockquote\b/g)).toHaveLength(2);
    expect(withoutIt.match(/<blockquote\b/g)).toHaveLength(1);
  });

  it("reports a directive that stops a setext heading being a heading", async () => {
    const directive = "<!-- vantage: section tone=note -->";
    const markdown = `Title\n${directive}\n=====\n`;
    const report = await one(markdown);

    expect(ruleIds(report)).toEqual(["vantage/block-split"]);
    expect(report.findings[0]?.message).toContain("underline");

    // Measured: the `=====` lands on the page as text, and the heading is gone.
    const [withIt, withoutIt] = await bothWays(markdown, directive);
    expect(withIt).toContain("=====");
    expect(withIt).not.toContain("<h1");
    expect(withoutIt).toContain("<h1");
    expect(withoutIt).not.toContain("=====");
  });

  it("reports a directive that cuts one indented code block in two", async () => {
    // Blank lines on both sides and *still* a split, because a blank line inside
    // an indented code block belongs to the block. This is why the rule deletes
    // the directive and re-parses rather than looking at the neighboring lines.
    const directive = "<!-- vantage: block tone=note -->";
    const markdown = `    code a\n\n${directive}\n\n    code b\n`;
    const report = await one(markdown);

    expect(ruleIds(report)).toEqual(["vantage/block-split"]);
    expect(report.findings[0]?.message).toContain("an indented code block");

    const [withIt, withoutIt] = await bothWays(markdown, directive);
    expect(withIt.match(/<pre\b/g)).toHaveLength(2);
    expect(withoutIt.match(/<pre\b/g)).toHaveLength(1);
  });

  it("leaves the list shape to `vantage/list-split`, which says more", async () => {
    // The general rule sees the list split too. The specific one names the fix
    // ("indent it inside the item") and the measured cost (item spacing, `start`),
    // so it reports and the general one stands down. One mistake, one finding.
    expect(
      await check("- one\n\n<!-- vantage: block tone=note -->\n\n- two\n"),
    ).toEqual(["vantage/list-split"]);
  });

  it("prefers the orphan finding when the directive also attaches to nothing", async () => {
    // A tight list item: `- one` / directive / `two` restructures the item *and*
    // leaves nothing stampable. `vantage/orphan` explains both, so it wins.
    expect(
      await check("- one\n  <!-- vantage: block tone=note -->\n  two\n"),
    ).toEqual(["vantage/orphan"]);
  });

  it("says nothing about the placements that change nothing", async () => {
    // The delete-and-compare test in the negative, over every legal shape this
    // suite and the style guide use. A rule that fired on any of these would be
    // worse than the silence it replaces.
    for (const markdown of [
      // Between a paragraph and the heading its section starts.
      "intro para\n\n<!-- vantage: section tone=note -->\n\n## Head\n\nbody\n",
      // Between two paragraphs, which stay two paragraphs.
      "one\n\n<!-- vantage: block tone=note -->\n\ntwo\n",
      // A6's authoring form: indented inside a loose list item.
      "1. **OQ-B1: x**\n\n   <!-- vantage: question id=OQ-B1 -->\n\n   _Leaning:_ y\n",
      "- one\n\n  <!-- vantage: block tone=note -->\n\n  two\n",
      // Inside a block quote, above its own paragraph.
      "> <!-- vantage: block tone=note -->\n>\n> quoted para\n",
      // After a whole list, and above a fenced block.
      "- one\n- two\n\n<!-- vantage: block tone=note -->\n\npara\n",
      "para\n\n<!-- vantage: block tone=note -->\n\n```ts\nconst x = 1;\n```\n",
      // Two lists CommonMark would have separated anyway.
      "- one\n\n<!-- vantage: block tone=note -->\n\n* two\n",
      // A directive above a table, which is where the table case's fix puts it.
      "para\n\n<!-- vantage: block tone=note -->\n\n| a | b |\n| - | - |\n| 1 | 2 |\n",
    ]) {
      expect(await check(markdown)).toEqual([]);
    }
  });

  /**
   * The question the rule has to answer is "does deleting *this directive*
   * change the document?", not "does deleting every comment here change it?".
   * `<!-- -->` is CommonMark's own documented separator between two lists and
   * between two indented code blocks, so it is exactly the comment most likely
   * to sit beside a directive — and when it is the thing doing the splitting,
   * the directive must not be blamed for it. Each case asserts the finding and
   * the measured HTML together: deleting the directive line changes nothing.
   */
  it("does not blame the directive for a separator comment's split", async () => {
    const directive = "<!-- vantage: block tone=note -->";
    for (const markdown of [
      // The separator before the directive, and after it.
      `    code a\n\n<!-- -->\n\n${directive}\n\n    code b\n`,
      `    code a\n\n${directive}\n\n<!-- -->\n\n    code b\n`,
      // The list form, which `vantage/list-split` also has to get right.
      `- one\n\n<!-- -->\n\n${directive}\n\n- two\n`,
      // A foreign comment on the line above, which ends the paragraph itself.
      `para one\n<!-- prettier-ignore -->\n${directive}\npara two\n`,
    ]) {
      expect(await check(markdown)).toEqual([]);

      const [withIt, withoutIt] = await bothWays(markdown, directive);
      const blocks = (html: string) =>
        (html.match(/<(?:pre|ul|p)\b/g) ?? []).join(" ");
      expect(blocks(withIt)).toBe(blocks(withoutIt));
    }
  });

  /**
   * The one rule with a cost worth escaping.
   *
   * A directive at the top level re-parses its two neighboring blocks, which is
   * free. A directive *nested* inside a list item re-parses the whole enclosing
   * top-level block — and A6 makes that nesting the only legal question placement,
   * so an Open Questions document pays the enclosing list twice per question.
   * Before the gate, `off` paid every parse and there was no way out.
   *
   * Compared as a ratio, not against a wall-clock budget: a budget in
   * milliseconds encodes how fast the machine is, and this one stopped holding
   * on CI while passing locally. The ratio cancels that out — whatever the
   * machine costs, it costs both runs.
   *
   * The numbers, remeasured 2026-09-01 over five warm rounds, because the
   * figures this comment used to quote (328 ms on, 0.3 ms off) were wrong by
   * more than two orders of magnitude on the `off` side and made every
   * threshold derived from them look safe:
   *
   *     off  33-54 ms      on  409-520 ms      ratio  1/8 to 1/13
   *
   * `off` is not free. It still discovers the tree, loads the document and runs
   * every other rule; what the gate buys back is the 40 re-parses on top. So
   * the honest headroom is one order of magnitude, not three, and the threshold
   * has to sit clear of both ends: ungated, `off` rises to ~612 ms against a
   * ~545 ms `on` — a ratio of about 1/1, since both then do the same work.
   */
  it("runs no experiment when the rule is switched off", async () => {
    const questions = 40;
    const lines = ["# Open Questions", "", "Intro prose.", ""];
    for (let i = 1; i <= questions; i++) {
      const pad = " ".repeat(`${i}. `.length);
      lines.push(
        `${i}. **OQ-${i}: Question ${i}.**`,
        "",
        `${pad}<!-- vantage: question id=OQ-${i} leaning="Probably yes." -->`,
        "",
        `${pad}_Leaning:_ the leaning for question ${i}, at some length.`,
        "",
      );
    }
    const root = makeTree({ "oq.md": lines.join("\n") });
    const setting = (level: string) =>
      parseConfig(`[check.rules]\n"vantage/block-split" = "${level}"\n`)
        .settings;

    const timed = async (settings: Settings) => {
      const started = performance.now();
      const report = await checkTree(root, ["."], settings);
      return { elapsed: performance.now() - started, report };
    };

    // The first check in a process pays to load the parser and warm the JIT —
    // 192 ms against a 35 ms steady state, all of it landing on whichever
    // configuration goes first. Run `off` three times and keep the fastest:
    // scheduler noise can only ever inflate a sample, so the minimum is the
    // closest thing to the real cost, and the warm-up falls out for free.
    // `on` is ~450 ms and varies by ~12%, so one sample is enough there and a
    // second would cost more than it settles.
    let off = await timed(setting("off"));
    for (let i = 0; i < 2; i++) {
      const again = await timed(setting("off"));
      if (again.elapsed < off.elapsed) off = again;
    }
    const on = await timed(setting("error"));

    // The legal placement, so nothing to report either way. Without this the
    // ratio would also be satisfied by two runs that did no work at all.
    expect(ruleIds(off.report)).toEqual([]);
    expect(ruleIds(on.report)).toEqual([]);

    // A quarter, which is the widest band that both ends stay clear of: gated,
    // the worst warm sample seen was 1/7.6; ungated, the two configurations do
    // the same work and land at about 1/1. Tightening this to 1/10 to match the
    // typical 1/12 put the threshold inside the noise and failed three PRs.
    expect(off.elapsed).toBeLessThan(on.elapsed / 4);
  });
});

describe("vantage/* settings", () => {
  const settingsFor = (toml: string) => parseConfig(toml).settings;
  const bad = [
    "<!-- vantage: section tone=purple bogus=x -->",
    "",
    "## H",
    "",
  ].join("\n");

  it("silences the whole family through the family switch", async () => {
    const root = makeTree({ "index.md": bad });
    const off = settingsFor('[check.rules]\n"vantage/*" = "off"\n');

    expect(ruleIds(await checkTree(root, ["."], off))).toEqual([]);
  });

  it("downgrades one rule without touching its siblings", async () => {
    const root = makeTree({ "index.md": bad });
    const tuned = settingsFor(
      '[check.rules]\n"vantage/unknown-value" = "warning"\n',
    );

    const report = await checkTree(root, ["."], tuned);
    const severities = new Map(
      report.findings.map((finding) => [finding.rule, finding.severity]),
    );

    expect(severities.get("vantage/unknown-value")).toBe("warning");
    expect(severities.get("vantage/unknown-key")).toBe("error");
  });

  // A family being ours does not make every id in it a typo: a later release
  // can add a rule to it. So it is ignored with a warning, as any unknown id.
  it("warns about a misspelled rule id, and leaves the rule as it was", async () => {
    const { settings, warnings } = parseConfig(
      '[check.rules]\n"vantage/unkown-name" = "off"\n',
    );

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('unknown rule "vantage/unkown-name"');
    expect(settings.setting("vantage/unknown-name")).toBe("error");
  });
});

describe("a run of directives across two comments", () => {
  it("reports the placement once, from the first of the run", async () => {
    // Two nodes, one run, one target that is not there — and one finding.
    const report = await one(
      [
        "para",
        "",
        "<!-- vantage: section tone=note -->",
        "<!-- vantage: block badge=wip -->",
        "",
      ].join("\n"),
    );

    expect(ruleIds(report)).toEqual(["vantage/orphan"]);
    expect(report.findings[0]?.line).toBe(3);
  });

  it("keeps the whole run's names, so a later question directive is still checked", async () => {
    // The run merges onto the `<ul>`: legal for `section`, no anchor for a
    // question.
    // Reporting from the first node has to carry the second node's name.
    const report = await one(
      [
        "<!-- vantage: section tone=note -->",
        "<!-- vantage: question id=OQ-1 -->",
        "",
        "- item one",
        "- item two",
        "",
      ].join("\n"),
    );

    expect(ruleIds(report)).toEqual(["vantage/orphan"]);
    expect(report.findings[0]?.message).toContain(
      "A question can only be declared on",
    );
  });
});

/**
 * `vantage/oq-missing` — the convention written without the markup.
 *
 * The report this rule exists for: a design doc with two fully-formed Open
 * Questions, review mode on, and no button on either, because the directives
 * had never been written. The agent that produced it followed the convention in
 * `styleGuide.ts` and stopped there. Every failure in this family is silent by
 * design, so the author's only clue was the absence of something they had never
 * seen present.
 */
describe("vantage/oq-missing", () => {
  /** The convention's shape, with the directive left out. */
  const question = (
    marker: string,
    answer = "_(empty — fill in when decided)_",
  ) =>
    [
      `1. ${marker} **OQ-1: Should the gate run on push?** The tradeoff is`,
      "   latency against a red main.",
      "",
      "   _Leaning:_ on push, because a red main costs more than a slow push.",
      "",
      "   **Answer:**",
      "",
      `   > ${answer}`,
      "",
    ].join("\n");

  /** Findings of this rule alone, so a neighbouring rule's report is not its. */
  const missing = async (markdown: string) =>
    (await check(markdown)).filter((id) => id === "vantage/oq-missing");

  it("reports an open question with a leaning and no directive", async () => {
    expect(await check(question("💬"))).toEqual(["vantage/oq-missing"]);
  });

  it("reports it as an error, not a warning", async () => {
    // With all four convention markers present and no directive, the tree has
    // settled it — the reviewer has a question, a leaning, and no way to file
    // it. A repo that wants it advisory sets it to "warning" (below).
    const report = await one(question("💬"));
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]?.severity).toBe("error");
  });

  it("names the `question` directive to write, and says it stays in every state", async () => {
    // The planning index reads a question from its directive alone
    // (planning-index.md §3.3), so the message must not offer re-marking the
    // question as a way out: a re-marked question keeps its directive, and
    // only its marker changes.
    const message = (await one(question("💬"))).findings[0]?.message ?? "";

    expect(message).toContain(
      '`<!-- vantage: question id=… leaning="…" -->` directly above the `_Leaning:_` paragraph',
    );
    expect(message).toContain("which changes only the marker");
    expect(message).toContain("planning index");
    expect(message).not.toContain("`oq`");
  });

  it("says nothing once either name declares the question", async () => {
    for (const name of ["question", "oq"]) {
      const declared = question("💬").replace(
        "   _Leaning:_",
        `   <!-- vantage: ${name} id=OQ-1 leaning="On push." -->\n\n   _Leaning:_`,
      );
      // An `oq` is the deprecated name, and only that is reported about it.
      expect(await check(declared), name).toEqual(
        name === "oq" ? ["vantage/oq-deprecated"] : [],
      );
    }
  });

  it("says nothing about a question blocked on something upstream", async () => {
    // 🔒 means it cannot be answered yet, so a one-click answer would be a lie.
    // This is the carve-out that matters most now the rule fails a build.
    // (`vantage/question-candidate` does report it; that is its own rule.)
    expect(await missing(question("🔒"))).toEqual([]);
    expect(await missing(question("💬 🔒"))).toEqual([]);
  });

  it("says nothing without the convention's stable ID", async () => {
    // The tightening that makes an error defensible: two prose signals (an
    // emoji and the word "Leaning:") are thin evidence on which to fail a
    // build. A document *about* the convention trips them and should not fail.
    const noId = question("💬").replace("**OQ-1: ", "**");
    expect(await check(noId)).toEqual([]);
  });

  it("says nothing about a question already marked answered", async () => {
    // ✅ beats 💬: a settled question wants no invitation to re-answer it.
    // Measured over this repo's own docs, the version without this carve-out
    // fired on eight settled questions in one design doc.
    expect(await check(question("✅"))).toEqual([]);
    expect(await check(question("💬 ✅"))).toEqual([]);
  });

  it("says nothing about an item carrying no status marker", async () => {
    // The older format, predating the emoji convention, is usually a settled
    // question in an archived doc. Silence there is the point of keying on 💬.
    expect(await check(question(""))).toEqual([]);
  });

  it("says nothing about an open question with no stated leaning", async () => {
    // Nothing for the button to file. `leaning=` is optional on the directive,
    // but a question with no leaning at all is not yet at the point of wanting
    // a one-click answer.
    const noLeaning = [
      "1. 💬 **OQ-2: Still thinking about this one.**",
      "",
      "   **Answer:**",
      "",
      "   > _(empty)_",
      "",
    ].join("\n");
    expect(await missing(noLeaning)).toEqual([]);
  });

  it("reads a leaning with a note before its colon, or a dash in place of it", async () => {
    // One marker for every reader of a leaning (vantage-md's LEANING_MARKER):
    // the card and planning/question-length read these as leanings too.
    for (const marker of [
      "_Leaning (revised 2026-09-04, as filed):_",
      "_Leaning_ —",
    ]) {
      expect(
        await check(question("💬").replace("_Leaning:_", marker)),
        marker,
      ).toEqual(["vantage/oq-missing"]);
    }
  });

  it("does not mistake prose about leanings for a leaning", async () => {
    // Anchored on purpose: a paragraph that mentions the word is commentary.
    const prose = [
      "1. 💬 **OQ-3: A question.**",
      "",
      "   My leaning here would depend on what the benchmark says.",
      "",
    ].join("\n");
    expect(await missing(prose)).toEqual([]);
  });

  it("reports each uncovered question separately", async () => {
    const two = question("💬") + question("💬").replace("OQ-1", "OQ-2");
    expect(await check(two)).toEqual([
      "vantage/oq-missing",
      "vantage/oq-missing",
    ]);
  });

  it("scopes the directive to its own item, not the document", async () => {
    // One directive does not cover a second question. A document-wide search
    // would call a doc with one directive and nine questions fully covered.
    const covered = question("💬").replace(
      "   _Leaning:_",
      '   <!-- vantage: question id=OQ-1 leaning="Yes." -->\n\n   _Leaning:_',
    );
    expect(
      await check(covered + question("💬").replace("OQ-1", "OQ-2")),
    ).toEqual(["vantage/oq-missing"]);
  });

  it("points at the leaning, which is where the directive goes", async () => {
    const report = await one(question("💬"));
    expect(report.findings).toHaveLength(1);
    // The `_Leaning:_` line of the fixture above.
    expect(report.findings[0]?.line).toBe(4);
  });

  it("can be downgraded to a warning by config", async () => {
    const tree = makeTree({ "index.md": question("💬") });
    const loaded = parseConfig(
      '[check.rules]\n"vantage/oq-missing" = "warning"\n',
      "/x/.vantage.toml",
    );
    const report = await checkTree(tree, ["."], loaded.settings);
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]?.severity).toBe("warning");
  });

  it("stays quiet when the rule is switched off", async () => {
    const tree = makeTree({ "index.md": question("💬") });
    const loaded = parseConfig(
      '[check.rules]\n"vantage/oq-missing" = "off"\n',
      "/x/.vantage.toml",
    );
    expect(ruleIds(await checkTree(tree, ["."], loaded.settings))).toEqual([]);
  });
});

/** One question in a loose list item, declared by `directive`. */
const declared = (marker: string, directive: string) =>
  [
    `1. ${marker ? `${marker} ` : ""}**OQ-1: Should the gate run on push?**`,
    "",
    `   <!-- vantage: ${directive} -->`,
    "",
    "   _Leaning:_ on push.",
    "",
  ].join("\n");

/**
 * The `question` directive: one name for a question in every state
 * (`VANTAGE_QUESTION_NAMES`). Its marker says which state, and its name never
 * has to change with it.
 */
describe("the `question` directive", () => {
  const blocked = (directive: string, body = "Waits on the load test.") =>
    `1. 🔒 **OQ-1: The retry budget.**\n\n   <!-- vantage: ${directive} -->\n\n   ${body}\n`;

  it.each([
    ["an open question", "💬", 'question id=OQ-1 leaning="On push."'],
    ["a preference", "💬 🤷", 'question id=OQ-1 leaning="On push."'],
    ["an unmarked question, which counts as open", "", "question id=OQ-1"],
    ["a blocked question", "🔒", "question id=OQ-1"],
    ["an answered question", "✅", "question id=OQ-1"],
    ["a blocked question with a leaning", "🔒", 'question id=OQ-1 leaning="x"'],
    [
      "an answered question with a leaning",
      "✅",
      'question id=OQ-1 leaning="x"',
    ],
  ])("is silent on %s", async (_name, marker, directive) => {
    expect(await check(declared(marker, directive))).toEqual([]);
  });

  it("anchors its question and carries its leaning, with no `oq` stamp", async () => {
    const html = await render(
      declared("💬", 'question id=OQ-1 leaning="On push."'),
    );
    expect(html).toContain('data-vantage-question="true"');
    expect(html).toContain('id="OQ-1"');
    expect(html).toContain('data-vantage-leaning="On push."');
    expect(html).not.toContain("data-vantage-oq");
  });

  it("carries a 🔒 question's leaning too, which nothing offers to take", async () => {
    // A question that changes state changes its marker and nothing else, so
    // the leaning stays where it was; whether it is offered is the viewer's
    // reading of the state (`questionOffersTake`).
    const html = await render(blocked('question id=OQ-1 leaning="Yes."'));
    expect(html).toContain('data-vantage-leaning="Yes."');
  });

  it("is a live target for a link to its id", async () => {
    const markdown = `See [OQ-1](#OQ-1).\n\n${blocked("question id=OQ-1")}`;
    expect(await check(markdown)).toEqual([]);
  });

  it("holds its id to the grammar, in one namespace with `oq`", async () => {
    expect(await check(blocked("question id=OQ-nope"))).toEqual([
      "vantage/oq-id-format",
    ]);
    const twice = `${blocked("question id=OQ-1")}\n2. 💬 **OQ-2: Another.**\n\n   <!-- vantage: question id=OQ-1 -->\n\n   _Leaning:_ yes.\n`;
    expect(await check(twice)).toEqual(["vantage/oq-id-duplicate"]);
  });

  it("takes `oq`'s keys and `blocked-on`, and reports any other as unknown", async () => {
    const report = await one(blocked("question id=OQ-1 state=blocked"));
    expect(ruleIds(report)).toEqual(["vantage/unknown-key"]);
    expect(report.findings[0]?.message).toContain(
      "`question` accepts `id`, `leaning` or `blocked-on`",
    );
  });

  it("is reported where it would declare nothing", async () => {
    const report = await one(
      "<!-- vantage: question id=OQ-1 -->\n\n- item one\n- item two\n",
    );
    expect(ruleIds(report)).toEqual(["vantage/orphan"]);
    expect(report.findings[0]?.message).toContain(
      "A question can only be declared on a paragraph",
    );
  });
});

/**
 * `vantage/question-name` — an `oq` on a question every viewer before 0.8
 * would offer to answer although its marker says it cannot be, and a question
 * directive placed where every viewer reads the question as open.
 */
describe("vantage/question-name", () => {
  it.each([
    ["blocked", "🔒"],
    ["answered", "✅"],
  ])(
    "reports an `oq` on a %s question, at the directive, and nothing else",
    async (word, marker) => {
      const report = await one(
        declared(marker, 'oq id=OQ-1 leaning="On push."'),
      );

      // One finding per `oq`: the error, and no deprecation warning beside it.
      expect(ruleIds(report)).toEqual(["vantage/question-name"]);
      const finding = report.findings[0];
      expect(finding?.severity).toBe("error");
      expect([finding?.line, finding?.column]).toEqual([3, 4]);
      expect(finding?.message).toContain(`marked ${marker} ${word}`);
      // What every viewer before 0.8 does with it, and the exact fix, keys
      // unchanged.
      expect(finding?.message).toContain(
        "every Vantage before 0.8 offers Take this leaning on every `oq`",
      );
      expect(finding?.message).toContain(
        'Write `<!-- vantage: question id=OQ-1 leaning="On push." -->` instead, keys unchanged',
      );
    },
  );

  it("is silent on a `question` on an open question, which it no longer reports", async () => {
    for (const marker of ["💬", ""]) {
      expect(await check(declared(marker, "question id=OQ-1")), marker).toEqual(
        [],
      );
    }
  });

  it("tells a mixed run on a 🔒 question to delete its `oq`, not rename it", async () => {
    // A run holding both is one question, and the `oq` in it wins, as it does
    // to a viewer that drops `question`. On a 🔒 question that `oq` is the
    // mistake, and the `question` already declares the question, so the fix
    // is to delete it rather than to rename it into a second declaration.
    const both = declared("🔒", "question id=OQ-1 -->\n   <!-- vantage: oq");
    const report = await one(both);
    expect(ruleIds(report)).toEqual(["vantage/question-name"]);
    expect(report.findings[0]?.line).toBe(4);
    expect(report.findings[0]?.message).toContain(
      "Delete this `oq`: the `question` in the same run already declares the question",
    );
    expect(report.findings[0]?.message).toContain("cannot be answered yet");
    expect(report.findings[0]?.message).not.toContain("Write");
  });

  it("does not call one run's shared id a duplicate", async () => {
    // Both comments carry the id, the run is one question with one anchor, and
    // the repeated key is vantage/duplicate-key's to report.
    const run = declared(
      "✅",
      "question id=OQ-1 -->\n   <!-- vantage: oq id=OQ-1",
    );
    expect(await check(run)).toEqual([
      "vantage/duplicate-key",
      "vantage/question-name",
    ]);
  });

  /**
   * Outside a list item, the question is the block its directive lands on, so
   * a bold title above the directive is not part of it: the block below is
   * read as unmarked, and so open, by every viewer.
   */
  describe("a title above the directive, outside a list item", () => {
    const below = (marker: string, directive: string, quote = "") =>
      [
        `${quote}${marker} **OQ-3: Should the gate run on push?**`,
        quote.trimEnd(),
        `${quote}<!-- vantage: ${directive} -->`,
        quote.trimEnd(),
        `${quote}**Answer:** on push.`,
        "",
      ].join("\n");

    it.each([
      ["an answered paragraph", "✅", 'question id=OQ-3 leaning="x"', ""],
      ["a blocked paragraph", "🔒", "question id=OQ-3", ""],
      ["an answered paragraph in a quote", "✅", "question id=OQ-3", "> "],
      ["a blocked paragraph, as an `oq`", "🔒", "oq id=OQ-3", ""],
    ])(
      "reports a directive below %s, naming the placement rather than a name",
      async (_name, marker, directive, quote) => {
        const report = await one(below(marker, directive, quote));
        expect(ruleIds(report)).toEqual(["vantage/question-name"]);
        const message = report.findings[0]?.message ?? "";
        expect(message).toContain("The title on line 1 marks this question");
        expect(message).toContain("the directive lands on line 5");
        expect(message).toContain("Put the directive above the title");
        expect(message).toContain("`<!-- vantage: question id=OQ-3");
      },
    );

    it("is one finding for a run of two", async () => {
      const report = await one(
        below("✅", "question id=OQ-3 -->\n<!-- vantage: oq"),
      );
      expect(ruleIds(report)).toEqual(["vantage/question-name"]);
    });

    it("is silent on an open title, and on a directive above the title", async () => {
      expect(await check(below("💬", 'question id=OQ-3 leaning="x"'))).toEqual(
        [],
      );
      const above = [
        "<!-- vantage: question id=OQ-3 -->",
        "",
        "✅ **OQ-3: Should the gate run on push?**",
        "",
        "**Answer:** on push.",
        "",
      ].join("\n");
      expect(await check(above)).toEqual([]);
    });
  });

  it.each([
    ["a bold heading", "## 💬 **OQ-3: Should the gate run on push?**"],
    ["a plain heading", "## 💬 OQ-3: Should the gate run on push?"],
  ])(
    "reports a directive below %s even while the question is open",
    async (_kind, heading) => {
      const report = await one(
        [
          heading,
          "",
          '<!-- vantage: question id=OQ-3 leaning="On push." -->',
          "",
          "Context for the question.",
          "",
        ].join("\n"),
      );
      const naming = report.findings.filter(
        (finding) => finding.rule === "vantage/question-name",
      );
      expect(naming).toHaveLength(1);
      expect(naming[0]?.message).toContain("heading on line 1");
      expect(naming[0]?.message).toContain("lands on line 5");
      expect(naming[0]?.message).toContain(
        "Put the directive above the heading",
      );
    },
  );

  it.each([
    [
      "heading",
      "<!-- vantage: question id=OQ-A1 -->\n\n## 💬 **OQ-B1: Another question?**\n",
    ],
    [
      "plain heading",
      "<!-- vantage: question id=OQ-A1 -->\n\n## 💬 OQ-B1: Another question?\n",
    ],
    [
      "list item",
      "1. 💬 **OQ-B1: Another question?**\n\n   <!-- vantage: question id=OQ-A1 -->\n\n   Context for the question.\n",
    ],
    [
      "below another heading",
      "## 💬 **OQ-A1: First question?**\n\n<!-- vantage: question id=OQ-A1 -->\n\n## 💬 **OQ-B1: Another question?**\n",
    ],
  ])(
    "reports a directive ID disagreeing with its actual %s title",
    async (_kind, source) => {
      const report = await one(source);
      const naming = report.findings.filter(
        (finding) => finding.rule === "vantage/question-name",
      );
      expect(naming).toHaveLength(1);
      expect(naming[0]?.message).toContain("declares `OQ-A1`");
      expect(naming[0]?.message).toContain("title names `OQ-B1`");
      expect(naming[0]?.message).toContain("matching title");
    },
  );

  it("does not call a prose reference at the start of a question an identity mismatch", async () => {
    const report = await one(
      [
        "<!-- vantage: question id=OQ-B1 -->",
        "",
        "[OQ-A1](#OQ-A1) motivates the choice here.",
        "",
        "<!-- vantage: question id=OQ-A1 -->",
        "",
        "💬 **OQ-A1: Prior question?**",
        "",
      ].join("\n"),
    );
    expect(ruleIds(report)).toEqual([]);
  });

  it("does not mistake a correctly placed next question's directive for the preceding heading's", async () => {
    expect(
      await check(
        [
          "## 💬 **OQ-A1: First question?**",
          "",
          "<!-- vantage: question id=OQ-B1 -->",
          "",
          "## 💬 **OQ-B1: Another question?**",
          "",
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  it("reports a question directive placed below prose under its own ### heading and above _Leaning:_", async () => {
    const report = await one(
      [
        "### 💬 **OQ-S4: Should we keep the fallback?**",
        "",
        "Context paragraph explaining the trade-off.",
        "",
        '<!-- vantage: question id=OQ-S4 leaning="(2)" -->',
        "",
        "_Leaning:_ (2), because it avoids drift.",
        "",
      ].join("\n"),
    );
    const naming = report.findings.filter(
      (finding) => finding.rule === "vantage/question-name",
    );
    expect(naming).toHaveLength(1);
    expect(naming[0]?.message).toContain("line 1");
    expect(naming[0]?.message).toContain("`OQ-S4`");
  });

  it("reports a question directive outside a list item that lands directly on a _Leaning:_ paragraph", async () => {
    const report = await one(
      [
        "### Should we keep the fallback?",
        "",
        "Context paragraph explaining the trade-off.",
        "",
        '<!-- vantage: question id=OQ-E4 leaning="(2)" -->',
        "",
        "_Leaning:_ (2), because it avoids drift.",
        "",
      ].join("\n"),
    );
    const naming = report.findings.filter(
      (finding) => finding.rule === "vantage/question-name",
    );
    expect(naming).toHaveLength(1);
    expect(naming[0]?.message).toContain("`_Leaning:_`");
  });

  it("finds its question under frontmatter, which shifts every line", async () => {
    const report = await one(
      `---\nstatus: draft\n---\n\n${declared("✅", "oq id=OQ-1")}`,
    );
    expect(ruleIds(report)).toEqual(["vantage/question-name"]);
    expect(report.findings[0]?.line).toBe(7);
  });

  it("checks every document, not only the planning index's candidates", async () => {
    // The harm is in the viewer, which renders a document whether or not
    // `[planning]` excludes it.
    const root = makeTree({
      ".git/HEAD": "ref: refs/heads/main\n",
      ".vantage.toml": '[planning]\nexclude = ["gallery/**"]\n',
      "gallery/a.md": declared("🔒", "oq id=OQ-1"),
    });
    expect(ruleIds(await checkTree(root))).toEqual(["vantage/question-name"]);
  });

  it("leaves an `oq` it is switched off for to the deprecation warning", async () => {
    // Each `oq` gets one finding, and with the error off the `oq` is still
    // the deprecated name.
    const tree = makeTree({ "index.md": declared("🔒", "oq id=OQ-1") });
    const loaded = parseConfig(
      '[check.rules]\n"vantage/question-name" = "off"\n',
      "/x/.vantage.toml",
    );
    expect(ruleIds(await checkTree(tree, ["."], loaded.settings))).toEqual([
      "vantage/oq-deprecated",
    ]);
  });
});

/**
 * `vantage/oq-deprecated` — `oq`, the name `question` replaces. It keeps its
 * 0.7 meaning in every viewer, so it is a warning, and its message is the
 * directive to write instead, keys unchanged.
 */
describe("vantage/oq-deprecated", () => {
  it.each([
    ["an open question", "💬", 'oq id=OQ-1 leaning="On push."'],
    ["a preference", "💬 🤷", 'oq id=OQ-1 leaning="On push."'],
    ["an unmarked question, which counts as open", "", "oq id=OQ-1"],
  ])(
    "warns on an `oq` on %s, quoting the `question` to write",
    async (_name, marker, directive) => {
      const report = await one(declared(marker, directive));
      expect(ruleIds(report)).toEqual(["vantage/oq-deprecated"]);
      const finding = report.findings[0];
      expect(finding?.severity).toBe("warning");
      expect([finding?.line, finding?.column]).toEqual([3, 4]);
      expect(finding?.message).toContain(
        `\`oq\` is deprecated: write \`<!-- vantage: ${directive.replace(/^oq/, "question")} -->\` instead, keys unchanged, once every reader of this repository is on Vantage 0.8 or later.`,
      );
      // What the move costs a reader still on 0.7, and that it is no misreading.
      expect(finding?.message).toContain(
        "a reader still on 0.7 gets no one-click answer and no anchor there, and misreads nothing",
      );
      // Keeping it is the default an agent cannot rule out, and the way to
      // keep it quietly is named as a human's line, not an agent's fix.
      expect(finding?.message).toContain(
        "keep the `oq` while any reader is on 0.7, and unless you know they all upgraded",
      );
      expect(finding?.message).toContain(
        'says so at the top of .vantage.toml with target = "0.7", a line for a human to write, and vantage/oq-deprecated then stays quiet there.',
      );
    },
  );

  it("keeps every key as it was written, quoted where it was quoted", async () => {
    const report = await one(
      [
        "1. 💬 **OQ-B1: whether to re-run it**",
        "",
        "   <!-- vantage: oq",
        '        id=OQ-B1 leaning="Back of the queue — the fix might interact." -->',
        "",
        "   _Leaning:_ later.",
        "",
      ].join("\n"),
    );
    expect(report.findings[0]?.message).toContain(
      '`<!-- vantage: question id=OQ-B1 leaning="Back of the queue — the fix might interact." -->`',
    );
  });

  it("warns on an `oq` that lands nowhere a question can be, beside the placement finding", async () => {
    // The orphan is the placement; the name is deprecated wherever it stands.
    expect(await check("<!-- vantage: oq -->\n\n---\n\npara\n")).toEqual([
      "vantage/orphan",
      "vantage/oq-deprecated",
    ]);
  });

  it("tells an `oq` beside a `question` on an open question to go", async () => {
    const report = await one(
      declared("💬", "question id=OQ-1 -->\n   <!-- vantage: oq"),
    );
    expect(ruleIds(report)).toEqual(["vantage/oq-deprecated"]);
    expect(report.findings[0]?.line).toBe(4);
    expect(report.findings[0]?.message).toContain(
      "Delete this `oq`: the `question` in the same run already declares the question",
    );
  });

  it("says nothing about an `oq` in a fence, which is a specimen", async () => {
    expect(
      await check("```markdown\n<!-- vantage: oq id=OQ-1 -->\n```\n"),
    ).toEqual([]);
  });

  it("still renders an `oq` exactly as 0.7 did, with the question stamp besides", async () => {
    const html = await render(declared("💬", 'oq id=OQ-1 leaning="On push."'));
    expect(html).toContain('data-vantage-oq="true"');
    expect(html).toContain('data-vantage-question="true"');
    expect(html).toContain('data-vantage-leaning="On push."');
    expect(html).toContain('id="OQ-1"');
  });

  it("can be switched off", async () => {
    const tree = makeTree({ "index.md": declared("💬", "oq id=OQ-1") });
    const loaded = parseConfig(
      '[check.rules]\n"vantage/oq-deprecated" = "off"\n',
      "/x/.vantage.toml",
    );
    expect(ruleIds(await checkTree(tree, ["."], loaded.settings))).toEqual([]);
  });
});

/**
 * `vantage/question-layout` — a leaning run into a paragraph with other text,
 * which neither the page nor the planning card can lay out as the leaning.
 */
describe("vantage/question-layout", () => {
  /** A question in a list item, its body written as `body`. */
  const item = (...body: string[]) =>
    [
      "1. 💬 **OQ-1: Should the gate run on push?**",
      "",
      "   <!-- vantage: question id=OQ-1 -->",
      "",
      ...body.flatMap((paragraph) => [`   ${paragraph}`, ""]),
    ].join("\n");

  it("is silent on a question written in its parts", async () => {
    expect(
      await check(
        item(
          "The tradeoff is latency against a red main.",
          "_Leaning:_ on push, because a red main costs more.",
          "**Answer:**",
          "> _(empty — fill in when decided)_",
        ),
      ),
    ).toEqual([]);
  });

  it.each([
    [
      "after the context, in emphasis",
      "The tradeoff is latency against a red main. _Leaning:_ on push.",
    ],
    [
      "after the context, in bold, with no full stop",
      "The tradeoff is latency against a red main **Leaning:** on push.",
    ],
    [
      "after the context, written bare",
      "The tradeoff is latency against a red main. Leaning: on push.",
    ],
    [
      "on a line of its own inside the paragraph",
      "The tradeoff is latency against a red main\n   Leaning — on push.",
    ],
    [
      "followed by its Answer",
      "_Leaning:_ on push. **Answer:** _(empty — fill in when decided)_",
    ],
  ])("warns on a leaning %s, quoting the shape", async (_name, paragraph) => {
    const report = await one(item(paragraph));
    expect(ruleIds(report)).toEqual(["vantage/question-layout"]);
    const finding = report.findings[0];
    expect(finding?.severity).toBe("warning");
    expect(finding?.line).toBe(5);
    expect(finding?.message).toContain(
      "This question's leaning shares a paragraph with other text",
    );
    expect(finding?.message).toContain(QUESTION_SHAPE);
  });

  it("warns on a whole question run into its title's paragraph, with no directive", async () => {
    const markdown =
      "1. 💬 **OQ-1: Should the gate run on push?** The tradeoff is latency. _Leaning:_ on push. **Answer:** pending.\n";
    expect(
      (await check(markdown)).filter((id) => id === "vantage/question-layout"),
    ).toEqual(["vantage/question-layout"]);
  });

  it("warns outside a list, where the title is the block above", async () => {
    const markdown = [
      "💬 **OQ-1: Should the gate run on push?**",
      "",
      "The tradeoff is latency against a red main. _Leaning:_ on push.",
      "",
    ].join("\n");
    expect(await check(markdown)).toEqual(["vantage/question-layout"]);
  });

  it.each([
    ["prose that mentions a leaning", "My leaning: depends on the benchmark."],
    ["a marker quoted as code", "Write the `_Leaning:_` paragraph last."],
    ["a lowercase word after a sentence", "It works. leaning: no."],
  ])("is silent on %s", async (_name, paragraph) => {
    expect(await check(item(paragraph))).toEqual([]);
  });

  it("is silent where no question is named", async () => {
    expect(
      await check("Some context. _Leaning:_ the writer has one.\n"),
    ).toEqual([]);
  });

  it("can be switched off", async () => {
    const tree = makeTree({
      "index.md": item("Context. _Leaning:_ on push."),
    });
    const loaded = parseConfig(
      '[check.rules]\n"vantage/question-layout" = "off"\n',
      "/x/.vantage.toml",
    );
    expect(ruleIds(await checkTree(tree, ["."], loaded.settings))).toEqual([]);
  });
});

describe("vantage/oq-id-format", () => {
  it("fires on an id outside the grammar", async () => {
    const root = makeTree({
      "docs/index.md":
        '# Q\n\n<!-- vantage: question id=OQ-nope leaning="Yes." -->\n\nA question.\n',
    });

    const report = await checkTree(root);

    expect(ruleIds(report)).toEqual(["vantage/oq-id-format"]);
    expect(report.findings[0]?.message).toContain("OQ-TP6");
  });

  it.each(["OQ-9", "OQ-TP6", "OQ-A03"])("accepts %s", async (id) => {
    const root = makeTree({
      "docs/index.md": `# Q\n\n<!-- vantage: question id=${id} leaning="Yes." -->\n\nA question.\n`,
    });

    const report = await checkTree(root);

    expect(ruleIds(report)).toEqual([]);
  });

  it.each(["OQ-tp6", "OQ-", "OQ-4x", "oq-4"])("rejects %s", async (id) => {
    const root = makeTree({
      "docs/index.md": `# Q\n\n<!-- vantage: question id=${id} leaning="Yes." -->\n\nA question.\n`,
    });

    const report = await checkTree(root);

    expect(ruleIds(report)).toContain("vantage/oq-id-format");
  });

  it("says nothing about a directive with no id at all", async () => {
    const root = makeTree({
      "docs/index.md":
        '# Q\n\n<!-- vantage: question leaning="Yes." -->\n\nA question.\n',
    });

    const report = await checkTree(root);

    expect(ruleIds(report)).toEqual([]);
  });
});

describe("vantage/oq-id-duplicate", () => {
  // The failure a reader cannot detect by clicking: both blocks carry the id,
  // so the link works — it just arrives at the other question.
  it("fires on the second use and names the first", async () => {
    const root = makeTree({
      "docs/index.md":
        '# Q\n\n<!-- vantage: question id=OQ-4 leaning="One." -->\n\nFirst.\n\n' +
        '<!-- vantage: question id=OQ-4 leaning="Two." -->\n\nSecond.\n',
    });

    const report = await checkTree(root);

    expect(ruleIds(report)).toEqual(["vantage/oq-id-duplicate"]);
    // Reported at the duplicate, pointing back at the original.
    expect(report.findings[0]?.line).toBe(7);
    expect(report.findings[0]?.message).toContain("line 3");
  });

  it("leaves distinct ids alone", async () => {
    const root = makeTree({
      "docs/index.md":
        '# Q\n\n<!-- vantage: question id=OQ-4 leaning="One." -->\n\nFirst.\n\n' +
        '<!-- vantage: question id=OQ-5 leaning="Two." -->\n\nSecond.\n',
    });

    const report = await checkTree(root);

    expect(ruleIds(report)).toEqual([]);
  });

  it("does not double-report a malformed id as a duplicate", async () => {
    const root = makeTree({
      "docs/index.md":
        '# Q\n\n<!-- vantage: question id=OQ-bad leaning="One." -->\n\nFirst.\n\n' +
        '<!-- vantage: question id=OQ-bad leaning="Two." -->\n\nSecond.\n',
    });

    const report = await checkTree(root);

    expect(ruleIds(report)).toEqual([
      "vantage/oq-id-format",
      "vantage/oq-id-format",
    ]);
  });

  it("does not let a foreign HTML comment break startsRun in a directive run", async () => {
    const report = await one(
      [
        "<!-- vantage: section tone=note -->",
        "",
        "<!-- TODO: unrelated -->",
        "",
        "<!-- vantage: question id=OQ-1 -->",
        "",
        "1. First item",
        "",
      ].join("\n"),
    );
    expect(ruleIds(report)).toEqual(["vantage/orphan"]);
  });

  it("resets directive run keys and checks placement across raw HTML in one node", async () => {
    const report = await one(
      [
        "<!-- vantage: section tone=note -->",
        "<div>hello</div>",
        "<!-- vantage: section tone=warning -->",
        "",
        "Paragraph.",
        "",
      ].join("\n"),
    );
    expect(ruleIds(report)).toEqual([]);
  });

  it("does not suppress vantage/oq-missing when a question directive is in an unterminated comment", async () => {
    const report = await one(
      [
        "- 💬 **OQ-1: Question?**",
        "",
        "  _Leaning:_ Yes.",
        "",
        '  <!-- vantage: question id=OQ-1 leaning="Yes."',
        "",
      ].join("\n"),
    );
    expect(ruleIds(report)).toContain("vantage/unterminated");
    expect(ruleIds(report)).toContain("vantage/oq-missing");
  });

  it("does not count an id in an unterminated comment as a duplicate", async () => {
    const report = await one(
      [
        "# Q",
        "",
        '<!-- vantage: question id=OQ-4 leaning="One." -->',
        "",
        "First.",
        "",
        '<!-- vantage: question id=OQ-4 leaning="Two."',
        "",
      ].join("\n"),
    );
    expect(ruleIds(report)).toEqual(["vantage/unterminated"]);
  });
});
