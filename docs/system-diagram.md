# System Diagram

This document visualizes the `ideas-board` architecture, the auto-refresh and PR merge sync state lifecycle, the live card progress & stuck-detection pipeline, and how each test suite maps to the system.

> Keep this diagram updated whenever adding or modifying tests and system behavior.

## Architecture Overview

```mermaid
flowchart TD
    subgraph UI["Frontend (React + Vite)"]
        App["src/App.tsx\nBoard, Header Refresh & Pickup Controls, Live Card Progress, Card Modal"]
        RefreshHelper["src/refreshState.ts\ncomputeRefreshDisplayState()\nextractPrNumber() / isCardMissingPrLink()"]
        PickupHelper["src/pickupState.ts\ncountPickupCards() / computePickupDisplayState()"]
        ProgressHelper["src/progress.ts\ngetAgentProgressSummary()\ngetAgentProgressHealth() / formatDuration()"]
        ResolveHelper["src/resolveConflict.ts\ngetResolveConflictButtonState()\ngetResolveConflictFeedbackState() / getCardStatusBadge()"]
        DateHelper["src/date.ts\nformatLogTimestamp()"]
        App --> RefreshHelper
        App --> PickupHelper
        App --> ProgressHelper
        App --> ResolveHelper
        App --> DateHelper
        ResolveHelper --> ProgressHelper
    end

    subgraph Server["Local Node Server (server/index.ts)"]
        HTTP["HTTP API\n/api/state, /api/config, /api/pickup, /api/cards, /api/sync, /api/sync/status"]
        WS["WebSocket Server (/ws)\nstate & sync broadcasts"]
        Store["server/store.ts\n.ideas-board.json persistence (incl. autoPickupPaused)"]
        Agent["server/agent.ts\nScheduler, Pause/Resume Queue & CLI Runner"]
        AgentProgress["server/agent-progress.ts\nbuildAgentInvocation()\nAgentProgressTracker & stream-json parser"]
        PrSync["server/pr-sync.ts\nSyncStateTracker & createSyncScheduler"]

        HTTP --> Store
        HTTP --> Agent
        HTTP --> PrSync
        Agent --> AgentProgress
        AgentProgress -->|agentProgress + rolling logs| Store
        Store -->|state updates| WS
        PrSync -->|sync status events| WS
        PrSync -->|auto-move merged PRs| Store
        PrSync -->|stop agent on merge| Agent
    end

    subgraph External["External Tools"]
        GH["GitHub CLI (gh pr list --state merged)"]
        AgentCLI["Local Agent CLI (e.g. agy --output-format stream-json -p / claude -p)"]
    end

    App <-->|REST + 5s poll| HTTP
    App <-->|Live state & sync events| WS
    PrSync --> GH
    Agent --> AgentCLI
```

## Live Card Progress & Stuck-Detection Pipeline

