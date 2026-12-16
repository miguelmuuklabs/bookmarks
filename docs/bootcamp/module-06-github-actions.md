# Module 06 – GitHub Actions & Pipeline Fundamentals

## 1. Objective

Add a Continuous Integration (CI) pipeline to the bookmarks repository with GitHub Actions.
Every pull request must be validated automatically: dependency installation, TypeScript type
checking, the frontend build, backend and frontend unit tests, and the Playwright end-to-end
suite. The pipeline is defined in a single file, `.github/workflows/ci.yml`, and was validated
on Pull Request **#6**.

## 2. Continuous Integration fundamentals

Continuous Integration means that every change is built and tested automatically, in a clean
environment, before it is merged. In this repository it gives:

- **Reproducibility**: each run starts on a fresh virtual machine and installs dependencies from
  `package-lock.json`, so "works on my machine" differences show up early.
- **Fast feedback**: the result is shown on the pull request as a check for each job.
- **A quality gate**: a pull request with failing type checks or tests shows a failed check.
- **Shared evidence**: logs and Playwright reports are kept on GitHub, not on one laptop.

CI complements the local workflow in `CLAUDE.md` (run the relevant tests before claiming a task
is done); it does not replace it.

## 3. GitHub Actions architecture

| Concept | Meaning in this repository |
| --- | --- |
| Workflow | `.github/workflows/ci.yml`, named `Continuous Integration` |
| Event | `pull_request` (`opened`, `synchronize`, `reopened`) |
| Job | `checks` and `e2e` |
| Runner | GitHub-hosted `ubuntu-latest` virtual machine, one per job |
| Step | A shell command (`run`) or a reusable action (`uses`) |
| Action | `actions/checkout@v4`, `actions/setup-node@v4`, `actions/upload-artifact@v4` |
| Artifact | Playwright reports and failure traces uploaded by `e2e` |

```mermaid
flowchart TD
    PR[Pull request event<br/>opened / synchronize / reopened] --> WF[Workflow: Continuous Integration<br/>permissions: contents read<br/>concurrency: ci-pr-number]

    subgraph CHECKS[Job: checks · ubuntu-latest · 15 min]
        C1[Checkout repository] --> C2[Set up Node.js 20 + npm cache]
        C2 --> C3[npm ci]
        C3 --> C4[Type-check backend<br/>tsc -p server/tsconfig.json]
        C4 --> C5[Type-check and build frontend<br/>npm run build -w web]
        C5 --> C6[Backend tests<br/>npm run test:server]
        C6 --> C7[Frontend tests<br/>npm run test:web]
    end

    subgraph E2E[Job: e2e · ubuntu-latest · 20 min]
        E1[Checkout repository] --> E2[Set up Node.js 20 + npm cache]
        E2 --> E3[npm ci]
        E3 --> E4[Install Chromium + system deps]
        E4 --> E5[npm run test:e2e<br/>servers on 3001, 3002, 5173]
        E5 --> E6[Upload Playwright artifacts<br/>retention 14 days]
    end

    WF --> CHECKS
    CHECKS -->|needs: checks, only on success| E2E
    CHECKS --> R[Check results on the pull request]
    E2E --> R
```

## 4. YAML configuration fundamentals

A workflow is a YAML document. The rules that matter in `ci.yml`:

- **Indentation defines structure**: two spaces per level; tabs are not allowed.
- **Mappings** (`key: value`) describe settings such as `runs-on: ubuntu-latest`.
- **Sequences** (`- item`) describe ordered lists, such as the `steps` of a job.
- **Block scalars** (`|`) keep line breaks, used here for a multi-line `path` list.
- **Expressions** (`${{ ... }}`) are evaluated by GitHub, not by the shell, for example
  `${{ github.event.pull_request.number }}`.
- **Comments** (`#`) explain non-obvious decisions directly in the workflow.

```yaml
          path: |
            playwright-report/
            reports/results/playwright.json
            test-results/
```

## 5. Workflows, triggers and events

```yaml
name: Continuous Integration

on:
  pull_request:
    types: [opened, synchronize, reopened]
```

- `opened`: a new pull request is created.
- `synchronize`: new commits are pushed to the pull request branch.
- `reopened`: a closed pull request is reopened.

