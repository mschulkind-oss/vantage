---
title: "Full codebase static audit — defects and hardening"
date: 2026-12-29
status: accepted
stage: DECIDED
tags: [defects, audit, go, frontend, vantage-md, vantage-check, ci]
next: "Execute the Critical/High and Medium/Low audit build plan via tillr drain"
summary: "A 10-slice static audit across all 387 non-test source files in the repository found 1 Critical, 50 High, 89 Medium, and 43 Low findings. The companion plan sequences all 183 findings into 28 tasks."
---

# Full codebase static audit — defects and hardening

On 2026-12-29, ten parallel read-only audit passes read every non-test source file in the repository (387 of 387 files) and produced 183 concrete findings across all subsystems:

- **Critical (1):** `release-gate` rejects every `ci.yml` run after `check` was split into `check-go` and `check-js`, blocking all releases.
- **High (50):** Containment and symlink escapes, unbounded reads under global locks, GitHub Actions script injection, JS regex backtracking (ReDoS), release resume and prerelease bugs, Go server/live/review/git concurrency and parsing defects, `vantage-md` and `vantage-check` correctness defects, multi-repo frontend races, a 60fps `ReviewStripe` render loop, keyboard lockouts, and anchoring defects.
- **Medium (89) and Low (43):** Edge-case parsing, missing React error boundaries, unsafe date formatting, live-reload and multi-repo polish, CI/gate parity, accessibility, and CSS/theme tokens.

## Companion build plan

- [Codebase audit — build plan](codebase-audit-fixes-plan.md) — Tasks `ca1` through `ca14` (Critical and High) and `ca15` through `ca28` (Medium and Low, ordered behind the corresponding Critical/High task via `After:`).

## Rules for every task

1. **Test first for behavior changes.** Write a failing test that reproduces each defect before fixing it where tooling allows; for CI/config/shell tasks, run the applicable validator or unit test.
2. **One coherent commit per task.** Keep unrelated edits separate and leave the working tree clean.
3. **Preserve existing contracts.** Do not change documented notation meanings, public APIs, or unrelated behavior. Stop and report if a finding is already fixed or conflicts with a documented rule.
4. **Targeted verification during work.** Run each task's `Verify` command before committing; the landing gate runs `just check-ci`.
