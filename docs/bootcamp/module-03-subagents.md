# Module 03 — Specialized subagents: code-reviewer and test-engineer

This module walks through one practical case on branch
`bootcamp/module-03-subagents`, at commit `244866c`. Everything here
comes from that session. Where a result did not come from the main
session or its subagents, the text says so.

## 1. Objective

The goal was to show two specialized subagents working together under
one main session:

1. `code-reviewer` analyzes the uncommitted changes against `HEAD` and
   reports numbered findings with evidence.
2. The main session triages those findings, sets their severity, and
   chooses which ones to hand off.
3. `test-engineer` turns the chosen finding into a regression test. It
   proves the defect (RED) and does not fix it.
4. The defect is fixed outside the subagents, and the same test
   confirms the fix (GREEN).

## 2. Subagent responsibilities, tools and permissions

Both definitions are in `.claude/agents/`.

| | code-reviewer | test-engineer |
| --- | --- | --- |
| Definition | `.claude/agents/code-reviewer.md` | `.claude/agents/test-engineer.md` |
| Model | sonnet | sonnet |
| Tools | Read, Grep, Glob, Bash | Read, Write, Edit, Bash, Grep, Glob |
| Preloaded skill | `code-change-analysis` | none |
| Responsibility | Read-only analysis of code changes; numbered findings with evidence | Regression tests for findings passed to it; adds tests only |
| Must not | Create, edit or delete files; run tests, builds or npm; run git commands that change the repository | Edit application code, `/contracts`, `specs/`, CLAUDE.md or agent/skill definitions; modify, weaken, skip or delete existing tests; add dependencies; commit |
| Both | Must not delegate to other agents or tell the caller to start one | (same) |
| Output | `ID \| file:line \| severity \| defect \| evidence \| suggested regression test` | `ID \| test file:name \| level \| result \| classification`, plus the actual command output |

Severity scale in `code-reviewer.md`: `blocker / should-fix / nit /
needs-decision`. `test-engineer` handles only `blocker` and
`should-fix` rows.

### Tool permissions are not a security sandbox