The workflow does not run on `push` to branches, on a schedule or manually. It only validates
pull requests. For `pull_request` events, GitHub checks out a merge commit of the head branch
into the base branch, so the pipeline tests the result of the merge.

## 6. Jobs, steps and runners

```yaml
jobs:
  checks:
    name: checks
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
```

- **Jobs** run on separate runners. They share no files; each one checks out the code and
  installs dependencies again.
- **Steps** run in order inside one job and share its file system and working directory.
- **Runner**: `ubuntu-latest` is a GitHub-hosted Linux machine. The project's E2E setup is
  documented for macOS/Linux, so Linux is the supported platform for Playwright.
- **`timeout-minutes`** stops a hung job: 15 minutes for `checks`, 20 for `e2e` (browser install
  and three web servers make it slower).

## 7. Reusable actions: `uses`, `with` and `run`

```yaml
      - name: Set up Node.js 20 with npm cache
        uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm

      - name: Install dependencies
        id: install
        run: npm ci
```

| Keyword | Purpose |
| --- | --- |
| `uses` | Runs a published action, pinned to a major version tag (`@v4`) |
| `with` | Passes inputs to that action (`node-version`, `cache`, `path`, ...) |
| `run` | Runs a shell command on the runner (`bash` on Ubuntu) |
| `id` | Names a step so later steps can read its `outcome` |

The workflow uses three official actions: `actions/checkout` (clone the repository),
`actions/setup-node` (install Node.js and configure the npm cache) and
`actions/upload-artifact` (store files after the run).

## 8. Environment variables and secrets

The workflow defines **no custom environment variables and uses no secrets**. It relies on:

- **`CI=true`**, set automatically by GitHub-hosted runners. The Playwright configuration reads it:

  ```ts
  forbidOnly: !!process.env.CI,
  ```

  A test left with `test.only` therefore fails the run instead of silently skipping the rest.
- **`PORT` and `DB_PATH`**, set by `tests/e2e/playwright.config.ts` for each web server, not by
  the workflow. The E2E database lives in a temporary directory, never in `data.db`.
- **GitHub context values** such as `github.event.pull_request.number` and `github.run_attempt`,
  used in expressions.

No secret is needed because the tests use local servers and a temporary SQLite database. If one is
added in the future, it should be read from `${{ secrets.NAME }}` and never written to the YAML.

## 9. `GITHUB_TOKEN` and workflow permissions

```yaml
permissions:
  contents: read
```

GitHub creates a short-lived `GITHUB_TOKEN` for each run. `actions/checkout` uses it to clone the
repository. The `permissions` block applies the **principle of least privilege**: the token can only
read repository contents. Every permission that is not listed (issues, pull requests, packages,
deployments, ...) is set to `none`, so the workflow cannot write to the repository, comment on the
pull request or publish anything.

## 10. Dependency installation and npm caching

```yaml
        with:
          node-version: 20
          cache: npm
```

- `npm ci` installs the exact versions in `package-lock.json` for both workspaces (`server` and
  `web`), and fails if the lock file and `package.json` disagree.
- `cache: npm` makes `actions/setup-node` cache the npm download cache (`~/.npm`), keyed on the
  hash of `package-lock.json`. `node_modules` itself is not cached; `npm ci` always rebuilds it.
- The cache key changes when the lock file changes, so a dependency update cannot reuse stale
  packages.

## 11. Concurrency management

```yaml
concurrency:
  group: ci-pr-${{ github.event.pull_request.number }}
  cancel-in-progress: true
```

All runs for the same pull request share one concurrency group. When a new commit is pushed while
a run is still in progress, the older run is cancelled and only the newest commit is validated.
Different pull requests use different groups and do not cancel each other.

## 12. Job dependencies and execution flow

```yaml
  e2e:
    name: e2e
    needs: checks
```

- `checks` runs first: type checks, build and unit tests are fast and cheap.
- `e2e` declares `needs: checks`, so it starts only if `checks` succeeds. If `checks` fails, `e2e`
  is skipped and no runner time is spent installing Chromium.
- Inside `checks`, the four validation steps share one condition:

  ```yaml
        if: ${{ !cancelled() && steps.install.outcome == 'success' }}
  ```

  By default a step is skipped after a failing step. This condition lets every validation run even
  when an earlier one failed (for example, a type error in the backend does not hide frontend test
  results), but only if `npm ci` succeeded, and never after the run was cancelled. Any failing step
  still marks the job as failed.

