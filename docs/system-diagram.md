# System Diagram

This document visualizes the `ideas-board` architecture, the modular file layout across `src/app`, `src/server`, and `src/shared`, the auto-refresh and PR card status auto-move lifecycle, the live card progress & stuck-detection pipeline, the Testing Trophy architecture, and how each test suite maps to the system.

> Keep this diagram updated whenever adding or modifying tests and system behavior. See [docs/testing.md](testing.md) for the Testing Trophy guide and [AGENTS.md](../AGENTS.md) for LLM instructions.

## Architecture Overview

```mermaid
flowchart TD
    subgraph UI["Frontend (React + Vite + Braid Design System — src/app/)"]
        App["src/app/App/App.tsx (wrapped in BraidProvider / seekJobs theme)\nThin 8-Column Board Shell (BoardProvider -> LocalModelsProvider -> ModalProvider -> CardDragProvider)"]
        Contexts["src/app/context/\nBoardContext, LocalModelsContext, ModalContext, CardDragContext"]
        Hook["src/app/hooks/\nuseBoardSync.ts, useBoardWebSocket.ts, useLocalModels.ts\nState, 30s Poll, WebSocket Reconnect (5s max backoff), Local Model Scan & Mutations"]
        ApiClient["src/app/api/boardApi.ts\nTyped REST API Helpers (Board, Sync, Pickup, Config & Model Scan)"]
        Components["src/app/components/\nBoardHeader, ModelSelector, RefreshControl (Compact Merged RHS Auto-Update & Refresh),\nStatusBanners, BoardColumn (incl. running/max), BoardCard,\nNewCardModal, SettingsModal (incl. maxConcurrentCards, requirePlanApproval & Local Model Scan), CardModal (incl. Cancel Card),\nCardPlanSection, CardPrSection, AgentProgressPanel, CardCommentsSection, CardModalFooter (context-aware Approve & Implement / Run / Continue / Retry)"]
        Styles["Colocated *.css.ts (App/App.css.ts & components/*.css.ts) + shared src/app/styles/{base,modal}.css.ts, tokens/tokens.ts, cx.ts\nScoped vanilla-extract style() / styleVariants() powered by Braid vars"]
        RefreshHelper["src/app/refresh-state/refresh-state.ts\ncomputeRefreshDisplayState()"]
        PrStatusHelper["src/app/pr-status/pr-status.ts\ngetPrStatusBadge(), hasPrConflict(), isPrConflicting(),\nformatSyncNotice(), formatCardSyncFeedback(), extractPrNumber()"]
        PickupHelper["src/app/pickup-state/pickup-state.ts\ncountPickupCards() / computePickupDisplayState()"]
        ModelHelper["src/app/model-state/model-state.ts\nbuildModelSelectOptions(), formatModelScanStatus()"]
        ResolveHelper["src/app/resolve-conflict/resolve-conflict.ts\ngetResolveConflictButtonState(), getCardResolveConflictButtonState(),\ngetResolveConflictFeedbackState(), getCardStatusBadge()"]
        CommentHelper["src/app/comment-action/comment-action.ts\ngetPendingCommentContinueAction()"]
        DateHelper["src/app/date/date.ts\nformatLogTimestamp()"]

        App --> Contexts
        Contexts --> Hook
        App --> Components
        Components -. "useBoard() / useLocalModelsContext() / useModals() / useCardDrag()" .-> Contexts
        Hook --> ApiClient
        Hook --> RefreshHelper
        Hook --> PickupHelper
        RefreshHelper --> PrStatusHelper
        Components --> PrStatusHelper
        Components --> ModelHelper
        Components --> ResolveHelper
        Components --> CommentHelper
        Components --> DateHelper
        ResolveHelper --> PrStatusHelper
    end

    subgraph Shared["Shared Domain, Credit & Progress Helpers (src/shared/)"]
        Types["src/shared/types.ts\nBoardState, Card, ColumnId, AgentStatus (incl. out_of_credit),\nCreditErrorInfo, RunMode, isTerminalColumn(), isPreImplementationColumn(),\nDEFAULT_MAX_CONCURRENT_CARDS, normalizeMaxConcurrentCards(),\nSyncStatus, AgentProgress, LocalModelsState"]
        ProgressHelper["src/shared/progress/progress.ts\ngetAgentProgressSummary(), getAgentProgressHealth(),\nformatDuration(), formatBytes()"]
        CreditHelper["src/shared/credit-error/credit-error.ts\ndetectOutOfCredit(), getCardCreditError(),\nisCardOutOfCredit(), getCardAction()"]
        PlanHelper["src/shared/plan/plan.ts\nextractPlanFromOutput(), isCardAwaitingPlanApproval(),\ncanDraftPlanForCard()"]
        ProgressHelper --> Types
        CreditHelper --> Types
        PlanHelper --> Types
    end

    Components --> ProgressHelper
    Components --> CreditHelper
    Hook --> Types
    ResolveHelper --> ProgressHelper
    ResolveHelper --> CreditHelper

    subgraph Server["Local Node Server (src/server/)"]
        Entry["src/server/server.ts\nComposition Root, Startup Recovery & Graceful Shutdown"]
        HTTP["src/server/http/\nroutes.ts, agent-routes.ts, utils.ts, websocket.ts\nREST API + Static Dist + /ws Broadcasts"]
        Store["src/server/store.ts\nAtomic .ideas-board.json Persistence"]
        Agent["src/server/agent/agent.ts -> src/server/agent/\ntypes, state (incl. FIFO waitingQueue), run-files, prompt (incl. GIT_HISTORY_GUIDANCE: new commits, no rebase, merge-only), scheduler,\nexecutor (maxConcurrentCards & drainQueue), run-watcher, run-finalizer, recovery"]
        AgentRunner["src/server/agent-runner.mjs\nDetached Sidecar Runner (survives server hot reload)\nPersists spec/runner/output.ndjson/stop/exit in .ideas-board-runs/"]
        AgentProgress["src/server/agent-progress/agent-progress.ts -> src/server/agent-progress/\ninvocation (stream-json + --model), text-utils, json-events, parser, tracker"]
        LocalModels["src/server/models/models.ts -> src/server/models/\nparsers.ts, scanner.ts\nLocal Machine LLM Model Discovery (agy / ollama / llm / opencode)"]
        PrSync["src/server/pr-sync/pr-sync.ts -> src/server/pr-sync/\ntypes, parsers, github-cli, engine, tracker"]

        Entry --> HTTP
        Entry --> Agent
        Entry --> PrSync
        Entry --> LocalModels
        HTTP --> Store
        HTTP --> Agent
        HTTP --> PrSync
        HTTP --> LocalModels
        LocalModels -->|persisted localModels + WS broadcast| Store
        Agent --> AgentProgress
        Agent <-->|detached spawn, output.ndjson tail, stop.json & startup reattach| AgentRunner
        Agent -->|ready-for-review trigger| PrSync
        AgentProgress -->|agentProgress + rolling logs + detected PR_URL| Store
        Store -->|state updates| HTTP
        PrSync -->|sync status events| HTTP
        PrSync -->|auto-move merged->Done, closed->Triage, skip Done/Cancelled & pre-impl (Triage/TODO/Plan Review), exclude reference PRs, persist prStatus| Store
        PrSync -->|stop agent on merge| Agent
    end

    Agent --> ProgressHelper
    Agent --> CreditHelper
    AgentProgress --> ProgressHelper
    Store --> Types

    subgraph External["External Tools"]
        GH["GitHub CLI (gh pr list --state all / gh pr view)"]
        Git["Local Git (origin remote detection & merged PR log fallback)"]
        AgentCLI["Local Agent CLI (e.g. agy --output-format stream-json --model <id> -p / claude -p / ollama)"]
    end

    ApiClient <-->|REST + 30s poll| HTTP
    Hook <-->|Live state & sync events| HTTP
    PrSync --> GH
    PrSync --> Git
    LocalModels -->|agy models / ollama list / llm models / opencode models| AgentCLI
    AgentRunner --> AgentCLI
```

