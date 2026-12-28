# System Diagram

This document visualizes the `ideas-board` architecture, the auto-refresh and PR card status auto-move lifecycle, the live card progress & stuck-detection pipeline, and how each test suite maps to the system.

> Keep this diagram updated whenever adding or modifying tests and system behavior.

## Architecture Overview

```mermaid
flowchart TD
    subgraph UI["Frontend (React + Vite — src/app/)"]
        App["src/app/App.tsx\n7-Column Board (incl. Cancelled), Header Refresh & Pickup Controls,\nConflict-Colored PR Badges & Cards, Card Resolve Conflict Button,\nPR Review Sync Button, Live Card Progress, Card Modal & Cancel Card Action"]
        RefreshHelper["src/app/refresh-state.ts\ncomputeRefreshDisplayState() / getPrStatusBadge()\nhasPrConflict() / isPrConflicting() / formatSyncNotice()\nformatCardSyncFeedback() / extractPrNumber() / isCardMissingPrLink()"]
        PickupHelper["src/app/pickup-state.ts\ncountPickupCards() / computePickupDisplayState()"]
        ResolveHelper["src/app/resolve-conflict.ts\ngetResolveConflictButtonState() / getCardResolveConflictButtonState()\ngetResolveConflictFeedbackState() / getCardStatusBadge()"]
        DateHelper["src/app/date.ts\nformatLogTimestamp()"]
        App --> RefreshHelper
        App --> PickupHelper
        App --> ResolveHelper
        App --> DateHelper
        ResolveHelper --> RefreshHelper
    end

    subgraph Shared["Shared Domain & Progress Helpers (src/shared/)"]
        Types["src/shared/types.ts\nBoardState, Card, ColumnId, isTerminalColumn(), SyncStatus, AgentProgress"]
        ProgressHelper["src/shared/progress.ts\ngetAgentProgressSummary()\ngetAgentProgressHealth() / formatDuration() / formatBytes()"]
        ProgressHelper --> Types
    end

    App --> ProgressHelper
    App --> Types
    ResolveHelper --> ProgressHelper

    subgraph Server["Local Node Server (src/server/server.ts)"]
        HTTP["HTTP API\n/api/state, /api/config, /api/pickup, /api/cards,\n/api/cards/:id/comments, /api/cards/:id/sync, /api/sync, /api/sync/status"]
        WS["WebSocket Server (/ws)\nstate & sync broadcasts (fast reconnect backoff on reload)"]
        Store["src/server/store.ts\nAtomic .ideas-board.json persistence (prUrl, prStatus, autoPickupPaused, runId)"]
        Agent["src/server/agent.ts\nScheduler, Pause/Resume Queue, Startup Recovery & Run Watcher\nLive PR_URL capture, permission-denial guard & graceful detach on SIGTERM/SIGINT"]
        AgentRunner["src/server/agent-runner.mjs\nDetached Sidecar Runner (survives server hot reload)\nPersists spec/runner/output.ndjson/stop/exit in .ideas-board-runs/"]
        AgentProgress["src/server/agent-progress.ts\nbuildAgentInvocation()\nAgentProgressTracker, stream-json parser & PR signal scanner"]
        PrSync["src/server/pr-sync.ts\nSyncStateTracker & createSyncScheduler\nPR discovery (URL, PR #N, branch), gh status/conflict sync (mergeable + mergeStateStatus) & local git fallback"]

        HTTP --> Store
        HTTP --> Agent
        HTTP --> PrSync
        Agent --> AgentProgress
        Agent <-->|detached spawn, output.ndjson tail, stop.json & startup reattach| AgentRunner
        Agent -->|ready-for-review trigger| PrSync
        AgentProgress -->|agentProgress + rolling logs + detected PR_URL| Store
        Store -->|state updates| WS
        PrSync -->|sync status events| WS
        PrSync -->|auto-move merged->Done, closed->Triage, skip Done & Cancelled, persist prStatus| Store
        PrSync -->|stop agent on merge| Agent
    end

    Agent --> ProgressHelper
    AgentProgress --> ProgressHelper
    Store --> Types

    subgraph External["External Tools"]
        GH["GitHub CLI (gh pr list --state all / gh pr view)"]
        Git["Local Git (origin remote detection & merged PR log fallback)"]
        AgentCLI["Local Agent CLI (e.g. agy --output-format stream-json -p / claude -p)"]
    end

    App <-->|REST + 5s poll| HTTP
    App <-->|Live state & sync events| WS
    PrSync --> GH
    PrSync --> Git
    AgentRunner --> AgentCLI
```

