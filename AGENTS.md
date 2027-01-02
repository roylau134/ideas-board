# Agent & LLM Instructions (`ideas-board`)

Read this file before planning or implementing any change in this repository.

## Required Testing Strategy (Testing Trophy Approach)

Follow [docs/testing.md](docs/testing.md) for every task. This repository follows the **Testing Trophy Approach** (paired with modular colocated files and isolated local contract harnesses across `src/app/`, `src/server/`, `src/shared/`, and `e2e/`):

1. **Base — Static Analysis, Lint, Format & Build:** Keep ESLint (`pnpm lint`), Prettier formatting (`pnpm run format:check` / `pnpm run format`), strict TypeScript checks (`src/` including colocated `*.test.ts`), and production bundling green via `pnpm run build` (`tsc -b && vite build`).
2. **Stem — Focused Unit Tests:** Extract non-trivial UI/server/shared state derivations, parsers, and formatters into pure modules (`src/app/*.ts`, `src/shared/*.ts`, `src/server/**/*.ts`) and colocate focused unit tests (`*.test.ts`) next to them.
3. **Body — Integration & Contract Tests (Primary Focus):** Invest most testing effort in fast, isolated local integration tests (`src/server/server.test.ts`, `src/server/server-hot-reload.test.ts`, `src/server/http/sync-and-pickup.test.ts`, `src/server/agent/agent.test.ts`, `src/server/agent/*.test.ts`, `src/server/pr-sync/pr-sync.test.ts`, `src/server/pr-sync/tracker/tracker.test.ts`) exercising real HTTP/WebSocket, `store`, detached agent runner recovery, and PR sync wiring with temp `IDEAS_BOARD_DATA_FILE`, ephemeral ports (via `src/server/test-helpers.ts`), `IDEAS_BOARD_SYNC_INTERVAL_MS=0`, `mock.timers`, and stub CLIs/fetchers.
4. **Top — Selective E2E / Browser UI Tests (Playwright):** Whenever you change UI rendering, modals, buttons, badges, styles, or live WebSocket feedback (`src/app/App/App.tsx`, `src/app/components/*`, `src/app/hooks/*`, `src/app/styles/*`), add or update Playwright browser tests (`e2e/*.spec.ts` and/or `src/app/App/App.test.ts`) and run `pnpm run test:e2e` against the freshly built `dist/` bundle.

## Non-Negotiable Operating Rules

- **Build on `main`:** Always create each card's branch directly from the latest `origin/main`.
- **Preserve full git history (append-only commits, merge-only base sync):** Keep every follow-up edit, fix, or extra change pushed to a branch as a **new commit** (do NOT amend, squash, or rewrite commits). Never run `git rebase` or force-push (`git push --force` / `--force-with-lease`). When catching up with `main`/`master`, always use `git merge`, never `git rebase`.
- **Cover every behavioral change:** Add or update automated tests covering happy paths, error paths, and edge cases. Never weaken assertions, delete valid tests, or skip failing tests.
- **Enforce Braid Design System JSX (`braid/no-native-html-elements`):** Never use native HTML JSX tags (e.g., `<div>`, `<span>`, `<button>`, `<a>`, `<input>`, `<select>`, `<option>`, `<strong>`, `<table>`) in `src/app/**/*.tsx`. Always use Braid Design System components (`Box`, `Stack`, `Inline`, `Columns`, `Text`, `Strong`, `Button`, `Dropdown`, `TextField`, `Textarea`, `Checkbox`, etc.) or polymorphic `<Box component="...">` (enforced by `eslint-rules/no-native-html-elements.js` via `pnpm lint`).
- **Use arrow functions everywhere (`func-style` / `prefer-arrow-callback` / `no-restricted-syntax`):** Never write `function` declarations or `function` expressions (outside class methods and object shorthand methods). Always use arrow functions (`const name = (...) => { ... }`) across `src/`, `e2e/`, `eslint-rules/`, `scripts/`, and `ideas-board.mjs` (enforced by `eslint.config.js` via `pnpm lint` and verified by `src/server/eslint-rules.test.ts`).
- **Keep source files modular:** Keep production source files under `src/` modular and under 400 lines (enforced by `src/server/server.test.ts`).
- **Keep tests isolated and deterministic:** Set `IDEAS_BOARD_DATA_FILE` to a temp path *before* dynamically importing `./store.js` or `./agent.js`, allocate ephemeral ports (or reuse `src/server/test-helpers.ts`), set `IDEAS_BOARD_SYNC_INTERVAL_MS=0`, never call real `agy`/`claude`/`gh` CLIs, and clean up all timers, sockets, child processes, detached runs, and temp directories.
- **Keep the system diagram updated:** Whenever you update system design/approach, workflows, or add/rename a test suite under `src/**/*.test.ts` or `e2e/*.spec.ts`, update [docs/system-diagram.md](docs/system-diagram.md) (Mermaid diagrams and Test Coverage Map) and [docs/testing.md](docs/testing.md) (Test Suite Inventory).
- **Verify before opening a PR:** Run `pnpm lint`, `pnpm run format:check`, `pnpm run build`, `pnpm test`, and `pnpm run test:e2e` (or `pnpm run test:all`) as applicable, and report the Testing Trophy layers covered and exact command results in the PR description.
