# Testing Guide (Chalice Testing Approach)

This document defines the testing strategy for `ideas-board` and serves as **direct operating instructions for future LLMs and contributors**.

---

## Core Mandate

1. **Always build on top of `main`.** Start every card/task on a fresh branch created from the latest `origin/main`.
2. **Cover every behavioral change with tests.** Do not merge new features, bug fixes, or state-transition changes without adding or updating automated tests.
3. **Test UI changes in a real browser (Playwright).** Whenever you modify `src/App.tsx`, `src/index.css`, or user-facing UI flows, verify the freshly built app in a real browser using Playwright in addition to unit-testing extracted pure UI helpers.
4. **Keep the system diagram in sync.** Whenever work updates system design, testing approach, workflows, or adds/renames a test suite, update [docs/system-diagram.md](system-diagram.md) (Mermaid diagrams and the Test Coverage Map).
5. **Verify before opening a PR.** Run `npm test` and `npm run build` and confirm both pass. Never weaken assertions, delete valid tests, or skip failing tests just to get a green run.
6. **Explain docs-only exceptions.** If a change is strictly non-behavioral (for example, typo fixes or prose formatting), state clearly in the PR why no new behavioral tests were required.

---

## What Is the Chalice Testing Approach?

The **Chalice Testing Approach** (the chalice-shaped **Testing Trophy** popularized by Kent C. Dodds and inspired by Guillermo Rauch's maxim *"Write tests. Not too many. Mostly integration."*) allocates testing effort across four layers to maximize **real-world confidence per minute of execution and maintenance**:

> *"The more your tests resemble the way your software is used, the more confidence they can give you."*

```text
          _______________________
         /      E2E / UI         \      <- 4. Rim: Selective Playwright browser tests
        /      (Playwright)       \        for critical user journeys & UI regressions
       /___________________________\
      /                             \
     |    Integration & Contract     |  <- 3. Wide Bowl (Primary Focus, highest ROI):
     |    Tests (HTTP / WS / Store / |     Real internal wiring (server + store +
     |    Agent Runner / PR Sync)    |     agent + pr-sync) in isolated harnesses
      \_____________________________/
                   |   |
                   | U |                <- 2. Stem: Focused Unit Tests for pure
                   | n |                   helpers, parsers, formatters & edge cases
                   | i |
                   | t |
           ________|___|________
          |   Static Analysis   |       <- 1. Base: TypeScript strict type-checking
          |  (tsc -b + build)   |          & Vite production bundle verification
          |_____________________|
```

### Why Chalice Fits `ideas-board`

In a TypeScript + React + Node HTTP/WebSocket app like `ideas-board`, most regressions do **not** live inside isolated utility helpers—they happen at the **seams**:

- REST routes (`server/index.ts`) mutating `store` and broadcasting WebSocket `/ws` events
- Agent scheduling, auto-pickup pause/resume, conflict resolution, and live `stream-json` progress persistence
- PR merge sync tracking interacting with card state and stopping running agents
- React UI consuming REST responses and WebSocket broadcasts to render immediate feedback

A traditional unit-heavy pyramid with deep internal mocking creates brittle tests that pass while real module wiring breaks. An inverted "ice-cream cone" made mostly of browser E2E tests is slow and flaky. The **Chalice** places the largest investment in **fast, isolated local integration/contract tests** (the wide bowl), supported by an **always-on static analysis base**, a **focused unit test stem** for pure logic, and a **selective Playwright browser E2E rim** for real UI behavior.

> **Local Contract Harness Discipline (AWS Chalice Pattern):** Our integration layer follows the thin-handler, context-managed local harness pattern popularized by frameworks like AWS Chalice (`with Client(app) as client:`): keep route handlers thin, exercise HTTP routes and background handlers locally without live external services, isolate every test suite in a temporary sandbox (`IDEAS_BOARD_DATA_FILE`, ephemeral port, stubbed CLIs/fetchers), and tear down every resource deterministically on exit.

---

## How the Chalice Maps to `ideas-board`

| Chalice Layer | Weight & Purpose | Tooling & Commands | Current `ideas-board` Coverage |
| --- | --- | --- | --- |
| **4. Rim — E2E / Browser UI** | Selective; critical user flows, DOM/CSS rendering, modal interactions, live WebSocket UI feedback | **Playwright** against freshly built `dist/` + ephemeral `server/index.ts` | Browser verification of card creation, board/modal updates, Resolve Conflict UI feedback, Pause/Resume pickup, Refresh/Sync indicators |
| **3. Wide Bowl — Integration & Contract (Primary Focus)** | Bulk of automated testing effort; verifies real internal module collaboration & HTTP/WS contracts | `npm test` (`tsx --test server/*.test.ts`) with `node:test`, `fetch`, `ws`, `mock.timers` | [server/api.test.ts](../server/api.test.ts), [server/agent.test.ts](../server/agent.test.ts), [server/pr-sync.test.ts](../server/pr-sync.test.ts) |
| **2. Stem — Focused Unit Tests** | Targeted; pure state derivations, parsers, formatters, boundary cases, doc integrity | `npm test` (`tsx --test server/*.test.ts`) with `node:test` + `node:assert/strict` | [server/resolve-conflict.test.ts](../server/resolve-conflict.test.ts), [server/progress.test.ts](../server/progress.test.ts), [server/refresh-state.test.ts](../server/refresh-state.test.ts), [server/pickup-state.test.ts](../server/pickup-state.test.ts), [server/date.test.ts](../server/date.test.ts), [server/testing-doc.test.ts](../server/testing-doc.test.ts) |
| **1. Base — Static Analysis & Build** | Always on; catches type errors, bad imports, and bundle regressions across frontend and server | `npm run build` (`tsc -b && vite build`) | All `src/*.ts`, `src/*.tsx`, `server/*.ts` |

---

## Decision Matrix for Future LLMs

Before writing code, classify your change and cover **every applicable layer**:

| What You Changed | Required Test Layers | Where to Add / Update Tests |
| --- | --- | --- |
| Pure helper, state derivation, parser, or formatter (`src/date.ts`, `src/progress.ts`, `src/refreshState.ts`, `src/pickupState.ts`, `src/resolveConflict.ts`, `server/agent-progress.ts`, `server/pr-sync.ts`) | **Base** (`npm run build`) + **Stem** (unit tests for happy paths, error paths, boundaries) | Matching `server/*.test.ts` file (e.g. `server/progress.test.ts`, `server/resolve-conflict.test.ts`) |
| Store persistence, scheduler, agent runner, or PR sync (`server/store.ts`, `server/agent.ts`, `server/pr-sync.ts`) | **Base** + **Wide Bowl** (isolated local integration tests with real `store`, `mock.timers`, stub CLI/fetchers) + **Stem** (if new pure helpers extracted) | `server/agent.test.ts` or `server/pr-sync.test.ts` |
| HTTP endpoints or WebSocket broadcasts (`server/index.ts`) | **Base** + **Wide Bowl** (ephemeral server contract tests covering HTTP status codes, JSON shapes, error responses, and `/ws` events) | `server/api.test.ts` |
| UI rendering, modals, buttons, styles, or live client state (`src/App.tsx`, `src/index.css`) | **Base** + **Stem** (extract non-trivial UI derivation into a pure `src/*.ts` helper and unit-test it) + **Wide Bowl** (if API/WS contract changed) + **Rim** (Playwright browser verification against built `dist/` + isolated local server) | Pure helper test in `server/*.test.ts` + Playwright spec/verification covering the user flow |
| Testing strategy, architecture, workflows, or adding/renaming test files | **Base** + **System Diagram Sync** + **Stem** (`server/testing-doc.test.ts`) | Update [docs/system-diagram.md](system-diagram.md) and ensure `server/testing-doc.test.ts` passes |

### Design-for-Testability Rule

Keep route handlers (`server/index.ts`) and React components (`src/App.tsx`) thin:

- Extract non-trivial UI view-model calculations (button visibility, status badges, countdowns, health thresholds, feedback banners) into pure modules under `src/*.ts` so they can be unit-tested in milliseconds without a DOM.
- Keep `server/index.ts` focused on request parsing, delegation to `store` / `agent` / `pr-sync`, and HTTP/WebSocket responses.
- Keep all automated Node tests under `server/*.test.ts` so `npm test` (`tsx --test server/*.test.ts`) discovers them automatically. If you introduce a new test directory (such as Playwright `e2e/`), wire a dedicated npm script in [package.json](../package.json) and update [docs/system-diagram.md](system-diagram.md).

---

## Mandatory Isolation & Determinism Rules

Every automated test in this repository **must** obey these rules:

1. **Never touch real user state (`.ideas-board.json`).**
   - `server/store.ts` reads `process.env.IDEAS_BOARD_DATA_FILE` when imported.
   - Always create a temp directory (`fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-...-'))`) and set `process.env.IDEAS_BOARD_DATA_FILE` **before dynamically importing** `./store.js` or `./agent.js`.
   - Never use static top-level `import { store } from './store.js'` in a test file.
2. **Never hardcode port `4173`.**
   - Bind a temporary `net.createServer()` on `127.0.0.1:0` to obtain an ephemeral free port, then pass `PORT` to the spawned server process.
3. **Disable background GitHub polling in tests.**
   - Pass `IDEAS_BOARD_SYNC_INTERVAL_MS: '0'` when spawning `server/index.ts` so tests never shell out to `gh` on a background timer.
4. **Never invoke real external CLIs or live network services.**
   - Never run real `agy`, `claude`, or `gh` commands against real repositories in automated tests.
   - Use fast deterministic stub commands such as `node -e process.exit(0)`, or short inline Node scripts to emit controlled stdout/stderr/NDJSON chunks or non-zero exit codes.
   - For PR sync tests, inject fake merged-PR fetcher functions instead of spawning `gh`.
5. **Control time deterministically.**
   - Use `node:test`'s `mock.timers.enable({ apis: ['setTimeout'] })` to test delay boundaries (for example, `delay - 1` ms vs `delay` ms) instead of sleeping for seconds.
   - Always call `mock.timers.reset()` inside a `finally` block.
6. **Clean up every resource in teardown.**
   - In `beforeEach` / `after`: cancel scheduled timers (`cancelScheduledCard`), delete created cards, unsubscribe store listeners, close WebSockets (`ws.close()`), terminate child processes (`child.kill('SIGTERM')`), and remove temporary directories (`fs.rmSync(tempDir, { recursive: true, force: true })`).

---

## Copy-Paste Reference Patterns

### Pattern A — Stem: Pure Unit Test (`server/*.test.ts`)

Use for pure helpers in `src/*.ts` or `server/*.ts`. Zero I/O, zero server startup, millisecond runtime.

```ts
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatDuration, getAgentProgressHealth } from '../src/progress.js';

describe('progress helpers', () => {
  it('formats durations across edge and normal values', () => {
    assert.equal(formatDuration(-100), '0s');
    assert.equal(formatDuration(65_000), '1m 05s');
  });

  it('classifies running health thresholds', () => {
    assert.equal(getAgentProgressHealth(0), 'active');
    assert.equal(getAgentProgressHealth(30_000), 'quiet');
    assert.equal(getAgentProgressHealth(120_000), 'possibly_stuck');
  });
});
```

### Pattern B — Wide Bowl: Isolated Module Integration Test (`server/agent.test.ts` style)

Use for `store`, `agent`, and `pr-sync` workflows. Notice dynamic imports **after** setting `IDEAS_BOARD_DATA_FILE`, small entity factories, `mock.timers`, stub commands, and strict teardown.

```ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it, mock } from 'node:test';
import type { ColumnId } from '../src/types.js';

// Set IDEAS_BOARD_DATA_FILE BEFORE dynamically importing store or agent.
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-module-test-'));
process.env.IDEAS_BOARD_DATA_FILE = path.join(tempDir, 'state.json');

const { store } = await import('./store.js');
const { cancelScheduledCard, scheduleCardIfEligible } = await import('./agent.js');

const createdIds: string[] = [];

function createTestCard(column: ColumnId = 'triage') {
  const card = store.createCard({ title: 'Test card', description: 'desc', column });
  createdIds.push(card.id);
  return card;
}

describe('scheduler integration', () => {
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
      autoPickupPaused: false,
    });
  });

  after(() => {
    for (const id of createdIds.splice(0)) {
      cancelScheduledCard(id);
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('promotes triage cards only after the configured delay', () => {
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

### Pattern C — Wide Bowl: Ephemeral HTTP + WebSocket Contract Test (`server/api.test.ts` style)

Use when adding or modifying REST routes or `/ws` broadcast behavior in `server/index.ts`:

1. Allocate a free port with `net.createServer().listen(0, '127.0.0.1')`.
2. Create a temp directory with `fs.mkdtempSync(...)`.
3. Spawn `node_modules/.bin/tsx server/index.ts` in `before()` with:
   - `PORT: String(port)`
   - `IDEAS_BOARD_DATA_FILE: path.join(tempDir, 'state.json')`
   - `IDEAS_BOARD_SYNC_INTERVAL_MS: '0'`
4. Poll `GET /api/state` until ready.
5. Exercise `fetch(...)` routes and WebSocket (`ws://127.0.0.1:${port}/ws`) events, asserting status codes, response payloads, error paths (`400`, `404`, `409`), and real-time state broadcasts.
6. Kill the server (`child.kill('SIGTERM')`), close sockets, and delete `tempDir` in `after()`.

### Pattern D — Rim: Selective Browser UI Verification with Playwright

When changing UI rendering, modals, buttons, CSS, or live WebSocket feedback (`src/App.tsx`, `src/index.css`):

1. **Build the production bundle first** (`npm run build`) so `server/index.ts` serves your exact latest `dist/` assets.
2. **Boot an isolated local server** using the same isolation rules as Pattern C (ephemeral `PORT`, temp `IDEAS_BOARD_DATA_FILE`, `IDEAS_BOARD_SYNC_INTERVAL_MS=0`, and deterministic stub `agentCommand`).
3. **Assert user-observable behavior in a real browser** using accessible locators (`getByRole`, `getByLabel`, `getByText`, `getByTestId`) and Playwright auto-waiting assertions (`await expect(...).toBeVisible()`).
   - Verify immediate UI feedback (spinners, disabled states, banners, badges), modal open/close/re-open persistence, live WebSocket updates, and error banners.
   - Verify responsive layout when modifying modal footers or headers (e.g., narrow viewport checks).
   - Avoid fixed `page.waitForTimeout(...)` sleeps; wait on concrete DOM or network/WebSocket state instead.
4. **Always clean up** the browser context, server child process, and temp directory in `afterEach` / `afterAll` (or `finally`).

```ts
// Minimal Playwright E2E harness pattern (keep focused on critical user journeys)
// 1. Ensure `npm run build` has generated fresh `dist/` assets.
// 2. Spawn `tsx server/index.ts` with ephemeral PORT, temp IDEAS_BOARD_DATA_FILE,
//    and IDEAS_BOARD_SYNC_INTERVAL_MS='0'.
// 3. Seed config via PUT /api/config with `repoPath: tempDir` and a stub `agentCommand`.
// 4. Drive the UI with `page.goto(baseUrl)` and assert visible DOM + live WS updates.
// 5. Terminate the child process and remove `tempDir` in teardown.
```

---

## Anti-Patterns to Avoid

- **Static store/agent import before env setup:** Importing `./store.js` statically before setting `IDEAS_BOARD_DATA_FILE` mutates the real `.ideas-board.json`.
- **Testing internal implementation details instead of behavior:** Mocking internal functions between `server/index.ts`, `server/store.ts`, and `server/agent.ts` hides wiring bugs that wide-bowl integration tests catch naturally.
- **Hardcoded port `4173`:** Causes `EADDRINUSE` failures when a dev server or parallel test run is active.
- **Leaked timers, sockets, or child processes:** Forgetting `cancelScheduledCard`, `mock.timers.reset()`, `ws.close()`, or `child.kill('SIGTERM')` causes hanging or flaky runs.
- **Live external calls in automated tests:** Calling real `agy`, `claude`, or `gh` makes tests slow, expensive, non-deterministic, and unsafe.
- **Arbitrary sleeps (`setTimeout` / `waitForTimeout`):** Replace fixed sleeps with `mock.timers`, WebSocket event promises, or Playwright auto-retrying assertions.
- **Logic trapped inside `server/index.ts` or `src/App.tsx`:** Extract complex derivations into pure modules so they stay fast and easy to unit-test.
- **Forgetting to update `docs/system-diagram.md`:** Leaving new test suites or architecture/approach changes undocumented causes drift (and fails `server/testing-doc.test.ts`).

---

## Pre-PR Verification Checklist (For Future LLMs)

Before opening or updating a PR, verify every item:

- [ ] Branch is built cleanly on top of the latest `origin/main`.
- [ ] Every behavioral change has new or updated tests at the appropriate Chalice layer(s) (happy path, error paths, edge cases).
- [ ] All tests obey isolation rules (temp `IDEAS_BOARD_DATA_FILE`, ephemeral `PORT`, `IDEAS_BOARD_SYNC_INTERVAL_MS=0`, stub CLIs/fetchers, deterministic teardown).
- [ ] UI changes (`src/App.tsx`, `src/index.css`) have pure-helper unit tests **and** real-browser Playwright verification against freshly built `dist/`.
- [ ] `npm test` passes with zero skipped or weakened assertions.
- [ ] `npm run build` passes cleanly (`tsc -b && vite build`).
- [ ] [docs/system-diagram.md](system-diagram.md) is updated if system design, testing approach, workflows, or `server/*.test.ts` suites changed.
- [ ] PR description lists the tests added/updated and the verification commands run.
