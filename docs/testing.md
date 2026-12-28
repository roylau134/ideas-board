# Testing Guide (Chalice Testing Approach)

This document defines the testing strategy for `ideas-board` and serves as **direct operating instructions for future LLMs and contributors**.

---

## Core Mandate

1. **Always build on top of `main`.** Start every card/task on a fresh branch created from the latest `origin/main`.
2. **Cover every behavioral change with tests.** Do not open a PR for new features, bug fixes, or state-transition changes without adding or updating automated tests covering happy paths, error paths, and edge cases.
3. **Test UI changes in a real browser (Playwright).** Whenever you modify `src/App.tsx`, `src/index.css`, or any user-facing UI flow, add or update a Playwright browser test (`e2e/*.spec.ts` or `server/ui.test.ts`) and run `npm run test:e2e` against the freshly built app in addition to unit-testing extracted pure helpers.
4. **Keep the system diagram in sync.** Whenever work updates system design, testing approach, workflows, or adds/renames a test suite (`server/*.test.ts` or `e2e/*.spec.ts`), update [docs/system-diagram.md](system-diagram.md) (Mermaid diagrams and the Test Coverage Map).
5. **Verify before opening a PR.** Run `npm run test:all` (or `npm test` + `npm run build`, plus `npm run test:e2e` whenever UI/API flows are touched) and confirm every suite passes. Never weaken assertions, delete valid tests, or skip failing tests just to get a green run.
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

In a TypeScript + React + Node HTTP/WebSocket application like `ideas-board`, most regressions do **not** live inside isolated utility helpers—they happen at the **seams**:

- REST routes ([server/index.ts](../server/index.ts)) mutating [server/store.ts](../server/store.ts) and broadcasting WebSocket `/ws` events
- Agent scheduling, auto-pickup pause/resume, conflict resolution, and live `stream-json` progress persistence ([server/agent.ts](../server/agent.ts), [server/agent-progress.ts](../server/agent-progress.ts))
- PR merge/close sync tracking interacting with card state, status badges, and stopping running agents ([server/pr-sync.ts](../server/pr-sync.ts))
- React UI ([src/App.tsx](../src/App.tsx)) consuming REST responses and WebSocket broadcasts to render immediate feedback without race conditions

A traditional unit-heavy pyramid with deep internal mocking creates brittle tests that pass while real module wiring breaks. An inverted "ice-cream cone" made mostly of browser E2E tests is slow and fragile. The **Chalice** puts the heaviest investment in **fast, isolated local integration/contract tests** (the wide bowl), supported by an **always-on static analysis base**, a **focused unit test stem** for pure logic, and a **selective Playwright browser E2E rim** for real UI behavior.

> **Local Contract Harness Discipline (AWS Chalice Pattern):** Our integration layer follows the thin-handler, context-managed local harness pattern popularized by frameworks like AWS Chalice (`with Client(app) as client:`): keep route handlers thin, exercise HTTP routes and background handlers locally without live external services, isolate every test suite in a temporary sandbox (`IDEAS_BOARD_DATA_FILE`, ephemeral port, stubbed CLIs/fetchers), and tear down every resource deterministically on exit.

---

## How the Chalice Maps to `ideas-board`

| Chalice Layer | Weight & Purpose | Tooling & Commands | Current `ideas-board` Coverage |
| --- | --- | --- | --- |
| **4. Rim — E2E / Browser UI** | Selective; critical user flows, DOM/CSS rendering, modal interactions, responsive layout, live WebSocket UI feedback | `npm run test:e2e` (`npm run build && playwright test`, configured via [playwright.config.ts](../playwright.config.ts)) and embedded Playwright check in `npm test` | [e2e/resolve-conflict.spec.ts](../e2e/resolve-conflict.spec.ts), [server/ui.test.ts](../server/ui.test.ts) |
| **3. Wide Bowl — Integration & Contract (Primary Focus)** | Largest investment; real wiring across HTTP API, WebSocket `/ws`, `store`, agent scheduler/runner, and PR sync in isolated local sandboxes | `npm test` (`tsx --test server/*.test.ts`) with `node:test`, `ws`, ephemeral ports, temp `IDEAS_BOARD_DATA_FILE`, `mock.timers`, and stub CLIs/fetchers | [server/api.test.ts](../server/api.test.ts), [server/agent.test.ts](../server/agent.test.ts), [server/pr-sync.test.ts](../server/pr-sync.test.ts) |
| **2. Stem — Focused Unit Tests** | Targeted; pure state derivations, parsers, formatters, boundary cases, and documentation integrity | `npm test` (`tsx --test server/*.test.ts`) with `node:test` + `node:assert/strict` | [server/resolve-conflict.test.ts](../server/resolve-conflict.test.ts), [server/progress.test.ts](../server/progress.test.ts), [server/refresh-state.test.ts](../server/refresh-state.test.ts), [server/pickup-state.test.ts](../server/pickup-state.test.ts), [server/date.test.ts](../server/date.test.ts), [server/testing-doc.test.ts](../server/testing-doc.test.ts) |
| **1. Base — Static Analysis & Build** | Always on; catches TypeScript type errors, unused locals/parameters, bad imports, and Vite bundle regressions | `npm run build` (`tsc -b && vite build`) | Strict type-check on `src/` ([tsconfig.json](../tsconfig.json)) + Vite production bundle of `dist/` + runtime TS verification of `server/` via `tsx` |

