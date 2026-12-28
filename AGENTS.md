# Agent & LLM Instructions (`ideas-board`)

Read this before planning or implementing any change in this repository.

## Required Testing Strategy (Chalice Testing Approach)

Follow [docs/testing.md](docs/testing.md) for every task. This repository uses the **Chalice Testing Approach** (the chalice-shaped Testing Trophy paired with AWS Chalice-style isolated local contract harnesses):

1. **Base — Static Analysis & Build:** Keep strict TypeScript checks and production bundling green (`npm run build`).
2. **Stem — Focused Unit Tests:** Extract non-trivial UI/server state derivations, parsers, and formatters into pure modules (`src/*.ts`, `server/*.ts`) and unit-test happy paths, error paths, and boundaries in `server/*.test.ts`.
3. **Wide Bowl — Integration & Contract Tests (Primary Focus):** Invest most testing effort in fast, isolated local integration tests (`server/api.test.ts`, `server/agent.test.ts`, `server/pr-sync.test.ts`) exercising real HTTP/WebSocket, `store`, scheduler, and PR sync wiring with temp `IDEAS_BOARD_DATA_FILE`, ephemeral ports, `IDEAS_BOARD_SYNC_INTERVAL_MS=0`, `mock.timers`, and stub commands/fetchers.
4. **Rim — Selective E2E / Browser UI Tests (Playwright):** Whenever you change UI rendering, modals, buttons, badges, styles, or live WebSocket feedback (`src/App.tsx`, `src/index.css`), add or update Playwright browser tests (`e2e/*.spec.ts` or `server/ui.test.ts`) and run `npm run test:e2e` against the freshly built app (`dist/`).

## Non-Negotiable Rules

- **Build on `main`:** Always create each card's branch from the latest `origin/main`.
- **Cover every behavioral change:** Add or update automated tests for happy paths, error paths, and edge cases. Never weaken assertions, delete valid tests, or skip failing tests.
- **Keep tests isolated and deterministic:** Set `IDEAS_BOARD_DATA_FILE` to a temp path *before* dynamically importing `./store.js` or `./agent.js`, allocate ephemeral ports, set `IDEAS_BOARD_SYNC_INTERVAL_MS=0`, never call real `agy`/`claude`/`gh` CLIs, and clean up all timers, sockets, child processes, and temp files.
- **Keep the system diagram updated:** Whenever you update system design/approach, workflows, or add/rename a test suite under `server/*.test.ts` or `e2e/*.spec.ts`, update [docs/system-diagram.md](docs/system-diagram.md) (Mermaid diagrams and Test Coverage Map).
- **Verify before opening a PR:** Run `npm run build`, `npm test`, and `npm run test:e2e` (or `npm run test:all`) as applicable, and report the Chalice layers covered and test results in the PR description.
