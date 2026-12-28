# Testing Guide (Chalice Testing Approach)

This document defines the testing strategy for `ideas-board` and serves as **direct operating instructions for future LLMs and contributors**.

---

## Core Mandate

1. **Cover every behavioral change with tests.** Do not merge new features, bug fixes, or state-transition changes without adding or updating automated tests.
2. **Test UI changes in a real browser (Playwright).** Whenever you modify `src/App.tsx`, `src/index.css`, or user-facing UI flows, verify the built app in a real browser (Playwright) in addition to unit-testing extracted pure UI helpers.
3. **Keep the system diagram in sync.** Whenever work updates system design, testing approach, workflows, or adds/renames a test suite, update [docs/system-diagram.md](system-diagram.md) (diagrams and the Test Coverage Map).
4. **Verify before finishing.** Run `npm test` and `npm run build` and confirm both pass. Never weaken assertions, delete valid tests, or skip failing tests just to get a green run.
5. **Explain docs-only exceptions.** If a change is strictly non-behavioral (for example, typos or formatting), state clearly why no new tests were required.

---

## What Is the Chalice Testing Approach?

The **Chalice Testing Approach** (also known as Kent C. Dodds' **Testing Trophy**, shaped like a chalice—wide base, narrow stem, wide bowl, focused rim) optimizes for **maximum confidence per minute of execution and maintenance**:

> *"Write tests. Not too many. Mostly integration."* — Guillermo Rauch / Kent C. Dodds
>
> *"The more your tests resemble the way your software is used, the more confidence they can give you."*

```text
          ___________________
         /    E2E / UI       \        <- Rim: Selective Playwright browser tests
        /     (Playwright)    \          for critical user journeys & UI regressions
       /_______________________\
      /                         \
     |    Integration & Contract |    <- Wide Bowl (Bulk of effort, highest ROI):
     |    Tests (HTTP / WS /     |       Real internal wiring (server + store +
     |    Store / Agent / Sync)  |       agent + pr-sync) in isolated harnesses
      \_________________________/
                 |   |
                 | U |                <- Stem: Focused Unit Tests for pure helpers,
                 | n |                   parsers, formatters, and edge cases
                 | i |
                 | t |
         ________|___|________
        |   Static Analysis   |       <- Base: TypeScript strict type-checking
        |  (tsc -b + build)   |          & Vite bundle verification
        |_____________________|
```

### Why a Chalice Instead of a Traditional Pyramid?

In a TypeScript + React + Node HTTP/WebSocket application like `ideas-board`, most regressions do **not** happen inside isolated utility functions—they happen at the **seams**:

- REST routes (`server/index.ts`) mutating `store` and broadcasting WebSocket `/ws` events
- Agent scheduling, auto-pickup pause/resume, conflict resolution, and live `stream-json` progress persistence
- PR merge sync tracking interacting with card state and stopping running agents
- React UI consuming REST responses and WebSocket broadcasts to render immediate feedback

A heavy unit-test pyramid with deep internal mocking creates brittle tests that pass while real wiring breaks. Conversely, an inverted "ice-cream cone" made mostly of browser E2E tests is slow and flaky. The **Chalice** puts the heaviest investment in **fast, isolated local integration/contract tests** (the wide bowl), supported by **always-on static analysis** (base), **focused unit tests** for pure logic (stem), and **selective Playwright E2E tests** for real UI flows (rim).

> **Local Harness Discipline:** Our integration layer also follows thin-handler, context-managed local contract testing (the same local-client isolation pattern popularized by frameworks like AWS Chalice): keep route handlers thin, run every test suite inside an isolated temporary sandbox (temp `IDEAS_BOARD_DATA_FILE`, ephemeral port, stubbed external CLIs), and tear down every resource deterministically on exit.

---

## How the Chalice Maps to `ideas-board`

| Chalice Layer | Role & Weight | Tooling & Commands | `ideas-board` Coverage |
| --- | --- | --- | --- |
| **4. E2E / Browser UI (Rim)** | Selective; critical user flows, DOM/CSS rendering, WebSocket UI updates | **Playwright** against locally built `dist/` + ephemeral `server/index.ts` | Browser verification of card creation, modal interactions, Resolve Conflict UI feedback, Pause/Resume pickup, Refresh/Sync indicators |
| **3. Integration & Contract (Wide Bowl — Primary Focus)** | Largest investment; verifies real internal module collaboration & HTTP/WS contracts | `npm test` (`tsx --test server/*.test.ts`) using `node:test`, `fetch`, `ws`, temp files, `mock.timers`, stub commands | [server/api.test.ts](../server/api.test.ts), [server/agent.test.ts](../server/agent.test.ts), [server/pr-sync.test.ts](../server/pr-sync.test.ts) |
| **2. Unit Tests (Stem)** | Focused; fast coverage of pure helpers, parsers, state derivations, and boundaries | `npm test` (`tsx --test server/*.test.ts`) importing pure functions from `src/*.ts` and `server/*.ts` | [server/resolve-conflict.test.ts](../server/resolve-conflict.test.ts), [server/progress.test.ts](../server/progress.test.ts), [server/refresh-state.test.ts](../server/refresh-state.test.ts), [server/pickup-state.test.ts](../server/pickup-state.test.ts), [server/date.test.ts](../server/date.test.ts), [server/testing-doc.test.ts](../server/testing-doc.test.ts) |
| **1. Static Analysis (Base)** | Always-on; catches type errors, unused variables, invalid imports, bundling regressions | `npm run build` (`tsc -b && vite build`) | All TypeScript code in `src/` (`tsconfig.json` strict mode) + Vite production bundle |

---

## Decision Matrix for Future LLMs

Before writing code, classify your change and cover **every** required layer:

| What You Are Changing | Required Chalice Layers | Concrete Actions |
| --- | --- | --- |
| **Pure UI state helper / formatter / parser** (`src/*.ts`, `server/agent-progress.ts`, URL parsers) | Static + Unit (+ Integration if wired into an API/flow) | Add/update fast unit tests in `server/*.test.ts` covering happy paths, boundaries, and malformed inputs. |
| **Store, scheduler, agent runner, or PR sync logic** (`server/store.ts`, `server/agent.ts`, `server/pr-sync.ts`) | Static + Integration (+ Unit for pure helpers) | Add/update integration tests in `server/agent.test.ts` or `server/pr-sync.test.ts` using isolated temp storage, `mock.timers`, and stubbed CLIs/fetchers. |
| **HTTP or WebSocket endpoint** (`server/index.ts`) | Static + Integration (API/WS Contract) | Add/update tests in `server/api.test.ts` asserting status codes (`200`/`201`/`202`/`400`/`404`/`409`), JSON payloads, persisted state, and `/ws` broadcasts. |
| **React UI components, controls, modals, or styles** (`src/App.tsx`, `src/index.css`) | Static + Unit (extracted helpers) + **E2E Browser (Playwright)** | 1. Extract non-trivial display/state logic into pure `src/*.ts` helpers and unit-test them.<br>2. Verify the rendered UI and user interaction end-to-end with Playwright against a local built server (`npm run build` + isolated ephemeral `server/index.ts`). |
| **System architecture, testing approach, or new test file** (`docs/`, `AGENTS.md`, `server/*.test.ts`) | Static + Docs Sync + Integrity Test | Update [docs/system-diagram.md](system-diagram.md) (diagrams + Test Coverage Map) and run `npm test` (which validates doc links and test coverage map sync). |
| **Docs-only / comments / formatting** | Static + Existing Tests | Run `npm test` and `npm run build`; explain in your final summary why no new behavioral tests were needed. |

---

## Step-by-Step Instructions for Future LLMs

Follow these steps in order on every task:

### Step 1: Design Code to Fit the Chalice

- **Keep route handlers thin (`server/index.ts`):** Parse input, validate parameters, call cohesive functions in `server/store.ts`, `server/agent.ts`, or `server/pr-sync.ts`, and send responses. Do not bury complex branching logic directly inside HTTP handlers.
- **Keep React components presentation-focused (`src/App.tsx`):** Extract non-trivial UI state derivation, label/badge computation, countdown math, and formatting into pure TypeScript modules under `src/` (following [src/resolveConflict.ts](../src/resolveConflict.ts), [src/refreshState.ts](../src/refreshState.ts), [src/pickupState.ts](../src/pickupState.ts), [src/progress.ts](../src/progress.ts), and [src/date.ts](../src/date.ts)).
- **Mock only external boundaries:** Keep `store`, `agent`, `pr-sync`, and HTTP/WS wired together for real during integration tests. Only stub external I/O boundaries:
  - External LLM CLIs (`agy`, `claude`) -> deterministic `node -e ...` scripts
  - GitHub CLI (`gh`) -> injected `fetchMergedPrNumbers` function or `IDEAS_BOARD_SYNC_INTERVAL_MS=0`
  - Real workspace state (`.ideas-board.json`) -> temp directory + `IDEAS_BOARD_DATA_FILE`
  - Wall-clock delays -> `node:test` `mock.timers`

### Step 2: Follow Mandatory Isolation & Determinism Rules

Every automated test in this repository **must** obey these rules:

1. **Never read or write the real `.ideas-board.json`.**
   - Create a dedicated temp directory with `fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-...-'))`.
   - Set `process.env.IDEAS_BOARD_DATA_FILE = path.join(tempDir, 'state.json')` **before** importing `./store.js` or `./agent.js`.
   - Because `server/store.ts` reads `IDEAS_BOARD_DATA_FILE` at module evaluation time, use dynamic `await import('./store.js')` and `await import('./agent.js')` *after* setting the env var.
2. **Use ephemeral ports for HTTP/WebSocket tests.**
   - Bind a probe `net.createServer()` on `127.0.0.1` port `0`, read the assigned port, close it, and pass `PORT` to the spawned server. Never hardcode port `4173`.
3. **Disable background `gh` sync polling in API tests unless testing sync.**
   - Pass `IDEAS_BOARD_SYNC_INTERVAL_MS: '0'` when spawning `server/index.ts` in tests so background timers do not invoke `gh`.
4. **Use deterministic stub commands.**
   - Use fast local Node commands such as `node -e process.exit(0)` (success), `node -e process.exit(2)` (failure), or short inline scripts that emit controlled `stdout`/`stderr` or wait for `SIGTERM`.
   - Never invoke real `agy`, `claude`, `gh`, or live git remotes inside automated tests.
5. **Use `mock.timers` safely for time-dependent logic.**
   - Test exact boundary values (for example, `delay - 1` ms vs `delay` ms).
   - Always call `mock.timers.reset()` inside a `finally` block so subsequent tests are unaffected.
6. **Clean up every resource in teardown.**
   - Cancel pending timers (`cancelScheduledCard`), unsubscribe store listeners, close WebSocket connections (`ws.close()`), terminate child processes (`child.kill('SIGTERM')`), and remove temporary directories (`fs.rmSync(tempDir, { recursive: true, force: true })`).
7. **Ensure `npm test` discovers your test file.**
   - `npm test` executes `tsx --test server/*.test.ts`. Place Node unit and integration test files directly under `server/` matching `*.test.ts` (or explicitly update `package.json` if introducing a separate runner such as Playwright).

### Step 3: Test Behavior, Not Implementation Details

For every behavioral change, assert on **observable contracts** rather than internal implementation details:

- **Happy path:** Expected HTTP status, JSON body, persisted card/config state, WebSocket broadcast, and derived UI state.
- **Error & validation paths:** Missing/invalid payloads (`400`), unknown IDs (`404`), duplicate concurrent runs (`409`), missing/invalid `repoPath`, non-zero CLI exit codes, and spawn errors.
- **Concurrency, cancellation & ordering:** Deleting or moving a card cancels scheduled timers or stops a running agent; pausing auto-pickup cancels queued cards while preserving already-running agents; state transitions follow expected order (e.g., `triage -> todo -> in_progress -> pr_review -> done`).
- **Boundaries & malformed data:** Off-by-one delays, split NDJSON chunks, ANSI escape sequences, invalid dates, non-GitHub PR URLs, and missing `prUrl` values.

### Step 4: Browser / Playwright UI Testing (Rim of the Chalice)

When a task modifies UI behavior, visual states, modals, buttons, real-time WebSocket updates, or CSS (`src/App.tsx`, `src/index.css`):

1. **Build the latest frontend bundle first:**
   ```bash
   npm run build
   ```
   (`server/index.ts` serves static assets from `dist/`, so skipping `npm run build` tests stale UI.)
2. **Boot an isolated local server instance on an ephemeral port:**
   - Use a fresh temp directory for `IDEAS_BOARD_DATA_FILE` and a free local `PORT`.
   - Set `IDEAS_BOARD_SYNC_INTERVAL_MS=0` unless specifically testing sync UI.
   - Configure the test board via `PUT /api/config` with `repoPath` pointing to the temp dir and a deterministic stub `agentCommand` (e.g., `node -e "setTimeout(() => process.exit(0), 250)"`) so clicking Run / Resolve Conflict never touches the real repo or runs a real LLM.
3. **Drive the UI like a real user with Playwright:**
   - Prefer user-facing accessible locators: `page.getByRole(...)`, `page.getByLabel(...)`, `page.getByPlaceholder(...)`, `page.getByText(...)`. Avoid brittle DOM-path selectors or styling-only hooks.
   - Verify real end-to-end user outcomes:
     - Immediate UI feedback after clicking buttons (no manual page reload required)
     - Real-time WebSocket updates propagating to cards, badges, headers, and open modals
     - Error banners and recovery states on invalid input or backend errors
     - Zero unexpected browser `console.error` or uncaught `pageerror` events
4. **Keep Playwright coverage focused:**
   - Test critical user flows and UI regressions at the E2E layer.
   - Push exhaustive combinatorial/edge-case coverage down to the Integration (`server/*.test.ts`) and Unit (`src/*.ts` helpers) layers so the suite stays fast and non-flaky.
5. **Tear down cleanly:**
   - Close browser/context, kill the temporary `server/index.ts` process, and remove the temp directory.

### Step 5: Keep the System Diagram Updated

Whenever your change updates:
- System architecture, API/WebSocket flows, state machines, or testing approach, OR
- Adds, removes, or renames any `server/*.test.ts` test file,

you **must** update [docs/system-diagram.md](system-diagram.md) (the relevant Mermaid diagrams and the `## Test Coverage Map` table).

> Note: [server/testing-doc.test.ts](../server/testing-doc.test.ts) automatically verifies that every `server/*.test.ts` file is documented in `docs/system-diagram.md` and that documentation links are valid.

### Step 6: Run Verification & Report Clearly

Before committing or opening a PR, run:

```bash
npm test
npm run build
```

If you modified UI behavior, also run your Playwright verification against the freshly built app.

In your final message and PR description, always report:
- **Chalice layers covered** (Static, Unit, Integration, E2E/Playwright) and the exact test files added or updated.
- **Verification commands run** and their pass/fail results.
- **System diagram updates** (if applicable), or why none were needed.

---

## Reference Patterns

### Pattern 1: Pure Helper Unit Test (Stem)

Use for pure logic extracted from `src/*.ts` or `server/*.ts`. No filesystem, timers, or network needed:

```ts
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatLogTimestamp } from '../src/date.js';

describe('formatLogTimestamp', () => {
  it('labels same-day timestamps as Today with time', () => {
    const now = new Date(2026, 11, 28, 10, 30, 0);
    const sameDay = new Date(2026, 11, 28, 9, 5, 12);

    assert.equal(
      formatLogTimestamp(sameDay.toISOString(), now, 'en-US'),
      `Today, ${sameDay.toLocaleTimeString('en-US')}`,
    );
  });
});
```

### Pattern 2: Isolated Handler & Scheduler Integration Test (Wide Bowl)

Matches [server/agent.test.ts](../server/agent.test.ts). Note the dynamic `await import(...)` **after** setting `IDEAS_BOARD_DATA_FILE`:

```ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it, mock } from 'node:test';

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

describe('example scheduler integration', () => {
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

  it('keeps triage card queued until delay elapses', () => {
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

### Pattern 3: HTTP + WebSocket Contract Integration Test (Wide Bowl)

Matches [server/api.test.ts](../server/api.test.ts):

- Obtain a free ephemeral port via `net.createServer().listen(0, '127.0.0.1')`.
- Spawn `node_modules/.bin/tsx server/index.ts` with `PORT`, `IDEAS_BOARD_DATA_FILE`, and `IDEAS_BOARD_SYNC_INTERVAL_MS: '0'`.
- Poll `GET /api/state` until ready.
- Assert HTTP status codes, JSON contracts, persisted state, and `/ws` broadcasts (`state` and `sync` messages).
- Close WebSockets, kill the child process (`SIGTERM`), and delete `tempDir` in `after()`.

### Pattern 4: Playwright Browser UI E2E Test (Rim)

Use when verifying UI flows against a built local server:

```ts
// Prerequisites: run `npm run build` and start `server/index.ts` on an ephemeral PORT
// with isolated IDEAS_BOARD_DATA_FILE and IDEAS_BOARD_SYNC_INTERVAL_MS=0.
const pageErrors: Error[] = [];
page.on('pageerror', (err) => pageErrors.push(err));

await page.goto(baseUrl);
await page.getByRole('button', { name: /new card/i }).click();
await page.getByPlaceholder(/title/i).fill('Playwright UI smoke card');
await page.getByRole('button', { name: /create/i }).click();

// Assert user-visible outcome without manual reload
await expect(page.getByText('Playwright UI smoke card')).toBeVisible();
expect(pageErrors).toEqual([]);
```

---

## Anti-Patterns to Avoid

- **Ice-Cream Cone testing:** Relying only on manual clicking or slow browser tests while skipping fast integration and unit tests.
- **Over-mocked unit tests:** Mocking `store` or internal helpers so heavily that tests only mirror implementation code and miss real integration bugs.
- **Static import before env setup:** Importing `./store.js` statically before setting `process.env.IDEAS_BOARD_DATA_FILE` mutates the real `.ideas-board.json`.
- **Hardcoded ports (`4173`):** Causes port collisions with local dev servers or concurrent test runs.
- **Calling live external tools in tests:** Running real `agy`, `claude`, `gh`, or real git remotes in automated test suites.
- **Leaked handles:** Leaving timers, WebSockets, listeners, or spawned child processes alive after tests finish.
- **Stale system diagram:** Adding a new test file or changing system design without updating [docs/system-diagram.md](system-diagram.md).
- **Testing stale UI builds:** Running Playwright against `server/index.ts` without running `npm run build` first.
- **Weakening assertions:** Softening assertions or skipping tests to hide regressions.

---

## Pre-PR Checklist

- [ ] Every behavioral change is covered at the right Chalice layer(s) (Static, Unit, Integration, and Playwright E2E for UI changes).
- [ ] Pure logic is extracted from `server/index.ts` and `src/App.tsx` where appropriate.
- [ ] All tests are isolated (temp `IDEAS_BOARD_DATA_FILE`, ephemeral port, `IDEAS_BOARD_SYNC_INTERVAL_MS=0`, deterministic stub commands) and clean up all resources.
- [ ] Happy paths, error paths, edge cases, and cancellation/concurrency cases are covered.
- [ ] [docs/system-diagram.md](system-diagram.md) is updated if architecture, design/approach, or test files changed.
- [ ] `npm test` passes completely.
- [ ] `npm run build` passes completely.
- [ ] Playwright browser verification passed (for UI changes).
- [ ] Final summary and PR description list tests added/updated and exact verification results.
