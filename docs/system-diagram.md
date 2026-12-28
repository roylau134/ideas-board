# System Diagram

This document visualizes the `ideas-board` architecture, the auto-refresh and PR card status auto-move lifecycle, the live card progress & stuck-detection pipeline, and how each test suite maps to the system.

> Keep this diagram updated whenever adding or modifying tests and system behavior.

## Architecture Overview

```mermaid
flowchart TD
    subgraph UI["Frontend (React + Vite)"]
        App["src/App.tsx\nBoard, Header Refresh & Pickup Controls, PR Status Badges,\nPR Review Sync Button, Live Card Progress, Card Modal"]
        RefreshHelper["src/refreshState.ts\ncomputeRefreshDisplayState() / getPrStatusBadge()\nformatSyncNotice() / formatCardSyncFeedback()\nextractPrNumber() / isCardMissingPrLink()"]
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
        HTTP["HTTP API\n/api/state, /api/config, /api/pickup, /api/cards,\n/api/cards/:id/comments, /api/cards/:id/sync, /api/sync, /api/sync/status"]
        WS["WebSocket Server (/ws)\nstate & sync broadcasts"]
        Store["server/store.ts\n.ideas-board.json persistence (prUrl, prStatus, autoPickupPaused)"]
        Agent["server/agent.ts\nScheduler, Pause/Resume Queue & CLI Runner\nLive PR_URL capture & permission-denial guard"]
        AgentProgress["server/agent-progress.ts\nbuildAgentInvocation()\nAgentProgressTracker, stream-json parser & PR signal scanner"]
        PrSync["server/pr-sync.ts\nSyncStateTracker & createSyncScheduler\nPR discovery (URL, PR #N, branch), gh status sync & local git fallback"]

        HTTP --> Store
        HTTP --> Agent
        HTTP --> PrSync
        Agent --> AgentProgress
        Agent -->|ready-for-review trigger| PrSync
        AgentProgress -->|agentProgress + rolling logs + detected PR_URL| Store
        Store -->|state updates| WS
        PrSync -->|sync status events| WS
        PrSync -->|auto-move merged->Done, closed->Triage, persist prStatus| Store
        PrSync -->|stop agent on merge| Agent
    end

    subgraph External["External Tools"]
        GH["GitHub CLI (gh pr list --state all / gh pr view)"]
        Git["Local Git (origin remote detection & merged PR log fallback)"]
        AgentCLI["Local Agent CLI (e.g. agy --output-format stream-json -p / claude -p)"]
    end

    App <-->|REST + 5s poll| HTTP
    App <-->|Live state & sync events| WS
    PrSync --> GH
    PrSync --> Git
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
    participant Git as Local Git (config.repoPath)

    Note over UI: 5s countdown + PR Review "Sync" button + Card Modal "Check Status" button
    Tracker->>API: emit SyncStatus { status: "syncing", inFlight: true }
    API-->>UI: WS { type: "sync", data: SyncStatus }

    Tracker->>Git: Detect default owner/repo from origin remote
    Tracker->>Store: Resolve prUrl (card.prUrl, PR_URL:, agent URL, PR #N) & branch hints
    Tracker->>GH: gh pr list --repo owner/repo --state all --json ... (+ gh pr view for older PRs)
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
        Tracker->>Store: Update card.prStatus (open/draft/conflicting/approved/changes_requested) if changed
        Store-->>API: state changed
        API-->>UI: Render live PR status badge on card & modal
    end

    Tracker->>API: emit SyncStatus { status: "ok" | "error", nextSyncAt, counts }
    API-->>UI: WS { type: "sync", data: SyncStatus }
```

## Testing Architecture (Chalice Approach)

`ideas-board` follows the **Chalice Testing Approach** documented in [docs/testing.md](testing.md) and enforced via [AGENTS.md](../AGENTS.md):

```mermaid
flowchart TB
    Rim["4. Rim — Selective E2E / Browser UI (Playwright)\nnpm run test:e2e -> e2e/resolve-conflict.spec.ts\n+ embedded Playwright check in server/ui.test.ts"]
    Bowl["3. Wide Bowl — Integration & Contract Tests (Primary Focus)\nnpm test -> server/api.test.ts, server/agent.test.ts, server/pr-sync.test.ts\nReal HTTP/WS + Store + Agent + PR Sync in isolated temp sandboxes"]
    Stem["2. Stem — Focused Unit Tests\nnpm test -> server/resolve-conflict.test.ts, server/progress.test.ts,\nserver/refresh-state.test.ts, server/pickup-state.test.ts,\nserver/date.test.ts, server/testing-doc.test.ts"]
    Base["1. Base — Static Analysis & Build\nnpm run build -> tsc -b && vite build\nStrict TypeScript checks across src/ + Vite bundle verification"]

    Rim --> Bowl
    Bowl --> Stem
    Stem --> Base
```

