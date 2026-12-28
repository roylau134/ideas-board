# System Diagram

This diagram tracks the Ideas Board architecture, including how PR links are captured, persisted, hydrated across refreshes/restarts, and rendered on cards and modals.

```mermaid
flowchart TD
    subgraph UI["Frontend (src/App.tsx + src/pr.ts)"]
        Board["Kanban Board Cards\n(resolveCardPrUrl -> PR badge)"]
        Modal["CardModal\n(PR Banner + Pin/Clear form)"]
        Refresh["Auto-Refresh (5s) / Refresh Button\n/ WebSocket /ws"]
        Merge["mergeBoardState()\n(rejects stale responses,\nhydrates prUrl from comments)"]

        Refresh --> Merge
        Merge --> Board
        Merge --> Modal
    end

    subgraph API["HTTP & WebSocket Server (server/index.ts)"]
        StateEP["GET /api/state"]
        PatchEP["PATCH /api/cards/:id\n(validate/normalize prUrl,\npreserve unless null/empty)"]
        CommentEP["POST /api/cards/:id/comments\n(captures explicit PR_URL:)"]
        SyncEP["POST /api/sync & 5s Sync Timer"]
        WS["WebSocket Broadcast (/ws)"]
    end

    subgraph Domain["Backend Domain Modules"]
        Agent["Agent Runner (server/agent.ts)\n- Prompts for PR_URL: <url>\n- Live chunk-overlap PR scan\n- Preserves prUrl across reruns/errors/kills"]
        PrSync["PR Sync (server/pr-sync.ts)\n- Backfills prUrl for all columns incl. Done\n- Checks GitHub merged PRs via gh CLI\n- Moves merged cards to Done"]
        Store["Store (server/store.ts)\n- Loads & hydrates prUrl from comments\n- Safe updateCard (ignores undefined prUrl)\n- Persists .ideas-board.json"]
    end

    Disk[(".ideas-board.json")]
    GH["GitHub CLI (gh pr list)"]

    Board -->|PATCH column| PatchEP
    Modal -->|PATCH prUrl / POST comment| PatchEP
    Modal -->|POST comment| CommentEP
    Refresh -->|GET /api/state| StateEP
    Refresh -->|POST /api/sync| SyncEP

    StateEP --> Store
    PatchEP --> Store
    CommentEP --> Store
    SyncEP --> PrSync
    Agent --> Store
    PrSync --> Store
    PrSync --> GH
    Store <--> Disk
    Store -->|notify listeners| WS
    WS --> Refresh
```

## Test Suite Diagrams

Each test suite maintains its own focused system diagram at the top of the file:

- [server/pr.test.ts](../server/pr.test.ts) — PR URL normalization, resolution precedence, client refresh state merging, and Store reload hydration.
- [server/pr-sync.test.ts](../server/pr-sync.test.ts) — Background/manual PR merge sync and `prUrl` backfill across all columns (including `done`).
- [server/agent.test.ts](../server/agent.test.ts) — Triage promotion, live stdout PR URL capture across chunks/truncation, stop/kill handling, and conflict resolution.
- [server/api.test.ts](../server/api.test.ts) — End-to-end HTTP/WebSocket contract and persistence across server restarts.