### Quick Command Reference

```bash
npm run build     # Base: strict TypeScript check (tsc -b) + Vite production build (dist/)
npm test          # Stem + Wide Bowl (+ server/ui.test.ts): tsx --test server/*.test.ts
npm run test:e2e  # Base + Rim: build dist/ & run Playwright specs in e2e/*.spec.ts
npm run test:all  # Full Chalice run: npm test && npm run test:e2e
```

---

## Decision Matrix for Future LLMs

Before writing code, classify your change and cover **every applicable layer**:

| What You Changed | Required Chalice Layers | Where to Add / Update Tests |
| --- | --- | --- |
| Pure helper, state derivation, parser, or formatter (`src/date.ts`, `src/progress.ts`, `src/refreshState.ts`, `src/pickupState.ts`, `src/resolveConflict.ts`, `server/agent-progress.ts`, `server/pr-sync.ts`) | **Base** (`npm run build`) + **Stem** (unit tests for happy paths, error paths, boundaries) | Matching `server/*.test.ts` file (e.g., [server/progress.test.ts](../server/progress.test.ts), [server/resolve-conflict.test.ts](../server/resolve-conflict.test.ts)) |
| Store persistence, scheduler, agent runner, or PR sync ([server/store.ts](../server/store.ts), [server/agent.ts](../server/agent.ts), [server/pr-sync.ts](../server/pr-sync.ts)) | **Base** + **Wide Bowl** (isolated local integration tests with real `store`, `mock.timers`, stub CLI/fetchers) + **Stem** (for any extracted pure helpers) | [server/agent.test.ts](../server/agent.test.ts) or [server/pr-sync.test.ts](../server/pr-sync.test.ts) |
| HTTP endpoints or WebSocket broadcasts ([server/index.ts](../server/index.ts)) | **Base** + **Wide Bowl** (ephemeral server contract tests covering HTTP status codes, JSON response shapes, `400`/`404`/`409` errors, and `/ws` events) | [server/api.test.ts](../server/api.test.ts) |
| UI rendering, modals, buttons, badges, styles, or live client state ([src/App.tsx](../src/App.tsx), [src/index.css](../src/index.css)) | **Base** + **Stem** (extract non-trivial UI derivation into a pure `src/*.ts` helper and unit-test it) + **Wide Bowl** (if API/WS contract changed) + **Rim** (Playwright browser test against built `dist/` + isolated local server) | Pure helper test in `server/*.test.ts` + Playwright spec in `e2e/*.spec.ts` (or [server/ui.test.ts](../server/ui.test.ts)) |
| Testing strategy, system architecture, workflows, or test suite inventory ([docs/testing.md](testing.md), [AGENTS.md](../AGENTS.md), [docs/system-diagram.md](system-diagram.md)) | **Base** + **Stem** (keep doc integrity assertions green) + update Mermaid diagram & Test Coverage Map | [docs/system-diagram.md](system-diagram.md) + [server/testing-doc.test.ts](../server/testing-doc.test.ts) |

---

## Layer-by-Layer Playbooks & Patterns

### Layer 1 (Base): Static Analysis & Build

- Run `npm run build` (`tsc -b && vite build`) to enforce strict TypeScript rules (`strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`) in [tsconfig.json](../tsconfig.json) and verify Vite builds `dist/` cleanly.
- Never suppress type errors with `any`, `@ts-ignore`, or `@ts-expect-error` to silence failures.
- Keep shared request/response and board state types in [src/types.ts](../src/types.ts) so frontend and backend stay type-aligned at compile time.

### Layer 2 (Stem): Focused Unit Tests