## Live Card Progress & Stuck-Detection Pipeline

```mermaid
sequenceDiagram
    participant UI as Browser (src/app/App.tsx)
    participant API as Server (src/server/server.ts)
    participant Runner as Agent Runner (src/server/agent.ts)
    participant Tracker as Progress Tracker (src/server/agent-progress.ts)
    participant CLI as Agent CLI (agy / claude / custom)
    participant Store as Store (src/server/store.ts)

    UI->>API: POST /api/cards/:id/run or /resolve-conflict (or auto-pickup)
    API->>Runner: runAgentForCard(cardId, { mode })
    alt Invalid repoPath or empty agentCommand
        Runner->>Store: updateCard(error) + add error comment
        API-->>UI: 400 { ok: false, error, card }
        Note over UI: Immediately applies card + shows pinned error banner above modal footer
    else Already running
        API-->>UI: 409 { error, card }
        Note over UI: Re-syncs latest running card state
    else Agent starts
        Runner->>Tracker: buildAgentInvocation(agentCommand, prompt)
        Note over Tracker: Auto-enables --output-format stream-json<br/>for agy -p / claude -p when unspecified
        Runner->>CLI: spawn(cmd, args) (guarded try/catch)
        Runner->>Store: updateCard(in_progress, running, agentProgress + PID)
        API-->>UI: 202 { ok: true, mode, card }
        Note over UI: Immediately applies card via monotonic onCardUpdated(), keeps Resolve Conflict button<br/>visible across running/retry states, updates modal header pill & pinned footer banner
        Store-->>UI: WS { type: "state" } (initial progress + PID)
    end

    loop While process is running
        alt Live stdout / stderr output
            CLI-->>Runner: data chunk (NDJSON events or plain text)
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

    CLI-->>Runner: close(exitCode) or error
    Runner->>Tracker: finalize(completed / stopped / error)
    Runner->>Store: updateCardProgress + move column / final comment
    Store-->>UI: WS { type: "state" } (final status & elapsed duration)
```

## Server Hot-Reload & Detached Agent Recovery

```mermaid
sequenceDiagram
    participant UI as Browser (src/app/App.tsx)
    participant S1 as Server #1 (src/server/server.ts)
    participant RunDir as .ideas-board-runs/<runId>/
    participant Runner as Detached Runner (agent-runner.mjs)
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

## Card Status Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Triage: New card (default)
    Triage --> TODO: Auto-promote timer / manual move
    TODO --> InProgress: Auto-pickup or Run Agent Now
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
    Active --> Error: Non-zero exit or spawn error
    Quiet --> Error: Non-zero exit or spawn error
    PossiblyStuck --> Error: Non-zero exit or spawn error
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
    [*] --> idle: Scheduler enabled (default 5s)
    disabled --> syncing: POST /api/sync
    idle --> syncing: Initial / 5s tick or POST /api/sync
    syncing --> ok: All repos checked (0 errors)
    syncing --> error: Repo gh lookup error
    ok --> syncing: Next 5s tick / PATCH prUrl / POST /api/sync
    error --> syncing: Retry tick or Retry Sync button
```

## Live Refresh & PR Review Tracking Flow

