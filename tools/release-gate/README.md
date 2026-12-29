# Read-only pre-tag CI proof

`release-gate` waits for a successful regular CI run for one frozen commit: a `push` run on `main`, or a
SHA-scoped `workflow_dispatch` run. It never creates refs/releases or invokes Git, and dispatches `ci.yml`
only under `--dispatch-on-missing`. Callers must pass the SHA they already froze; the helper does not
replace it with a newer branch tip.

```console
go run ./tools/release-gate --repo OWNER/REPO --sha FULL_SHA --timeout 60m --poll-interval 15s
```

`--repo` and a full 40-hex `--sha` are required. The default total deadline is 1 hour; the default poll
interval is 15 seconds. Both values must be positive (bounded at 24 hours and 10 minutes respectively).
Individual HTTP requests are capped at 30 seconds. Exit 0 prints a JSON proof to stdout. Invalid input exits
2. Missing/failed/cancelled/incomplete proof, API failure, or timeout exits 1, writes progress/refusal to
stderr, and states that nothing was tagged.

The policy is fixed: `.github/workflows/ci.yml`, `push`, `main`, exact SHA and repository. The workflow
identity is resolved from the Actions API, not trusted by its display name. The newest eligible run by run
number (then run ID) wins; an older green run never substitutes for a newer queued or failed matching run.
The helper waits through queued/running states and missing runs until the deadline, but refuses completed
non-success conclusions immediately; a cancelled run, which `ci.yml`'s concurrency group leaves when a
newer push supersedes it, is refused with the `gh workflow run ci.yml --repo OWNER/REPO --ref main -f sha=SHA`
that proves the exact commit. It verifies the latest run attempt and paginates the jobs endpoint, requiring
successful `secrets-scan`, `commits`, `compat-previous`, both `check-go` OS matrix jobs
(`check-go (ubuntu-latest)` and `check-go (macos-latest)`), both `check-js` OS matrix jobs
(`check-js (ubuntu-latest)` and `check-js (macos-latest)`), and all four `e2e` shard jobs
(`e2e (1)` through `e2e (4)`). If these job IDs or matrix cardinalities change in
`ci.yml`, update this fixed gate and its fixtures with the workflow change.

Optional credentials are read only from `GH_TOKEN`, then `GITHUB_TOKEN`; there is no token flag. Redirects
are not followed, response bodies and credentials are never printed, and API retries are limited to 429/5xx
within the overall deadline. Tests use an offline fake HTTP server, injected clock and sleeper; no real API,
credentials, tag or publication is used by the test suite.

### `workflow_dispatch` proof and `--dispatch-on-missing`

Besides the `push` run (`head_sha` equal to `--sha`), the gate lists `workflow_dispatch` runs of `ci.yml`
whose `display_title` is `CI release <SHA>` and whose `head_branch` is `main`. It does not filter those by
`head_sha`, which for a dispatch is main's tip, not the `sha` input. Either run is accepted when it is green,
after the same job requirements and workflow identity re-check, and the proof's `event` says which one it was.
A dispatched run that failed or was cancelled is never retried by the gate.

`--dispatch-on-missing` (default off; used by `release-request.yml`) lets the gate dispatch main's `ci.yml`
once with `sha` set to `--sha` when no eligible run exists or the newest `push` run was cancelled. It then
waits up to five minutes for a new run, not among those that existed before, and waits for it. It never
dispatches twice, and never after a `push` failure.