```mermaid
sequenceDiagram
    participant UI as Browser (src/App.tsx)
    participant API as Server (server/index.ts)
    participant Runner as Agent Runner (server/agent.ts)
    participant Tracker as Progress Tracker (server/agent-progress.ts)
    participant CLI as Agent CLI (agy / claude / custom)
    participant Store as Store (server/store.ts)

    UI->>API: POST /api/cards/:id/run or /resolve-conflict (or auto-pickup)
    API->>Runner: runAgentForCard(cardId, { mode })
    alt Invalid or missing repoPath
        Runner->>Store: updateCard(error) + add error comment
        API-->>UI: 400 { ok: false, error, card }
        Note over UI: Immediately applies card + shows pinned error banner above modal footer
    else Agent starts
        Runner->>Tracker: buildAgentInvocation(agentCommand, prompt)
        Note over Tracker: Auto-enables --output-format stream-json<br/>for agy -p / claude -p when unspecified
        Runner->>CLI: spawn(cmd, args)
        Runner->>Store: updateCard(in_progress, running, agentProgress + PID)
        API-->>UI: 202 { ok: true, mode, card }
        Note over UI: Immediately applies card via onCardUpdated(), keeps Resolve Conflict button<br/>visible & spinning ("Resolving Conflicts..."), updates modal header pill & pinned footer banner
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
    Active --> Stopped: User kills agent / card moved to Done
    Quiet --> Stopped: User kills agent / card moved to Done
    PossiblyStuck --> Stopped: User kills agent / card moved to Done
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

## Testing Architecture (Chalice Approach)

This repository follows the **Chalice testing approach** (see [docs/testing.md](testing.md) and [AGENTS.md](../AGENTS.md)): an always-on static analysis base, a focused unit test stem for pure helpers, a wide integration/contract bowl for server + store + WebSocket + agent + PR sync wiring, and a selective Playwright E2E rim for browser UI verification.

```mermaid
flowchart TB
    E2E["4. Rim — E2E / Browser UI Tests (Selective)\nPlaywright against freshly built dist/ + isolated ephemeral server/index.ts\nCritical user journeys, modal/button feedback, live WS UI updates"]
    Integration["3. Wide Bowl — Integration & Contract Tests (Primary Focus)\nserver/api.test.ts · server/agent.test.ts · server/pr-sync.test.ts\nIsolated IDEAS_BOARD_DATA_FILE · ephemeral PORT · mock.timers · stub CLI/fetchers"]
    Unit["2. Stem — Focused Unit Tests\nserver/resolve-conflict.test.ts · server/progress.test.ts · server/refresh-state.test.ts\nserver/pickup-state.test.ts · server/date.test.ts · server/testing-doc.test.ts"]
    Static["1. Base — Static Analysis & Build Verification\nnpm run build (tsc -b strict TypeScript + Vite production bundle)"]

    Static --> Unit --> Integration --> E2E
```

## Test Coverage Map

| Test Suite | Covered Components & Flows |
| --- | --- |
| `server/resolve-conflict.test.ts` | `src/resolveConflict.ts` — task mode labels, active conflict-resolution detection, Resolve Conflict button visibility/active/label transitions (including `in_progress` without `prUrl`), pinned modal feedback banner states, and board/header status badges |
| `server/progress.test.ts` | `src/progress.ts` & `server/agent-progress.ts` — duration/byte formatting, running health thresholds (`active`, `quiet`, `possibly_stuck`), `buildAgentInvocation` stream-json auto-injection for `agy -p` / `claude -p`, NDJSON & plain-text line parsing, ANSI stripping, split-chunk reassembly, heartbeat footers, and `PR_URL` preservation |
| `server/refresh-state.test.ts` | `src/refreshState.ts` — header refresh phases (`syncing`, `active`, `paused`, `error`, `offline`), countdown/progress clamping, PR number extraction, and missing PR link detection on `PR Review` cards |
| `server/pickup-state.test.ts` | `src/pickupState.ts` — waiting/queued/running card counts, header & TODO column pickup labels, paused status banner copy |
| `server/pr-sync.test.ts` | `server/pr-sync.ts` — GitHub PR URL parsing & extraction, `countPrTracking`, merged PR auto-move, `SyncStateTracker` state transitions & concurrency deduplication, `createSyncScheduler` lifecycle |
| `server/api.test.ts` | `server/index.ts` — `GET /api/state`, `GET /api/sync/status`, `POST /api/sync` + WebSocket `sync` broadcasts, live `agentProgress` WebSocket streaming, `POST /api/pickup` & `PUT /api/config` pause/resume flows, `PATCH /api/cards/:id` `prUrl` canonicalization & untracked count updates, triage -> agent -> PR review flow, stop/kill, resolve conflict (immediate `card` payload on `202`, `400` on invalid `repoPath`, `409` duplicate rejection) |
| `server/agent.test.ts` | `server/agent.ts` — triage auto-promotion, agent pickup, auto-pickup pause/resume (cancelling queued cards, preserving running agents, allowing manual runs), stream-json live progress updates, silent-process heartbeat updates, process stop/SIGKILL escalation, conflict-resolution prompt & execution |
| `server/date.test.ts` | `src/date.ts` — relative and full timestamp formatting (`Today`, `Yesterday`, calendar dates) |
| `server/testing-doc.test.ts` | `docs/testing.md`, `AGENTS.md`, `README.md`, `docs/system-diagram.md` — Chalice testing guide structure, LLM instructions, local markdown link integrity, npm script verification, and `server/*.test.ts` sync with the Test Coverage Map |
