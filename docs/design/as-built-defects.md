---
title: "Defects found verifying seven references, and the runs they still owe"
date: 2026-10-01
status: accepted
stage: DECIDED
next: "Pick a defect, write the failing test that reproduces it, then fix it and rewrite the reference section that describes it"
tags: [defects, vantage-check, server, viewer, releases, measurement]
summary: "Verifying seven designs against the code, to graduate them into references, found thirteen places where the code breaks a rule its own reference states, and three runs nobody has made. The references describe that behavior as it is; this document owns fixing it and making the runs."
---

# Defects found verifying seven references, and the runs they still owe

**Status:** 2026-10-01, written when seven designs graduated into references:
[`agent-cli.md`](../reference/agent-cli.md),
[`check-performance.md`](../reference/check-performance.md),
[`contents-open-questions.md`](../reference/contents-open-questions.md),
[`linked-references.md`](../reference/linked-references.md),
[`pypi-distribution.md`](../reference/pypi-distribution.md),
[`repo-config.md`](../reference/repo-config.md) and
[`serve-clones-directory.md`](../reference/serve-clones-directory.md). Each
reference describes the behavior below as the code at `7fa8cbf` has it, in its
_Known gaps_ section, and links here. This document owns only the fixes and the
runs: what is wrong, the rule it breaks, and what proves it fixed.

A **defect** here is behavior that breaks a rule the reference itself states (an
invariant, a principle or a ruling in its _Why it's this way_ table), so the
target behavior is already decided, and only the code is owed. Where a fix would
change one of those rules instead, it is not a fix: write it up as a design
question for the human.

## How each is done

1. **A failing test first.** Write the test that reproduces the defect, watch it
   fail, then fix the code. Each entry below says what the test has to show.
2. **The reference changes in the same commit.** The section that describes the
   behavior is rewritten to describe the fixed behavior, its _Known gaps_ entry
   goes, and the reference is re-verified and stamped.
3. **The entry here goes in the same commit.** When the last one goes, this
   document is retired with a `done` stage.

---

## The server

10. **A clone made later can mean a different project in `serve` than in the
    daemon.** `serve` holds the loose project's name in the list its rescan
    names new clones against, so a clone created after startup whose name is the
    loose project's is served as `code-2` where a daemon serving that directory
    serves it as `code`. [`D1`](../reference/serve-clones-directory.md#why-its-this-way)
    requires that a link to a clone mean the same project in both modes. Fixed
    when such a clone gets the daemon's name, without renaming the loose
    project while it is served, since links to the loose project would break.
    Described in
    [`serve-clones-directory.md` §10](../reference/serve-clones-directory.md#10-known-gaps).

## The release

12. **macOS wheels claim a lower macOS than their binaries run on.** Both
    programs' macOS wheels are tagged `macosx_11_0`, and the published 0.7.1
    binaries declare macOS 12.0 (the server) and 13.0 (the CLI) as their minimum,
    so `uvx` installs them on Macs the binaries do not support. Fixed when no
    wheel's tag is lower than the minimum its binary declares, and something in
    the release checks that, since the minimum moves with the Go and bun
    pins. Described in
    [`pypi-distribution.md` §6.3](../reference/pypi-distribution.md#63-platforms)
    and [§9](../reference/pypi-distribution.md#9-known-gaps).

---

## Runs nobody has made

These are not defects: the references mark them `UNMEASURED:`, and the code may
be right. Each is owed a run, recorded in its reference's Status line with the
date and the commit run.

- **The wheels CI never runs.** Only the Linux x86-64 wheels are installed and
  run before they ship. The Linux arm64 and macOS wheels of both programs, and
  the server's `musllinux` wheel under musl, have never been run
  ([`pypi-distribution.md`](../reference/pypi-distribution.md), Status). Each is
  owed an install into a fresh environment on its platform, then both
  `--version` and one real command.
- **The background service, for real.** No test starts a real `systemctl` or
  `launchctl`, so `install-service --source-dir` is owed one run against a real
  systemd user manager and one against a real launchd
  ([`serve-clones-directory.md` §6.2](../reference/serve-clones-directory.md#62-installing-and-starting-the-service)).
- **The kernel's own limits.** The banner's degradations are tested by
  configuring Vantage's limits down. Each is owed a run against the kernel's
  limit, lowered for the run (`sysctl` for inotify, `ulimit -n` for kqueue)
  rather than reached with a large tree, and the comparison
  [`serve-clones-directory.md` §9.1](../reference/serve-clones-directory.md#91-what-one-project-still-does)
  names: how often one project over a directory of clones reaches the watch
  limit, against the same clones served as separate projects.

## What a result changes

- **A fix lands:** its entry here goes, and its reference describes the fixed
  behavior and is stamped again, in the same commit.
- **A run passes:** the reference's `UNMEASURED:` clause for it becomes a
  `MEASURED:` one, with the date and the commit.
- **A run fails:** that is a defect. Add it above, and to the reference's
  _Known gaps_.