The `tools` list and the written rules ("strictly read-only", "never
edit application code") control what the agent is offered and how it is
told to behave. They do not isolate it:

- `code-reviewer` has `Bash`. Only its instructions and the skill's
  `allowed-tools` patterns limit it to read-only git commands. The tool
  itself can run any shell command the session's permission settings
  allow.
- `test-engineer` has `Write`, `Edit` and `Bash`. Nothing in the tool
  layer stops it from editing `web/src/search.ts`. Only its instructions
  stop it.
- Both run in the same working tree and with the same OS user as the
  main session. They have no separate filesystem, container, network
  policy or credentials.

The real controls are the harness permission mode, permission
rules/hooks, and human review of the diff. In this session the main
session ran `git status --short` and `git diff --stat` after
`test-engineer` finished. That check confirmed `web/src/search.test.ts`
was the only new modified file.

## 3. Context isolation and task delegation

- Each subagent starts with a fresh context. It knows only its
  definition, its preloaded skill, project context such as CLAUDE.md,
  and the prompt the main session writes. It does not see the main
  conversation.
- The main session sees only each subagent's final report, not its
  intermediate tool output. The `code-reviewer` run took 8 tool uses
  (~23.7k subagent tokens, ~21 s). The `test-engineer` run took 5 tool
  uses (~20.1k subagent tokens, ~48 s). Only the reports entered the
  main context.
- The user asked that the analysis not be done in the main session.
  The main session delegated with the `Agent` tool
  (`subagent_type: code-reviewer`, then `subagent_type: test-engineer`).
- Neither subagent started another agent. The main session made every
  routing decision.

## 4. Collaboration workflow and findings handoff

```mermaid
sequenceDiagram
    actor U as User
    participant M as Main session
    participant CR as code-reviewer
    participant TE as test-engineer

    U->>M: Are code-reviewer and test-engineer available?
    M-->>U: Yes, both listed as agent types
    U->>M: Delegate analysis of current changes, base HEAD
    M->>CR: Agent(code-reviewer): analyze vs HEAD, no edits, no tests
    Note over CR: code-change-analysis skill<br/>read-only git + Read/Grep
    CR-->>M: Report: CR1 High, CR2 High, CR3 Medium, CR4 Low
    M-->>U: Full findings table, verbatim
    U->>M: Normalize CR1 as blocker, delegate only CR1
    Note over M: Severity normalization:<br/>CR1 High -> blocker
    M->>TE: Agent(test-engineer): findings table (CR1 row only)<br/>in its configured input format
    Note over TE: Append regression test to<br/>web/src/search.test.ts<br/>run npm run test:web (x2)
    TE-->>M: CR1 FAIL, confirmed-defect, 177 passed / 1 failed
    M->>M: git status / git diff --stat (verify scope)
    M-->>U: File, test code, real output
    Note over U,M: Defect fixed outside the subagents<br/>GREEN reported: 178 passed / 0 failed
```

Handoff rules:

1. `code-reviewer` returns its report to the main session only.
2. The main session shows it to the user unchanged.
3. The user decides which finding goes forward and at what severity.
   The main session applies that decision.
4. The main session rebuilds the row in the input format that
   `test-engineer.md` expects. It keeps the description and evidence
   word for word and adds explicit limits (file, no fixes, no commit).
5. `test-engineer` reports back to the main session, which checks the
   working tree before passing on the result.

## 5. Reuse of the code-change-analysis skill

`code-reviewer` does not carry its own analysis procedure. It preloads
the project skill `.claude/skills/code-change-analysis/SKILL.md` through
`skills: code-change-analysis` and follows that skill's procedure with
the base ref given by the caller (`HEAD`). The skill supplies:

- Base ref check: `git rev-parse --verify <base>`, with no fallback.
- Read-only git commands only, listed in `allowed-tools`: status, diff,
  log, show, merge-base, rev-parse, ls-files.
- No tests or builds. It recommends them instead.
- A report of affected components, risks with severity, and
  recommended tests.

The report shows the skill in use. `code-reviewer` ran
`git rev-parse --verify HEAD`, `git status --short`, `git diff`,
`git diff --cached`, `git ls-files --others --exclude-standard` and
`git log --oneline HEAD..HEAD`. It explained that it skipped
`git diff HEAD...HEAD` because that diff is empty when the base is
`HEAD`. It also read `web/src/search.ts`, `web/src/search.test.ts`,
`specs/search.md`, `contracts/openapi.yaml` and
`server/src/bookmarks.ts`.

There was a format mismatch. The skill's report format (a Risks table
with severities High/Medium/Low) took precedence over the output format
in `code-reviewer.md` (blocker/should-fix/...). That is why the main
session had to normalize severity (section 8).

## 6. Controlled defect introduced in web/src/search.ts

`code-reviewer` found one unstaged change before any analysis. It was a
one-line change in `matchesSearch` at `web/src/search.ts:20`:

```ts
// with the defect
const url = foldAscii(bookmark.url.split("#")[0]);
// as at HEAD
const url = foldAscii(bookmark.url);
```

This drops everything from the first `#` before matching. That breaks
`specs/search.md` D21 ("full URL searched exactly as stored") and the
contract v0.5.0 `search` parameter ("full stored `url`"). The server
searches the whole column (`server/src/bookmarks.ts:198`,
`url LIKE @s ESCAPE '\'`), so the client and server give different
answers.

## 7. Actual code-reviewer findings

Base ref: `HEAD` (`244866c`). Changes: unstaged `web/src/search.ts`
only. Nothing was staged or untracked, and there were no branch commits
against `HEAD`. The overall risk was High with a narrow impact.

