# Testing Guide (Chalice Testing Approach)

This document defines the testing strategy for this repository and serves as direct instructions for future LLMs and contributors.

## Core Mandate

**For every code change, add or update tests to cover the new or changed behavior.**

- Do not leave behavioral changes untested.
- If a change is purely non-behavioral (for example, docs-only or formatting), state clearly why no tests were added.
- Run the test suite and build before finishing your task. Never weaken assertions or skip failing tests just to make them pass.

---

## What Is the Chalice Testing Approach?

This repository adapts the testing approach established by **AWS Chalice** (`chalice.test.Client`): fast, isolated, contract-focused tests that verify routing, handlers, and business logic locally without deploying or relying on live external services.

Its four pillars are:

1. **Thin Handlers, Isolated Business Logic (Unit Layer)**
   - Keep HTTP route handlers and event triggers thin: parse inputs, delegate to domain modules, and return responses.
   - Put business rules, state transitions, and pure helpers in standalone modules so they can be unit-tested directly without starting servers or calling external tools.

2. **Context-Managed, Isolated Test Harnesses (Zero State Leaks)**
   - In AWS Chalice, `with Client(app, stage_name='dev') as client:` automatically applies stage configuration/environment variables and restores state on exit.
   - Every test must run in an isolated sandbox (temp directory, isolated data file, ephemeral port, stubbed timers/commands) and clean up everything it creates in teardown. Tests must never touch real user state or depend on shared mutable files.

3. **Local Contract Testing for Entry Points & Events (Integration Layer)**
   - In AWS Chalice, `client.http.*` tests REST routes directly (status codes, JSON payloads, headers, errors), `client.lambda_.invoke()` tests background/event handlers directly, and `client.events.generate_*` builds valid event payloads instead of brittle hand-written blobs.
   - Here, test HTTP/WebSocket entry points against an ephemeral local server with isolated storage, test background/scheduled handlers directly with controlled state and stub commands, and use small factory helpers to construct consistent test payloads.

4. **Thin Local Smoke Checks & Selective End-to-End Tests**
   - In AWS Chalice, `chalice local` handles quick manual checks while LocalStack or an isolated staging environment (`dev`) is reserved for selective end-to-end verification of real cloud integrations.
   - Here, use `npm test` and `npm run build` for automated verification. Reserve real agent CLIs, live git repositories, and manual UI checks (`npm start`) for explicit smoke/E2E testing outside the automated test suite.

---

## How Chalice Patterns Map to This Repository

| AWS Chalice Pattern | `ideas-board` Equivalent | Where It Lives / Example |
| --- | --- | --- |
| `with Client(app, stage_name=...) as client:` | `fs.mkdtempSync(...)` + `IDEAS_BOARD_DATA_FILE` + `beforeEach`/`after` teardown (and `child.kill('SIGTERM')` for server tests) | [server/agent.test.ts](server/agent.test.ts), [server/api.test.ts](server/api.test.ts) |
| `client.http.get/post/patch/delete(...)` | ``fetch(`${baseUrl}/api/...`)`` against `server/index.ts` started on an ephemeral port (`0`) | [server/api.test.ts](server/api.test.ts) |
| `client.lambda_.invoke(name, event)` | Direct invocation of exported handlers (`scheduleCardIfEligible`, `cancelScheduledCard`, `runAgentForCard`) | [server/agent.test.ts](server/agent.test.ts) |
| `client.events.generate_*` | Small payload/entity factory helpers (e.g., `createTestCard(...)`) | [server/agent.test.ts](server/agent.test.ts) |
| `unittest.mock` / fake services | `node:test` `mock.timers`, stub command (`node -e process.exit(0)`), temp `repoPath` | [server/agent.test.ts](server/agent.test.ts) |
| `pytest` | `npm test` (`tsx --test server/*.test.ts`) | [package.json](package.json) |
| `chalice local` | `npm run server` or `npm start` (manual local smoke testing) | [package.json](package.json) |
| LocalStack / staging `dev` E2E | Selective manual/E2E run against a real `repoPath` and `agentCommand` | Outside automated unit/integration tests |

