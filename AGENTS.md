# Agent & LLM Instructions (`ideas-board`)

Read this file before planning or implementing any change in this repository.

## Required Testing Strategy (Chalice Testing Approach)

Follow [docs/testing.md](docs/testing.md) for every task. This repository follows the **Chalice Testing Approach** (the chalice-shaped Testing Trophy paired with Chalice-style colocated modules and isolated local contract harnesses across `src/app/`, `src/server/`, `src/shared/`, and `e2e/`):

1. **Base — Static Analysis & Build:** Keep strict TypeScript checks (`src/` including colocated `*.test.ts`) and production bundling green via `npm run build` (`tsc -b && vite build`).
2. **Stem — Focused Unit Tests:** Extract non-trivial UI/server/shared state derivations, parsers, and formatters into pure modules (`src/app/*.ts`, `src/shared/*.ts`, `src/server/**/*.ts`) and colocate focused unit tests (`*.test.ts`) next to them.
3. **Wide Bowl — Integration & Contract Tests (Primary Focus):** Invest most testing effort in fast, isolated local integration tests (`src/server/server.test.ts`, `src/server/server-hot-reload.test.ts`, `src/server/http/sync-and-pickup.test.ts`, `src/server/agent.test.ts`, `src/server/agent/*.test.ts`, `src/server/pr-sync.test.ts`, `src/server/pr-sync/tracker.test.ts`) exercising real HTTP/WebSocket, `store`, detached agent runner recovery, and PR sync wiring with temp `IDEAS_BOARD_DATA_FILE`, ephemeral ports (via `src/server/test-helpers.ts`), `IDEAS_BOARD_SYNC_INTERVAL_MS=0`, `mock.timers`, and stub CLIs/fetchers.
4. **Rim — Selective E2E / Browser UI Tests (Playwright):** Whenever you change UI rendering, modals, buttons, badges, styles, or live WebSocket feedback (`src/app/App.tsx`, `src/app/components/*`, `src/app/hooks/*`, `src/app/styles/*`), add or update Playwright browser tests (`e2e/*.spec.ts` and/or `src/app/App.test.ts`) and run `npm run test:e2e` against the freshly built `dist/` bundle.

## Non-Negotiable Operating Rules

- **Build on `main`:** Always create each card's branch directly from the latest `origin/main`.
- **Cover every behavioral change:** Add or update automated tests covering happy paths, error paths, and edge cases. Never weaken assertions, delete valid tests, or skip failing tests.
- **Keep source files modular:** Keep production source files under `src/` modular and under 400 lines (enforced by `src/server/server.test.ts`).
- **Keep tests isolated and deterministic:** Set `IDEAS_BOARD_DATA_FILE` to a temp path *before* dynamically importing `./store.js` or `./agent.js`, allocate ephemeral ports (or reuse `src/server/test-helpers.ts`), set `IDEAS_BOARD_SYNC_INTERVAL_MS=0`, never call real `agy`/`claude`/`gh` CLIs, and clean up all timers, sockets, child processes, detached runs, and temp directories.
- **Keep the system diagram updated:** Whenever you update system design/approach, workflows, or add/rename a test suite under `src/**/*.test.ts` or `e2e/*.spec.ts`, update [docs/system-diagram.md](docs/system-diagram.md) (Mermaid diagrams and Test Coverage Map) and [docs/testing.md](docs/testing.md) (Test Suite Inventory).
- **Verify before opening a PR:** Run `npm run build`, `npm test`, and `npm run test:e2e` (or `npm run test:all`) as applicable, and report the Chalice layers covered and exact command results in the PR description.
