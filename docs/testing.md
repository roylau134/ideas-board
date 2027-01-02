# Testing Guide (Testing Trophy Approach)

This document defines the testing strategy for `ideas-board` and serves as **direct operating instructions for future LLMs and contributors**.

---

## Core Mandate for Future LLMs

1. **Always build on top of `main` and preserve full git history.** Start every card/task on a fresh branch created from the latest `origin/main`. Keep every follow-up edit, fix, or extra change pushed to the branch as a **new commit** (do NOT amend, squash, or rewrite commits). **No rebase at all** — never run `git rebase` or force-push; when catching up with `main`/`master`, always use `git merge`.
2. **Cover every behavioral change with tests.** Do not open a PR for a feature, bug fix, or state-transition change without adding or updating automated tests for happy paths, error paths, and edge cases.
3. **Verify UI changes in a real browser (Playwright).** Whenever you modify `src/app/App/App.tsx`, `src/app/components/*`, `src/app/hooks/*`, `src/app/index.css`, `src/app/styles/*`, or any user-facing UI flow, add or update Playwright browser tests (`e2e/*.spec.ts` and/or `src/app/App/App.test.ts`) and run `pnpm run test:e2e` against the freshly built `dist/` bundle in addition to unit-testing extracted pure helpers.
4. **Keep production modules modular and focused.** Keep production source files under `src/` modular and under 400 lines (enforced by [src/server/server.test.ts](../src/server/server.test.ts)) so tests stay colocated, reviewable, and low-conflict.
5. **Keep the system diagram and testing docs in sync.** Whenever work updates system design, testing approach, workflows, or adds/renames a test suite (`src/**/*.test.ts` or `e2e/*.spec.ts`), update [docs/system-diagram.md](system-diagram.md) (Mermaid diagrams and Test Coverage Map) and the **Test Suite Inventory** below in the same PR.
6. **Verify before opening a PR.** Run `pnpm run test:all` (or `pnpm run build` + `pnpm test`, plus `pnpm run test:e2e` whenever UI, API, or browser flows are touched) and confirm every suite passes. Never weaken assertions, delete valid tests, or skip failing tests just to turn a run green.
7. **Explain docs-only exceptions.** If a change is strictly prose/formatting with zero behavioral impact, state explicitly in the PR why no behavioral tests were added (note: documentation structure, cross-links, and suite inventory are still enforced by [src/server/testing-doc.test.ts](../src/server/testing-doc.test.ts)).

---

## What Is the Testing Trophy Approach?

The **Testing Trophy Approach** combines two reinforcing principles tailored to `ideas-board`:

