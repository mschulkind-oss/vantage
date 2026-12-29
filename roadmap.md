# Roadmap

**Updated:** 2026-12-29

The order is the one thing this file holds that no other document can. Each entry is a link and the reason it sits where it does. What the linked document owns, its status, its stage and its open questions, is not copied here: Vantage shows it in a badge beside the link, and on GitHub it is one click away in that document's frontmatter. Prose beneath an entry holds only what has no other home. What a link here routes, and how `vantage-check index` finds the questions this file misses: [Planning Documents](userguide/guides/planning.md#the-roadmap).

## Codebase audit fixes

Fix all 183 findings (1 Critical, 50 High, 89 Medium, 43 Low) from the full-repository static audit, sequencing Medium and Low hardening behind the Critical and High defects for each subsystem.

1. [Codebase audit — build plan](docs/design/codebase-audit-fixes-plan.md) ([audit catalog](docs/design/codebase-audit-fixes.md)) — first because `release-gate` currently blocks all releases and High findings include symlink containment escapes, unbounded reads under global locks, GitHub Actions script injection, JS ReDoS, multi-repo state races, and a 60fps `ReviewStripe` render loop.
