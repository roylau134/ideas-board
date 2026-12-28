# IDEAS.md Kanban Board

A zero-dependency local Trello/Jira-style Kanban board synced directly with `IDEAS.md` in your current working directory.

## Usage

```bash
npm start
```

Then open `http://127.0.0.1:4173` in your browser.

## Architecture

See [docs/system-diagram.md](docs/system-diagram.md) for the system architecture, auto-refresh/PR sync state flow, live card progress telemetry pipeline, Chalice testing architecture, and test coverage map.

## Testing

```bash
npm test
npm run build
```

This repository follows the **Chalice testing approach** (Static Analysis -> Unit -> Integration & Contract [primary focus] -> Playwright E2E UI). See [docs/testing.md](docs/testing.md) for the full testing guide and instructions for future LLMs, and [AGENTS.md](AGENTS.md) for the root agent entrypoint.