## Live Card Progress & Stuck-Detection Pipeline

```mermaid
sequenceDiagram
    participant UI as Browser (src/app/components/CardModal.tsx)
    participant API as Server (src/server/http/routes.ts)
    participant Runner as Agent Executor & Watcher (src/server/agent/)
    participant Tracker as Progress Tracker (src/server/agent-progress/)
    participant CLI as Agent CLI (agy / claude / custom)
    participant Store as Store (src/server/store.ts)

    UI->>API: POST /api/cards/:id/run, /continue (out-of-credit or comment), or /resolve-conflict (or auto-pickup)
    API->>Runner: runAgentForCard(cardId, { mode, runMode, triggerCommentId })
    alt Invalid repoPath or empty agentCommand
        Runner->>Store: updateCard(error) + add error comment
        API-->>UI: 400 { ok: false, error, card }
        Note over UI: Immediately applies card + shows pinned error banner above modal footer
    else Already running
        API-->>UI: 409 { error, card }
        Note over UI: Re-syncs latest running card state
    else At maxConcurrentCards limit (default 2)
        Runner->>Store: enqueue in FIFO waitingQueue + updateCard(queued)
        API-->>UI: 202 { ok: true, queued: true, card }
        Note over Runner: Drains automatically via drainQueue() when a slot frees up or PUT /api/config raises limit
    else Agent starts
        Runner->>Tracker: buildAgentInvocation(agentCommand, prompt, agentModel)
        Note over Tracker: Auto-enables --output-format stream-json<br/>and injects selected --model (or -m / ollama run) before -p
        Runner->>CLI: spawn detached runner -> CLI (guarded try/catch)
        Runner->>Store: updateCard(in_progress, running, agentProgress + PID)
        API-->>UI: 202 { ok: true, mode, card }
        Note over UI: Immediately applies card via monotonic onCardUpdated(), keeps Resolve Conflict button<br/>visible across running/retry states, updates modal header pill & pinned footer banner
        Store-->>UI: WS { type: "state" } (initial progress + PID)
    end

    loop While process is running
        alt Live stdout / stderr output
            CLI-->>Runner: output.ndjson chunk (NDJSON events or plain text)
            Runner->>Tracker: onChunk(source, chunk)
            Note over Tracker: Parses init, tool_use, tool_result,<br/>thinking, assistant, result, error
            Runner->>Store: updateCardProgress(commentText, agentProgress)
            Store-->>UI: WS { type: "state" } (phase, currentActivity, recentSteps, logs)
        else Heartbeat interval (default 15s)
            Runner->>Tracker: onHeartbeat(now)
            Note over Tracker: Updates lastHeartbeatAt and live footer<br/>(Active / Quiet / Possibly stuck)
            Runner->>Store: updateCardProgress(commentText, agentProgress)
            Store-->>UI: WS { type: "state" } (proves process is alive)
        end
    end

    CLI-->>Runner: exit.json (exitCode / signal / spawnError)
    Runner->>Tracker: finalize(completed / stopped / out_of_credit / error)
    Note over Runner: Non-zero exits inspect raw output tail via detectOutOfCredit()<br/>Quota/429 failures set agentStatus="out_of_credit" + creditError (shows Continue instead of Retry)
    Runner->>Store: updateCardProgress + move column / final comment
    Runner->>Runner: Release concurrency slot -> drainQueue() starts next FIFO card
    Store-->>UI: WS { type: "state" } (final status & elapsed duration)
```

## Server Hot-Reload & Detached Agent Recovery

