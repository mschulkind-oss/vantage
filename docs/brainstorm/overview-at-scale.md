---
title: "Large collections and roadmap milestones in Work — promoted to design"
status: archived
stage: SUPERSEDED
tags: [brainstorm, planning, viewer]
summary: "Superseded by docs/reference/work-overview.md after shipping the roadmap-first Overview default, summary-first By-stage mode, and Questions milestone context."
---

# Large collections and roadmap milestones in Work

**Status:** 2026-12-12. Superseded and graduated into [Work overview](../reference/work-overview.md#roadmap-view-and-milestones).

Both open questions from this spike (the large-collection Overview default and surfacing flat `##` roadmap milestones) were settled on 2026-12-07 and promoted into the accepted design doc:

- **Overview** opens **By roadmap** by default when the chosen roadmap has sections, showing each `##` milestone, its scope line, honest saved-stage/blocker/open-question breakdowns, and click-to-filter actions into **Questions**, with off-roadmap documents collapsed under **Not on roadmap**.
- **By stage** opens **summary-first** (active stage groups collapsed with exact counts) when active documents exceed 40.
- **Questions** groups *Needs you* visually under each roadmap `##` milestone with live remaining-question counts and adds a `section:` filter term shared with `vantage-check index --filter`.