## 13. Static analysis and TypeScript validation

```yaml
      # TypeScript is locked in package-lock.json (server devDependency, hoisted to the root).
      # server/tsconfig.json sets noEmit, so this only type-checks. --no forbids downloading tsc.
      - name: Type-check backend
        if: ${{ !cancelled() && steps.install.outcome == 'success' }}
        run: npx --no -- tsc -p server/tsconfig.json

      - name: Type-check and build frontend
        if: ${{ !cancelled() && steps.install.outcome == 'success' }}
        run: npm run build -w web
```

- **Backend**: `tsc` checks the server project without emitting files. `npx --no` makes the step
  fail instead of downloading an unlocked TypeScript version.
- **Frontend**: `npm run build -w web` type-checks the web project and then builds it with Vite, so
  a build-only failure (for example a broken import) is also detected.

Static analysis here means type checking only. No linter is configured in the project, so none
runs in CI.

## 14. Automated backend and frontend testing

```yaml
      - name: Run backend tests
        if: ${{ !cancelled() && steps.install.outcome == 'success' }}
        run: npm run test:server

      - name: Run frontend tests
        if: ${{ !cancelled() && steps.install.outcome == 'success' }}
        run: npm run test:web
```

- `test:server` runs Vitest and Supertest against `createApp(db)` with test databases.
- `test:web` runs Vitest with Testing Library in the jsdom environment.

These are the same commands documented in `CLAUDE.md`, so a local run and a CI run test the same
thing.

## 15. Playwright E2E execution

```yaml
      - name: Install Chromium and system dependencies
        run: npm run e2e:install -- --with-deps

      # The Playwright config starts its own servers on 3001, 3002 and 5173 and sets
      # PORT and DB_PATH itself, using a temporary database. CI=true enables forbidOnly.
      - name: Run end-to-end tests
        run: npm run test:e2e
```

- `--with-deps` installs Chromium together with the Linux system libraries it needs; a fresh
  runner does not have them.
- `tests/e2e/playwright.config.ts` starts three web servers: the main API on 3001, a legacy API on
  3002 (started from a pre-tags database to check migrations) and the Vite frontend on 5173.
- Each run uses a new temporary directory for its databases; the development database is never used.
- `workers: 1` and `fullyParallel: false` are kept because tests share bookmark state per server.
- `retries: 0`: a flaky test fails the run instead of being hidden by a retry.

## 16. Artifacts and report retention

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

| Setting | Purpose |
| --- | --- |
| `if: ${{ !cancelled() }}` | Upload also when E2E tests fail, which is when the reports matter most |
| `name` | Unique per pull request and run attempt, so re-runs do not collide |
| `path` | HTML report, JSON report, and traces/screenshots of failed tests |
| `if-no-files-found: ignore` | Do not fail the step if a folder is missing (for example no `test-results/` on a green run) |
| `retention-days: 14` | GitHub deletes the artifact after 14 days |

The artifact is uploaded by the workflow; its contents were **not downloaded or inspected** as part
of this module.

## 17. Error handling and exit codes

GitHub Actions decides success or failure from the **exit code** of each step:

- Exit code `0` → the step succeeds.
- Any non-zero exit code → the step fails, and so does the job.

`run` steps use `bash -e` on Ubuntu, so a failing command stops the step. `tsc`, `vite build`,
Vitest and Playwright all exit with a non-zero code on errors or failed tests, which is what turns
a broken change into a red check.

Failure handling in this workflow:

| Situation | Behaviour |
| --- | --- |
| `npm ci` fails in `checks` | Validation steps are skipped (`steps.install.outcome != 'success'`); job fails |
| One validation step fails | Remaining validation steps still run; job fails |
| `checks` fails | `e2e` is skipped (`needs: checks`) |
| E2E tests fail | Artifacts are still uploaded (`!cancelled()`); job fails |
| Run superseded by a new commit | Cancelled by `concurrency`; artifact upload is skipped |
| Job exceeds its timeout | Job is cancelled and reported as failed |

## 18. Local validation results

Run on the local development machine before opening the pull request:

| Check | Command | Result |
| --- | --- | --- |
| Backend type checking | `npx --no -- tsc -p server/tsconfig.json` | Passed |
| Frontend type checking and build | `npm run build -w web` | Passed |
| Backend tests | `npm run test:server` | **215 passed** |
| Frontend tests | `npm run test:web` | **178 passed** |

**CSS fix found during preparation.** While preparing the pipeline, a horizontal overflow of 5px
was detected at a 320px viewport width. It was fixed in `web/src/styles.css` with CSS Grid
adjustments: `grid-template-columns: minmax(0, 1fr)` instead of `1fr`, and `min-width: 0` on a grid
item, so grid columns cannot grow wider than the available space (commits `77641f2` and
`973ba9d`). **No tests and no assertions were modified**; the change was made only in the
application styles.

## 19. GitHub Actions validation results

| Item | Result |
| --- | --- |
| Pull Request | #6 |
| Automatic `pull_request` trigger | Validated |
| Runner | `ubuntu-latest` |
| Project Node.js version | 20 |
| Job `checks` | Passed |
| Job `e2e` | Passed |
| Playwright | **136 passed, 0 failed** |
| Total automated tests | **529 passed** (215 backend + 178 frontend + 136 E2E) |

**Node.js runtime warning for the v4 actions.** The run showed a GitHub deprecation warning about
the Node.js runtime used by the `@v4` actions (`actions/checkout@v4`, `actions/setup-node@v4`,
`actions/upload-artifact@v4`): those actions are executed on the Node.js 20 runtime, which GitHub
is retiring. This is a warning, not an error, and did not affect the job results. It concerns the
runtime **inside the actions**, not the Node.js 20 version that `setup-node` installs for the
project. Moving to newer major versions of the actions is a follow-up task and was not part of this
module (the workflow was not changed).

Execution times are not reported here because they were not recorded as part of the evidence.

## 20. Security considerations and limitations

**Security**

- `permissions: contents: read` limits the `GITHUB_TOKEN` to reading the repository.
- No secrets are defined or used.
- The `pull_request` event (not `pull_request_target`) runs fork pull requests without write access
  and without secrets.
- `npm ci` and `npx --no` install only locked dependency versions.
- E2E tests use a temporary database, isolated from any real data.

**Limitations**

- Actions are pinned to major tags (`@v4`), not commit SHAs. A tag can move, so SHA pinning would be
  stricter.
- The v4 actions run on a deprecated Node.js runtime (section 19).
- Only Linux and Chromium are tested; Windows, macOS, Firefox and WebKit are not.
- There is no linter, coverage threshold or dependency audit step.
- The workflow does not run on `push` to `main`; validation depends on changes arriving through pull
  requests.
- Required status checks (branch protection) are configured in the repository settings, not in the
  workflow, and were not part of this module.
- Uploaded artifacts were not downloaded or verified.

## 21. Steps to reproduce the implementation

1. Create `.github/workflows/ci.yml` with the `pull_request` trigger (`opened`, `synchronize`,
   `reopened`), `permissions: contents: read` and the per-PR `concurrency` group (sections 5, 9, 11).
2. Add the `checks` job on `ubuntu-latest`: checkout, `setup-node` with Node.js 20 and
   `cache: npm`, `npm ci` with `id: install`, then the backend type check, frontend build, backend
   tests and frontend tests, each guarded by `!cancelled() && steps.install.outcome == 'success'`
   (sections 6, 10, 12–14).
3. Add the `e2e` job with `needs: checks`: checkout, Node.js setup, `npm ci`,
   `npm run e2e:install -- --with-deps` and `npm run test:e2e` (section 15).
4. Add the `upload-artifact` step with `if: ${{ !cancelled() }}`, a unique name and
   `retention-days: 14` (section 16).
5. Validate locally from the repository root:

   ```bash
   npm ci
   npx --no -- tsc -p server/tsconfig.json
   npm run build -w web
   npm run test:server
   npm run test:web
   ```

6. Commit the workflow on a feature branch, push it and open a pull request.
7. Open the **Checks** tab of the pull request and confirm that `checks` and `e2e` both pass.
8. Push another commit to confirm that the `synchronize` event starts a new run and cancels the
   previous one if it is still running.