```mermaid
sequenceDiagram
    participant UI as Browser (src/app/hooks/useBoardSync.ts)
    participant S1 as Server #1 (src/server/server.ts)
    participant RunDir as .ideas-board-runs/<runId>/
    participant Runner as Detached Runner (src/server/agent-runner.mjs)
    participant CLI as Agent CLI (agy / claude / custom)
    participant S2 as Reloaded Server #2 (src/server/server.ts)

    S1->>RunDir: Write spec.json + persist card.agentProgress.runId
    S1->>Runner: spawn(node, agent-runner.mjs, detached + stdio ignore + unref)
    Runner->>CLI: spawn(cmd, args, detached)
    Runner->>RunDir: Write runner.json (runnerPid, childPid)
    CLI-->>Runner: stdout / stderr chunks
    Runner->>RunDir: Append framed JSON chunks to output.ndjson
    S1->>RunDir: Tail output.ndjson -> update Store & WS

    Note over S1: Hot reload triggered (tsx watch sends SIGTERM)
    S1->>S1: detachAllActiveAgents() + stop sync + close HTTP/WS + exit(0)
    Note over Runner,CLI: Detached runner & CLI keep running uninterrupted!
    CLI-->>Runner: Output emitted while server restarts
    Runner->>RunDir: Continue appending to output.ndjson (and exit.json if finished)

    Note over S2: Reloaded Server #2 boots on same port & store file
    S2->>RunDir: recoverAgentsOnStartup() scans running cards & runId
    alt Agent finished during restart (exit.json exists)
        S2->>RunDir: Replay output.ndjson -> capture PR_URL & finalize card (pr_review / error / stopped)
        S2->>RunDir: Clean up runDir
    else Detached runner / CLI still alive
        S2->>RunDir: Replay output.ndjson -> mark reattachedAt -> resume tailing, heartbeats & stop support
        UI-->>S2: WebSocket auto-reconnects (500ms backoff)
        S2-->>UI: WS { type: "state" } (running + reattached + live progress)
        Note over UI,S2: User can still stream live output, reject duplicate runs (409), or click Kill Agent (stop.json + SIGUSR2)
    else Process dead without exit.json
        S2->>RunDir: Remove dead runDir & reconcile card to idle (Interrupted by server restart)
    end
```

## Post-Comment Continue Flow

```mermaid
sequenceDiagram
    participant User as User
    participant Comments as CardCommentsSection (src/app/components/CardCommentsSection.tsx)
    participant Helper as src/app/comment-action/comment-action.ts
    participant API as Server (src/server/http/routes.ts)
    participant Agent as Agent Executor & Prompt (src/server/agent/)

    User->>Comments: Submit direct comment
    Comments->>API: POST /api/cards/:id/comments { text }
    API-->>Comments: 201 Created { id, author: "user", text }
    Comments->>Helper: getPendingCommentContinueAction(card, recentUserComment)
    Helper-->>Comments: Eligible user comment (only after direct user comment, while not cancelled, idle & no agent reply)
    Note over Comments: Shows compact "Continue with comment" + dismiss bar below comment input

    User->>Comments: Click "Continue with comment"
    Comments->>API: POST /api/cards/:id/continue { commentId }
    API->>API: Validate card, non-cancelled, user-authored comment, not running, valid config
    API->>Agent: runAgentForCard(id, { mode: "continue", triggerCommentId })
    API-->>Comments: 202 Accepted { ok: true, mode: "continue", commentId, card }
    Note over Comments: Applies card update & hides inline continue bar immediately
    Agent->>Agent: buildPrompt() with "User Comment to Continue From" section
    Agent-->>Comments: WS state updates (in_progress + live progress -> pr_review)
```

## Card Status Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Triage: New card (default)
    Triage --> TODO: Auto-promote timer / manual move
    TODO --> PlanReview: Draft Plan / requirePlanApproval (runs in Plan Review)
    PlanReview --> PlanReview: Revise Plan (stays in Plan Review)
    PlanReview --> InProgress: Approve & Implement (with edited Markdown/Mermaid/screenshots)
    TODO --> InProgress: Auto-pickup or Run Agent Now (when Plan First is off)
    InProgress --> PRReview: Agent exits 0 (PR ready)
    PRReview --> RequestAIUpdate: Needs follow-up changes
    RequestAIUpdate --> InProgress: Auto-pickup / Run Agent Now
    PRReview --> InProgress: Resolve Conflict
    PRReview --> Done: PR merged (auto-sync) or manual move
    PRReview --> Triage: PR closed unmerged (auto-sync)

    Triage --> Cancelled: Cancel Card / drag / select
    TODO --> Cancelled: Cancel Card (cancels queued timer)
    InProgress --> Cancelled: Cancel Card (stops running agent)
    PRReview --> Cancelled: Cancel Card (skips PR sync & conflict actions)
    RequestAIUpdate --> Cancelled: Cancel Card (stops/cancels agent)
    Cancelled --> Triage: Manual reopen (blocks agent runs while Cancelled)
```

## Card Progress Health States

```mermaid
stateDiagram-v2
    [*] --> Active: Process starts or emits output
    Active --> Quiet: >= 30s without output
    Quiet --> PossiblyStuck: >= 120s without output
    Quiet --> Active: New stdout/stderr received
    PossiblyStuck --> Active: New stdout/stderr received
    Active --> Completed: Exit code 0
    Quiet --> Completed: Exit code 0
    PossiblyStuck --> Completed: Exit code 0
    Active --> Stopped: User kills agent / card moved to Done or Cancelled
    Quiet --> Stopped: User kills agent / card moved to Done or Cancelled
    PossiblyStuck --> Stopped: User kills agent / card moved to Done or Cancelled
    Active --> OutOfCredit: Non-zero exit with quota/credit exhaustion (Continue button)
    Quiet --> OutOfCredit: Non-zero exit with quota/credit exhaustion (Continue button)
    PossiblyStuck --> OutOfCredit: Non-zero exit with quota/credit exhaustion (Continue button)
    OutOfCredit --> Active: User clicks Continue (POST /api/cards/:id/continue)
    Active --> Error: Non-zero exit or spawn error (Retry button)
    Quiet --> Error: Non-zero exit or spawn error (Retry button)
    PossiblyStuck --> Error: Non-zero exit or spawn error (Retry button)
```

## Agent Concurrency Limiter & FIFO Queue

```mermaid
flowchart LR
    Trigger["Auto-pickup timer elapsed /<br/>POST /run / POST /resolve-conflict / POST /continue"] --> Validate{"Card valid &<br/>repoPath/cmd OK?"}
    Validate -- No --> Err["Mark error + comment<br/>(400 on manual API)"]
    Validate -- Yes --> Check{"runningCards.size <<br/>maxConcurrentCards (default 2)?"}
    Check -- Yes --> Start["Add to runningCards<br/>Spawn detached runner<br/>Move to In Progress"]
    Check -- No --> Queue["Enqueue in FIFO waitingQueue<br/>(preserves mode, triggerCommentId & queue order)<br/>Set agentStatus = queued"]
    Start --> Finish["Run exits / killed /<br/>spawn fails"]
    Finish --> Release["Remove from runningCards<br/>notifyRunSlotReleased() -> drainQueue()"]
    Config["PUT /api/config<br/>(raise maxConcurrentCards)"] --> Drain["drainQueue()"]
    Release --> Drain
    Drain --> Check
    Cancel["Cancel Queue / Stop / Move to<br/>ineligible column / Pause pickup"] --> Drop["Remove from waitingQueue<br/>Set agentStatus = idle"]
    Queue -.-> Cancel
