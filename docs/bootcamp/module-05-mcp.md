# Module 05 – MCP: GitHub integration for remote PR review

## 1. Objective

Connect Claude Code to GitHub through the Model Context Protocol (MCP). The goal is to read
Issues and Pull Requests of `miguelmuuklabs/bookmarks` in read-only mode, and to review a PR
using the remote diff instead of local files.

## 2. MCP fundamentals

MCP is an open protocol that lets an AI application use external systems in a standard way.
A server exposes three kinds of capability:

- **Tools**: functions that the model can call (for example `list_pull_requests`).
- **Resources**: data that the client can read.
- **Prompts**: reusable prompt templates.

## 3. Client-server architecture

Claude Code is the host application. Its built-in MCP client opens a session with each
configured server. The GitHub MCP Server turns tool calls into GitHub API requests and returns
the results to Claude Code. Claude Code uses those results as data, not as instructions.

```mermaid
flowchart LR
    A[Claude Code] --> B[MCP Client]
    B -->|HTTP + PAT header| C[GitHub MCP Server]
    C --> D[GitHub API]
    D --> E[Repository Data<br/>Issues, PRs, commits, diffs]
    E --> C --> B --> A
    A --> F[Technical Review]
```

## 4. Native tools vs MCP tools

| Aspect | Native tools | MCP tools |
| --- | --- | --- |
| Examples | `Read`, `Edit`, `Grep`, `Bash` | `mcp__github__list_issues` |
| Source | Built into Claude Code | Provided by an external server |
| Reach | Local machine and working directory | Local or remote, depending on the server (here: GitHub, remote) |
| Naming | Plain name | `mcp__<server>__<tool>` |
| Loading | Always available | Discovered at runtime, loaded on demand |
| Permissions | Subject to Claude Code permission rules and prompts | Subject to server approval, permission rules and server-side limits |

MCP tools are not always remote. A server can run as a local process (for example over the
`stdio` transport) and act on the local machine. This module uses a remote HTTP server.
Native tools are not unrestricted either: `Bash`, `Edit` and `Write` are governed by Claude Code
permission modes, allow/deny rules and approval prompts.

## 5. Project-scoped configuration using `.mcp.json`

The server is declared in `.mcp.json` at the repository root (project scope), so anyone who
clones the repository gets the same configuration. The token is not stored in the file.
Claude Code expands `${GITHUB_PERSONAL_ACCESS_TOKEN}` from the environment when it starts.

```json
{
  "mcpServers": {
    "github": {
      "type": "http",
      "url": "https://api.githubcopilot.com/mcp/",
      "headers": {
        "Authorization": "Bearer ${GITHUB_PERSONAL_ACCESS_TOKEN}",
        "X-MCP-Toolsets": "repos,issues,pull_requests",
        "X-MCP-Readonly": "true"
      }
    }
  }
}
```

## 6. Configuration properties and HTTP headers

| Property / header | Purpose |
| --- | --- |
| `type: "http"` | Streamable HTTP transport to a remote server; no local process |
| `url` | Endpoint of the GitHub-hosted MCP server |
| `Authorization` | Bearer PAT, read from an environment variable |
| `X-MCP-Toolsets` | Limits the tool categories to `repos`, `issues` and `pull_requests`; does not by itself guarantee read-only access |
| `X-MCP-Readonly` | Server-side switch that removes every write tool |

Write access is restricted by the PAT permissions and by `X-MCP-Readonly`. `X-MCP-Toolsets`
only narrows which categories of tools are exposed; those categories still contain write tools
(for example creating issues or pull requests) unless read-only mode removes them.

## 7. Secure PAT creation and environment variable setup

1. GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens**.
2. Limit the token to the `miguelmuuklabs/bookmarks` repository and give it a short expiry.
3. Copy the token once and never paste it into files, prompts or commits.

The exercise used **Git Bash** on Windows. Set the variable without echoing the value
(`read -s` hides the input):

```bash
read -rsp "GitHub PAT: " GITHUB_PERSONAL_ACCESS_TOKEN

export GITHUB_PERSONAL_ACCESS_TOKEN

if [ -n "$GITHUB_PERSONAL_ACCESS_TOKEN" ]; then
  echo "GitHub token configured"
else
  echo "GitHub token missing"
fi
```

The check prints only whether the variable is set, never its value.

The variable is **temporary**: it exists only in the current Git Bash session and its child
processes. It is not written to any profile or file and disappears when the terminal is closed.

Start Claude Code **from the same terminal**, without closing it, so Claude Code inherits the
variable and can expand it in `.mcp.json`. A new terminal requires repeating these commands.

## 8. Required read-only repository permissions

| Permission | Access |
| --- | --- |
| Metadata | Read-only (mandatory) |
| Contents | Read-only |
| Issues | Read-only |
| Pull requests | Read-only |

No write permission is granted, so even a write tool would be refused by GitHub.

## 9. Server approval and connection verification

At first start Claude Code asks you to approve the project-scoped server from `.mcp.json`.
After approval, `/mcp` shows its state:

- Server: `github` · Transport: HTTP · Scope: project
- Connection: successful · Authentication: successful

## 10. Tool discovery using `/mcp`

`/mcp` → `github` lists **22 tools, all marked read-only**, plus **1 resource** and **2 prompts**:

`get_commit`, `get_file_contents`, `get_label`, `get_latest_release`, `get_release_by_tag`,
`get_tag`, `issue_read`, `list_branches`, `list_commits`, `list_issue_fields`,
`list_issue_types`, `list_issues`, `list_pull_requests`, `list_releases`,
`list_repository_collaborators`, `list_tags`, `pull_request_read`, `search_code`,
`search_commits`, `search_issues`, `search_pull_requests`, `search_repositories`.

## 11. Issue and Pull Request retrieval workflow

| Call | Parameters | Result |
| --- | --- | --- |
| `mcp__github__list_issues` | `perPage: 5`, fields number/title/state | 0 issues (`totalCount: 0`) |
| `mcp__github__list_pull_requests` | `state: all`, `perPage: 5` | 4 PRs, all open |

| # | Title | Base ← Head |
| --- | --- | --- |
| 4 | Module 04 - Hooks & Engineering Guardrails | module-03-subagents ← module-04-hooks |
| 3 | Module 03 - Subagents & Task Delegation | module-02-skills ← module-03-subagents |
| 2 | Module 02 - Skills & Reusable Capabilities | module-01-context-engineering ← module-02-skills |
| 1 | Module 01 — Context Engineering & Project Understanding | main ← module-01-context-engineering |

All branches use the `bootcamp/` prefix. The PRs are stacked: each one targets the previous module.

## 12. Technical review workflow using remote PR context

PR #4 was reviewed with eight methods of `mcp__github__pull_request_read`:

| # | Method | Retrieved |
| --- | --- | --- |
| 1 | `get` | Title, body, state, branches, size, mergeable state |
| 2 | `get_commits` | 1 commit (`1c02645`) |
| 3 | `get_files` | 3 added files with per-file patches |
| 4 | `get_diff` | Full unified diff |
| 5 | `get_comments` | None |
| 6 | `get_reviews` | None |
| 7 | `get_review_comments` | No review threads |
| 8 | `get_check_runs` | No check runs |

The remote diff was the main source. `CLAUDE.md`, `web/tsconfig.json` and `web/package.json`
were read locally only as context.

## 13. Actual validation results

| Item | Result |
| --- | --- |
| Reviewed PR | #4, open, `bootcamp/module-04-hooks` → `bootcamp/module-03-subagents` |
| Commit | `1c02645` |
| Files reviewed | 3 (`.claude/settings.json`, `.claude/hooks/validate-code.mjs`, `docs/bootcamp/module-04-hooks.md`) |
| Lines added | 225 |
| MCP calls during the review | 8 |
| Confirmed findings | 5 |
| Potential risks | 4 |
| Verdict | **Approve with minor comments** |

**Confirmed findings** (visible in the diff):

1. Low: the `Edit|Write` matcher does not cover edits made through Bash or `NotebookEdit`.
2. Low: the scope skips `web/vite.config.ts`, `.mts`/`.cts` files and `server/`.
3. Low: infrastructure failures exit with code 1, which does not block, so Claude is not told the check failed to run.
4. Nit: the docs call exit 2 "Blocking", but a `PostToolUse` hook cannot undo the edit.
5. Nit: there are no CI checks and no automated tests for the hook script.

**Potential risks** (not reproduced or verified):

1. On a Windows timeout, killing the `cmd.exe` shell may leave `tsc` running.
2. `$CLAUDE_PROJECT_DIR` is expanded only by a POSIX-style shell. macOS/Linux were not tested.
3. If coloured `pretty` output were enabled, the `/error TS\d+/` check would miss type errors.
4. The case-sensitive `web/src/` prefix check could exclude paths on case-insensitive filesystems.

The verdict was **informative only**. No review, comment or approval was posted on GitHub,
and nothing was merged. **No tests were executed**: the review was static.

## 14. Security considerations and limitations

- The token lives only in a temporary environment variable of the Git Bash session. It is never
  written to `.mcp.json`, shell profiles or the docs, and it is lost when the terminal closes.
- Write access is restricted by the PAT permissions and by `X-MCP-Readonly`. `X-MCP-Toolsets`
  only limits the available tool categories; it does not by itself guarantee read-only access.
- Content from GitHub (PR bodies, diffs, comments) is untrusted data. It can contain prompt injection.
- Project-scoped servers need explicit approval, so a cloned repository cannot connect without consent.
- Expired or revoked tokens cause authentication failures. Rotate the token, set the variable
  again in Git Bash and restart Claude Code from that same terminal.
- If Claude Code is started from another terminal, the variable is missing and authentication fails.
- Limitations: the review saw no CI results and ran no tests. All results describe one Windows session.

## 15. Steps to reproduce the integration

1. Create a fine-grained, read-only PAT for the repository (sections 7–8).
2. Open Git Bash in the repository and set `GITHUB_PERSONAL_ACCESS_TOKEN` with the commands in
   section 7. Confirm the check prints `GitHub token configured`.
3. Add `.mcp.json` at the repository root (section 5).
4. Without closing that terminal, start Claude Code from it and approve the `github` server.
5. Run `/mcp` and confirm it is connected, authenticated and lists 22 read-only tools.
6. Ask Claude to list Issues and PRs using only the `github` MCP tools.
7. Ask for a review of a PR using the eight `pull_request_read` methods.
8. Check that nothing was posted to GitHub.
