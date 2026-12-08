---
title: "Large collections and roadmap milestones in Work — choose browsing defaults and milestone view"
status: draft
stage: SKETCH
next: "Rule OQ-OAS1 (initial stage-browsing default) and OQ-OAS2 (roadmap milestone view)"
tags: [brainstorm, planning, viewer]
summary: "Explores how Overview should handle large document collections (270+ docs) and surface flat ## release milestones from roadmap.md without breaking Vantage's authority boundaries."
---

# Large collections and roadmap milestones in Work

**Status:** Exploration from a supplied 270-document Overview capture and the
`roadmap` skill's `##` release-milestone format; no browsing or milestone
behavior is approved or implemented here. The [Work overview reference](../reference/work-overview.md)
remains the system contract for the current board and its bounded Git evidence.

## Observation

One supplied capture of the `yolo-jail` repository showed **270 indexed documents**:

| Displayed group | Count |
| --- | ---: |
| DESIGN | 78 |
| SKETCH | 22 |
| DECIDED | 20 |
| BUILT | 36 |
| CURRENT | 19 |
| Missing stage | 66 |
| Terminal/reference | 29 |

These are one capture's index and labels, not permanent or universal counts. The
**241 documents outside the displayed Terminal/reference bucket are not 241
unfinished tasks**: the board reports saved document classification, not task
completion, implementation, or progress. See the reference's [stage roles and
board census](../reference/work-overview.md#board-census-and-stage-roles).

Separately, roadmaps authored under the `roadmap` skill now group committed work
under flat `##` release milestone headings (for example
`## v0.9: Reliable local storage`, followed by a 1–2 line scope/cut-line and an
ordered list of linked documents, with no `###` subheadings and no custom
markup). Today Vantage captures the nearest heading above each roadmap link as
an opaque string on routed questions and `Referenced by` lines, but neither
**Questions** nor **Overview** surfaces milestone structure, scope lines, or
which documents belong to each release vs. sitting unscheduled.

## Options — large-collection default

**Summary-first** *(coined here)* means stage counts stay visible while stage
contents start collapsed; a reader can focus one stage or choose **Show all**.
The turn is an explicit choice of what to inspect first, not a new grouping,
work state, or smaller index.

| Rank | Direction | Concrete cost in this capture | Verdict |
| --- | --- | --- | --- |
| 1 | Summary-first counts, explicit stage focus/collapse, and **Show all** | Starts with 7 group summaries instead of 270 document cards; expanding DESIGN still exposes 78 cards and Missing stage 66 | Strongest next direction; preserves complete access and the current inventory |
| 2 | Compact rows instead of cards | Still presents all 270 entries at once; saves vertical space only if the row safely preserves title, path, stage, and handoffs | Plausible alternative if the problem is card height rather than choosing a stage |
| 3 | Reveal entries in batches | Reduces the first visible batch, but hides indexed entries behind repeated actions and requires a batch-size rule | Weaker than stage summaries: it makes the reader discover the inventory by paging |

The screenshot establishes density, not a performance failure or the reader's
preferred default. The recommendation is summary-first because it reduces the
initial wall while keeping exact stage counts and one **Show all** path; it does
not justify hiding documents permanently or changing navigation. Compact rows
likely displace the current tile treatment if card height proves to be the
problem. Batch reveal is not a scale fix without evidence that rendering all
indexed documents is itself failing.

## Options — roadmap milestones

The constraint is P1–P2 of [Work overview](../reference/work-overview.md#principles-and-authority):
plain Markdown `##` headings and ordered lists remain the sole authority (no
custom milestone directives or frontmatter `milestone:` keys that drift from
`roadmap.md`), and saved stage labels are never upgraded into completion
percentages.

| Rank | Direction | What it shows | Cost & trade-off | Verdict |
| --- | --- | --- | --- | --- |
| 1 | **By roadmap** grouping toggle inside Overview (alongside **By stage**), plus milestone scope line on Planning | Groups linked docs under each `##` roadmap heading in priority order, shows the 1–2 line scope/cut-line and per-section stage/open-question counts, and collapses unlinked live docs under **Not on roadmap** | Small scanner addition (capture `##` section list + intro lines from the chosen roadmap); works for any `##` heading (`v0.9: …` or `Up Next`) with no magic syntax | Strongest direction — directly solves the 270-doc wall for repos with a roadmap while keeping one Overview screen |
| 2 | Milestone badge/pill on existing stage cards + `Needs you` headings | Adds a section label pill on cards linked from the chosen roadmap | Minimal UI work, but reviewing "what is in `v0.9`?" still requires scanning across all stage groups or filtering | Useful secondary cue inside **By stage**, not a substitute for a milestone view |
| 3 | Separate **Milestones** top-level tab | Third planning view alongside Questions and Overview | Splits navigation and is empty/redundant for repos whose roadmaps do not use release milestones | Displaced by Option 1's **By stage / By roadmap** toggle |

**What won't work:**

- **A milestone "% complete" progress bar.** Saved stages (`DESIGN`, `BUILT`, `CURRENT`) are document claims, not verified implementation, and a milestone can hold mixed doc types. Show exact saved-stage counts and open-question counts per milestone instead.
- **Per-document `milestone:` frontmatter.** Duplicates roadmap ownership (violates P1) and goes stale the moment an item moves between releases in `roadmap.md`.

> [!IMPORTANT]
> Do not convert stage counts into an unfinished-work total or a milestone
> completion percentage. Do not treat the generic blob reason as proof that a
> known file exceeded the cap.

## Open questions

1. 💬 **OQ-OAS1: What should a large collection show before the reader chooses a stage?**

   The current board shows active groups together; the capture has 270 indexed
   documents and groups as large as 78 and 66. Summary-first would keep group
   counts visible and offer focus/collapse plus **Show all**; the alternative is
   all active groups expanded by default, with optional focus.

   <!-- vantage: question id=OQ-OAS1 leaning="Prefer summary-first counts with explicit stage focus/collapse and Show all; the capture is dense, but the choice remains yours." -->

   _Leaning:_ Prefer summary-first counts with explicit stage focus/collapse and
   Show all; the capture is dense, but the choice remains yours.

2. 💬 **OQ-OAS2: How should Overview and Planning surface `##` roadmap milestones?**

   Roadmaps now group committed work under flat `##` milestone headings (such as
   `## v0.9: Reliable local storage`) with a 1–2 line scope/cut-line and ordered
   links. Should Overview add a **By roadmap** grouping toggle (showing each
   `##` section, its scope line, linked docs in roadmap order, and per-section
   saved-stage/open-question counts, with unlinked docs under **Not on
   roadmap**), start with milestone pills on existing stage cards only, or add a
   separate top-level Milestones view?

   <!-- vantage: question id=OQ-OAS2 leaning="Prefer a By stage / By roadmap toggle inside Overview (reading flat ## headings and scope lines directly from the chosen roadmap, with saved-stage and open-question counts rather than completion percentages), plus optional section pills in By stage." -->

   _Leaning:_ Prefer a **By stage / By roadmap** toggle inside Overview (reading
   flat `##` headings and scope lines directly from the chosen roadmap, with
   saved-stage and open-question counts rather than completion percentages), plus
   optional section pills in **By stage**.
