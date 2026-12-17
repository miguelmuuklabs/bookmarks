# Module 07 – Automated Validation & Quality Gates

## 1. Module objective

Turn the Continuous Integration pipeline from Module 06 into an enforced **quality gate** for the
bookmarks repository:

- Produce machine-readable test reports (JUnit XML for Vitest, JSON and HTML for Playwright).
- Publish those reports as artifacts with a defined retention policy.
- Write a human-readable **execution summary** for every job with `GITHUB_STEP_SUMMARY`.
- Make the `checks` and `e2e` jobs **required status checks** on `main` through branch protection,
  so a pull request with a failed validation cannot be merged.
- Prove the gate works with a **controlled fault injection**, then recover with `git revert`.

The pipeline remains in a single file, `.github/workflows/ci.yml`. The permanent implementation
was delivered in Pull Request **#7**; merge blocking and recovery were demonstrated in Pull
Request **#8**.

| Item | Link |
| --- | --- |
| Repository | [miguelmuuklabs/bookmarks](https://github.com/miguelmuuklabs/bookmarks) |
| Official implementation | [PR #7](https://github.com/miguelmuuklabs/bookmarks/pull/7) |
| Fault injection and recovery | [PR #8](https://github.com/miguelmuuklabs/bookmarks/pull/8) |
| Successful execution (PR #7) | [Run 50078919767](https://github.com/miguelmuuklabs/bookmarks/actions/runs/50078919767) |
| Controlled failure (PR #8) | [Run 50081451695](https://github.com/miguelmuuklabs/bookmarks/actions/runs/50081451695) |
| Recovery (PR #8) | [Run 50082067689](https://github.com/miguelmuuklabs/bookmarks/actions/runs/50082067689) |

## 2. Automated validation fundamentals

Automated validation means that every change is checked by the same commands, in the same clean
environment, without relying on anyone remembering to run them. Module 06 already ran the checks;
Module 07 adds the three things that make the results usable as a decision:

| Capability | Module 06 | Module 07 |
| --- | --- | --- |
| Type checks, build, unit tests and E2E run on every PR | Yes | Yes |
| Step outcomes referenced by later steps | `install` only | Every validation step has an `id` |
| Machine-readable unit test reports | No | JUnit XML (backend and frontend) |
| Playwright reports uploaded | Yes | Yes, plus a summary built from the JSON report |
| JUnit reports uploaded | No | Yes, 14-day retention |
| Execution summary on the run page | No | One per job, via `GITHUB_STEP_SUMMARY` |
| Failed validation blocks the merge | No (check shown, merge allowed) | Yes, on `main`, through required status checks |

The workflow **reports**; branch protection **enforces**. Neither is sufficient on its own.

## 3. Quality Gates: definition and purpose

A **quality gate** is a set of automated conditions a change must satisfy before it can move to
the next stage — here, before a pull request can be merged into `main`.

In this repository the gate is:

1. The `checks` job succeeds: `npm ci`, backend type-check, frontend type-check and build, backend
   tests and frontend tests.
2. The `e2e` job succeeds: 136 Playwright tests in Chromium against real servers.
3. The pull request branch is up to date with `main`.
4. Nobody, including administrators, can bypass the rules above.

Purpose:

- **Objectivity**: the merge decision depends on exit codes, not on opinions.
- **Consistency**: every pull request passes the same gate.
- **Traceability**: each decision is linked to a run ID, a commit SHA, logs, reports and artifacts.
- **Early failure**: cheap checks run first; the expensive E2E job is only spent on changes that
  pass them.

## 4. Execution statuses: success, failure, skipped and cancelled

GitHub Actions reports a result for every step and every job. The four relevant values:

| Status | Meaning | How it happens in `ci.yml` | Icon in the summary |
| --- | --- | --- | --- |
| `success` | Completed with exit code 0 | All commands succeeded | ✅ |
| `failure` | A command exited with a non-zero code | Type error, failing test, `exit 1` | ❌ |
| `skipped` | The step or job did not run because its condition was false | `if:` false, or `needs:` job did not succeed | ⏭️ |
| `cancelled` | The run was stopped before finishing | Newer commit on the same PR (`concurrency`), manual cancel, timeout | 🚫 |

The summary scripts map these values with:

```js
const icon = { success: "✅", failure: "❌", skipped: "⏭️", cancelled: "🚫" };
const status = (o) => (o ? `${icon[o] ?? "❔"} ${o}` : "❔ not run");
```

An empty outcome (the step never existed in the run) is shown as `❔ not run`.

Status-check functions used in `if:` conditions:

| Function | True when |
| --- | --- |
| `success()` | All previous steps succeeded (the implicit default when no `if:` is set) |
| `failure()` | A previous step failed |
| `cancelled()` | The run was cancelled |
| `always()` | Always, even after cancellation |

The workflow uses `!cancelled()` instead of `always()`: report and upload steps run after
failures, but not after a cancellation, when the results would be incomplete anyway.

```mermaid
stateDiagram-v2
    [*] --> queued
    queued --> in_progress
    in_progress --> success: every step exit 0
    in_progress --> failure: any step exit != 0
    in_progress --> cancelled: concurrency / manual / timeout
    queued --> skipped: needs job did not succeed or if is false
    success --> [*]
    failure --> [*]
    cancelled --> [*]
    skipped --> [*]
```

## 5. Status Checks vs Required Status Checks

| Aspect | Status check | Required status check |
| --- | --- | --- |
| Where it is defined | Produced automatically by each workflow job (`name: checks`, `name: e2e`) | Repository settings → branch protection for `main` |
| Effect on the PR | Informational: shows a green or red result | Blocks the merge until the check is successful |
| Identified by | The job name | The same job name, selected in the rule |
| Who controls it | Whoever edits `ci.yml` | Repository administrators |
| Present in Module 06 | Yes | No |
| Present in Module 07 | Yes | Yes: `checks` and `e2e` |

A status check reports; a **required** status check decides. Because required checks are matched
by name, renaming a job in `ci.yml` (for example `checks` → `validate`) would leave the rule
waiting for a check that never reports, and every pull request to `main` would stay blocked until
the rule is updated.

## 6. Branch Protection Rules

Branch protection rules are repository settings that apply to a branch name pattern. They are not
stored in the repository and cannot be changed by a pull request. They control:

- Whether changes must arrive through a pull request.
- Whether approvals are needed.
- Which status checks must pass, and whether the branch must be up to date with the base.
- Whether administrators can bypass the rules.
- Whether force pushes and branch deletion are allowed.

In this module the rule protects `main` (configuration in section 14). Branch protection is the
**enforcement** half of the quality gate; `ci.yml` is the **evidence** half.

## 7. JUnit XML reporting

JUnit XML is a de-facto standard format for test results understood by most CI tools. Vitest
writes it through its built-in `junit` reporter:

```yaml
      - name: Run backend tests
        id: server_tests
        if: ${{ !cancelled() && steps.install.outcome == 'success' }}
        run: npm run test:server -- -- --reporter=default --reporter=junit --outputFile.junit=../reports/results/junit-server.xml

      - name: Run frontend tests
        id: web_tests
        if: ${{ !cancelled() && steps.install.outcome == 'success' }}
        run: npm run test:web -- -- --reporter=default --reporter=junit --outputFile.junit=../reports/results/junit-web.xml
```

- `--reporter=default` keeps the normal console output in the job log.
- `--reporter=junit` adds the XML report.
- `--outputFile.junit=...` sets the path for the JUnit reporter only. Vitest runs inside the
  workspace folder (`server/` or `web/`), so `../` places the file in `reports/results/` at the
  repository root.
- `reports/results/` is listed in `.gitignore`; the reports are never committed.

The summary reads the totals from the root `<testsuites>` element (`tests`, `failures`, `errors`)
and sums `skipped` across `<testsuite>` elements, because Vitest does not write `skipped` on the
root. Reading only the root avoids counting a test twice:

```js
const root = xml.match(/<testsuites\b[^>]*>/);
...
for (const s of xml.match(/<testsuite\b[^>]*>/g) ?? []) skipped += attr(s, "skipped") ?? 0;
```

If a file is missing or malformed, the row shows `_data not available_` instead of failing the
step.

## 8. Playwright reporting

Playwright reporters are configured in `tests/e2e/playwright.config.ts`, not on the command line:

```ts
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: join(repoRoot, "playwright-report") }],
    ["json", { outputFile: join(repoRoot, "reports/results/playwright.json") }],
  ],
```

| Reporter | Output | Used for |
| --- | --- | --- |
| `list` | Job log | Reading results directly in the run |
| `html` | `playwright-report/` | Interactive report inside the artifact |
| `json` | `reports/results/playwright.json` | Source of the counts in the `e2e` summary |

Failure traces and screenshots go to `test-results/` (`trace: "retain-on-failure"`,
`screenshot: "only-on-failure"`), so on a green run that folder may be empty or absent.

The `e2e` summary reads only the `stats` object of the JSON report and validates that every value
is an integer:

```js
const s = JSON.parse(fs.readFileSync("reports/results/playwright.json", "utf8")).stats;
const keys = ["expected", "unexpected", "flaky", "skipped"];
if (s && keys.every((k) => Number.isInteger(s[k]))) stats = s;
```

| Field | Meaning |
| --- | --- |
| `expected` | Tests whose result matched expectations (passed) |
| `unexpected` | Tests that failed |
| `flaky` | Tests that failed and then passed on retry (always 0 here: `retries: 0`) |
| `skipped` | Tests not executed |

## 9. Artifacts and retention policies

The workflow uploads two artifacts per run, one per job:

```yaml
      - name: Upload JUnit reports
        if: ${{ !cancelled() }}
        uses: actions/upload-artifact@v4
        with:
          name: junit-results-pr-${{ github.event.pull_request.number }}-run-${{ github.run_attempt }}
          path: |
            reports/results/junit-server.xml
            reports/results/junit-web.xml
          if-no-files-found: warn
          retention-days: 14
```

```yaml
      - name: Upload Playwright reports and failure artifacts
        if: ${{ !cancelled() }}
        uses: actions/upload-artifact@v4
        with:
          name: playwright-results-pr-${{ github.event.pull_request.number }}-run-${{ github.run_attempt }}
          path: |
            playwright-report/
            reports/results/playwright.json
            test-results/
          if-no-files-found: ignore
          retention-days: 14
```

| Setting | JUnit artifact | Playwright artifact | Reason |
| --- | --- | --- | --- |
| Job | `checks` | `e2e` | Each job uploads what it produced; jobs share no files |
| `if` | `!cancelled()` | `!cancelled()` | Upload also after failures, when reports matter most |
| Name | `junit-results-pr-<PR>-run-<attempt>` | `playwright-results-pr-<PR>-run-<attempt>` | Unique per PR and re-run attempt |
| `if-no-files-found` | `warn` | `ignore` | JUnit files should always exist after tests ran, so a missing one is worth a warning; `test-results/` is normally absent on green runs |
| `retention-days` | 14 | 14 | Long enough to review a PR; limits storage use |

Expected artifact count per run:

| Scenario | `checks` | `e2e` | Artifacts |
| --- | --- | --- | --- |
| Both jobs run | JUnit | Playwright | 2 |
| `checks` fails, `e2e` skipped | JUnit | — | 1 |
| Run cancelled | — | — | 0 |

After 14 days the artifacts expire; the run logs and summaries remain available according to the
repository's log retention settings.

## 10. Execution Summary and `GITHUB_STEP_SUMMARY`

`GITHUB_STEP_SUMMARY` is an environment variable that holds the path of a file. Markdown appended
to that file is rendered on the run's **Summary** page, under the job name.

Each job ends with a `Write execution summary` step:

```yaml
      - name: Write execution summary
        if: ${{ !cancelled() }}
        env:
          PR_NUMBER: ${{ github.event.pull_request.number }}
          HEAD_SHA: ${{ github.event.pull_request.head.sha }}
          MERGE_SHA: ${{ github.sha }}
          RUN_ID: ${{ github.run_id }}
          RUN_ATTEMPT: ${{ github.run_attempt }}
          OUTCOME_INSTALL: ${{ steps.install.outcome }}
          ...
        run: |
          node <<'EOF'
          ...
          fs.appendFileSync(e.GITHUB_STEP_SUMMARY, md);
          EOF
```

The `checks` summary contains:

- Pull request number, head commit SHA, the tested merge commit SHA, run ID and attempt.
- A table of step outcomes: install, backend type-check, frontend build, backend tests, frontend
  tests.
- A table of JUnit totals per report: tests, failures, errors, skipped.

The `e2e` summary contains the PR, head commit, run ID, the Playwright step outcome and the
`expected` / `unexpected` / `flaky` / `skipped` counts.

Design decisions:

- **Report only**: the step never changes the job result. Missing or unreadable reports produce
  `_data not available_`, not an error.
- **Values passed through `env:`**, not interpolated into the script text, so no expression value
  can become executable code.
- **Quoted heredoc** (`<<'EOF'`): the shell does not expand `$` or backticks inside the
  JavaScript.
- **Node.js only**: no extra dependency or marketplace action is needed to render the summary.

## 11. Step identifiers and outcomes

A step can only be referenced by later steps if it has an `id`. Module 07 gives an `id` to every
validation step:

| Step | `id` | Referenced by |
| --- | --- | --- |
| Install dependencies (`checks`) | `install` | Conditions of all validation steps; summary |
| Type-check backend | `typecheck` | Summary |
| Type-check and build frontend | `build` | Summary |
| Run backend tests | `server_tests` | Summary |
| Run frontend tests | `web_tests` | Summary |
| Run end-to-end tests | `e2e_tests` | `e2e` summary |

`steps.<id>.outcome` vs `steps.<id>.conclusion`:

| Property | Value |
| --- | --- |
| `outcome` | The real result of the step, before `continue-on-error` is applied |
| `conclusion` | The result after `continue-on-error` (a failure can become `success`) |

The workflow uses `outcome` because it reports what really happened. No step uses
`continue-on-error`, so both values are the same today; `outcome` stays correct if that changes.

The guard shared by the validation steps:

```yaml
        if: ${{ !cancelled() && steps.install.outcome == 'success' }}
```

lets every validation run even when an earlier one failed, so a single run reports all problems,
while still skipping everything when `npm ci` failed.

## 12. npm argument forwarding and reporters

The root scripts delegate to the workspaces:

```json
"test:server": "npm test -w server",
"test:web": "npm test -w web",
```

and each workspace runs `vitest run`. Forwarding Vitest flags therefore crosses **two** npm
invocations:

```text
npm run test:server -- -- --reporter=junit ...
│                   │  │
│                   │  └─ second "--": end of options for the inner "npm test -w server"
│                   └──── first "--": end of options for the outer "npm run test:server"
└──────────────────────── outer npm
```

```mermaid
flowchart LR
    A["npm run test:server -- -- --reporter=junit ..."] -->|first -- consumed| B["npm test -w server -- --reporter=junit ..."]
    B -->|second -- consumed| C["vitest run --reporter=junit ..."]
```

With a single `--`, the inner npm would receive `--reporter=...` as its own option and Vitest
would never see it. The comment above the step in `ci.yml` documents this.

Playwright does not need forwarding: its reporters are fixed in the configuration file
(section 8), so `npm run test:e2e` is unchanged from Module 06.

Local equivalent (same flags, from the repository root):

```bash
npm run test:server -- -- --reporter=default --reporter=junit --outputFile.junit=../reports/results/junit-server.xml
npm run test:web -- -- --reporter=default --reporter=junit --outputFile.junit=../reports/results/junit-web.xml
```

## 13. Pipeline architecture and job dependencies

```mermaid
flowchart TD
    PR[pull_request: opened / synchronize / reopened] --> WF[Continuous Integration<br/>permissions: contents read<br/>concurrency: ci-pr-number]

    subgraph CHECKS[Job: checks · ubuntu-latest · 15 min]
        C1[Checkout] --> C2[Node.js 20 + npm cache]
        C2 --> C3[npm ci<br/>id: install]
        C3 --> C4[Type-check backend<br/>id: typecheck]
        C3 --> C5[Type-check and build frontend<br/>id: build]
        C3 --> C6[Backend tests + JUnit<br/>id: server_tests]
        C3 --> C7[Frontend tests + JUnit<br/>id: web_tests]
        C4 & C5 & C6 & C7 --> C8[Upload JUnit reports<br/>if !cancelled · 14 days]
        C8 --> C9[Write execution summary<br/>GITHUB_STEP_SUMMARY]
    end

    subgraph E2E[Job: e2e · ubuntu-latest · 20 min]
        E1[Checkout] --> E2[Node.js 20 + npm cache]
        E2 --> E3[npm ci]
        E3 --> E4[Install Chromium + deps]
        E4 --> E5[npm run test:e2e<br/>id: e2e_tests]
        E5 --> E6[Upload Playwright reports<br/>if !cancelled · 14 days]
        E6 --> E7[Write execution summary<br/>GITHUB_STEP_SUMMARY]
    end

    WF --> CHECKS
    CHECKS -->|needs: checks · only on success| E2E
    CHECKS --> BP{Branch protection on main<br/>required: checks + e2e}
    E2E --> BP
    BP -->|both success| M[Merge allowed]
    BP -->|otherwise| X[Merge blocked]
```

The validation steps run sequentially on the runner; the diagram shows that they all depend only
on `install`, not on each other.

Dependency rules:

| Condition | `checks` | `e2e` |
| --- | --- | --- |
| All validations pass | success | runs |
| Any validation fails | failure | skipped (`needs: checks`) |
| `npm ci` fails | failure (validations skipped) | skipped |
| Newer commit pushed | cancelled | cancelled or not started |

`e2e` has no `if:` on `Run end-to-end tests`: it is the only validation in that job, so the default
`success()` condition is enough. Its upload and summary steps use `!cancelled()` so they also run
after an E2E failure.

## 14. GitHub branch protection configuration

Configured in **Settings → Branches → Branch protection rules** for `main`:

| Setting | Value | Effect |
| --- | --- | --- |
| Protected branch | `main` | Rule applies to `main` only |
| Require a pull request before merging | Enabled | No direct pushes; every change goes through a PR and therefore through CI |
| Require approvals | Disabled | No human review is required (single-maintainer bootcamp repository) |
| Require status checks to pass before merging | Enabled | Merge waits for the selected checks |
| Required checks | `checks`, `e2e` | Both jobs must report `success` |
| Require branches to be up to date before merging | Enabled | The PR must contain the latest `main`, so the checks validated the current base |
| Do not allow bypassing the above settings | Enabled | Administrators are subject to the same rules |
| Allow force pushes | Disabled | History of `main` cannot be rewritten |
| Allow deletions | Disabled | `main` cannot be deleted |

```mermaid
flowchart LR
    Dev[Push to feature branch] --> PRo[Pull request to main]
    PRo --> CI[ci.yml: checks, e2e]
    CI --> Rule{Required checks success<br/>and branch up to date?}
    Rule -->|yes| Merge[Merge enabled]
    Rule -->|no| Block[Merging is blocked]
    Direct[Direct push / force push / delete main] -.->|rejected| Main[(main)]
    Merge --> Main
```

## 15. Controlled Fault Injection

### Why two pull requests

| | PR #7 (official) | PR #8 (experimental) |
| --- | --- | --- |
| Source | `bootcamp/module-07-quality-gates` | `bootcamp/m07-fault-injection` |
| Target | `bootcamp/module-06-github-actions` | `main` |
| Purpose | Permanent Module 07 implementation | Demonstrate merge blocking and recovery |
| Contains | `833a53c` (reporting and quality gates) | `833a53c` + `88290eb` (fault) + `9b4b83f` (revert) |
| Subject to branch protection | No (target is not `main`) | Yes |

- The bootcamp branches are stacked: each module targets the previous module's branch, so PR #7
  must target `bootcamp/module-06-github-actions` to show only the Module 07 change.
- Branch protection is configured on `main`. A merge block can only be observed on a pull request
  whose target is `main`, so a separate PR was needed.
- Keeping the intentional failure and its revert out of the official branch means the permanent
  history of PR #7 contains only the real implementation.

### What was injected

The failure was introduced **in the workflow, not in the application or its tests**. Commit
`88290eb` (`test: inject controlled quality gate failure`) added one step at the end of the
`checks` job, after the summary step:

```diff
@@ -138,6 +138,11 @@ jobs:
           fs.appendFileSync(e.GITHUB_STEP_SUMMARY, md);
           EOF

+      - name: Controlled quality gate failure
+        run: |
+          echo "::error::Intentional quality gate failure"
+          exit 1
+
   e2e:
     name: e2e
     needs: checks
```

Why this approach:

- The application code, tests and contracts stayed untouched, so the real test suites still ran
  and passed. The experiment isolates the gate's behaviour from the code's behaviour.
- A failing test would also have worked, but would have required changing a test, which the
  project rules forbid for this purpose.
- The failure is deterministic: it always fails, independently of timing or environment.

### Why the JUnit reports show successful tests while the workflow fails

The injected step runs **after** the tests, the JUnit upload and the summary. The tests themselves
passed (215 backend, 178 frontend), so the JUnit files correctly record 0 failures. JUnit XML
describes **test results**, not the **job result**. The job fails only because the extra step
exits with code 1.

For the same reason, the `checks` execution summary lists only the five validation steps it knows
about; the injected step has no `id` and is not in that table. The failure is visible in the job
status, the step log and the error annotation, not in the summary table.

### Why a skipped `e2e` does not independently guarantee merge blocking

When `checks` fails, `e2e` is skipped because of `needs: checks`. GitHub treats a job **skipped by
a condition** as not blocking for a required status check: a skipped required check does not, on
its own, prevent a merge. The block in run 50081451695 came from `checks` reporting `failure`.

This is why **both** jobs are required. If only `e2e` were required, a failure in `checks` would
skip `e2e` and the gate would not be reliable. Requiring `checks` covers that case; requiring `e2e`
covers E2E failures when `checks` passes.

```mermaid
sequenceDiagram
    participant Dev as Developer
    participant GH as GitHub PR #8
    participant CI as ci.yml
    participant BP as Branch protection (main)

    Dev->>GH: push 88290eb (fault injection)
    GH->>CI: pull_request synchronize → run 50081451695
    CI->>CI: checks: tests pass (215 + 178), JUnit uploaded
    CI->>CI: Controlled quality gate failure → exit 1
    CI-->>GH: checks = failure, e2e = skipped
    GH->>BP: evaluate required checks
    BP-->>GH: Merging is blocked due to failing merge requirements
    Dev->>Dev: git revert --no-edit 88290eb → 9b4b83f
    Dev->>GH: push 9b4b83f
    GH->>CI: run 50082067689
    CI-->>GH: checks = success, e2e = success (136 expected)
    GH->>BP: evaluate required checks
    BP-->>GH: merge button enabled
```

## 16. Exit codes and error annotations

GitHub Actions decides a step's result from its exit code:

| Exit code | Step | Job |
| --- | --- | --- |
| `0` | `success` | Continues |
| Non-zero | `failure` | Marked failed; later steps without an `if:` are skipped |

`run` steps use `bash -e` on Ubuntu, so the first failing command ends the step with its exit
code. `tsc`, `vite build`, Vitest and Playwright all return a non-zero code on errors or failed
tests.

**Workflow commands** written to standard output create annotations on the run page:

```bash
echo "::error::Intentional quality gate failure"
exit 1
```

| Command | Annotation level |
| --- | --- |
| `::error::message` | Error |
| `::warning::message` | Warning |
| `::notice::message` | Notice |

An annotation does **not** fail a step by itself; `::error::` only explains. The `exit 1` is what
fails the step. Combining both gives a failure with a clear, searchable reason instead of a bare
non-zero exit code.

## 17. Recovery using `git revert`

The failure was removed with:

```bash
git revert --no-edit 88290eb
git push
```

This created commit `9b4b83f` (`Revert "test: inject controlled quality gate failure"`), which
removes exactly the five lines added by `88290eb`. Pushing it to the PR branch triggered the
`synchronize` event and run 50082067689.

| Option | History | Safe on shared branches | Used |
| --- | --- | --- | --- |
| `git revert` | Adds a new commit that undoes the change; both stay visible | Yes | Yes |
| `git reset` + force push | Rewrites history; the faulty commit disappears | No | No |
| Manual edit + new commit | Works, but the link to the reverted commit is lost | Yes | No |

`git revert` keeps an auditable record of the failure and the recovery, needs no force push (which
is disabled on `main` and is generally a bad practice on a branch under review), and restores the
workflow byte-for-byte to the reviewed version.

## 18. Real execution evidence

### Successful execution — PR #7

[Run 50078919767](https://github.com/miguelmuuklabs/bookmarks/actions/runs/50078919767) ·
[PR #7](https://github.com/miguelmuuklabs/bookmarks/pull/7)

| Item | Result |
| --- | --- |
| Source → target | `bootcamp/module-07-quality-gates` → `bootcamp/module-06-github-actions` |
| `checks` | success, 36 seconds |
| `e2e` | success, 2 minutes 6 seconds |
| Backend tests | **215 passed** |
| Frontend tests | **178 passed** |
| Playwright tests | **136 passed** |
| Total | **529 passed** |
| Artifacts | 2 |

### Controlled failure — PR #8

[Run 50081451695](https://github.com/miguelmuuklabs/bookmarks/actions/runs/50081451695) ·
[PR #8](https://github.com/miguelmuuklabs/bookmarks/pull/8)

| Item | Result |
| --- | --- |
| Source → target | `bootcamp/m07-fault-injection` → `main` |
| Commit | `88290eb` |
| Backend tests | 215 passed |
| Frontend tests | 178 passed |
| `checks` | **failure** (injected step, exit code 1) |
| `e2e` | **skipped** |
| Artifacts | 1 (JUnit only) |
| Total duration | 27 seconds |
| Merge | **Blocked** — "Merging is blocked due to failing merge requirements." |

### Recovery — PR #8

[Run 50082067689](https://github.com/miguelmuuklabs/bookmarks/actions/runs/50082067689) ·
[PR #8](https://github.com/miguelmuuklabs/bookmarks/pull/8)

| Item | Result |
| --- | --- |
| Commit | `9b4b83f` (revert of `88290eb`) |
| `checks` | success |
| `e2e` | success |
| Playwright | 136 expected, 0 unexpected, 0 flaky, 0 skipped |
| Artifacts | 2 |
| Total duration | 2 minutes 12 seconds |
| Merge button | **Enabled** |

### Comparison

| | Run 50078919767 | Run 50081451695 | Run 50082067689 |
| --- | --- | --- | --- |
| PR | #7 | #8 | #8 |
| `checks` | success | failure | success |
| `e2e` | success | skipped | success |
| Artifacts | 2 | 1 | 2 |
| Merge into target | Not protected | Blocked | Enabled |

### Node.js runtime deprecation warnings

The runs show GitHub deprecation warnings about the Node.js runtime used to execute the `@v4`
actions (`actions/checkout@v4`, `actions/setup-node@v4`, `actions/upload-artifact@v4`). Two
different Node.js installations are involved:

| | Actions runtime | Project runtime |
| --- | --- | --- |
| What it is | The Node.js that GitHub uses to run the JavaScript code of an action | The Node.js installed by `setup-node` for `npm`, `tsc`, Vitest, Playwright and the summary scripts |
| Controlled by | The action's own `runs.using` setting (its major version) | `node-version: 20` in `ci.yml` |
| Affected by the warning | Yes | No |

The warning did not change any job result. Resolving it means moving to newer major versions of
the actions; that is a follow-up task and was not part of this module (`ci.yml` was not modified
for it).

### Evidence provenance

| Evidence | Source |
| --- | --- |
| Workflow content, step IDs, reporters, retention | `.github/workflows/ci.yml` in this repository |
| Fault injection diff (`88290eb`) and revert (`9b4b83f`) | Local Git history (`git show`) |
| `main` is an ancestor of `bootcamp/m07-fault-injection` | `git merge-base --is-ancestor` |
| Test counts, statuses, durations, artifact counts, merge messages | GitHub pull request and Actions pages, as recorded during the module |
| Branch protection settings | GitHub repository settings, as recorded during the module |

## 19. Security considerations and limitations

**Security**

- `permissions: contents: read`: the `GITHUB_TOKEN` cannot push, comment or publish.
- No secrets are defined or used.
- The `pull_request` event (not `pull_request_target`) runs fork PRs without write access or
  secrets.
- Summary scripts receive GitHub context values through `env:` and a quoted heredoc, preventing
  script injection through expression interpolation.
- `npm ci` and `npx --no` install only locked dependency versions.
- E2E tests use a temporary database; artifacts contain only data created by the tests.
- Artifacts expire after 14 days, limiting how long reports, traces and screenshots are stored.
- Branch protection with "Do not allow bypassing" applies the gate to administrators too; force
  pushes and deletion of `main` are disabled.

**Limitations**

- Branch protection lives in repository settings, not in code. It is not versioned, not reviewed
  through pull requests, and can be changed by an administrator.
- Required checks are matched by job name; renaming `checks` or `e2e` breaks the rule until it is
  updated.
- A skipped required job does not block a merge by itself (section 15); the gate relies on
  `checks` also being required.
- No approvals are required, so the gate is fully automated, without human review.
- The `checks` summary does not list steps without an `id`, such as the injected failure step.
- Actions are pinned to major tags (`@v4`), not commit SHAs, and run on a deprecated Node.js
  runtime (section 18).
- Only Linux and Chromium are tested. There is no linter, coverage threshold or dependency audit.
- The workflow runs only on pull requests, not on `push` to `main`.
- Durations come from the GitHub UI and depend on runner load and cache state; they are not
  benchmarks.
- **Artifacts were not downloaded or inspected.** Their existence and count were observed on the
  run pages; their contents were not verified as part of this module.
- After 14 days the artifact links in section 18 no longer resolve to downloadable files.
- Whether PR #8 was merged or closed after recovery is not part of the recorded evidence.

## 20. Step-by-step reproduction guide

1. **Add step IDs** to `npm ci` (`install`), both type-check/build steps (`typecheck`, `build`),
   both unit test steps (`server_tests`, `web_tests`) and the E2E step (`e2e_tests`) (section 11).
2. **Enable JUnit output** in the unit test steps using double `--` forwarding (sections 7, 12):

   ```yaml
   run: npm run test:server -- -- --reporter=default --reporter=junit --outputFile.junit=../reports/results/junit-server.xml
   ```

3. **Upload the JUnit reports** with `actions/upload-artifact@v4`, `if: ${{ !cancelled() }}`, a
   name that includes the PR number and run attempt, `if-no-files-found: warn` and
   `retention-days: 14` (section 9).
4. **Add the execution summary steps** to both jobs, passing values through `env:` and appending
   Markdown to `$GITHUB_STEP_SUMMARY` (section 10).
5. **Validate locally** from the repository root (optional, Node.js 20+):

   ```bash
   npm ci
   npx --no -- tsc -p server/tsconfig.json
   npm run build -w web
   npm run test:server -- -- --reporter=default --reporter=junit --outputFile.junit=../reports/results/junit-server.xml
   npm run test:web -- -- --reporter=default --reporter=junit --outputFile.junit=../reports/results/junit-web.xml
   ```

6. **Open the official PR** and confirm on the run's Summary page: both jobs green, two summaries,
   two artifacts.
7. **Configure branch protection** for `main` with the settings in section 14. Required checks can
   only be selected after they have reported at least once in the repository.
8. **Inject a controlled failure** on a separate branch based on the implementation, with a PR to
   `main`:

   ```bash
   git switch -c bootcamp/m07-fault-injection
   # add the "Controlled quality gate failure" step at the end of the checks job (section 15)
   git commit -am "test: inject controlled quality gate failure"
   git push -u origin bootcamp/m07-fault-injection
   ```

9. **Verify the block**: `checks` fails, `e2e` is skipped, one artifact, and the PR shows
   "Merging is blocked due to failing merge requirements."
10. **Recover**:

    ```bash
    git revert --no-edit <fault-commit-sha>
    git push
    ```

11. **Verify recovery**: both jobs succeed, two artifacts, Playwright summary
    `136 / 0 / 0 / 0`, merge button enabled.
12. Optionally, inspect runs from the terminal with the GitHub CLI:

    ```bash
    gh run list --branch bootcamp/m07-fault-injection
    gh run view <run-id>
    gh run download <run-id> --dir <empty-folder>
    ```

## 21. Final deliverables and conclusions

**Deliverables**

| Deliverable | Location |
| --- | --- |
| Quality gate workflow | `.github/workflows/ci.yml` (commit `833a53c`) |
| Official implementation PR | [PR #7](https://github.com/miguelmuuklabs/bookmarks/pull/7) |
| Fault injection and recovery PR | [PR #8](https://github.com/miguelmuuklabs/bookmarks/pull/8) |
| Successful run | [50078919767](https://github.com/miguelmuuklabs/bookmarks/actions/runs/50078919767) |
| Blocked run | [50081451695](https://github.com/miguelmuuklabs/bookmarks/actions/runs/50081451695) |
| Recovery run | [50082067689](https://github.com/miguelmuuklabs/bookmarks/actions/runs/50082067689) |
| Branch protection on `main` | Repository settings (section 14) |
| Technical documentation | `docs/bootcamp/module-07-quality-gates.md` |

**Conclusions**

- The pipeline now produces evidence, not just a red or green icon: JUnit XML, Playwright HTML and
  JSON reports, 14-day artifacts and a per-job execution summary.
- With `checks` and `e2e` required on `main`, a failed validation prevents the merge; this was
  demonstrated with a real run, not assumed.
- The fault injection showed that the job result and the test results are separate facts: all 393
  unit tests passed, and the gate still blocked the merge because the job failed.
- Requiring both jobs is necessary because a skipped job does not block a merge on its own.
- `git revert` restored the gate to green without rewriting history, leaving an auditable trail of
  the failure and its recovery.
- Remaining gaps — SHA-pinned actions, the deprecated actions runtime, settings stored outside the
  repository, and unverified artifact contents — are documented as follow-up work.