```mermaid
sequenceDiagram
    participant UI as Browser (src/app/App.tsx)
    participant API as Server (src/server/server.ts)
    participant Tracker as SyncStateTracker (src/server/pr-sync.ts)
    participant Store as Store (src/server/store.ts)
    participant GH as GitHub CLI (gh)
    participant Git as Local Git (config.repoPath)

    Note over UI: 5s countdown + PR Review "Sync" button + Card Modal "Check Status" button
    Tracker->>API: emit SyncStatus { status: "syncing", inFlight: true }
    API-->>UI: WS { type: "sync", data: SyncStatus }

    Tracker->>Git: Detect default owner/repo from origin remote
    Tracker->>Store: Resolve prUrl (card.prUrl, PR_URL:, agent URL, PR #N) & branch hints
    Tracker->>GH: gh pr list --repo owner/repo --state all --json ... (+ gh pr view for older PRs or unknown mergeability)
    alt gh error with matching local repo
        Tracker->>Git: git log fallback for merged PR numbers (#N / Merge pull request #N)
    end

    Note over Tracker: Match untracked PR Review cards by exact headRefName branch
    alt PR state == merged
        Tracker->>Store: Move card to Done, persist prStatus(merged), stop agent & comment
        Store-->>API: state changed
        API-->>UI: WS { type: "state" } -> "Auto-synced: moved N merged PR(s) to Done"
    else PR state == closed (unmerged, first time for this PR)
        Tracker->>Store: Move card from PR Review/Request AI Update to Triage, persist prStatus(closed) & comment
        Store-->>API: state changed
        API-->>UI: WS { type: "state" } -> "Auto-synced: moved N closed PR(s) to Triage"
    else PR state == open or draft
        Tracker->>Store: Update card.prStatus (open/draft/conflicting via mergeable or mergeStateStatus=DIRTY/approved/changes_requested) if changed
        Store-->>API: state changed
        API-->>UI: Render live PR status badge; if conflicting, color card/badge red & show small Card Resolve Conflict button
    end

    Tracker->>API: emit SyncStatus { status: "ok" | "error", nextSyncAt, counts }
    API-->>UI: WS { type: "sync", data: SyncStatus }
```

## Test Coverage Map

