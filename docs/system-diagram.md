# System Diagram

This document visualizes the `ideas-board` architecture, the auto-refresh and PR merge sync state lifecycle, and how each test suite maps to the system.

> Keep this diagram updated whenever adding or modifying tests and system behavior.

## Architecture Overview

```mermaid
flowchart TD
    subgraph UI["Frontend (React + Vite)"]
        App["src/App.tsx\nBoard, Header Refresh Pill, Card Modal"]
        RefreshHelper["src/refreshState.ts\ncomputeRefreshDisplayState()\nextractPrNumber() / isCardMissingPrLink()"]
        DateHelper["src/date.ts\nformatLogTimestamp()"]
        App --> RefreshHelper
        App --> DateHelper
    end

    subgraph Server["Local Node Server (server/index.ts)"]
        HTTP["HTTP API\n/api/state, /api/cards, /api/sync, /api/sync/status"]
        WS["WebSocket Server (/ws)\nstate & sync broadcasts"]
        Store["server/store.ts\n.ideas-board.json persistence"]
        Agent["server/agent.ts\nScheduler, Queue & CLI Runner"]
        PrSync["server/pr-sync.ts\nSyncStateTracker & createSyncScheduler"]

        HTTP --> Store
        HTTP --> Agent
        HTTP --> PrSync
        Store -->|state updates| WS
        PrSync -->|sync status events| WS
        PrSync -->|auto-move merged PRs| Store
        PrSync -->|stop agent on merge| Agent
    end

    subgraph External["External Tools"]
        GH["GitHub CLI (gh pr list --state merged)"]
        AgentCLI["Local Agent CLI (e.g. agy -p)"]
    end

    App <-->|REST + 5s poll| HTTP
    App <-->|Live state & sync events| WS
    PrSync --> GH
    Agent --> AgentCLI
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
    participant UI as Browser (src/App.tsx)
    participant API as Server (server/index.ts)
    participant Tracker as SyncStateTracker (server/pr-sync.ts)
    participant Store as Store (server/store.ts)
    participant GH as GitHub CLI (gh)

    Note over UI: 5s countdown + progress bar ticks every 250ms
    Tracker->>API: emit SyncStatus { status: "syncing", inFlight: true }
    API-->>UI: WS { type: "sync", data: SyncStatus }
    Note over UI: Header pill switches to spinning "Syncing PRs..."

    Tracker->>Store: Inspect non-Done cards (extractPrUrl / countPrTracking)
    Tracker->>GH: gh pr list --repo owner/repo --state merged --json number
    alt Merged PR found
        Tracker->>Store: Move card to Done & add agent comment
        Store-->>API: state changed
        API-->>UI: WS { type: "state", data: BoardState + SyncStatus }
        Note over UI: Shows "Auto-synced: moved N merged PR(s) to Done"
    else gh error
        Tracker->>API: emit SyncStatus { status: "error", errors: [...] }
        API-->>UI: WS { type: "sync", data: SyncStatus }
        Note over UI: Shows "PR Sync Error" pill + Retry Sync alert banner
    else No changes
        Tracker->>API: emit SyncStatus { status: "ok", nextSyncAt, untrackedPrReviewCards }
        API-->>UI: WS { type: "sync", data: SyncStatus }
        Note over UI: Shows green pulsing "Auto 5s · next 5s · HH:MM:SS"
    end
```

## Test Coverage Map

| Test Suite | Covered Components & Flows |
| --- | --- |
| `server/refresh-state.test.ts` | `src/refreshState.ts` — header refresh phases (`syncing`, `active`, `paused`, `error`, `offline`), countdown/progress clamping, PR number extraction, and missing PR link detection on `PR Review` cards |
| `server/pr-sync.test.ts` | `server/pr-sync.ts` — GitHub PR URL parsing & extraction, `countPrTracking`, merged PR auto-move, `SyncStateTracker` state transitions & concurrency deduplication, `createSyncScheduler` lifecycle |
| `server/api.test.ts` | `server/index.ts` — `GET /api/state`, `GET /api/sync/status`, `POST /api/sync` + WebSocket `sync` broadcasts, `PATCH /api/cards/:id` `prUrl` canonicalization & untracked count updates, triage -> agent -> PR review flow, stop/kill, resolve conflict |
| `server/agent.test.ts` | `server/agent.ts` — triage auto-promotion, agent pickup, process stop/SIGKILL escalation, conflict-resolution prompt & execution |
| `server/date.test.ts` | `src/date.ts` — relative and full timestamp formatting (`Today`, `Yesterday`, calendar dates) |
