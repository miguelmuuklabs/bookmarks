---
name: code-change-analysis
description: Analyzes staged, unstaged and branch-committed changes with git diff against the project context in CLAUDE.md. Reports affected components, risks with severity, and recommended tests. Use before reviewing, committing or opening a pull request.
argument-hint: "[base-ref]"
allowed-tools: Read, Grep, Glob, Bash(git status:*), Bash(git diff:*), Bash(git log:*), Bash(git show:*), Bash(git merge-base:*), Bash(git rev-parse:*), Bash(git ls-files:*)
---

# Code change analysis

## Base reference

- Optional argument: `$ARGUMENTS`. If it is empty, use `main` as `<base>`.
  Otherwise use the argument as `<base>`.
- Verify it with `git rev-parse --verify <base>`. If that fails, report
  the error and stop. Do not fall back to another reference.

## Read-only mode

- Never edit, create or delete files, including code, contracts, specs,
  tasks and reports.
- Run only the read-only git commands listed in `allowed-tools`.
- Never run commands that change the repository or the working tree
  (commit, add, stash, checkout, reset, restore, merge, rebase, push).
  Do not pass `--output` to git diff.
- Do not run tests or builds. Recommend them instead.

## Procedure

1. Use CLAUDE.md, which is already in context, for the layout, invariants
   and commands. Do not restate it in the report; cite the rule a
   finding relates to.
2. Collect every change:
   - `git status --short`
   - Unstaged changes: `git diff`
   - Staged changes: `git diff --cached`
   - Branch commits: `git log --oneline <base>..HEAD` and
     `git diff <base>...HEAD`
   - Untracked files: `git ls-files --others --exclude-standard`. Use Read
     only on relevant files: source, tests, specs, tasks, contracts and
     config. Skip generated output, build artifacts, reports, databases
     and binaries, and list them as skipped.
   Label every finding with its source (unstaged, staged, untracked or
   commit SHA).
   If a section is empty, say so in the report.
3. Map each changed file to a component (backend, frontend, persistence,
   contracts, shared types, specs/tasks, tests, e2e, tooling/config).
4. Read additional sources only when the diff touches them:
   - API behavior or schemas: contracts/openapi.yaml and contracts/types.ts.
   - Feature behavior: the matching spec in specs/ and brief in tasks/.
   - Covered code: tests next to it, in web/src/ or in tests/e2e/.
5. Compare the diff with those sources. Flag contract drift, edits to
   contracts/ outside the architect role, non-idempotent migrations and
   behavior changes that have no test.

## Severity

- **Critical**: breaks the contract, loses or corrupts data, or breaks
  compatibility with existing databases.
- **High**: functional bug, missing validation, or a contract or
  shared-type change that is inconsistent with the rest of the code.
- **Medium**: missing or weak tests, or a type or naming inconsistency.
- **Low**: style, or a refactor unrelated to the task.

## Evidence rules

- Each finding cites `path:line` from the diff or from a file that was read.
- Mark claims that could not be checked as **Unverified**.
- If the spec and the contract conflict, list it under Open questions and
  recommend recording it in tasks/blocked.md. Do not write to that file.

## Report format

Always use exactly these sections in this order. Write "None" in an
empty section.

```
## Change analysis: <branch> vs <base>

### Summary
<2–4 sentences: scope, overall risk (Critical/High/Medium/Low)>

### Changes analyzed
| Source | Files | Commits |

### Affected components
| Component | Files | Change type |

### Risks
| # | Severity | Finding | Evidence | Source |

### Recommended tests
| Level (server/web/e2e) | Scenario | Existing test or new | Command |

### Open questions
- <question> (evidence)
```
