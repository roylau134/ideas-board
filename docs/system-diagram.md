# System Diagram

This document visualizes the `ideas-board` architecture, the auto-refresh and PR merge sync state lifecycle, the live card progress & stuck-detection pipeline, and how each test suite maps to the system.

> Keep this diagram updated whenever adding or modifying tests and system behavior.

## Architecture Overview

```mermaid
flowchart TD
    subgraph UI["Frontend (React + Vite)"]
        App["src/App.tsx\nBoard, Header Refresh & Pickup Controls, PR Review Sync, Live Card Progress, Card Modal + Check Status"]
        RefreshHelper["src/refreshState.ts\ncomputeRefreshDisplayState() / getPrStatusBadge()\nformatSyncNotice() / extractPrNumber() / isCardMissingPrLink()"]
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
        HTTP["HTTP API\n/api/state, /api/config, /api/pickup, /api/cards, /api/cards/:id/sync, /api/sync, /api/sync/status"]
        WS["WebSocket Server (/ws)\nstate & sync broadcasts"]
        Store["server/store.ts\n.ideas-board.json persistence (incl. prStatus & autoPickupPaused)"]
        Agent["server/agent.ts\nScheduler, Pause/Resume Queue, PR URL Capture & CLI Runner"]
        AgentProgress["server/agent-progress.ts\nbuildAgentInvocation()\nAgentProgressTracker, PR URL & Headless Denial Detection"]
        PrSync["server/pr-sync.ts\nPR Discovery (URL / #N / branch), SyncStateTracker & createSyncScheduler"]

        HTTP --> Store
        HTTP --> Agent
        HTTP --> PrSync
        Agent --> AgentProgress
        Agent -->|onCardReadyForReview -> single-card sync| PrSync
        AgentProgress -->|agentProgress + detected prUrl + rolling logs| Store
        Store -->|state updates| WS
        PrSync -->|sync status events| WS
        PrSync -->|auto-move merged -> Done / closed -> Triage + prStatus| Store
        PrSync -->|stop agent on merge/close| Agent
    end

    subgraph External["External Tools"]
        GH["GitHub CLI (gh pr list --state all / gh pr view) + local git log fallback"]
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

## Live Refresh & PR Review Auto-Move Flow

```mermaid
sequenceDiagram
    participant UI as Browser (src/App.tsx)
    participant API as Server (server/index.ts)
    participant Tracker as SyncStateTracker (server/pr-sync.ts)
    participant Store as Store (server/store.ts)
    participant GH as GitHub CLI (gh) / local git

    Note over UI: 5s countdown, PR Review Sync button, CardModal Check Status, or agent completion
    Tracker->>API: emit SyncStatus { status: "syncing", inFlight: true }
    API-->>UI: WS { type: "sync", data: SyncStatus }
    Note over UI: Header pill switches to spinning "Syncing PRs..."

    Tracker->>Store: Inspect non-Done cards (prUrl, PR_URL:, shorthand PR #N, branch mentions)
    Tracker->>GH: gh pr list --repo owner/repo --state all --json number,state,isDraft,headRefName,mergeable,reviewDecision,mergedAt
    Note over Tracker,GH: Fallback: gh pr view <num> for older tracked PRs;<br/>git log origin/main fallback if gh fails
    alt Untracked PR Review card matches PR headRefName
        Tracker->>Store: Backfill canonical prUrl
    end
    alt PR is MERGED
        Tracker->>Store: Stop agent, move card to Done, save prStatus & add comment
        Store-->>API: state changed
        API-->>UI: WS { type: "state", data: BoardState + SyncStatus }
        Note over UI: Shows "Auto-synced: moved N merged PR(s) to Done."
    else PR is CLOSED (unmerged)
        Tracker->>Store: Stop agent, move PR Review/Request AI Update card to Triage (once per PR #), save prStatus & add comment
        Store-->>API: state changed
        API-->>UI: WS { type: "state", data: BoardState + SyncStatus }
        Note over UI: Shows "Auto-synced: moved N closed PR(s) to Triage."
    else PR is OPEN or DRAFT
        Tracker->>Store: Persist changed prStatus (Open / Draft / Approved / Changes Req / Conflicts)
        Store-->>API: state changed (when metadata changed)
        API-->>UI: WS { type: "state" } (updates card & modal PR status badge)
    else gh error (and no local merge matches)
        Tracker->>API: emit SyncStatus { status: "error", errors: [...] }
        API-->>UI: WS { type: "sync", data: SyncStatus }
        Note over UI: Shows "PR Sync Error" pill + Retry Sync alert banner
    end
```

## Test Coverage Map

| Test Suite | Covered Components & Flows |
| --- | --- |
| `e2e/pr-auto-move.spec.ts` | Playwright real-browser E2E — PR Review `Sync` button auto-moving merged → Done and closed → Triage while displaying `Conflicts` badge, branch-based discovery for untracked `No PR link` cards, Card Modal `Check Status` saving draft PR URL & transitioning `Approved` → `Merged` → `Done`, and background periodic WebSocket auto-move |
| `server/resolve-conflict.test.ts` | `src/resolveConflict.ts` — task mode labels, active conflict-resolution detection, Resolve Conflict button visibility/active/label transitions (including `in_progress` without `prUrl`), pinned modal feedback banner states, and board/header status badges |
| `server/progress.test.ts` | `src/progress.ts` & `server/agent-progress.ts` — duration/byte formatting, running health thresholds (`active`, `quiet`, `possibly_stuck`), `buildAgentInvocation` stream-json auto-injection for `agy -p` / `claude -p`, NDJSON & plain-text line parsing, ANSI stripping, split-chunk reassembly, heartbeat footers, and `PR_URL` preservation |
| `server/refresh-state.test.ts` | `src/refreshState.ts` — header refresh phases (`syncing`, `active`, `paused`, `error`, `offline`), countdown/progress clamping, PR number extraction, missing PR link detection, `getPrStatusBadge()` live PR badges, and `formatSyncNotice()` merged/closed banners |
| `server/pickup-state.test.ts` | `src/pickupState.ts` — waiting/queued/running card counts, header & TODO column pickup labels, paused status banner copy |
| `server/pr-sync.test.ts` | `server/pr-sync.ts` — GitHub PR URL/remote parsing, git-log merged PR extraction, shorthand `PR #N` & branch-name discovery, merged → Done & closed → Triage auto-move (with no-loop guard), live `prStatus` persistence, single-card sync, local git fallback, `SyncStateTracker` overlapping run tracking, and `createSyncScheduler` lifecycle |
| `server/api.test.ts` | `server/index.ts` — `GET /api/state`, `GET /api/sync/status`, `POST /api/sync`, `POST /api/cards/:id/sync` + WebSocket `sync` broadcasts, `PR_URL:` comment backfill, clearing `prStatus` when `prUrl` is cleared, live `agentProgress` WebSocket streaming, `POST /api/pickup` & `PUT /api/config` pause/resume flows, `PATCH /api/cards/:id` `prUrl` canonicalization & untracked count updates, triage -> agent -> PR review flow, stop/kill, resolve conflict |
| `server/agent.test.ts` | `server/agent.ts` — triage auto-promotion, agent pickup, auto-pickup pause/resume, `PR_URL` prompt & automatic capture + `onCardReadyForReview` hook, headless permission-denial exit-0 protection, stream-json live progress updates, silent-process heartbeat updates, process stop/SIGKILL escalation, conflict-resolution prompt & execution |
| `server/date.test.ts` | `src/date.ts` — relative and full timestamp formatting (`Today`, `Yesterday`, calendar dates) |
