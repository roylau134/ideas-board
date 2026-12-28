# IDEAS.md Kanban Board

A zero-dependency local Trello/Jira-style Kanban board synced directly with `IDEAS.md` in your current working directory.

## Usage

```bash
npm start
```

Then open `http://127.0.0.1:4173` in your browser.

## Testing

```bash
npm test       # Unit and API integration tests
npm run test:e2e  # Build frontend and run Playwright browser E2E tests
npm run test:all  # Run all unit, API, and Playwright browser tests
```

## Architecture

See [docs/system-diagram.md](docs/system-diagram.md) for the system architecture, auto-refresh/PR sync state flow, live card progress telemetry pipeline, and test coverage map.