1. **The Testing Trophy** (popularized by Kent C. Dodds and inspired by Guillermo Rauch's maxim *"Write tests. Not too many. Mostly integration."*): allocate testing effort across four layers to maximize real-world confidence per minute of runtime and maintenance.
2. **Modular colocated layout & local contract harnesses**: organize source and colocated tests under `src/app/`, `src/server/`, and `src/shared/`, keep entrypoints thin, and test real HTTP/WebSocket/store/scheduler contracts locally in fast isolated sandboxes—stubbing only external boundaries (`agy`, `claude`, `gh`, clock).

> *"The more your tests resemble the way your software is used, the more confidence they can give you."*

```text
          _______________________
         /      E2E / UI         \      <- 4. Top: Selective Playwright browser tests
        /      (Playwright)       \        for critical UI & real-browser journeys
       /___________________________\
      /                             \
     /   Integration & Contract      \  <- 3. Body (PRIMARY FOCUS): Real local
     \   (HTTP, WS, Store, Agent,    /     HTTP/WS server, store, detached runner,
      \      PR Sync, Recovery)     /      scheduler & PR sync in isolated sandboxes
       \___________________________/
                  |     |
                  |Unit |               <- 2. Stem: Focused colocated unit tests for
                  |Tests|                  pure helpers, parsers & state derivations
              ____|_____|____
             / Static Checks \          <- 1. Base: Strict TypeScript (tsc -b) +
            /  & Vite Build   \            Vite production bundle (pnpm run build)
           /___________________\
```

### Why the Testing Trophy Over a Classic Test Pyramid Here?

In `ideas-board`, the highest-risk failures happen **at boundaries**, not inside isolated utility functions:
- Browser UI ↔ REST API ↔ WebSocket live state & sync broadcasts (`src/app/hooks/useBoardSync.ts`, `src/app/components/*` ↔ `src/server/http/*`)
- Scheduler ↔ Detached sidecar runner ↔ Server hot-reload reattachment (`src/server/agent/*` ↔ `src/server/agent-runner.mjs` ↔ `.ideas-board-runs/`)
- Store persistence ↔ Atomic JSON writes ↔ `prUrl` / `prStatus` / `autoPickupPaused` / terminal `Done` & `Cancelled` transitions (`src/server/store.ts`)
- PR sync ↔ `gh` CLI JSON parsing ↔ Local `git log` fallback (`src/server/pr-sync/*`)

Investing heavily in the **Body** (fast local integration & contract tests with zero network/LLM flake), anchored by a strict **Base** (`tsc -b && vite build`), supported by a lean **Stem** of pure-logic unit tests, and topped by a focused **Top** of Playwright browser E2E specs catches real regressions without brittle mock-heavy unit tests or slow E2E bloat.

---

## Quick Commands Reference

All test and build commands live in [package.json](../package.json):

| Command | Trophy Layer(s) | What It Runs |
| --- | --- | --- |
| `pnpm lint` | **Base** | `eslint .` — ESLint flat config (`eslint.config.js`) across `src/**/*.{ts,tsx}`, `e2e/**/*.ts`, and `eslint-rules/**/*.{js,ts}` (TypeScript, import order, React hooks & refresh, and `braid/no-native-html-elements`) |
| `pnpm run format:check` | **Base** | `prettier --check "src/**/*.{ts,tsx}" "e2e/**/*.ts" "eslint-rules/**/*.{js,ts}"` — verifies Prettier formatting against `.prettierrc` (`pnpm run format` to auto-format) |
| `pnpm run build` | **Base** | `tsc -b && vite build` — strict TypeScript checks across `src/` (including colocated `*.test.ts`) + production frontend bundle into `dist/` |
| `pnpm test` | **Stem + Body** (+ embedded UI check) | `tsx --test "src/**/*.test.ts" "src/**/*.test.tsx" "eslint-rules/**/*.test.ts"` — Node's built-in test runner across all unit, integration, contract, ESLint rule, and doc-integrity suites |
| `pnpm run test:e2e` | **Base + Top** | `pnpm run build && playwright test` — builds `dist/` and runs all real-browser Playwright specs under `e2e/` |
| `pnpm run test:all` | **All 4 Layers** | `pnpm test && pnpm run test:e2e` — full pre-PR verification across every layer |

Targeted runs while iterating (always run the full relevant scripts before opening a PR):

```bash
# Run a single colocated test file
pnpm exec tsx --test src/server/agent/executor/executor.test.ts

# Run a single Playwright E2E spec
pnpm run build && pnpm exec playwright test e2e/resolve-conflict.spec.ts
```

---

## Change-to-Test Decision Matrix

Use this table to determine which Testing Trophy layers and files **must** be updated for your task:

| Area Changed | Required Trophy Layers | Where to Add / Update Tests |
| --- | --- | --- |
| Pure UI state / formatting helpers (`src/app/pr-status/pr-status.ts`, `src/app/refresh-state/refresh-state.ts`, `src/app/pickup-state/pickup-state.ts`, `src/app/resolve-conflict/resolve-conflict.ts`, `src/app/date/date.ts`) | **Base + Stem** | Colocated unit test (`src/app/<module>.test.ts`) |
| Shared types & progress health/formatting (`src/shared/types.ts`, `src/shared/progress/progress.ts`) | **Base + Stem** (+ Body if contracts change) | `src/shared/progress/progress.test.ts` (and affected `src/server/**/*.test.ts`) |
| React UI components, hooks, API client, modals, buttons, badges, styles (`src/app/App/App.tsx`, `src/app/components/*`, `src/app/hooks/*`, `src/app/api/*`, `src/app/index.css`, `src/app/styles/*`) | **Base + Stem + Top** | Extract pure derivation into `src/app/*.ts` + colocated unit test **and** add/update Playwright test in `e2e/*.spec.ts` (or `src/app/App/App.test.ts`) |
| HTTP API routes, WebSocket events, store persistence (`src/server/server.ts`, `src/server/http/*`, `src/server/store.ts`) | **Base + Body** (+ Top if UI consumes new contract) | `src/server/server.test.ts`, `src/server/http/sync-and-pickup.test.ts`, `src/server/server-hot-reload.test.ts` (real HTTP/WS server on ephemeral port) |
| Agent scheduler, prompt builder, stream-json parser, detached runner, hot-reload recovery (`src/server/agent/*`, `src/server/agent-progress/*`, `src/server/agent-runner.mjs`) | **Base + Stem + Body** (+ Top for UI progress/recovery) | `src/server/agent-progress/agent-progress.test.ts`, `src/server/agent/agent.test.ts`, `src/server/agent/{scheduler,executor,recovery}.test.ts`, `src/server/server-hot-reload.test.ts`, and `e2e/hot-reload.spec.ts` / `e2e/resolve-conflict.spec.ts` |
| PR discovery, `gh` status/conflict parsing, auto-move, local git fallback, sync tracker, conflict guard (`src/server/pr-sync/*`) | **Base + Stem + Body** | `src/server/pr-sync/parsers/parsers.test.ts`, `src/server/pr-sync/pr-sync.test.ts`, `src/server/pr-sync/tracker/tracker.test.ts`, `src/server/pr-sync/conflict-guard/conflict-guard.test.ts` (and `src/server/http/sync-and-pickup.test.ts` / `src/app/App/App.test.ts` for API/UI sync) |
| Architecture, testing strategy, or LLM docs (`docs/testing.md`, `AGENTS.md`, `docs/system-diagram.md`, `README.md`) | **Base + Body (Doc Integrity)** | `src/server/testing-doc.test.ts` + update [docs/system-diagram.md](system-diagram.md) |

---

## Test Suite Inventory (Mapped by Trophy Layer)

Every test file in the repository belongs to a Testing Trophy layer and must stay listed here and in [docs/system-diagram.md](system-diagram.md):

### Layer 1 — Base (Static Analysis & Build)
- TypeScript strict mode (`tsconfig.json` includes all of `src/`, type-checking app, server, shared modules, and colocated `*.test.ts` files).
- Production Vite bundle check (`pnpm run build`).

### Layer 2 — Stem (Focused Colocated Unit Tests)
- `eslint-rules/no-native-html-elements.test.ts` — Custom ESLint rule (`braid/no-native-html-elements`) enforcing Braid Design System primitives and rejecting native HTML JSX elements across `src/app/**/*.tsx`.
- `src/server/eslint-rules.test.ts` — Programmatic ESLint config verification ensuring `eslint.config.js` enforces arrow functions (`func-style`, `prefer-arrow-callback`, `no-restricted-syntax`) across TS/TSX and `.mjs` files while allowing class methods and object shorthand methods.
- `src/app/comment-action/comment-action.test.ts` — Post-comment **Continue with comment** visibility rules (direct user comments only, card scoping, cancelled & running guards, pre/post-WS sync, hiding after agent reply).
- `src/app/comment-format/comment-format.test.ts` — JIRA-style comment segmentation (`segmentAgentComment`, `isStructuredLogLine`) separating structured agent log lines from Markdown blocks (respecting fenced code blocks), plus activity filtering & counts (`filterComments`, `getCommentCounts`).
- `src/app/context/BoardContext/BoardContext.test.tsx` — `BoardProvider` / `useBoard` guard error, default board state, derived counts, repo filter, and mutation callbacks.
- `src/app/context/CardDragContext/CardDragContext.test.tsx` — `CardDragProvider` / `useCardDrag` guard errors (outside `CardDragProvider` and outside `BoardProvider`) and initial drag state/handlers.
- `src/app/context/LocalModelsContext/LocalModelsContext.test.tsx` — `LocalModelsProvider` / `useLocalModelsContext` guard errors and initial local models state/actions.
- `src/app/context/ModalContext/ModalContext.test.tsx` — `ModalProvider` / `useModals` guard errors, initial modal state/callbacks, and URL query parameter initialization (`?card=...`).
- `src/app/date/date.test.ts` — Relative & full timestamp formatting (`Today`, `Yesterday`, calendar dates).
- `src/app/log-format/log-format.test.ts` — Human-readable log line & activity formatting (translating `step_update`, snake_case events, and tool calls into plain English for non-dev users).
- `src/app/markdown/markdown.test.ts` — Pure Markdown AST parser (`parseMarkdownBlocks`, `parseInlineMarkdown`, `sanitizeUrl`) covering headings, lists, code blocks, `mermaid` diagrams, tables, blockquotes, inline formatting, images, and unsafe URL rejection.
- `src/app/model-state/model-state.test.ts` — Local LLM model dropdown option building (including configured fallback preservation) and scan status display tones (`idle`, `scanning`, `success`, `warning`, `error`).
- `src/app/settings-tabs/settings-tabs.test.ts` — Settings modal tab definitions, repository count label formatting, and collapsible multi-repo expanded state helpers.
- `src/app/pickup-state/pickup-state.test.ts` — Waiting/queued/running card counts, header & TODO pickup labels, paused banner copy.
- `src/app/plan-review-state/plan-review-state.test.ts` — `Plan Review` column header toggle (`Plan First` / `Manual`), tooltips, and contextual empty-state guidance copy.
- `src/app/pr-status/pr-status.test.ts` — PR number extraction, missing PR link detection, `isPrConflicting` / `hasPrConflict` (excluding `done`/`cancelled`), `getPrStatusBadge` tones/labels, `formatSyncNotice`, and `formatCardSyncFeedback`.
- `src/app/refresh-state/refresh-state.test.ts` — Header refresh phases (`syncing`, `active`, `paused`, `error`, `offline`), 30s countdown/progress clamping, diagnostic tooltips, and compact merged RHS RefreshControl layout.
- `src/app/resolve-conflict/resolve-conflict.test.ts` — Task mode labels, active conflict-resolution detection, modal & compact card Resolve Conflict button states (hidden for `done`/`cancelled`), pinned feedback banners, and board/header card status badges.
- `src/app/styles/tokens/tokens.test.ts` — Braid `vars` `vanilla-extract` color token mappings (surfaces, text, borders, semantic tones, distinct critical vs positive tones, and modal backdrop scrim).
- `src/app/styles/styles.test.ts` — `cx(...)` class-name joiner helper and static guard forbidding raw global class selectors (`globalStyle('.class', ...)`) across `src/app/**/*.css.ts`.
- `src/shared/card-key/card-key.test.ts` — JIRA-style card ID prefix normalization, key formatting/parsing, case-insensitive `id`/`key` lookup (`findCardByRef`), URL deep-link parsing (`/?card=IDEA-1`, `/card/IDEA-1`), and share URL building.
- `src/shared/cli-args/cli-args.test.ts` — Default `agy -p` agent command, CLI binary extraction, `--help` output parsing (`parseCliHelpOutput`) with alias merging, alias-aware flag detection, and flag toggling while keeping `-p` at the end.
- `src/shared/credit-error/credit-error.test.ts` — Out-of-credit detection (`AGY_ERROR` JSON, `stream-json` errors, plain-text/ANSI quota messages), `getCardCreditError` / `isCardOutOfCredit` (including legacy `error` backwards compatibility and superseded-error exclusion), `getCardAction` (`Continue` vs `Retry` vs `Run Agent Now` vs `cancelled`), and `STATUS_LABELS`.
- `src/shared/plan/plan.test.ts` — `extractPlanFromOutput` (`PLAN_START`/`PLAN_END` markers, ANSI stripping, fallback), `isCardAwaitingPlanApproval`, and `canDraftPlanForCard`.
- `src/shared/progress/progress.test.ts` — Duration/byte formatting, running health thresholds (`active`, `quiet`, `possibly_stuck`), and progress summary text (including `out_of_credit`).
- `src/shared/repo-color/repo-color.test.ts` — Curated 8-color repo palette, preset/custom `#RRGGBB` normalization, deterministic collision-avoiding color assignment (`resolveRepoColorMap`), and accessible custom hex theme derivation (`getRepoColorTheme`).
- `src/shared/repos/repos.test.ts` — Multi-repo config normalization & legacy single-repo migration (`normalizeRepoConfig`), friendly repo name derivation (`deriveRepoName`), per-card repo resolution with default fallback (`resolveCardRepo`), and board card filtering (`filterCardsByRepo`).
- `src/server/agent-progress/agent-progress.test.ts` — `buildAgentInvocation` stream-json & `--model`/`-m`/`ollama run` auto-injection, NDJSON (`json-events.ts`) & plain-text (`parser.ts`) parsing, ANSI stripping, split-chunk reassembly, heartbeat footers, and `PR_URL` capture (`tracker.ts`).
- `src/server/pr-sync/parsers/parsers.test.ts` — GitHub PR URL & remote URL parsing, reference-PR extraction & exclusion (`extractReferencePrs`), `parseRemotePrItem` conflict detection (`CONFLICTING` + `DIRTY`), git log merged-PR extraction, branch mentions, and tracked/untracked counts (skipping terminal & pre-implementation columns).

### Layer 3 — Body (Isolated Local Integration & Contract Tests)
- `src/server/card-key.test.ts` — JIRA-style card ID legacy migration, sequential numbering, custom `cardKeyPrefix`, `GET`/`PATCH`/`DELETE /api/cards/:key` lookup, and `Task ID:` injection in agent prompts.
- `src/server/cli-args/cli-args.test.ts` — Server-side auto-fetching of CLI arguments and descriptions via `<binary> --help` (`fetchCliArgs`), stderr fallback, missing-binary error handling, and blank command guard.
- `src/server/agent/agent.test.ts` — `canResolveConflict`, terminal `Cancelled` column guards (`isTerminalColumn`, skipping scheduling/runs), `resolveAgentTaskMode`, `buildPrompt`, `validateAgentCommand`, comment PR URL fallback, conflict-resolution execution, and `continue` mode prompt building & execution from a direct user comment.
- `src/server/agent/concurrency.test.ts` — `DEFAULT_MAX_CONCURRENT_CARDS` (2), `normalizeMaxConcurrentCards`, FIFO waiting queue ordering, preserving queue position & `resolve_conflict` mode, auto-pickup queueing, dynamic limit raise/lower, queue removal on cancel/stop/column move/pause, and slot release on spawn failure.
- `src/server/agent/scheduler/scheduler.test.ts` — Triage auto-promotion, delay timers, and auto-pickup pause/resume (skipping terminal `Done` & `Cancelled` cards).
- `src/server/agent/executor/executor.test.ts` — `stopAgentForCard` SIGTERM/SIGKILL escalation, live `stream-json` progress updates, silent-process heartbeats, `PR_URL` capture across truncation, and headless permission-denial guard.
- `src/server/agent/plan-workflow.test.ts` — Plan Review lifecycle (`requirePlanApproval`, `POST /api/cards/:id/plan`, `PUT /api/cards/:id/plan`, `POST /api/cards/:id/approve-plan`), screenshot attachment upload/serving (`POST /api/cards/:id/attachments`, `GET /api/attachments/:cardId/:filename`), Markdown + Mermaid prompt guidance, and cancelled card guards.
- `src/server/agent/recovery/recovery.test.ts` — Stale running/queued state reconciliation, detached hot-reload reattachment (`detachAllActiveAgents`, `recoverAgentsOnStartup`), mid-restart finalization, kill after reload, and dead `runDir` cleanup.
- `src/server/models/models.test.ts` — Local LLM model output parsers (`parseAgyModelsOutput`, `parseOllamaListOutput`, `parseLlmModelsOutput`, `parseGenericModelsOutput`), configured binary scanning, error reporting, and multi-CLI fallback probing.
- `src/server/multi-repo.test.ts` — Multi-repo server integration: legacy single-repo migration, backward-compatible `PUT /api/config`, `POST /api/cards` & `PATCH /api/cards/:id` with `repoId`, running agents in distinct repo `cwd`s with per-repo prompts, and independent multi-repo PR sync & local git fallback.
- `src/server/http/models-api.test.ts` — `GET /api/models`, `POST /api/models/scan` (with WS broadcast & error handling), `PUT /api/config { agentModel }`, and end-to-end verification that running a card passes `--model` and `IDEAS_BOARD_AGENT_MODEL` to the CLI.
- `src/server/pr-sync/pr-sync.test.ts` — Repo batching, shorthand `PR #N` & branch-name discovery, reference-PR exclusion, merged->`Done` and closed->`Triage` auto-moves, skipping terminal (`Done`, `Cancelled`) & pre-implementation (`Triage`, `TODO`, `Plan Review`) cards, live `prStatus` persistence, local git fallback on `gh` failure, and targeted single-card sync.
- `src/server/pr-sync/tracker/tracker.test.ts` — `SyncStateTracker` transitions, concurrent run deduplication, error handling, and `createSyncScheduler` lifecycle.
- `src/server/pr-sync/conflict-guard/conflict-guard.test.ts` — `createPrConflictGuard` post-run PR conflict check, automatic `resolve_conflict` agent re-trigger, infinite-loop retry cap, and clean reset.
- `src/server/http/concurrency.test.ts` — Default `maxConcurrentCards: 2`, invalid config normalization, `202 { queued: true }` on `/run`, `/resolve-conflict`, and `/continue` at capacity, preserving `resolve_conflict` & `continue` (`triggerCommentId`) across queueing, and draining queued cards via `PUT /api/config`.
- `src/server/http/sync-and-pickup.test.ts` — `POST /api/sync`, `GET /api/sync/status`, `POST /api/cards/:id/sync`, `POST /api/cards/:id/comments` explicit `PR_URL:` capture, `POST /api/pickup`, and `PUT /api/config` pause/resume.
- `src/server/server-hot-reload.test.ts` — Server restart & real `tsx watch` hot-reload agent catch-back integration (live WS streaming, duplicate `409` guard, post-reload stop, `PR_URL` completion).
- `src/server/server.test.ts` — Full live Node HTTP + WebSocket contract suite on ephemeral ports: triage -> agent -> PR review lifecycle, stop/kill, moving cards to `Done`/`Cancelled` (stopping running/queued agents & rejecting `/run`, `/resolve-conflict`, and `/continue` with `400` on `Cancelled`), resolve conflict (`202` / `400` / `409`), `POST /api/cards/:id/continue` validation & execution, live `agentProgress` WS streaming, modular repository layout, and production source-file modularity (< 400 lines) guard.
- `src/server/ci-workflow.test.ts` — GitHub Actions CI pipeline verification (`.github/workflows/ci.yml` triggers, least-privilege permissions, concurrency cancellation, `pnpm/action-setup@v4`, `pnpm install --frozen-lockfile`, `pnpm run build`, `pnpm test`, and Playwright `pnpm run test:e2e`).
- `src/server/testing-doc.test.ts` — Documentation & governance integrity tests verifying Testing Trophy rules, `AGENTS.md` / `README.md` cross-links, valid local markdown links, `pnpm` packageManager/lockfile hygiene, valid `package.json` pnpm script references, absence of stale legacy repository paths, and 100% test-suite registration across `docs/testing.md` and `docs/system-diagram.md`.

### Layer 4 — Top (Selective Playwright Browser E2E Tests)
- `e2e/card-id.spec.ts` — Real-browser Playwright suite for JIRA-style card IDs: board & modal ID badges (`IDEA-1`), URL deep-link sync (`/?card=IDEA-1`, `/card/idea-1`), **Copy link** button feedback, and configurable prefix in **Settings**.
- `e2e/cli-args-settings.spec.ts` — Real-browser Playwright suite for the default `agy -p` CLI command and **Settings** auto-fetched CLI arguments checkbox list: verifying default `agy -p`, dynamic `--help` fetching via `/api/cli-args`, toggling flags on/off while preserving `-p` at the end, persisting across reload, and hiding for unknown commands.
- `e2e/auto-update-refresh.spec.ts` — Real-browser Playwright suite for the compact merged RHS auto-update & refresh control: RHS placement (removed from LHS with no duplicate standalone `Refresh` button), compact size, 30s default countdown & tooltip, manual click triggering `/api/sync` (moving merged PRs to **Done**), and pause/resume toggle behavior.
- `e2e/braid-design-system.spec.ts` — Real-browser Playwright suite for the **Braid Design System** (`seekJobs` theme) integration: verifies `BraidProvider` theme styling, Braid header (`Heading`, `Badge`, `Button`), `Alert` status banners, board columns/cards, and Braid form modals (`TextField`, `Textarea`, `Dropdown`, `Checkbox`).
- `e2e/out-of-credit.spec.ts` — Real-browser Playwright suite for out-of-credit handling: verifies `AGY_ERROR` / quota exhaustion pauses cards with `Out of credit` pill, `.credit-alert` reset hint banner, and **Continue** button (instead of **Retry**), clicking **Continue** calls `POST /api/cards/:id/continue` with continuation prompt and completes to **PR Review**, generic errors still show **Retry**, and backwards-compatible legacy `error` cards with quota logs render `Out of credit` + **Continue**.
- `e2e/plan-review.spec.ts` — Real-browser Playwright suite for the **Plan Review** workflow: Settings toggle (`requirePlanApproval`), drafting a Markdown + Mermaid system flow plan into **Plan Review**, rendering Markdown & Mermaid SVG diagrams, editing plan Markdown with Write/Preview tabs and screenshot attachment upload, and approving to implement through to **PR Review**.
- `e2e/cancelled-status.spec.ts` — Real-browser Playwright suite for the **Cancelled** status: 7-column single-row Kanban layout, clicking **Cancel Card** in the modal (clearing conflict highlight/button, showing cancelled notice, hiding Check Status & Resolve Conflict, disabling Run Agent Now), reopening a cancelled card via the status dropdown, stopping an actively running agent when moved to **Cancelled**, and creating a card directly in **Cancelled**.
- `e2e/card-detail-comments.spec.ts` — Real-browser Playwright suite for the 2-column Card Detail modal and JIRA-like comment section: verifies side-by-side details & activity columns, Markdown rendering in agent and user comments (headings, bold, inline code, fenced code blocks), mixed log + Markdown segmentation, **Raw** / **Readable** toggle, and activity filter tabs (`All`, `Comments`, `Agent`).
- `e2e/comment-continue.spec.ts` — Real-browser Playwright suite for the post-comment **Continue with comment** action: verifying the button stays hidden for pre-existing comments, appears only directly after user submission, supports dismissing, triggers `POST /api/cards/:id/continue` with `User Comment to Continue From:` prompt & live `Continuing` progress, stays hidden after agent reply, and stays hidden on `Cancelled` or already-running cards.
- `e2e/max-concurrent-cards.spec.ts` — Real-browser Playwright suite for **Max Concurrent Running Cards**: verifies default `0/2 max` indicator on **In Progress**, updating the limit via **Settings**, queueing excess runs with the `Queued` pill and **Cancel Queue** button, and immediately draining queued cards when the limit is raised in **Settings**.
- `e2e/multi-repo.spec.ts` — Real-browser Playwright suite for **Multiple Repositories**: adding a second repository in Settings, persistence across reload, creating cards assigned to different repos with repo badges, filtering the board by repository in the header, and reassigning a card's repository in `CardModal`.
- `e2e/settings-tabs.spec.ts` — Real-browser Playwright suite for **Tabbed Settings Modal**: Braid `Tabs` navigation (`Repositories`, `Agent & CLI`, `Workflow & Board`), repo count badge, unsaved edit persistence across tabs, atomic save, and collapsible multi-repo items.
- `e2e/hot-reload.spec.ts` — Real-browser Playwright suite verifying mid-run server restart without browser refresh, WebSocket auto-reconnection, `reattached` progress tag & step, live post-reload output & `PR_URL` transition to **PR Review**, and killing a reattached agent from the UI.
- `e2e/initial-prompt.spec.ts` — Real-browser Playwright suite verifying the **View Initial Prompt** button under the progress panel, opening the **Initial LLM Prompt** popup modal with prompt text & Copy button, closing only the popup on Escape, and hiding the button when no initial prompt is recorded.
- `e2e/local-models.spec.ts` — Real-browser Playwright suite for local LLM model discovery & selection: scanning available local models via the header **Scan** button, selecting & persisting a model across page reloads, re-scanning inside **Repo Settings** to pick up newly available models, passing `--model <id>` & `IDEAS_BOARD_AGENT_MODEL` when running a card agent, and displaying clear error feedback when scanning an unavailable CLI binary.
- `e2e/readable-logs.spec.ts` — Real-browser Playwright suite verifying human-readable progress steps & agent logs (replacing raw `step_update`/`stream-json`/tool jargon with plain English and supporting the **Raw** / **Readable** toggle).
- `e2e/resolve-conflict.spec.ts` — Real-browser Playwright suite covering Resolve Conflict flows (with and without `prUrl`), immediate spinning UI/header pill/pinned feedback banner, live `stream-json` progress, modal close & re-open mid-run, retry after failure or **Kill Agent**, `400` validation banners, stale-running recovery, manual runs while paused, and narrow-viewport layout.
- `e2e/full-lifecycle.spec.ts` — Real-browser Playwright suite covering full end-to-end journeys from an uninitialized board: cold-start **Repo Settings** setup, card creation in **Triage**, moving to **TODO**, **Plan Review** (draft, Markdown + Mermaid, edit & approve), live WebSocket **In Progress** execution, **PR Review** (`PR_URL` capture), mocked `gh` **MERGED** → **Done** auto-move, browser reload & deep-link (`/?card=IDEA-1`) persistence, and direct **Plan First** OFF → **CLOSED** PR → **Triage** re-triage.
- `src/app/App/App.test.ts` — Embedded Playwright browser test (run under `pnpm test` when `dist/index.html` and Chromium/Chrome are available) verifying `PR Review` **Sync** auto-moves with a mocked `gh` CLI, conflict-colored badges/cards, compact card-level Resolve Conflict button, and `CardModal` **Check Status** feedback.

---

## Harness Patterns & Isolation Rules

Follow these exact conventions when writing or extending tests in `ideas-board`.

### 1. Stem: Colocated Pure Unit Tests (`node:test` + `node:assert/strict`)
- Keep React components (`src/app/components/*`, `src/app/App/App.tsx`) and server handlers (`src/server/http/routes.ts`) thin by moving branching UI/domain logic into pure helper modules.
- Colocate `<name>.test.ts` next to `<name>.ts` using ESM `.js` import specifiers (required by Node/tsx ESM resolution):

```ts
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getPrStatusBadge } from './pr-status.js';

describe('getPrStatusBadge', () => {
  it('marks conflicting PRs with danger styling', () => {
    const badge = getPrStatusBadge({ state: 'open', mergeable: 'CONFLICTING' });
    assert.equal(badge?.tone, 'danger');
  });
});
```

### 2. Body (Module Integration): Isolate `IDEAS_BOARD_DATA_FILE` *Before* Importing `store`
`src/server/store.ts` reads `process.env.IDEAS_BOARD_DATA_FILE` at module evaluation time. **Never** use a static top-level `import { store } from './store.js'` in integration tests—doing so mutates the workspace's real `.ideas-board.json`. Always create a temp directory, set `IDEAS_BOARD_DATA_FILE`, and dynamically `await import(...)`:

```ts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it, mock } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-feature-test-'));
process.env.IDEAS_BOARD_DATA_FILE = path.join(tempDir, 'state.json');

const { store } = await import('./store.js');
const { runAgentForCard, cancelScheduledCard } = await import('./agent.js');
```

- **Stub external boundaries only:** Use `node -e "..."` for `agentCommand` (e.g. `node -e process.exit(0)`), injected fake PR fetchers for `pr-sync`, and `mock.timers` (`mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })`) for timers.
- **Keep real internal wiring:** Exercise the real `store`, `agent`, `agent-progress`, and `pr-sync` together instead of mocking internal modules.
- **Clean up deterministically:** Cancel scheduled cards, detach/stop running agents, restore `mock.timers.reset()`, and remove temp directories (including any `.ideas-board-runs/` directory created next to the temp data file) in `after()`.

### 3. Body (Server Contract): Ephemeral Ports + Shared Test Helpers + Disabled Background Sync
When testing `src/server/server.ts` over real HTTP and WebSocket (as in [src/server/server.test.ts](../src/server/server.test.ts), [src/server/http/sync-and-pickup.test.ts](../src/server/http/sync-and-pickup.test.ts), and [src/server/server-hot-reload.test.ts](../src/server/server-hot-reload.test.ts)):
- Reuse [src/server/test-helpers.ts](../src/server/test-helpers.ts) (`getFreePort`, `startTestServer`, `waitForServer`, `waitForCondition`, `stopChildGracefully`) for server integration tests and [e2e/helpers.ts](../e2e/helpers.ts) (`startIsolatedE2eServer`) for Playwright browser specs instead of duplicating boilerplate.
- Allocate a free localhost port (`net.createServer().listen(0, '127.0.0.1')`) so tests never collide with a developer's local server on `4173`.
- Pass a temp `IDEAS_BOARD_DATA_FILE` and `IDEAS_BOARD_SYNC_INTERVAL_MS: '0'` (the default in `startTestServer`) to prevent background 5-second `gh` polling from interfering with assertions.
- Wait for `GET /api/state` to return `200`, assert HTTP status codes + JSON payloads + WebSocket `state`/`sync` frames, and terminate the child cleanly (`stopChildGracefully` sends `SIGTERM`, escalating to `SIGKILL` on timeout) in `after()`.

### 4. Top: Playwright Browser E2E Tests
- Place dedicated browser E2E specs under `e2e/*.spec.ts` (configured by [playwright.config.ts](../playwright.config.ts)) and execute them with `pnpm run test:e2e` (which automatically builds `dist/` first via `pnpm run build && playwright test`).
- **Browser binary resolution:** [playwright.config.ts](../playwright.config.ts) uses Playwright's bundled Chromium when installed, automatically falls back to system Google Chrome on macOS (`/Applications/Google Chrome.app`), and supports overriding via `PLAYWRIGHT_CHANNEL`.
- **Embedded browser check:** [src/app/App/App.test.ts](../src/app/App/App.test.ts) runs under `pnpm test` with a mocked `gh` script prepended to `PATH` and skips gracefully only if `dist/index.html` or a browser binary is absent. For new UI features, prefer adding/updating specs in `e2e/*.spec.ts` so `pnpm run test:e2e` and `pnpm run test:all` fail loudly on any browser regression.
- **What to assert in Playwright:**
  - Critical end-to-end user journeys (card creation, 7-column layout, modal open/close/re-open mid-run, action buttons, immediate pending/spinner feedback, live WebSocket updates without manual refresh).
  - Real-time recovery and error UX (server hot-reload reconnection, `400`/`409` error banners, PR status badges, auto-moves to **Done** / **Triage**, **Cancel Card** & reopen, **Kill Agent** and retry flows).
  - Responsive/narrow viewport layout where columns, modal footers, buttons, or banners could clip or overflow.
- **Anti-flakiness rules:**
  - Never use arbitrary `page.waitForTimeout(...)` sleeps; use Playwright's auto-retrying web-first assertions (`await expect(locator).toBeVisible()`, `toContainText()`, `toHaveCount()`).
  - Query by accessible roles, labels, and visible text (`getByRole`, `getByLabel`, `getByText`) rather than brittle CSS class chains.
  - Seed isolated state via temp `IDEAS_BOARD_DATA_FILE`, `IDEAS_BOARD_SYNC_INTERVAL_MS=0`, `PUT /api/config`, deterministic `node -e ...` stub commands, or a mocked `gh` executable prepended to `PATH`.

---

## Anti-Patterns to Avoid

| Anti-Pattern | Why It Breaks Testing Trophy Confidence | Do This Instead |
| --- | --- | --- |
| Mocking internal modules (`store`, `agent-progress`, `pr-sync`) inside integration tests | Tests stay green even when real wiring between HTTP, WS, store, and runners breaks | Wire real internal modules in a temp sandbox; stub only external CLIs (`agy`, `claude`, `gh`) and timers |
| Importing `./store.js` before setting `IDEAS_BOARD_DATA_FILE` | Mutates the developer's real `.ideas-board.json` and causes cross-test pollution | Create `tempDir`, assign `process.env.IDEAS_BOARD_DATA_FILE`, then dynamically `await import('./store.js')` |
| Leaving the 5s background PR sync active in server/E2E tests | Triggers unexpected `gh` invocations and flaky WebSocket timing | Always set `IDEAS_BOARD_SYNC_INTERVAL_MS=0` (or use `startTestServer` from `src/server/test-helpers.ts`) |
| Calling live `agy`, `claude`, or `gh` CLIs in automated tests | Slow, non-deterministic, burns quota, fails offline | Use `node -e ...` stub commands, injected fake fetchers, or a temporary mock `gh` binary first on `PATH` |
| Relying only on unit tests for UI/CSS changes (`src/app/App/App.tsx`, `src/app/components/*`, `src/app/styles/*`) | Misses broken DOM wiring, modal state bugs, CSS overflow, and WebSocket UI updates | Unit-test pure helpers in `src/app/*.test.ts` **and** verify in Playwright (`pnpm run test:e2e`) against fresh `dist/` |
| Using fixed `waitForTimeout` / arbitrary sleep loops | Produces slow, timing-dependent flakes under load | Use `mock.timers` for unit/module timers and event/condition waits (`expect(locator)`, WS message promises) |
| Weakening assertions, deleting valid tests, or skipping failures | Hides regressions behind a false green run | Fix the root cause, or update assertions only when the specification intentionally changed |
| Letting production files bloat past 400 lines | Increases review friction, merge conflicts, and test coupling | Split responsibilities into cohesive submodules under `src/app/` or `src/server/` and colocate their tests |
| Forgetting [docs/system-diagram.md](system-diagram.md) or [docs/testing.md](testing.md) | Architecture diagrams and Test Coverage Map drift from reality | Update Mermaid diagrams, Test Coverage Map, and Test Suite Inventory in the same PR |

---

## Pre-PR Verification Checklist

Before committing and opening a PR, every LLM/contributor must verify:

- [ ] Branch was created cleanly from the latest `origin/main` (no stale base or unrelated untracked files committed), and any follow-up edits or base-branch catch-ups used **new commits** and **`git merge`** (never `git rebase`, amend, or force-push).
- [ ] Every behavioral change is covered at the appropriate Testing Trophy layers (Base + Stem + Body + Top as applicable).
- [ ] UI changes (`src/app/App/App.tsx`, `src/app/components/*`, `src/app/hooks/*`, `src/app/styles/*`, user-facing flows) are verified in Playwright against a freshly built `dist/`.
- [ ] `pnpm run build` passes with zero TypeScript or Vite errors.
- [ ] `pnpm test` passes with zero failing suites and no leaked processes, timers, or temp directories.
- [ ] `pnpm run test:e2e` (or `pnpm run test:all`) passes whenever UI, API, or browser flows were touched.
- [ ] [docs/system-diagram.md](system-diagram.md) and [docs/testing.md](testing.md) reflect any updated architecture, workflow, or new/renamed test suite (`src/**/*.test.ts` or `e2e/*.spec.ts`).
- [ ] PR description lists **which Testing Trophy layers were covered**, exact commands executed, and their pass counts (or explicitly justifies a docs-only exception).
