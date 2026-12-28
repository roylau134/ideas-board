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

```bash
npm test          # Unit & API integration tests
npm run test:e2e  # Build UI & run Playwright browser E2E tests
npm run test:all  # Run all unit, API, and browser E2E tests
```

## Architecture

See [docs/system-diagram.md](docs/system-diagram.md) for the system architecture, auto-refresh/PR sync state flow, live card progress telemetry pipeline, and test coverage map.