```

## LLM Auto-Pickup State Machine

```mermaid
stateDiagram-v2
    [*] --> active: Default (autoPickupPaused = false)
    active --> paused: POST /api/pickup { paused: true }\nor PUT /api/config { autoPickupPaused: true }\n(cancels queued timers -> idle;\nrunning agents continue)
    paused --> paused: Create/move card to Triage/TODO/Request AI Update\n(stays idle; manual Run / Resolve Conflict allowed)
    paused --> active: POST /api/pickup { paused: false }\nor PUT /api/config { autoPickupPaused: false }\n(schedules idle TODO & Request AI Update cards)
```

## Auto-Refresh & PR Sync State Machine

```mermaid
stateDiagram-v2
    [*] --> disabled: IDEAS_BOARD_SYNC_INTERVAL_MS <= 0
    [*] --> idle: Scheduler enabled (default 30s)
    disabled --> syncing: POST /api/sync
    idle --> syncing: Initial / 30s tick or POST /api/sync
    syncing --> ok: All repos checked (0 errors)
    syncing --> error: Repo gh lookup error
    ok --> syncing: Next 30s tick / PATCH prUrl / POST /api/sync
    error --> syncing: Retry tick or Retry Sync button
```

## Live Refresh & PR Review Tracking Flow

```mermaid
sequenceDiagram
    participant UI as Browser (src/app/hooks/useBoardSync.ts)
    participant API as Server (src/server/http/routes.ts)
    participant Tracker as SyncStateTracker (src/server/pr-sync/tracker/tracker.ts)
    participant Engine as Sync Engine (src/server/pr-sync/engine.ts)
    participant Store as Store (src/server/store.ts)
    participant GH as GitHub CLI (gh)
    participant Git as Local Git (config.repoPath)

    Note over UI: 30s countdown in compact merged RHS RefreshControl + PR Review "Sync" button + Card Modal "Check Status" button
    Tracker->>API: emit SyncStatus { status: "syncing", inFlight: true }
    API-->>UI: WS { type: "sync", data: SyncStatus }

    Tracker->>Engine: runSyncMergedPrs()
    Engine->>Git: Detect default owner/repo from origin remote
    Engine->>Store: Skip terminal & pre-impl columns; resolve prUrl (excluding reference PRs from description/user comments) & branch hints
    Engine->>GH: gh pr list --repo owner/repo --state all --json ... (+ gh pr view for older PRs or unknown mergeability)
    alt gh error with matching local repo
        Engine->>Git: git log fallback for merged PR numbers (#N / Merge pull request #N)
    end

    Note over Engine: Match untracked PR Review cards by exact headRefName branch
    alt PR state == merged
        Engine->>Store: Move card to Done, persist prStatus(merged), stop agent & comment
        Store-->>API: state changed
        API-->>UI: WS { type: "state" } -> "Auto-synced: moved N merged PR(s) to Done"
    else PR state == closed (unmerged, first time for this PR)
        Engine->>Store: Move card from PR Review/Request AI Update to Triage, persist prStatus(closed) & comment
        Store-->>API: state changed
        API-->>UI: WS { type: "state" } -> "Auto-synced: moved N closed PR(s) to Triage"
    else PR state == open or draft
        Engine->>Store: Update card.prStatus (open/draft/conflicting via mergeable or mergeStateStatus=DIRTY/approved/changes_requested) if changed
        Store-->>API: state changed
        API-->>UI: Render live PR status badge; if conflicting, color card/badge red & show small Card Resolve Conflict button
    end

    Tracker->>API: emit SyncStatus { status: "ok" | "error", nextSyncAt, counts }
    API-->>UI: WS { type: "sync", data: SyncStatus }
```

## Multi-Repository Routing & Resolution

```mermaid
flowchart TD
    subgraph UI["Frontend (src/app/)"]
        Settings["SettingsModal + RepoListEditor\nManage repos[] & defaultRepoId"]
        Header["BoardHeader\nRepo Filter (All Repos / Repo X)"]
        NewCard["NewCardModal\nSelect card.repoId"]
        CardModal["CardModal\nView / reassign card.repoId"]
        Card["BoardCard\nCompact repo badge"]
    end

    subgraph Shared["Shared Helpers (src/shared/repos/repos.ts)"]
        Resolve["resolveCardRepo(card, config)\nnormalizeRepoConfig(config)"]
    end

    subgraph Server["Server (src/server/)"]
        Store["Store (.ideas-board.json)\nPersists config.repos, defaultRepoId & card.repoId"]
        Scheduler["Agent Scheduler\nPer-card repo path check"]
        Executor["Agent Executor\ncwd = repo.path, prompt = repo.prompt"]
        PrSync["PR Sync Engine\nDetect owner/repo per RepoEntry\nBatch gh queries & per-repo git fallback"]
    end

    Settings -->|PUT /api/config| Store
    NewCard -->|POST /api/cards { repoId }| Store
    CardModal -->|PATCH /api/cards/:id { repoId }| Store
    Header --> Resolve
    Card --> Resolve
    Store --> Resolve
    Scheduler --> Resolve
    Executor --> Resolve
    PrSync --> Resolve
```

## CI Pipeline (GitHub Actions)

```mermaid
flowchart LR
    Trigger["push / pull_request -> main\n(+ workflow_dispatch)"] --> Job1["build-and-test (ubuntu-latest, Node 22, pnpm)\npnpm install --frozen-lockfile -> pnpm run build -> pnpm test"]
    Job1 --> Job2["e2e (ubuntu-latest, Node 22, pnpm)\npnpm install --frozen-lockfile -> pnpm exec playwright install chromium -> pnpm run test:e2e"]
    Job2 -.->|on failure| Artifacts["Upload test-results/ artifact"]
```

## Testing Architecture (Testing Trophy)

```mermaid
flowchart TB
    Top["4. Top — Selective Playwright Browser E2E (pnpm run test:e2e)\ne2e/auto-update-refresh.spec.ts, e2e/braid-design-system.spec.ts, e2e/cancelled-status.spec.ts, e2e/card-id.spec.ts, e2e/cli-args-settings.spec.ts, e2e/comment-continue.spec.ts,\ne2e/full-lifecycle.spec.ts, e2e/hot-reload.spec.ts, e2e/initial-prompt.spec.ts, e2e/local-models.spec.ts, e2e/max-concurrent-cards.spec.ts, e2e/multi-repo.spec.ts, e2e/out-of-credit.spec.ts, e2e/plan-review.spec.ts, e2e/readable-logs.spec.ts, e2e/resolve-conflict.spec.ts, e2e/settings-tabs.spec.ts, src/app/App/App.test.ts\nReal browser against dist/ + live server + stub CLIs/gh"]
    Body["3. Body — Isolated Local Integration & Contract Tests (PRIMARY FOCUS — pnpm test)\nsrc/server/{server,server-hot-reload,agent,card-key,ci-workflow,cli-args,models,multi-repo,pr-sync,testing-doc}.test.ts\nsrc/server/http/{concurrency,models-api,sync-and-pickup}.test.ts, src/server/agent/{concurrency,scheduler,executor,plan-workflow,recovery}.test.ts, src/server/pr-sync/{tracker,conflict-guard}.test.ts\nReal HTTP/WS, Store, Multi-Repo Routing, JIRA Card IDs, CI Pipeline, Auto-Fetched CLI Args, Local Model Scan, Detached Runner Recovery, Concurrency Queue, Plan Review & Attachments, PR Sync & Conflict Guard, Doc & Harness Integrity\n(temp IDEAS_BOARD_DATA_FILE, ephemeral port via test-helpers.ts + e2e/helpers.ts, SYNC_INTERVAL=0, mock.timers, stub CLIs)"]
    Stem["2. Stem — Focused Colocated Unit Tests (pnpm test)\nsrc/app/{comment-action,date,log-format,markdown,model-state,pickup-state,pr-status,refresh-state,resolve-conflict,settings-tabs}.test.ts, src/app/context/{BoardContext,CardDragContext,LocalModelsContext,ModalContext}/*.test.tsx, src/app/styles/tokens/tokens.test.ts, src/app/styles/styles.test.ts\nsrc/shared/{card-key,cli-args,credit-error,plan,progress,repo-color,repos}.test.ts, src/server/agent-progress/agent-progress.test.ts, src/server/pr-sync/parsers/parsers.test.ts"]
    Base["1. Base — Lint, Format, Static Analysis & Production Build (pnpm lint, pnpm run format:check, pnpm run build)\neslint . + prettier --check + tsc -b (strict TS across src/ including colocated *.test.ts) + vite build (dist/)"]

    Base --> Stem --> Body --> Top
```

## Test Coverage Map

| Test Suite | Covered Components & Flows |
| --- | --- |
| `e2e/card-id.spec.ts` | Playwright real-browser E2E suite for JIRA-style card IDs — verifies board & modal ID badges (`IDEA-1`), URL deep-link sync (`/?card=IDEA-1`, `/card/idea-1`), **Copy link** button feedback, and custom `cardKeyPrefix` in **Settings** |
| `e2e/cli-args-settings.spec.ts` | Playwright real-browser E2E suite for default `agy -p` CLI command and **Settings** auto-fetched CLI arguments checkbox list — verifies default `agy -p`, dynamic `--help` fetching via `/api/cli-args`, toggling flags on/off while preserving `-p` at the end, persistence across reloads, and hiding for unknown commands |
| `e2e/auto-update-refresh.spec.ts` | Playwright real-browser E2E suite for the compact merged RHS auto-update & refresh control — verifies RHS placement (removed from LHS with no duplicate standalone `Refresh` button), compact size, 30s default countdown & tooltip, manual click triggering `/api/sync` (moving merged PRs to **Done**), and pause/resume toggle behavior |
| `e2e/braid-design-system.spec.ts` | Playwright real-browser E2E suite for the **Braid Design System** (`seekJobs` theme) integration — verifies `BraidProvider` theme styling, Braid header (`Heading`, `Badge`, `Button`), `Alert` status banners, board columns/cards, and Braid form modals (`TextField`, `Textarea`, `Dropdown`, `Checkbox`) |
| `e2e/out-of-credit.spec.ts` | Playwright real-browser E2E suite for out-of-credit handling — verifies `AGY_ERROR` / quota exhaustion pauses cards with `Out of credit` pill, `.credit-alert` reset hint banner, and **Continue** button (instead of **Retry**), verifies clicking **Continue** calls `POST /api/cards/:id/continue` with continuation prompt and completes to **PR Review**, verifies generic errors still show **Retry**, and verifies backwards-compatible legacy `error` cards with quota logs |
| `e2e/plan-review.spec.ts` | Playwright real-browser E2E suite for the **Plan Review** workflow — verifies `requirePlanApproval` in Settings, drafting a Markdown + Mermaid system flow plan into **Plan Review**, rendering formatted Markdown & Mermaid SVG diagrams, editing plan Markdown with Write/Preview tabs & screenshot attachment upload, and approving to implement through to **PR Review** |
| `e2e/comment-continue.spec.ts` | Playwright real-browser E2E suite for the post-comment **Continue with comment** action — verifies the button stays hidden for pre-existing comments, appears only directly after user submission, supports dismissing, triggers `POST /api/cards/:id/continue` with `User Comment to Continue From:` prompt & live `Continuing` progress, stays hidden after agent reply, and stays hidden on `Cancelled` or already-running cards |
| `e2e/cancelled-status.spec.ts` | Playwright real-browser E2E suite for the **Cancelled** status — verifies 7-column single-row Kanban layout, clicking **Cancel Card** in the modal (clearing conflict highlight/button, showing cancelled notice, hiding Check Status & Resolve Conflict, disabling Run Agent Now), reopening a cancelled card via the status dropdown, stopping an actively running agent when moved to **Cancelled**, and creating a card directly in **Cancelled** |
| `e2e/card-detail-comments.spec.ts` | Playwright real-browser E2E suite for the 2-column Card Detail modal & JIRA-like comment section — verifies side-by-side details and activity columns, Markdown rendering in agent & user comments, mixed log + Markdown segmentation, **Raw** / **Readable** toggle, and activity filter tabs (`All`, `Comments`, `Agent`) |
| `e2e/hot-reload.spec.ts` | Playwright real-browser E2E suite for server hot-reload agent recovery — verifies running an agent, restarting the server process mid-run without refreshing the browser, automatic WebSocket reconnection, `reattached` progress tag & step, live streaming of post-reload output and `PR_URL` transition to **PR Review**, and killing a reattached running agent from the UI |
| `e2e/initial-prompt.spec.ts` | Playwright real-browser E2E suite for the **View Initial Prompt** button & **Initial LLM Prompt** popup modal under the progress panel — verifies opening/closing the prompt modal, displaying the exact initial prompt & Copy button, and hiding the button for legacy runs without `initialPrompt` |
| `e2e/local-models.spec.ts` | Playwright real-browser E2E suite for local LLM model discovery & selection — verifies scanning available local models via the header **Scan** button, selecting & persisting a model across page reloads, re-scanning inside **Repo Settings** to pick up newly available models, passing `--model <id>` & `IDEAS_BOARD_AGENT_MODEL` when running a card agent, and displaying clear error feedback when scanning an unavailable CLI binary |
| `e2e/max-concurrent-cards.spec.ts` | Playwright real-browser E2E suite for **Max Concurrent Running Cards** — verifies default `0/2 max` indicator on **In Progress**, updating the limit via **Settings**, queueing excess runs with the `Queued` pill and **Cancel Queue** button, and immediately draining queued cards when the limit is raised in **Settings** |
| `e2e/multi-repo.spec.ts` | Playwright real-browser E2E suite for **Multiple Repositories** — verifies adding a second repository in Settings, persistence across reload, creating cards assigned to different repos with repo badges, filtering the board by repository in the header, and reassigning a card's repository in `CardModal` |
| `e2e/settings-tabs.spec.ts` | Playwright real-browser E2E suite for **Tabbed Settings Modal** — verifies Braid `Tabs` navigation (`Repositories`, `Agent & CLI`, `Workflow & Board`), repo count badge, unsaved edit persistence across tabs, atomic save, and collapsible multi-repo items |
| `e2e/readable-logs.spec.ts` | Playwright real-browser E2E suite for human-readable progress steps & agent logs — verifies replacing raw `step_update`, `stream-json`, and tool jargon with plain English and toggling between **Readable** and **Raw** log views |
| `e2e/resolve-conflict.spec.ts` | Playwright real-browser E2E suite against the built React UI and live Node/WebSocket server — verifies clicking **Resolve Conflict** (with & without `prUrl`), immediate spinning button/header pill/pinned feedback banner, live `stream-json` progress, modal close & re-open mid-run, retry after failure or **Kill Agent** without `prUrl`, `400` error banners for invalid `repoPath` and empty `agentCommand`, startup stale-running recovery, manual runs while auto-pickup is paused, and narrow-viewport footer layout |
| `e2e/full-lifecycle.spec.ts` | Playwright real-browser E2E suite covering full end-to-end journeys from an uninitialized board — cold-start **Repo Settings** setup, card creation in **Triage**, **TODO** → **Plan Review** (draft, Markdown + Mermaid, edit & approve) → live WebSocket **In Progress** → **PR Review** → mocked `gh` **MERGED** → **Done** with reload & deep-link (`/?card=IDEA-1`) persistence, plus direct **Plan First** OFF → **CLOSED** PR → **Triage** auto-move |
| `eslint-rules/no-native-html-elements.test.ts` | `eslint-rules/no-native-html-elements.js` — verifies custom ESLint rule `braid/no-native-html-elements` allows Braid/React components, member expressions, fragments, and polymorphic `<Box component="...">` while rejecting native HTML JSX tags across `src/app/**/*.tsx` |
| `src/app/App/App.test.ts` | End-to-end Playwright browser test for `src/app/App/App.tsx` and its modular components (`BoardHeader`, `BoardColumn`, `BoardCard`, `CardModal`, `CardPrSection`) — verifies `PR Review` column **Sync** auto-moving merged PRs to **Done** and closed PRs to **Triage**, conflict-colored PR badges/cards, clicking the compact card-level **Resolve Conflict** button, and `CardModal` **Check Status** feedback |
| `src/app/comment-action/comment-action.test.ts` | `src/app/comment-action/comment-action.ts` — post-comment **Continue with comment** visibility rules (direct user comments only, card scoping, cancelled & running guards, pre/post-WS sync, hiding after agent reply) |
| `src/app/comment-format/comment-format.test.ts` | `src/app/comment-format/comment-format.ts` — JIRA-style comment segmentation (`segmentAgentComment`, `isStructuredLogLine`) separating structured agent log lines from Markdown blocks (respecting fenced code blocks), plus activity filtering & counts (`filterComments`, `getCommentCounts`) |
| `src/app/context/BoardContext/BoardContext.test.tsx` | `src/app/context/BoardContext/BoardContext.tsx` — verifies `useBoard` guard error, default board state, derived counts, repo filter, and mutation callbacks |
| `src/app/context/CardDragContext/CardDragContext.test.tsx` | `src/app/context/CardDragContext/CardDragContext.tsx` — verifies `useCardDrag` and `BoardProvider` dependency guard errors and initial drag state/handlers |
| `src/app/context/LocalModelsContext/LocalModelsContext.test.tsx` | `src/app/context/LocalModelsContext/LocalModelsContext.tsx` — verifies `useLocalModelsContext` and `BoardProvider` dependency guard errors and initial local models state/actions |
| `src/app/context/ModalContext/ModalContext.test.tsx` | `src/app/context/ModalContext/ModalContext.tsx` — verifies `useModals` and `BoardProvider` dependency guard errors, initial modal state/callbacks, and URL query param initialization |
| `src/app/resolve-conflict/resolve-conflict.test.ts` | `src/app/resolve-conflict/resolve-conflict.ts` — task mode labels (incl. `continue`), active conflict-resolution detection, modal & compact card-level Resolve Conflict button visibility/active/label transitions (including hidden state for `done`/`cancelled`), pinned modal feedback banner states, and board/header status badges |
| `src/app/pr-status/pr-status.test.ts` | `src/app/pr-status/pr-status.ts` — PR number extraction, missing PR link detection, `isPrConflicting` / `hasPrConflict` (excluding `done`/`cancelled`), `getPrStatusBadge` tones/labels, `formatSyncNotice`, and `formatCardSyncFeedback` |
| `src/app/refresh-state/refresh-state.test.ts` | `src/app/refresh-state/refresh-state.ts`, `src/app/components/RefreshControl.tsx`, & `src/app/components/BoardHeader.tsx` — 30s default interval, compact merged refresh phases (`syncing`, `active`, `paused`, `error`, `offline`), countdown/progress clamping, diagnostic tooltips, and RHS header layout with no duplicate Refresh button |
| `src/app/pickup-state/pickup-state.test.ts` | `src/app/pickup-state/pickup-state.ts` — waiting/queued/running card counts, header & TODO column pickup labels, paused status banner copy |
| `src/app/plan-review-state/plan-review-state.test.ts` | `src/app/plan-review-state/plan-review-state.ts` — `Plan Review` column `Plan First` / `Manual` toggle state, tooltips, and empty-state guidance copy |
| `src/app/model-state/model-state.test.ts` | `src/app/model-state/model-state.ts` — dropdown option building (including configured fallback preservation) and scan status display tones (`idle`, `scanning`, `success`, `warning`, `error`) |
| `src/app/settings-tabs/settings-tabs.test.ts` | `src/app/settings-tabs/settings-tabs.ts` — settings tab metadata, repo count tab label formatting, and collapsible multi-repo expanded state helpers |
| `src/app/date/date.test.ts` | `src/app/date/date.ts` — relative and full timestamp formatting (`Today`, `Yesterday`, calendar dates) |
| `src/app/log-format/log-format.test.ts` | `src/app/log-format/log-format.ts` — human-readable log line & activity formatting (translating `step_update`, snake_case events, and tool calls into plain English for non-dev users) |
| `src/app/markdown/markdown.test.ts` | `src/app/markdown/markdown.ts` — pure Markdown AST parser (`parseMarkdownBlocks`, `parseInlineMarkdown`, `sanitizeUrl`) covering headings, lists, code blocks, `mermaid` system flow diagrams, tables, blockquotes, inline formatting, images, and unsafe URL rejection |
| `src/app/styles/tokens/tokens.test.ts` | `src/app/styles/tokens/tokens.ts` — verifies all surface, text, border, and semantic tone presets resolve to valid Braid `vars` CSS custom properties with distinct critical vs positive tones |
| `src/app/styles/styles.test.ts` | `src/app/styles/cx.ts` & `src/app/**/*.css.ts` — verifies `cx()` class composition and guards against raw global class selectors in `globalStyle()` calls |
| `src/shared/card-key/card-key.test.ts` | `src/shared/card-key/card-key.ts` — JIRA-style card ID prefix normalization, key formatting/parsing, case-insensitive `id`/`key` lookup (`findCardByRef`), URL deep-link parsing (`/?card=IDEA-1`, `/card/IDEA-1`), and share URL building |
| `src/shared/cli-args/cli-args.test.ts` | `src/shared/cli-args/cli-args.ts` — default `agy -p` agent command, CLI binary extraction, `--help` output parsing (`parseCliHelpOutput`) with alias merging, alias-aware flag detection, and flag toggling while keeping `-p` at the end |
| `src/shared/credit-error/credit-error.test.ts` | `src/shared/credit-error/credit-error.ts` — `detectOutOfCredit` (`AGY_ERROR` JSON, `stream-json` errors, plain-text/ANSI quota messages), `getCardCreditError`, `isCardOutOfCredit` (including legacy `error` backwards compatibility and superseded-error exclusion), `getCardAction` (`Continue` vs `Retry` vs `Run Agent Now` vs `cancelled`), and `STATUS_LABELS` |
| `src/shared/plan/plan.test.ts` | `src/shared/plan/plan.ts` — `extractPlanFromOutput` (`PLAN_START`/`PLAN_END` markers, ANSI stripping, fallback), `isCardAwaitingPlanApproval`, and `canDraftPlanForCard` |
| `src/shared/progress/progress.test.ts` | `src/shared/progress/progress.ts` — duration/byte formatting, running health thresholds (`active`, `quiet`, `possibly_stuck`), and progress summary text |
| `src/shared/repo-color/repo-color.test.ts` | `src/shared/repo-color/repo-color.ts` — curated 8-color repo palette, preset/custom `#RRGGBB` normalization, deterministic collision-avoiding color assignment (`resolveRepoColorMap`), and accessible custom hex theme derivation (`getRepoColorTheme`) |
| `src/shared/repos/repos.test.ts` | `src/shared/repos/repos.ts` — multi-repo config normalization & legacy single-repo migration, repo name derivation, per-card repo resolution with default fallback, and board card filtering |
| `src/server/agent-progress/agent-progress.test.ts` | `src/server/agent-progress/*` — `buildAgentInvocation` stream-json & `--model`/`-m`/`ollama run` auto-injection, NDJSON (`json-events.ts`) & plain-text (`parser.ts`) parsing, ANSI stripping, split-chunk reassembly, heartbeat footers, and `PR_URL` preservation (`tracker.ts`) |
| `src/server/models/models.test.ts` | `src/server/models/*` — `parseAgyModelsOutput`, `parseOllamaListOutput`, `parseLlmModelsOutput`, `parseGenericModelsOutput`, configured binary scanning, error reporting, and multi-CLI fallback probing |
| `src/server/multi-repo.test.ts` | `src/server/{store,http/routes,agent/executor,pr-sync/engine}.ts` — legacy single-repo migration, backward-compatible `PUT /api/config`, `POST /api/cards` & `PATCH /api/cards/:id` with `repoId`, per-repo agent `cwd` & prompt isolation, and independent multi-repo PR sync & local git fallback |
| `src/server/http/models-api.test.ts` | `GET /api/models`, `POST /api/models/scan` (with WS broadcast & error handling), `PUT /api/config { agentModel }`, and end-to-end verification that running a card passes `--model` and `IDEAS_BOARD_AGENT_MODEL` to the CLI |
| `src/server/pr-sync/parsers/parsers.test.ts` | `src/server/pr-sync/parsers/parsers.ts` — GitHub PR URL & remote URL parsing, `parseRemotePrItem` conflict detection (`CONFLICTING` + `DIRTY`), git log merged-PR extraction, branch mentions, and tracked/untracked counts |
| `src/server/pr-sync/pr-sync.test.ts` | `src/server/pr-sync/engine.ts` — repo batching, shorthand `PR #N` & branch-name discovery, merged PR auto-move to `Done`, closed PR auto-move to `Triage`, skipping terminal `Done` & `Cancelled` cards, live `prStatus` persistence, local git fallback on `gh` failure, and targeted single-card sync |
| `src/server/pr-sync/tracker/tracker.test.ts` | `src/server/pr-sync/tracker/tracker.ts` — `SyncStateTracker` transitions, concurrent run deduplication, error handling, and `createSyncScheduler` lifecycle |
| `src/server/pr-sync/conflict-guard/conflict-guard.test.ts` | `src/server/pr-sync/conflict-guard/conflict-guard.ts` — server-side post-run PR conflict guard, auto-triggering `resolve_conflict`, retry cap, and clean reset |
| `src/server/agent/concurrency.test.ts` | `src/shared/types.ts`, `src/server/store.ts`, `src/server/agent/{state,executor,run-finalizer,scheduler}.ts` — `DEFAULT_MAX_CONCURRENT_CARDS` (2), `normalizeMaxConcurrentCards`, FIFO waiting queue ordering, preserving queue position & `resolve_conflict` mode, auto-pickup queueing, dynamic limit raise/lower, queue removal on cancel/stop/column move/pause, and slot release on spawn failure |
| `src/server/agent/scheduler/scheduler.test.ts` | `src/server/agent/scheduler/scheduler.ts` — triage auto-promotion, delay timers, and auto-pickup pause/resume (skipping terminal `Done` & `Cancelled` cards) |
| `src/server/agent/executor/executor.test.ts` | `src/server/agent/{executor,run-watcher,run-finalizer}.ts` — `stopAgentForCard` SIGTERM/SIGKILL escalation, live `stream-json` progress updates, silent-process heartbeats, `PR_URL` capture across truncation, and headless permission-denial guard |
| `src/server/agent/plan-workflow.test.ts` | `src/server/http/{agent-routes,attachments}.ts` & `src/server/agent/{prompt,run-finalizer}.ts` — Plan Review lifecycle (`requirePlanApproval`, `POST /api/cards/:id/plan`, `PUT /api/cards/:id/plan`, `POST /api/cards/:id/approve-plan`), screenshot attachment upload/serving (`POST /api/cards/:id/attachments`, `GET /api/attachments/:cardId/:filename`), Markdown + Mermaid prompt guidance, and cancelled card guards |
| `src/server/agent/recovery/recovery.test.ts` | `src/server/agent/{recovery,run-files}.ts` — stale state reconciliation, detached hot-reload reattachment, mid-restart finalization, kill after reload, and dead `runDir` cleanup |
| `src/server/card-key.test.ts` | `src/server/store.ts`, `src/server/http/routes.ts`, & `src/server/agent/prompt.ts` — JIRA-style card ID legacy migration, sequential numbering, custom `cardKeyPrefix`, `GET`/`PATCH`/`DELETE /api/cards/:key` lookup, and `Task ID:` injection in agent prompts |
| `src/server/cli-args/cli-args.test.ts` | `src/server/cli-args/cli-args.ts` & `src/server/http/routes.ts` — server-side auto-fetching of CLI arguments and descriptions via `<binary> --help` (`fetchCliArgs`), stderr fallback, missing-binary error handling, and blank command guard |
| `src/server/agent/agent.test.ts` | `src/server/agent/{prompt,executor}.ts` — `canResolveConflict`, terminal `Cancelled` column guards (`isTerminalColumn`, skipping scheduling/runs), `resolveAgentTaskMode`, `buildPrompt`, `validateAgentCommand`, conflict-resolution execution, and `continue` mode prompt building & execution from a direct user comment |
| `src/server/http/concurrency.test.ts` | `src/server/http/routes.ts` — default `maxConcurrentCards: 2`, invalid config normalization, `202 { queued: true }` on `/run`, `/resolve-conflict`, and `/continue` at capacity, preserving `resolve_conflict` & `continue` (`triggerCommentId`) across queueing, and draining queued cards via `PUT /api/config` |
| `src/server/http/sync-and-pickup.test.ts` | `src/server/http/routes.ts` — `POST /api/sync`, `GET /api/sync/status`, `POST /api/cards/:id/sync`, `POST /api/cards/:id/comments` explicit `PR_URL:` capture, `POST /api/pickup`, and `PUT /api/config` pause/resume |
| `src/server/server-hot-reload.test.ts` | `src/server/server.ts` — server restart & real `tsx watch` hot-reload agent catch-back integration (live WS streaming, duplicate `409` guard, post-reload stop, `PR_URL` completion) |
| `src/server/server.test.ts` | `src/server/server.ts` & `src/server/http/*` — triage -> agent -> PR review lifecycle, stop/kill, moving cards to `Done`/`Cancelled` (stopping running/queued agents & rejecting `/run`, `/resolve-conflict`, and `/continue` with `400` on `Cancelled`), resolve conflict (`202`/`400`/`409`), `POST /api/cards/:id/continue` validation & execution, live `agentProgress` WebSocket streaming, modular repository layout, and production source-file modularity (< 400 lines) guard |
| `src/server/ci-workflow.test.ts` | `.github/workflows/ci.yml` — verifies GitHub Actions CI triggers (`push`/`pull_request` on `main`, `workflow_dispatch`), least-privilege permissions, concurrency cancellation, `pnpm/action-setup@v4`, `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm run format:check`, `pnpm run build`, `pnpm test`, and Playwright `pnpm run test:e2e` |
| `src/server/eslint-rules.test.ts` | `eslint.config.js` — programmatically verifies arrow-function ESLint rules (`func-style`, `prefer-arrow-callback`, `no-restricted-syntax`) reject `function` declarations, `function` expressions, and `function` callbacks across TS/TSX and `.mjs` files while allowing arrow functions, class methods, and object shorthand methods |
| `src/server/testing-doc.test.ts` | `docs/testing.md`, `AGENTS.md`, `README.md`, and `docs/system-diagram.md` — automated documentation integrity suite verifying Testing Trophy layers & LLM mandates, valid local markdown links, `pnpm` packageManager/lockfile hygiene, valid `package.json` pnpm script references, absence of stale legacy repository paths, and 100% registration of all `src/**/*.test.ts` and `e2e/*.spec.ts` suites |
