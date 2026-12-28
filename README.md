# IDEAS.md Kanban Board

A zero-dependency local Trello/Jira-style Kanban board synced directly with `IDEAS.md` in your current working directory.

## Usage

```bash
npm start
```

Then open `http://127.0.0.1:4173` in your browser.

For local development with hot reload (Vite HMR for the frontend + `tsx watch` auto-restart for the backend):

```bash
npm run start:local
```

Then open the Vite URL printed in the terminal (by default `http://localhost:5173`). `/api` and `/ws` are proxied to the backend at `http://127.0.0.1:4173`.

## Testing

This repository follows the **Chalice Testing Approach**. See [docs/testing.md](docs/testing.md) for the full strategy, local test harness patterns, and pre-PR checklist, and [AGENTS.md](AGENTS.md) for direct operating instructions for future LLMs and contributors.

```bash
npm run build     # Base: strict TypeScript check + Vite production bundle
npm test          # Stem + Wide Bowl (+ embedded UI check): unit & local integration tests
npm run test:e2e  # Rim: build UI & run Playwright browser E2E tests
npm run test:all  # Run all unit, integration, and Playwright E2E tests
```

## Architecture

See [docs/system-diagram.md](docs/system-diagram.md) for the system architecture, auto-refresh/PR sync state flow, live card progress telemetry pipeline, and test coverage map.