---

## Step-by-Step Instructions for Future LLMs

When making any change in this repository, follow these steps in order:

### 1. Identify What Needs Coverage

Classify every behavioral change and test it at the lowest reliable layer (plus the contract layer if an entry point changed):

- **Pure helper / formatting / validation / prompt logic:** Write fast unit tests with no I/O or server startup. Keep pure functions exported so they are directly testable.
- **State store / scheduler / background agent logic (`server/store.ts`, `server/agent.ts`):** Test the exported functions directly with an isolated temp `IDEAS_BOARD_DATA_FILE`, controlled config, stubbed `agentCommand`, and `mock.timers` where delays are involved.
- **HTTP & WebSocket API routes (`server/index.ts`):** Add or update tests in `server/api.test.ts` verifying:
  - HTTP status codes and response bodies (happy path and error cases such as `400` / `404`).
  - Resulting persisted state and WebSocket `/ws` broadcasts when state transitions occur.
  - Cleanup/cancellation behavior (for example, deleting a card cancels pending timers).
- **Frontend changes (`src/`):** Extract non-trivial logic (formatting, filtering, state transitions, validation) into pure modules that can be unit-tested under `server/*.test.ts`. Always verify TypeScript and Vite compilation with `npm run build`.

> **Important:** `npm test` runs `tsx --test server/*.test.ts`. Place automated test files directly under `server/` matching `*.test.ts`—otherwise `npm test` will not execute them. If you need a different test location or runner, update `package.json` explicitly.

### 2. Follow Isolation & Determinism Rules

- **Never read or write the real `.ideas-board.json`.** Always create a temp directory with `fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-...-'))` and point `IDEAS_BOARD_DATA_FILE` at a file inside it.
- **Set `process.env.IDEAS_BOARD_DATA_FILE` before importing `store.js` or `agent.js`.** Because `server/store.ts` reads `DATA_FILE` at module load time, use a dynamic `await import('./store.js')` (and `await import('./agent.js')`) *after* setting the env var, matching [server/agent.test.ts](server/agent.test.ts).
- **Use ephemeral ports for HTTP/WebSocket tests.** Bind a probe server to port `0` on `127.0.0.1` and pass the free port via `PORT`. Never hardcode `4173`.
- **Use `mock.timers` for time-dependent logic.** Test exact boundaries (e.g., `delay - 1` ms vs `delay` ms) and always call `mock.timers.reset()` inside a `finally` block.
- **Stub external commands.** Use a fast, deterministic command like `node -e process.exit(0)` (or a non-zero exit script for error-path tests) instead of invoking real AI CLIs, git remotes, or network services.
- **Always tear down resources.** Cancel pending timers (`cancelScheduledCard`), close WebSocket connections, kill spawned child processes (`SIGTERM`), unsubscribe store listeners, and remove temp directories (`fs.rmSync(..., { recursive: true, force: true })`).

### 3. Cover Edge & Failure Cases

For each behavior you change, cover both the happy path and relevant boundaries:

- Invalid or missing inputs (empty strings, missing fields, unknown IDs).
- Invalid configuration (empty or nonexistent `repoPath`).
- Timer cancellation / column changes / deletions before a scheduled delay fires.
- Boundary conditions (off-by-one delays, duplicate concurrent runs, non-zero child exit codes, spawn errors).
- Event ordering and state transitions (for example, `triage -> todo -> in_progress -> pr_review`).

### 4. Keep Production Code Testable

When adding new behavior:

- Do not bury complex logic inside `server/index.ts` route branches or large React components (`src/App.tsx`).
- Extract focused, cohesive functions or modules (like `scheduleCardIfEligible` in `server/agent.ts`) and keep route handlers thin—matching the Chalice separation of concerns.

### 5. Run Verification Before Finishing

Run both commands and confirm they pass:

```bash
npm test
npm run build
```

When reporting your work (in your final message and PR description), include:

- Which tests were added or updated (and what behavior they cover).
- Exact verification commands run and their results.
- If no tests were added, a clear explanation of why.