| # | Severity | Finding | Evidence | Source |
| --- | --- | --- | --- | --- |
| CR1 | High | `matchesSearch` now drops everything from the first `#` in the URL before matching. This breaks D21 ("full URL searched exactly as stored") and the contract rule that the full stored `url` is searched. The server does not strip fragments, so the client and server disagree. Example: a bookmark with url `https://a.com/p#intro` and search `intro` matches on the server but not in the client. Search `#intro` or `#` fails in the client too. | web/src/search.ts:20 (`foldAscii(bookmark.url.split("#")[0])`). specs/search.md:35, 243 and 110. openapi.yaml `search` parameter: "full stored `url`". server/src/bookmarks.ts:198 (`url LIKE @s ESCAPE '\'` on the whole column). specs/search.md:116 says `#` is searched literally. | unstaged |
| CR2 | High | The user-visible effect is on create-while-searching (D22, D26). If the new bookmark matches only through its fragment, the client wrongly decides it does not match and clears the search. The server would have returned it. The spec says the client rule must be the same as the server's (spec lines 142 and 261). | web/src/search.ts:13-14 doc comment and :16-26. specs/search.md:138-142. | unstaged |
| CR3 | Medium | The change has no test, and the doc comment at search.ts:9-10 ("full url") is now false. No `#` was found in web/src/search.test.ts, so no existing test covers or guards fragments. | Grep for `#` in web/src/search.test.ts returned no matches. | unstaged |
| CR4 | Low | The change is unrelated to any visible task and has no spec or brief backing it. Spec line 88 excludes any URL transformation before matching. | specs/search.md:88. | unstaged |

Recommended tests:

| Level | Scenario | Existing or new | Command |
| --- | --- | --- | --- |
| web | `matchesSearch({url:"https://a.com/p#intro",title:"x",tags:[]}, "intro")` returns true, and so does `"#intro"`. The expected result follows D21. | new, in web/src/search.test.ts | `npm run test:web` |
| web | Component test: with a search active, create a bookmark whose match is only in the fragment. The search stays and the bookmark appears at the top (D22). | new | `npm run test:web` |
| server | Parity check: `GET /bookmarks?search=%23intro` returns the bookmark with url `...#intro`. Confirms the server searches the full URL. | new or existing search suite | `npm run test:server` |
| e2e | Create a bookmark with a fragment URL while searching for the fragment text. The list keeps the search. | new | `npm run test:e2e` |

- Suggested fix: revert the change.
- Open questions: none.
- Not checked: the report did not read all of `web/src/Bookmarks.tsx`
  to confirm every call site of `matchesSearch`, and said so.

## 8. Severity normalization performed by the main session

`code-reviewer` used the skill's High/Medium/Low scale. `test-engineer`
accepts only `blocker` and `should-fix` rows. Following the user's
instruction, the main session:

- changed CR1's severity from **High** to **blocker**;
- kept CR1's description and evidence word for word;
- built the single row in `test-engineer`'s input format
  (`ID | file:line | severity | defect | evidence | suggested regression test`),
  with `file:line = web/src/search.ts:20` and the web scenario from the
  recommended-tests table as the suggested test;
- did not send CR2, CR3 or CR4.

The prompt also said: write the test in `web/src/search.test.ts`,
change no application code or existing tests, do not fix the defect,
run `npm run test:web` and paste the real output, run a failing test
again, and do not commit or invoke other agents.

`test-engineer.md` says web tests go in `web/src/*.test.tsx`. The user
explicitly asked for the existing `web/src/search.test.ts`, and the
prompt said so.

## 9. CR1 regression test implemented by test-engineer

File changed: `web/src/search.test.ts`. A block was appended (9 lines)
and nothing else changed. The main session confirmed this with
`git diff --stat`.

```ts
describe("regression", () => {
  it("CR1: matchesSearch searches the full stored url, including the #fragment (D21)", () => {
    const b = bm("x", "https://a.com/p#intro");
    expect(matchesSearch(b, "intro")).toBe(true);
    expect(matchesSearch(b, "#intro")).toBe(true);
    expect(matchesSearch(b, "#")).toBe(true);
  });
});
```

The expected values come from `specs/search.md` D21 and the contract's
`search` parameter, not from the implementation.

## 10. RED: 177 passed, 1 failed

