# Module 04 – Hooks: automatic TypeScript validation

## Objective

Validate the frontend automatically each time Claude Code edits a TypeScript file in
`web/src/`. A Claude Code hook runs the check, so it does not depend on Claude remembering to run it.

## Claude Code execution lifecycle

Claude chooses a tool (for example `Edit`), and the harness runs it. When the tool
succeeds, the harness fires `PostToolUse` hooks that match the tool. The hook result
goes back to Claude before its next step. The harness runs the hooks; the model does not.

## PostToolUse event, Edit/Write matcher and settings.json

`PostToolUse` fires after a tool has finished. The matcher `Edit|Write` limits the hook to
the tools that change file contents. `.claude/settings.json` registers the hook:

```json
{ "hooks": { "PostToolUse": [ { "matcher": "Edit|Write", "hooks": [
  { "type": "command",
    "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/validate-code.mjs\"",
    "timeout": 120 } ] } ] } }
```

## Validation script responsibilities and stdin input

`.claude/hooks/validate-code.mjs` reads the hook event from stdin as JSON and takes
`tool_input.file_path` from it. It takes the project root from `CLAUDE_PROJECT_DIR`, or from
the event's `cwd` if that is unset. It then decides whether the file is in scope and runs
`npm exec -w web -- tsc --noEmit` from the repository root. Finally it separates TypeScript
errors from infrastructure failures and reports the result through stderr and its exit code.
Invalid JSON is an infrastructure error. An event without a file path exits 0.

## File scope and execution constraints

- In scope: `.ts` and `.tsx` files under `web/src/`. Any other file exits 0 at once.
- `tsc` has a 90 s internal timeout, which stays below the 120 s hook timeout.
- The command and its arguments are fixed literals; the script never modifies files.

## Exit codes 0, 1 and 2

| Code | Meaning | Effect |
| --- | --- | --- |
| 0 | Validation passed, or the file is out of scope | Silent for Claude |
| 1 | Infrastructure error (bad input, tsc could not run, timeout, no diagnostics) | Non-blocking; stderr is shown to the user |
| 2 | TypeScript reported `error TSxxxx` diagnostics | Blocking; stderr is sent to Claude |

## Windows and macOS compatibility design

- The hook is a Node.js script, not a shell script, so it does not depend on bash or PowerShell.
- `path.relative` output is changed to forward slashes before the scope check.
- On Windows, `npm` is `npm.cmd`, and Node 20+ needs `shell: true` to spawn it. The script
  enables the shell only on `win32`; `windowsHide` keeps a console window from opening.
- The exercise was run on Windows 11. The script was not run on macOS during this module.

## Exercise flow

```mermaid
flowchart TD
    A[Claude calls Edit on web/src/search.ts] --> B[Harness applies the edit]
    B --> C[PostToolUse fires, matcher Edit or Write]
    C --> D[validate-code.mjs reads JSON event from stdin]
    D --> E{.ts or .tsx file under web/src?}
    E -- No --> F[Exit 0, nothing reported]
    E -- Yes --> G[npm exec -w web -- tsc --noEmit]
    G --> H{Result}
    H -- No errors --> I[Exit 0, no message shown to Claude]
    H -- TS diagnostics --> J[Exit 2, diagnostics on stderr]
    H -- Infrastructure failure --> K[Exit 1, non-blocking error]
    J --> L[Harness sends the error to Claude]
    L --> M[Claude reports it; the edit stays on disk]
```

## Controlled TypeScript error and actual Hook execution

Before the exercise, an independent TypeScript validation finished with exit code 0.
Claude then used `Edit` to change line 20 of `web/src/search.ts`:

```ts
const url = foldAscii(bookmark.url);          // original
const url: number = foldAscii(bookmark.url);  // controlled error
```

Claude did not run TypeScript itself. The hook ran automatically and returned a blocking error:

```text
[validate-code] TypeScript validation FAILED after editing web/src/search.ts.
Run "npm exec -w web -- tsc --noEmit" from the repository root to reproduce.

src/search.ts(20,9): error TS2322: Type 'string' is not assignable to type 'number'.
src/search.ts(25,42): error TS2339: Property 'includes' does not exist on type 'number'.
```

## Detected errors TS2322 and TS2339

- **TS2322**: the error we introduced. `foldAscii` returns a `string`, which cannot be
  assigned to a variable declared as `number`.
- **TS2339**: a follow-on error. Because `url` is now a `number`, `url.includes(...)` fails.

`PostToolUse` detects and reports errors. It does not prevent or revert an edit: the
faulty line stayed in the file until a separate edit removed it.

## Application code restoration

Claude used `Edit` to restore the original line. After that edit the hook reported no error.
A successful run produces no message that Claude can see, so the result was confirmed
separately: a final independent TypeScript validation finished with exit code 0.
No application code changes remain.

## Lessons learned and limitations

- The harness runs hooks every time, so they enforce checks more reliably than written instructions.
- Exit code 2 is the only one that sends feedback to Claude, so it is reserved for real
  TypeScript diagnostics. Infrastructure problems use exit code 1, which does not block.
- No message is not proof of success. Confirm with an independent run.
- `PostToolUse` runs after the edit, so it cannot block it; use `PreToolUse` for that.
- The check covers the whole `web` workspace, so errors already present elsewhere also fail it.
- Only type checking was done. No unit, integration or E2E tests were run.
- Edits outside `web/src/` (for example `server/`) are not validated by this hook.