---

## Reference Examples

### Pattern A: `ideas-board` Handler Test (`server/agent.test.ts` style)

```ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it, mock } from 'node:test';

// Set env var BEFORE dynamically importing store/agent (DATA_FILE is read at load time).
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-example-test-'));
process.env.IDEAS_BOARD_DATA_FILE = path.join(tempDir, 'state.json');

const { store } = await import('./store.js');
const { cancelScheduledCard, scheduleCardIfEligible } = await import('./agent.js');

const createdIds: string[] = [];

function createTestCard(column?: 'triage' | 'todo' | 'done') {
  const card = store.createCard({ title: 'Test card', description: 'desc', column });
  createdIds.push(card.id);
  return card;
}

describe('example handler behavior', () => {
  beforeEach(() => {
    for (const id of createdIds.splice(0)) {
      cancelScheduledCard(id);
      store.deleteCard(id);
    }
    store.updateConfig({
      repoPath: tempDir,
      repoPrompt: '',
      agentCommand: 'node -e process.exit(0)',
      autoPickDelaySec: 5,
    });
  });

  after(() => {
    for (const id of createdIds.splice(0)) {
      cancelScheduledCard(id);
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('keeps card queued until delay elapses', () => {
    const card = createTestCard('triage');

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(card.id, { promoteFromTriage: true });
      mock.timers.tick(4999);
      assert.equal(store.getCard(card.id)?.column, 'triage');
    } finally {
      mock.timers.reset();
    }
  });
});
```

### Pattern B: `ideas-board` API Contract Test (`server/api.test.ts` style)

- Spawn `server/index.ts` via local `tsx` with an ephemeral `PORT` and isolated `IDEAS_BOARD_DATA_FILE` inside `before()`.
- Poll `GET /api/state` until ready.
- Issue HTTP requests (`fetch`) and assert status codes, response payloads, and `/ws` state transitions.
- Kill the child process and delete the temp directory in `after()`.

### Pattern C: Canonical Python / AWS Chalice Reference

When working in an AWS Chalice codebase directly, apply the same philosophy with `chalice.test.Client`:

```python
from chalice.test import Client
from app import app


def test_http_route():
    with Client(app, stage_name='dev') as client:
        response = client.http.post(
            '/cards',
            headers={'Content-Type': 'application/json'},
            body='{"title": "Example"}',
        )
        assert response.status_code == 201
        assert response.json_body['title'] == 'Example'


def test_event_handler():
    with Client(app, stage_name='dev') as client:
        event = client.events.generate_sns_event(message='hello world')
        result = client.lambda_.invoke('handle_sns', event)
        assert result.payload == {'status': 'ok'}
```

---

## Anti-Patterns to Avoid

- **Static import before env setup:** Importing `./store.js` statically before setting `process.env.IDEAS_BOARD_DATA_FILE` writes to the real `.ideas-board.json`.
- **Hardcoded ports:** Hardcoding `4173` causes port collisions across parallel or local runs.
- **Leaked timers or processes:** Forgetting `cancelScheduledCard`, `mock.timers.reset()`, `ws.close()`, or `child.kill('SIGTERM')` causes hanging or flaky tests.
- **Live external dependencies:** Calling real AI CLIs, external HTTP APIs, or production repos inside automated tests.
- **Unreachable test files:** Adding tests outside `server/*.test.ts` without updating the `test` script in `package.json`.
- **Logic trapped in handlers:** Adding branching business logic directly inside `server/index.ts` instead of extracting testable functions.

---

## Pre-PR Checklist

- [ ] Every behavioral change is covered by new or updated tests.
- [ ] New tests follow isolation rules (temp dir, `IDEAS_BOARD_DATA_FILE`, ephemeral port, stub commands).
- [ ] Happy path, error paths, and edge/boundary cases are tested.
- [ ] All timers, listeners, WebSockets, child processes, and temp files are cleaned up.
- [ ] `npm test` passes.
- [ ] `npm run build` passes.
- [ ] Final summary / PR lists the tests added and verification results.