## Test Coverage Map

| Test Suite | Covered Components & Flows |
| --- | --- |
| `e2e/resolve-conflict.spec.ts` | Playwright real-browser E2E suite against the built React UI and live Node/WebSocket server — verifies clicking **Resolve Conflict** (with & without `prUrl`), immediate spinning button/header pill/pinned feedback banner, live `stream-json` progress, modal close & re-open mid-run, retry after failure or **Kill Agent** without `prUrl`, `400` error banners for invalid `repoPath` and empty `agentCommand`, startup stale-running recovery, manual runs while auto-pickup is paused, and narrow-viewport footer layout |
| `server/resolve-conflict.test.ts` | `src/resolveConflict.ts` — task mode labels, active conflict-resolution detection, Resolve Conflict button visibility/active/label transitions (including `in_progress` without `prUrl` and retry after failure/stop), pinned modal feedback banner states, and board/header status badges |
| `server/progress.test.ts` | `src/progress.ts` & `server/agent-progress.ts` — duration/byte formatting, running health thresholds (`active`, `quiet`, `possibly_stuck`), `buildAgentInvocation` stream-json auto-injection for `agy -p` / `claude -p`, NDJSON & plain-text line parsing, ANSI stripping, split-chunk reassembly, heartbeat footers, and `PR_URL` preservation |
| `server/refresh-state.test.ts` | `src/refreshState.ts` — header refresh phases (`syncing`, `active`, `paused`, `error`, `offline`), countdown/progress clamping, PR number extraction, missing PR link detection, `getPrStatusBadge` tones/labels, `formatSyncNotice`, and `formatCardSyncFeedback` |
| `server/pickup-state.test.ts` | `src/pickupState.ts` — waiting/queued/running card counts, header & TODO column pickup labels, paused status banner copy |
| `server/pr-sync.test.ts` | `server/pr-sync.ts` — GitHub PR URL & remote URL parsing, git log merged-PR extraction, shorthand `PR #N` & branch-name discovery, merged PR auto-move to `Done`, closed PR auto-move to `Triage` (without fighting manual moves), live `prStatus` persistence & reset on `prUrl` change, local git fallback on `gh` failure, single-card sync (`cardId`), `SyncStateTracker`, and `createSyncScheduler` |
| `server/api.test.ts` | `server/index.ts` — `GET /api/state`, `GET /api/sync/status`, `POST /api/sync`, `POST /api/cards/:id/sync` + WebSocket `sync` broadcasts, `POST /api/cards/:id/comments` explicit `PR_URL:` capture, live `agentProgress` WebSocket streaming, `POST /api/pickup` & `PUT /api/config` pause/resume flows, `PATCH /api/cards/:id` `prUrl` canonicalization & untracked count updates, triage -> agent -> PR review flow, stop/kill, resolve conflict (immediate `card` payload on `202`, `400` on invalid `repoPath` or empty `agentCommand`, `409` duplicate rejection with `card`) |
| `server/agent.test.ts` | `server/agent.ts` — triage auto-promotion, agent pickup, auto-pickup pause/resume (cancelling queued cards, preserving running agents, allowing manual runs), stream-json live progress updates, live `PR_URL` capture across log truncation & ready-for-review hook, headless permission-denial error guard, silent-process heartbeat updates, process stop/SIGKILL escalation, stale running/queued state reconciliation, `validateAgentCommand`, comment PR URL fallback in prompts, and conflict-resolution prompt & execution |
| `server/ui.test.ts` | End-to-end Playwright browser test — launches the built UI & Node server with a mocked `gh` CLI to verify `PR Review` column **Sync** auto-moving merged PRs to **Done** and closed PRs to **Triage**, `Conflicts` badge rendering, and `CardModal` **Check Status** immediate auto-move & missing-PR warning feedback |
| `server/date.test.ts` | `src/date.ts` — relative and full timestamp formatting (`Today`, `Yesterday`, calendar dates) |
| `server/testing-doc.test.ts` | `docs/testing.md`, `AGENTS.md`, `README.md`, & `docs/system-diagram.md` — verifies Chalice testing documentation structure, required LLM operating rules, local markdown link integrity, valid `package.json` script references, and complete test suite coverage (`server/*.test.ts` & `e2e/*.spec.ts`) in `docs/system-diagram.md` and `docs/testing.md` |