| ID | test file:name | level | result | classification |
| --- | --- | --- | --- | --- |
| CR1 | web/src/search.test.ts : "regression > CR1: matchesSearch searches the full stored url, including the #fragment (D21)" | web (Vitest) | FAIL on run 1 and on the re-run | confirmed-defect |

`npm run test:web` (tail, as reported by test-engineer):

```
 × regression > CR1: matchesSearch searches the full stored url, including the #fragment (D21)
   → expected false to be true // Object.is equality
 ✓ src/App.test.tsx (3 tests)
 ✓ src/Bookmarks.test.tsx (162 tests)
 FAIL src/search.test.ts > regression > CR1: ...
 AssertionError: expected false to be true // Object.is equality
   src/search.test.ts:98:39
 Test Files  1 failed | 2 passed (3)
      Tests  1 failed | 177 passed (178)
npm error Lifecycle script `test` failed with error:
npm error workspace web
```

Re-run (`npx vitest run src/search.test.ts` in the web workspace):
`Tests 1 failed | 12 passed (13)`. The failure is deterministic.

The first assertion failed (`intro` returned `false`). The `#intro` and
`#` assertions were not evaluated, because Vitest stops a test at its
first failed `expect`.

## 11. GREEN: 178 passed, 0 failed, 7.10 seconds

The defect was fixed outside the main session and the subagents. Per
its instructions, `test-engineer` did not fix it, and no agent edited
`web/src/search.ts`. When this document was written:

- `git status --short` showed only `M web/src/search.test.ts`;
- `web/src/search.ts` matched `HEAD` (`const url = foldAscii(bookmark.url);`).

The GREEN result is **178 passed, 0 failed, in 7.10 seconds**. The user
supplied this figure. No GREEN command output was captured in this
session, and the main session did not run the tests itself.

### What was not executed

- `npm run test:server` was **not** run. The server parity test
  recommended by `code-reviewer` was not written.
- `npm run test:e2e` (Playwright) was **not** run, and no E2E test was
  written. CLAUDE.md also notes that the README documents E2E support
  for macOS/Linux, and this session ran on Windows.
- `npm run build -w web` was not run.
- Only CR1 got a test. CR2 (component-level create-while-searching),
  CR3 and CR4 were not handed to `test-engineer`.

## 12. Lessons learned and limitations

**What worked**

- Separating the roles kept each agent focused. The reviewer could not
  "helpfully" fix the bug, and the test writer could not weaken the
  test to pass.
- Evidence-backed findings (file:line plus spec/contract clause) let
  `test-engineer` take expected values from D21 instead of from the
  code.
- The main session as the only router kept the user in control. The
  user picked CR1, set its severity, and decided not to invoke other
  agents.
- RED before GREEN proved the test detects the defect. A test that had
  only been seen passing would not prove that.
- Checking the working tree after delegating (`git status`,
  `git diff --stat`) is cheap and catches scope creep.

**Limitations**

- **Tool permissions and instructions are not a sandbox.** Read-only
  behavior and "tests only" are enforced by prompt instructions and the
  tool list, not by isolation. Both agents share the working tree,
  shell and OS user with the main session.
- **Severity scale mismatch.** The skill's High/Medium/Low output did
  not match the blocker/should-fix scale in `code-reviewer.md` and
  `test-engineer.md`, so manual normalization was needed. Aligning the
  skill and agent output formats would remove this step.
- **File location mismatch.** `test-engineer.md` says
  `web/src/*.test.tsx`, but the test went into `search.test.ts` because
  the user asked for it explicitly.
- **Partial assertion coverage in RED.** Only the first of the three
  assertions was seen failing.
- **Context loss at handoffs.** Each subagent gets only its prompt, and
  the main session gets only a summary. The main session cannot see
  what a subagent read or skipped beyond what the report says. One
  example is the unverified `Bookmarks.tsx` call sites.
- **Coverage gaps.** There was no server parity test, no component-level
  test for CR2, no E2E run, and GREEN was not observed directly by the
  main session.
- **Commit state.** Nothing was committed. CLAUDE.md forbids committing
  failing tests, so the regression test should be committed only
  together with, or after, the fix that makes it pass.