- Extract non-trivial UI view-model logic, status badge derivations, formatting, and parsing out of [src/App.tsx](../src/App.tsx) into pure, side-effect-free modules under `src/*.ts` (following [src/resolveConflict.ts](../src/resolveConflict.ts), [src/refreshState.ts](../src/refreshState.ts), [src/pickupState.ts](../src/pickupState.ts), [src/progress.ts](../src/progress.ts), [src/date.ts](../src/date.ts)).
- Use Node's built-in `node:test` and `node:assert/strict` in `server/<feature>.test.ts`.
- Test **inputs -> observable outputs**, boundary thresholds (e.g., quiet vs. possibly stuck durations, empty strings, missing `prUrl`, invalid URLs), and state transitions—not internal implementation details.

### Layer 3 (Wide Bowl — Primary Focus): Isolated Local Integration & Contract Tests

This is where most of your testing effort should go. Wire real internal modules together (`index.ts` + `store.ts` + `agent.ts` + `pr-sync.ts`) and stub **only external process/network boundaries** (`agy`, `claude`, `gh`, real git remotes, wall-clock timers).

#### Pattern A — Module Integration Harness (`server/agent.test.ts`, `server/pr-sync.test.ts`)

1. **Set `IDEAS_BOARD_DATA_FILE` before importing `store.js` or `agent.js`.** `store` initializes from `process.env.IDEAS_BOARD_DATA_FILE` at module load time, so always use dynamic `await import(...)` *after* creating an isolated `os.tmpdir()` path:

```ts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it, mock } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-feature-test-'));
process.env.IDEAS_BOARD_DATA_FILE = path.join(tempDir, 'state.json');

const { store } = await import('./store.js');
const { scheduleCardIfEligible, cancelScheduledCard } = await import('./agent.js');
```

2. **Use `mock.timers` for scheduled delays** (`triage` auto-move, auto-pickup delay, heartbeats) and always call `mock.timers.reset()` in a `finally` block so real async timers aren't left frozen.
3. **Never invoke real `agy`, `claude`, or `gh` CLIs.** Use fast deterministic stub commands (e.g., `node -e "console.log('PR_URL: https://github.com/acme/repo/pull/1'); process.exit(0)"`) or injected fake fetchers/executors (as in [server/pr-sync.test.ts](../server/pr-sync.test.ts)).
4. **Reset state deterministically.** Cancel pending timers, stop any spawned child processes, delete created cards in `beforeEach`, and remove `tempDir` in `after`.

#### Pattern B — Ephemeral HTTP + WebSocket Contract Harness (`server/api.test.ts`)

1. Allocate a free ephemeral port with `net.createServer()` bound to `127.0.0.1` port `0`.
2. Spawn `node_modules/.bin/tsx server/index.ts` with:
   - `PORT`: the ephemeral port
   - `IDEAS_BOARD_DATA_FILE`: a temp file inside `os.tmpdir()`
   - `IDEAS_BOARD_SYNC_INTERVAL_MS: '0'` (disables background 5s polling so tests trigger `/api/sync` deterministically)
3. Poll `GET /api/state` until HTTP `200` before running assertions.
4. Connect a real `WebSocket` client (`ws`) to `ws://127.0.0.1:${port}/ws` to verify live `{ type: 'state' }` and `{ type: 'sync' }` broadcasts alongside REST responses (`200`, `201`, `202`, `400`, `404`, `409`).
5. Tear down cleanly in `after`: close WebSockets, send `SIGTERM` (with `SIGKILL` fallback) to the server process, and `fs.rmSync(tempDir, { recursive: true, force: true })`.

### Layer 4 (Rim): Selective E2E / Browser UI Tests (Playwright)

Use Playwright to verify real user-visible behavior in a real browser against the freshly built production bundle (`dist/`) and an isolated ephemeral server.

