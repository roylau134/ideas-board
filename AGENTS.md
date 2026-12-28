# Agent & LLM Instructions (`ideas-board`)

Read this before planning or implementing any change in this repository.

## Required Testing Strategy (Chalice Testing Approach)

Follow [docs/testing.md](docs/testing.md) for every task. This repository uses the **Chalice Testing Approach** (Testing Trophy / Chalice shape):

1. **Base — Static Analysis:** Keep TypeScript strict checks and production bundling green (`npm run build`).
2. **Stem — Focused Unit Tests:** Extract non-trivial UI/server state derivations, parsers, and formatters into pure modules (`src/*.ts`, `server/*.ts`) and unit-test edge cases in `server/*.test.ts`.
3. **Wide Bowl — Integration & Contract Tests (Primary Focus):** Invest most testing effort in fast, isolated local integration tests (`server/api.test.ts`, `server/agent.test.ts`, `server/pr-sync.test.ts`) that exercise real HTTP/WebSocket, store, scheduler, and sync wiring using isolated temp `IDEAS_BOARD_DATA_FILE`, ephemeral ports, `mock.timers`, and deterministic stub commands.
4. **Rim — Selective E2E / Browser UI Tests (Playwright):** Whenever you change UI rendering, interactions, modals, styles, or live WebSocket feedback (`src/App.tsx`, `src/index.css`), verify the freshly built app (`npm run build`) in a real browser using Playwright against an isolated local server.

## Non-Negotiable Rules

- **Test every behavioral change:** Add or update tests covering happy paths, error paths, and edge cases. Never weaken assertions or skip failing tests.
- **Never mutate real state in tests:** Always set `IDEAS_BOARD_DATA_FILE` to a temp file *before* dynamically importing `./store.js` or `./agent.js`, use ephemeral ports, disable background `gh` sync (`IDEAS_BOARD_SYNC_INTERVAL_MS=0`), and never invoke real `agy`/`claude`/`gh` CLIs in automated tests.
- **Keep the system diagram updated:** Whenever you update system design/approach, architecture, workflows, or add/rename a test suite under `server/*.test.ts`, update [docs/system-diagram.md](docs/system-diagram.md) (Mermaid diagrams and Test Coverage Map).
- **Verify before finishing:** Run both `npm test` and `npm run build` (plus Playwright verification for UI changes) and report the tests and results in your PR description.