| Test Suite | Covered Components & Flows |
| --- | --- |
| `e2e/cancelled-status.spec.ts` | Playwright real-browser E2E suite for the **Cancelled** status — verifies 7-column single-row Kanban layout, clicking **Cancel Card** in the modal (clearing conflict highlight/button, showing cancelled notice, hiding Check Status & Resolve Conflict, disabling Run Agent Now), reopening a cancelled card via the status dropdown, stopping an actively running agent when moved to **Cancelled**, and creating a card directly in **Cancelled** |
| `e2e/hot-reload.spec.ts` | Playwright real-browser E2E suite for server hot-reload agent recovery — verifies running an agent, restarting the server process mid-run without refreshing the browser, automatic WebSocket reconnection, `reattached` progress tag & step, live streaming of post-reload output and `PR_URL` transition to **PR Review**, and killing a reattached running agent from the UI |
| `e2e/resolve-conflict.spec.ts` | Playwright real-browser E2E suite against the built React UI and live Node/WebSocket server — verifies clicking **Resolve Conflict** (with & without `prUrl`), immediate spinning button/header pill/pinned feedback banner, live `stream-json` progress, modal close & re-open mid-run, retry after failure or **Kill Agent** without `prUrl`, `400` error banners for invalid `repoPath` and empty `agentCommand`, startup stale-running recovery, manual runs while auto-pickup is paused, and narrow-viewport footer layout |
| `src/app/App.test.ts` | End-to-end Playwright browser test for `src/app/App.tsx` — launches the built UI & Node server with a mocked `gh` CLI to verify `PR Review` column **Sync** auto-moving merged PRs to **Done** and closed PRs to **Triage**, conflict-colored PR badges/cards vs non-conflicting cards, clicking the compact card-level **Resolve Conflict** button (error banner handling & live run to `In Progress` -> `PR Review` -> cleared conflict state), and `CardModal` **Check Status** immediate auto-move & missing-PR warning feedback |
| `src/app/resolve-conflict.test.ts` | `src/app/resolve-conflict.ts` — task mode labels, active conflict-resolution detection, modal & compact card-level Resolve Conflict button visibility/active/label transitions (including `in_progress` without `prUrl`, retry after failure/stop, and hidden state for `done`/`cancelled`), pinned modal feedback banner states, and board/header status badges |
| `src/app/refresh-state.test.ts` | `src/app/refresh-state.ts` — header refresh phases (`syncing`, `active`, `paused`, `error`, `offline`), countdown/progress clamping, PR number extraction, missing PR link detection, `isPrConflicting` / `hasPrConflict` (excluding `done`/`cancelled`), `getPrStatusBadge` tones/labels, `formatSyncNotice`, and `formatCardSyncFeedback` |
| `src/app/pickup-state.test.ts` | `src/app/pickup-state.ts` — waiting/queued/running card counts, header & TODO column pickup labels, paused status banner copy |
| `src/app/date.test.ts` | `src/app/date.ts` — relative and full timestamp formatting (`Today`, `Yesterday`, calendar dates) |
| `src/shared/progress.test.ts` | `src/shared/progress.ts` — duration/byte formatting, running health thresholds (`active`, `quiet`, `possibly_stuck`), and progress summary text across active/quiet/stuck/finished states |
| `src/server/agent-progress.test.ts` | `src/server/agent-progress.ts` — `buildAgentInvocation` stream-json auto-injection for `agy -p` / `claude -p`, NDJSON & plain-text line parsing, ANSI stripping, split-chunk reassembly, heartbeat footers, and `PR_URL` preservation |
| `src/server/pr-sync.test.ts` | `src/server/pr-sync.ts` — GitHub PR URL & remote URL parsing, `parseRemotePrItem` (`mergeable` + `mergeStateStatus: DIRTY` conflict detection), git log merged-PR extraction, shorthand `PR #N` & branch-name discovery, merged PR auto-move to `Done`, closed PR auto-move to `Triage` (without fighting manual moves), skipping terminal `Done` & `Cancelled` cards, live `prStatus` persistence & reset on `prUrl` change, local git fallback on `gh` failure, single-card sync (`cardId`), `SyncStateTracker`, and `createSyncScheduler` |
| `src/server/server.test.ts` | `src/server/server.ts` — `GET /api/state`, `GET /api/sync/status`, `POST /api/sync`, `POST /api/cards/:id/sync` + WebSocket `sync` broadcasts, `POST /api/cards/:id/comments` explicit `PR_URL:` capture, live `agentProgress` WebSocket streaming, `POST /api/pickup` & `PUT /api/config` pause/resume flows, `PATCH /api/cards/:id` `prUrl` canonicalization & untracked count updates, triage -> agent -> PR review flow, stop/kill, moving cards to `Done`/`Cancelled` (stopping running/queued agents & rejecting `/run` and `/resolve-conflict` with `400` on `Cancelled`), resolve conflict (immediate `card` payload on `202`, `400` on invalid `repoPath` or empty `agentCommand`, `409` duplicate rejection with `card`), server restart & real `tsx watch` hot-reload agent catch-back (live WS streaming, duplicate `409` guard, post-reload stop, `PR_URL` completion), and Chalice-style repository layout & entrypoint checks |
| `src/server/agent.test.ts` | `src/server/agent.ts` — triage auto-promotion, agent pickup, terminal `Cancelled` column guards (`isTerminalColumn`, `canResolveConflict`, skipping scheduling/resume/runs), auto-pickup pause/resume (cancelling queued cards, preserving running agents, allowing manual runs), stream-json live progress updates, live `PR_URL` capture across log truncation & ready-for-review hook, headless permission-denial error guard, silent-process heartbeat updates, process stop/SIGKILL escalation, stale running/queued state reconciliation, detached hot-reload recovery (`detachAllActiveAgents`, `recoverAgentsOnStartup` reattach, mid-restart finalization, kill after reload, dead runDir cleanup), `validateAgentCommand`, comment PR URL fallback in prompts, and conflict-resolution prompt & execution |