- **Primary home for browser specs:** `e2e/*.spec.ts` (see [e2e/resolve-conflict.spec.ts](../e2e/resolve-conflict.spec.ts)), configured by [playwright.config.ts](../playwright.config.ts) and executed via `npm run test:e2e` (which automatically runs `npm run build && playwright test`).
- **Browser binary resolution:** [playwright.config.ts](../playwright.config.ts) uses Playwright's bundled Chromium when present, automatically falls back to system Google Chrome on macOS (`/Applications/Google Chrome.app`), and supports overriding via `PLAYWRIGHT_CHANNEL`.
- **Embedded `npm test` browser suite:** [server/ui.test.ts](../server/ui.test.ts) runs a Playwright check with a mocked `gh` CLI placed first on `PATH` and skips gracefully only if `dist/index.html` or a browser binary is absent. When adding new UI features, prefer adding a dedicated spec under `e2e/*.spec.ts` so `npm run test:e2e` and `npm run test:all` fail loudly if a browser regression occurs.
- **What to verify in Playwright:**
  - Critical end-to-end user flows (creating/opening cards, clicking action buttons, immediate pending/spinner feedback, live WebSocket updates without manual refresh)
  - Modal close & re-open resilience mid-run, retry after failure or **Kill Agent**
  - User-visible error banners (`400`/`409` feedback) and PR status badge rendering (`Conflicts`, auto-move to **Done** / **Triage**)
  - Responsive/narrow viewport layout where footer buttons or banners could clip or overflow
- **Anti-flakiness rules:**
  - Never use arbitrary `page.waitForTimeout(...)` sleeps; rely on Playwright's auto-retrying web-first assertions (`await expect(locator).toBeVisible()`, `toContainText()`, `toHaveCount()`).
  - Query by accessible roles, labels, and visible text (`getByRole`, `getByText`, `getByLabel`) rather than brittle CSS class chains.
  - Seed isolated state via temp `IDEAS_BOARD_DATA_FILE` and `PUT /api/config` with `IDEAS_BOARD_SYNC_INTERVAL_MS=0` and deterministic stub commands (or mocked `gh` binary on `PATH`).

---

## Anti-Patterns to Avoid

| Anti-Pattern | Why It Breaks Chalice Confidence | Do This Instead |
| --- | --- | --- |
| Mocking internal modules (`store`, `agent-progress`, `pr-sync`) inside integration tests | Tests stay green while real wiring between server, store, and WebSocket breaks | Wire real internal modules in a temp sandbox; stub only external CLIs (`agy`, `claude`, `gh`) and timers |
| Importing `./store.js` before setting `IDEAS_BOARD_DATA_FILE` | Mutates the developer's real `.ideas-board.json` and causes cross-test pollution | Create `tempDir`, assign `process.env.IDEAS_BOARD_DATA_FILE`, then dynamically `await import('./store.js')` |
| Leaving background 5s PR sync active in API/E2E tests | Triggers unexpected `gh` invocations and flaky WebSocket timing | Always set `IDEAS_BOARD_SYNC_INTERVAL_MS=0` in test server environments |
| Calling live `agy`, `claude`, or `gh` binaries in tests | Slow, non-deterministic, consumes quota, fails offline | Use `node -e ...` stub commands, injected fake fetchers, or a temporary mock `gh` script prepended to `PATH` |
| Relying only on unit tests for `src/App.tsx` / `src/index.css` changes | Misses broken DOM wiring, modal state bugs, CSS overflow, and WebSocket UI updates | Unit-test pure helpers **and** run Playwright E2E against the built `dist/` bundle |
| Sleeping with `waitForTimeout` / fixed `setTimeout` polls | Creates slow, timing-dependent flakes on busy machines | Use `mock.timers` for unit/module timers and event/condition waits (`expect(locator)`, WS message promises) |
| Weakening assertions, deleting valid tests, or skipping failures | Hides regressions behind a false green build | Fix the underlying bug or update assertions only when the specification intentionally changed |
| Forgetting [docs/system-diagram.md](system-diagram.md) | Architecture and Test Coverage Map drift out of sync with the repo | Update Mermaid diagrams and the Test Coverage Map in the same PR |

---

## Pre-PR Verification Checklist

Before committing and opening a PR, every LLM/contributor must verify:

- [ ] Branch was created cleanly from the latest `origin/main` (no stale base or unrelated files).
- [ ] Every behavioral change is covered at the appropriate Chalice layers (Base + Stem + Wide Bowl + Rim as applicable).
- [ ] UI changes (`src/App.tsx`, `src/index.css`, user flows) are verified in Playwright against a fresh `npm run build`.
- [ ] `npm run build` passes with zero TypeScript or Vite errors.
- [ ] `npm test` passes with zero failing suites and no leaked processes or temp files.
- [ ] `npm run test:e2e` (or `npm run test:all`) passes whenever UI, API, or E2E flows were touched.
- [ ] [docs/system-diagram.md](system-diagram.md) reflects any updated architecture, workflow, or new/renamed test suite (`server/*.test.ts` or `e2e/*.spec.ts`).
- [ ] PR description summarizes **which Chalice layers were tested**, exact commands run, and results (or explicitly justifies a docs-only exception).
