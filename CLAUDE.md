# Bookmarks app

## Project overview

A shared bookmarks application supporting bookmark
creation, deletion, tags, favorites and text search.

The application has no authentication or user accounts.

## Stack

- TypeScript throughout the project.
- npm workspaces: server and web.
- Backend: Express, better-sqlite3 and Zod.
- Frontend: React and Vite.
- Backend testing: Vitest and Supertest.
- Frontend testing: Vitest, Testing Library and jsdom.
- End-to-end testing: Playwright with Chromium.

## Repository layout

| Path | Responsibility |
| --- | --- |
| specs/ | Feature specifications (PM-owned) |
| contracts/ | OpenAPI and shared types (architect-owned) |
| tasks/ | Task briefs, one file per task |
| server/ | Backend implementation and tests |
| web/ | Frontend implementation and tests |
| tests/e2e/ | Browser and API end-to-end tests |
| .claude/agents/ | Existing specialized agent definitions |

## Architecture

### Backend

- server/src/index.ts starts the HTTP server.
- server/src/app.ts defines createApp(db), middleware,
  health checks and API routing.
- server/src/bookmarks.ts contains bookmark routes.
- server/src/db.ts initializes the SQLite database
  and handles schema migrations.
- Preserve database dependency injection through
  createApp(db).

### Frontend

- web/src/main.tsx is the frontend entry point.
- web/src/App.tsx handles application layout and health.
- web/src/Bookmarks.tsx implements bookmark interactions.
- web/src/search.ts contains search-related logic.
- web/vite.config.ts proxies /health and /bookmarks
  to the backend.

### Persistence

- SQLite stores bookmarks and bookmark tags.
- Foreign keys are enabled.
- Bookmark deletion cascades to associated tags.
- Database initialization must remain idempotent.
- Preserve compatibility with existing database files.
- The favorite migration uses an immediate transaction.

## Runtime configuration

- Node.js 20+ and npm 10+.
- Backend default port: 3001.
- Frontend development port: 5173.
- PORT overrides the backend port.
- DB_PATH overrides the SQLite database path.
- Default database filename: data.db.

## Commands

Run these commands from the repository root.

| Command | Purpose |
| --- | --- |
| npm ci | Install locked dependencies |
| npm run dev | Start backend and frontend |
| npm run test:server | Run backend tests |
| npm run test:web | Run frontend tests |
| npm test | Run backend and frontend tests |
| npm run build -w web | Type-check and build frontend |
| npm run e2e:install | Install Playwright Chromium |
| npm run test:e2e | Run Playwright tests |

## Sources of truth

Before implementing a change:

1. Read the relevant feature specification in specs/.
2. Read the corresponding task brief in tasks/.
3. Review contracts/openapi.yaml and contracts/types.ts.
4. Inspect the affected implementation and existing tests.
5. Identify ambiguities before modifying code.

Do not infer requirements from implementation alone.

If specifications and contracts conflict, follow the
blocking rule below rather than silently choosing one.

## API contracts

The current OpenAPI contract is version 0.5.0.

- GET /health: application and database health.
- GET /bookmarks: list and filter bookmarks.
- POST /bookmarks: create a bookmark.
- PATCH /bookmarks/{id}: set the favorite state.
- DELETE /bookmarks/{id}: delete a bookmark.

Preserve these contract invariants:

- Tag, favorite and search filters combine using AND.
- Filtering must not change bookmark ordering.
- Search terms use literal substring matching.
- Search is limited to 200 Unicode code points
  after trimming.
- PATCH sets the favorite state; it does not toggle it.
- Validation errors must follow the shared error shape.
- Bookmark responses always include tags and favorite.

Consult the full contract for detailed behavior,
validation requirements and edge cases.

## Development conventions

- Follow existing TypeScript and module conventions.
- Keep API schemas and shared types consistent.
- Reuse existing validation constants and patterns.
- Preserve the separation of frontend, backend,
  contracts and persistence.
- Keep changes focused on the requested task.
- Avoid unrelated refactoring or new dependencies
  unless required and justified.

## Testing strategy

### Backend

Backend tests are located alongside implementation
files in server/src/.

Use Vitest and existing Supertest patterns to verify
API behavior, validation and database operations.

### Frontend

Frontend tests are located in web/src/.

Use Vitest, Testing Library and the configured jsdom
environment to verify component behavior and user
interactions.

### End-to-end

Playwright tests are located in tests/e2e/.

- Use the existing helpers and fixtures.
- Preserve the single-worker execution model because
  tests share bookmark state within each server.
- The configuration starts its own servers on ports
  3001, 3002 and 5173.
- Stop conflicting development servers before E2E runs.
- Preserve temporary database isolation.
- Do not use the development database for E2E tests.
- Verify platform compatibility before running E2E;
  the README documents macOS/Linux support.

Execution artifacts:

- playwright-report/: HTML report.
- reports/results/playwright.json: JSON report.
- test-results/: failure traces and screenshots.

### Validation workflow

- Backend changes: run npm run test:server.
- Frontend changes: run npm run test:web.
- Cross-component changes: run npm test.
- User-facing or integration changes: run relevant
  Playwright tests when the environment supports them.
- Frontend build changes: run npm run build -w web.

Report the commands executed, their actual results
and any checks that could not be completed.

Never claim that unexecuted tests passed.

## Rules

- Run the relevant tests before saying a task is done.
  Paste the result.
- Never change files in /contracts unless you are
  the architect.
- If a spec or contract is unclear, write the question
  to tasks/blocked.md and stop.
- Small commits with clear messages; never commit
  failing tests.
