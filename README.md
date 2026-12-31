# IDEAS.md Kanban Board

A zero-dependency local Trello/Jira-style Kanban board synced directly with `IDEAS.md` in your current working directory.

## Usage

```bash
pnpm start
```

Then open `http://127.0.0.1:4173` in your browser.

For local development with hot reload (Vite HMR for the frontend + `tsx watch` auto-restart for the backend):

```bash
pnpm run start:local
```

Then open the Vite URL printed in the terminal (by default `http://localhost:5173`). `/api` and `/ws` are proxied to the backend at `http://127.0.0.1:4173`.

## Testing

This repository follows the **Testing Trophy Approach** (Base static checks & build -> Stem colocated unit tests -> Body isolated local integration & contract tests -> Top selective Playwright browser E2E tests).

```bash
pnpm run build     # Base: strict TypeScript check (tsc -b) & Vite production build
pnpm test          # Stem + Body (+ embedded UI check): tsx --test "src/**/*.test.ts"
pnpm run test:e2e  # Base + Top: build UI & run Playwright browser E2E tests
pnpm run test:all  # All 4 Testing Trophy layers: static/build, unit, integration/contract, and browser E2E
```

See [docs/testing.md](docs/testing.md) for the full Testing Trophy guide and [AGENTS.md](AGENTS.md) for LLM contributor operating instructions.

## Project Structure

```text
src/
├── app/
│   ├── api/            # Typed REST API client helpers
│   ├── components/     # Modular React UI components (header, banners, board, cards, modals)
│   ├── hooks/          # Custom hooks (useBoardSync)
│   ├── styles/         # Split CSS stylesheets imported by index.css
│   └── *.ts / *.tsx    # Entrypoints (main.tsx, App.tsx), UI state helpers & colocated tests
├── server/
│   ├── agent/          # Detached agent lifecycle (types, state, run-files, prompt, scheduler, executor, watcher, finalizer, recovery)
│   ├── agent-progress/ # CLI invocation, ANSI/text utils, stream-json event parser & progress tracker
│   ├── http/           # HTTP utilities, REST API routes & WebSocket broadcast wiring
│   ├── pr-sync/        # PR URL/git parsers, gh CLI lookups, sync engine & scheduler/tracker
│   └── *.ts / *.mjs    # Server composition root, store, detached runner, barrel facades & tests
└── shared/             # Shared domain types and progress helpers (types.ts, progress.ts, progress.test.ts)
e2e/                    # Playwright browser end-to-end specs
```

## Architecture

See [docs/system-diagram.md](docs/system-diagram.md) for the system architecture, auto-refresh/PR sync state flow, live card progress telemetry pipeline, and test coverage map.
