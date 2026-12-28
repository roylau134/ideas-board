import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it, mock } from 'node:test';
import {
  canResolveConflict,
  COLUMNS,
  DEFAULT_NEW_CARD_COLUMN,
  isTerminalColumn,
  type ColumnId,
} from '../shared/types.js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-agent-test-'));
const dataFile = path.join(tempDir, 'state.json');
process.env.IDEAS_BOARD_DATA_FILE = dataFile;

const { store } = await import('./store.js');
const {
  buildPrompt,
  cancelScheduledCard,
  detachAllActiveAgents,
  getRunsDir,
  isAgentRunning,
  isAutoPickupPaused,
  isCardRunning,
  pauseAutoPickup,
  reconcileStaleAgentState,
  recoverAgentsOnStartup,
  resolveAgentTaskMode,
  resumeAutoPickup,
  runAgentForCard,
  scheduleCardIfEligible,
  setAutoPickupPaused,
  setOnCardReadyForReview,
  stopAgentForCard,
  validateAgentCommand,
  waitForActiveRun,
} = await import('./agent.js');

const createdCardIds: string[] = [];

function createTestCard(column?: ColumnId, prUrl?: string) {
  const card = store.createCard({ title: 'Test card', description: 'desc', column });
  if (prUrl !== undefined) {
    store.updateCard(card.id, { prUrl });
  }
  createdCardIds.push(card.id);
  return store.getCard(card.id)!;
}

describe('triage auto-move to TODO and agent pickup', () => {
  beforeEach(() => {
    for (const id of createdCardIds.splice(0)) {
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
    for (const id of createdCardIds.splice(0)) {
      cancelScheduledCard(id);
    }
  });

  it('defaults new cards to triage', () => {
    assert.equal(DEFAULT_NEW_CARD_COLUMN, 'triage');
    const card = createTestCard();
    assert.equal(card.column, 'triage');
  });

  it('keeps card in triage for 5s, then moves to todo and runs the agent', async () => {
    const transitions: string[] = [];
    const card = createTestCard('triage');
    const unsubscribe = store.subscribe((state) => {
      const updated = state.cards.find((c) => c.id === card.id);
      if (updated && transitions.at(-1) !== updated.column) {
        transitions.push(updated.column);
      }
    });

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(card.id, { promoteFromTriage: true });
      assert.equal(store.getCard(card.id)?.column, 'triage');
      assert.equal(store.getCard(card.id)?.agentStatus, 'queued');

      mock.timers.tick(4999);
      assert.equal(store.getCard(card.id)?.column, 'triage');
      assert.equal(store.getCard(card.id)?.agentStatus, 'queued');

      mock.timers.tick(1);
    } finally {
      mock.timers.reset();
    }

    // Wait for the spawned `node -e process.exit(0)` process to finish.
    await new Promise<void>((resolve, reject) => {
      const deadline = Date.now() + 5000;
      const check = () => {
        const current = store.getCard(card.id);
        if (current?.column === 'pr_review') {
          resolve();
        } else if (current?.agentStatus === 'error') {
          reject(new Error(`Agent entered error state: ${JSON.stringify(current.comments)}`));
        } else if (Date.now() > deadline) {
          reject(new Error(`Timed out waiting for agent completion; got ${JSON.stringify(current)}`));
        } else {
          setTimeout(check, 20);
        }
      };
      check();
    });

    unsubscribe();

    assert.deepEqual(transitions, ['triage', 'todo', 'in_progress', 'pr_review']);
    assert.equal(store.getCard(card.id)?.agentStatus, 'idle');
  });

  it('moves triage card to todo even when repoPath becomes invalid, then records pickup error', () => {
    const missingRepo = path.join(tempDir, 'does-not-exist');
    store.updateConfig({ repoPath: missingRepo, autoPickDelaySec: 5 });

    const card = createTestCard('triage');
    const transitions: string[] = [];
    const unsubscribe = store.subscribe((state) => {
      const updated = state.cards.find((c) => c.id === card.id);
      if (updated && transitions.at(-1) !== updated.column) {
        transitions.push(updated.column);
      }
    });

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(card.id, { promoteFromTriage: true });
      assert.equal(store.getCard(card.id)?.column, 'triage');
      mock.timers.tick(5000);
    } finally {
      mock.timers.reset();
      unsubscribe();
    }

    const latest = store.getCard(card.id);
    assert.deepEqual(transitions, ['triage', 'todo']);
    assert.equal(latest?.column, 'todo');
    assert.equal(latest?.agentStatus, 'error');
    assert.match(latest?.comments.at(-1)?.text ?? '', /invalid or missing local repo path/);
  });

  it('does not auto-promote cards moved into triage without promoteFromTriage', () => {
    const card = createTestCard('todo');

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(card.id);
      assert.equal(store.getCard(card.id)?.agentStatus, 'queued');

      store.updateCard(card.id, { column: 'triage' });
      scheduleCardIfEligible(card.id);
      assert.equal(store.getCard(card.id)?.agentStatus, 'idle');

      mock.timers.tick(10000);
      assert.equal(store.getCard(card.id)?.column, 'triage');
      assert.equal(store.getCard(card.id)?.agentStatus, 'idle');
    } finally {
      mock.timers.reset();
    }
  });

  it('cancels pending triage promotion when moved to another column before delay elapses', () => {
    const card = createTestCard('triage');

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(card.id, { promoteFromTriage: true });
      assert.equal(store.getCard(card.id)?.agentStatus, 'queued');

      store.updateCard(card.id, { column: 'done' });
      scheduleCardIfEligible(card.id);
      assert.equal(store.getCard(card.id)?.agentStatus, 'idle');

      mock.timers.tick(10000);
      assert.equal(store.getCard(card.id)?.column, 'done');
      assert.equal(store.getCard(card.id)?.agentStatus, 'idle');
    } finally {
      mock.timers.reset();
    }
  });

  it('does not schedule triage cards when repoPath is empty', () => {
    store.updateConfig({ repoPath: '   ' });
    const card = createTestCard('triage');

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(card.id, { promoteFromTriage: true });
      assert.equal(store.getCard(card.id)?.agentStatus, 'idle');
      mock.timers.tick(10000);
      assert.equal(store.getCard(card.id)?.column, 'triage');
    } finally {
      mock.timers.reset();
    }
  });

  it('cancels pending triage promotion on explicit cancelScheduledCard', () => {
    const card = createTestCard('triage');

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(card.id, { promoteFromTriage: true });
      cancelScheduledCard(card.id);
      mock.timers.tick(10000);
      assert.equal(store.getCard(card.id)?.column, 'triage');
    } finally {
      mock.timers.reset();
    }
  });
});

async function waitFor(predicate: () => boolean, timeoutMs = 5000, label = 'condition'): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

describe('stopAgentForCard', () => {
  beforeEach(() => {
    for (const id of createdCardIds.splice(0)) {
      stopAgentForCard(id);
      store.deleteCard(id);
    }
    store.updateConfig({
      repoPath: tempDir,
      repoPrompt: '',
      agentCommand: 'node -e setInterval(()=>{},1000)',
      autoPickDelaySec: 5,
    });
  });

  after(() => {
    for (const id of createdCardIds.splice(0)) {
      stopAgentForCard(id);
    }
  });

  it('returns false for unknown or idle cards', () => {
    assert.equal(stopAgentForCard('does-not-exist'), false);
    const card = createTestCard('triage');
    assert.equal(stopAgentForCard(card.id), false);
  });

  it('cancels a queued card and resets agentStatus to idle', () => {
    const card = createTestCard('triage');

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(card.id, { promoteFromTriage: true });
      assert.equal(store.getCard(card.id)?.agentStatus, 'queued');

      const stopped = stopAgentForCard(card.id);
      assert.equal(stopped, true);
      assert.equal(store.getCard(card.id)?.agentStatus, 'idle');

      mock.timers.tick(10000);
      assert.equal(store.getCard(card.id)?.column, 'triage');
      assert.equal(store.getCard(card.id)?.agentStatus, 'idle');
    } finally {
      mock.timers.reset();
    }
  });

  it('kills a running agent process cleanly and records stop comment', async () => {
    store.updateConfig({
      agentCommand: "node -e console.log('AGENT_'+'ALIVE');setInterval(()=>{},1000)",
    });
    const card = createTestCard('todo');
    const runPromise = runAgentForCard(card.id);

    await waitFor(
      () =>
        isAgentRunning(card.id) &&
        (store.getCard(card.id)?.comments.some((c) => c.text.includes('AGENT_ALIVE')) ?? false),
      3000,
      'agent to start running',
    );
    assert.equal(store.getCard(card.id)?.column, 'in_progress');
    assert.equal(store.getCard(card.id)?.agentStatus, 'running');

    const stopped = stopAgentForCard(card.id, { reason: 'Stopped during test.' });
    assert.equal(stopped, true);

    await runPromise;

    assert.equal(isAgentRunning(card.id), false);
    const updated = store.getCard(card.id);
    assert.equal(updated?.agentStatus, 'idle');
    assert.equal(updated?.column, 'in_progress');
    assert.match(updated?.comments.at(-1)?.text ?? '', /Stopped during test\./);
  });

  it('escalates to SIGKILL when a running agent ignores SIGTERM', async () => {
    store.updateConfig({
      agentCommand:
        "node -e process.on('SIGTERM',()=>{});console.log('SIG_'+'READY');setInterval(()=>{},1000)",
    });

    const card = createTestCard('todo');
    const runPromise = runAgentForCard(card.id);

    await waitFor(
      () =>
        isAgentRunning(card.id) &&
        (store.getCard(card.id)?.comments.some((c) => c.text.includes('SIG_READY')) ?? false),
      3000,
      'stubborn agent to install SIGTERM handler',
    );

    const startedAt = Date.now();
    const stopped = stopAgentForCard(card.id, {
      reason: 'Force killed stubborn agent.',
      forceKillAfterMs: 100,
    });
    assert.equal(stopped, true);

    await runPromise;

    assert.ok(Date.now() - startedAt >= 80, 'expected SIGKILL escalation delay');
    assert.equal(isAgentRunning(card.id), false);
    const updated = store.getCard(card.id);
    assert.equal(updated?.agentStatus, 'idle');
    assert.match(updated?.comments.at(-1)?.text ?? '', /Force killed stubborn agent\./);
  });

  it('does not recreate or fail when a running card is deleted before exit', async () => {
    const card = createTestCard('todo');
    const runPromise = runAgentForCard(card.id);

    await waitFor(() => isAgentRunning(card.id), 3000, 'agent to start');
    stopAgentForCard(card.id);
    store.deleteCard(card.id);

    await runPromise;

    assert.equal(isAgentRunning(card.id), false);
    assert.equal(store.getCard(card.id), undefined);
  });
});

describe('resolve conflict helpers and runner', () => {
  beforeEach(() => {
    for (const id of createdCardIds.splice(0)) {
      stopAgentForCard(id);
      store.deleteCard(id);
    }
    store.updateConfig({
      repoPath: tempDir,
      repoPrompt: 'Always run tests',
      agentCommand: 'node -e process.exit(0)',
      autoPickDelaySec: 5,
    });
  });

  after(() => {
    for (const id of createdCardIds.splice(0)) {
      stopAgentForCard(id);
    }
  });

  it('enables Resolve Conflict for pr_review, request_ai_update, or cards with prUrl', () => {
    assert.equal(canResolveConflict({ column: 'pr_review' }), true);
    assert.equal(canResolveConflict({ column: 'request_ai_update' }), true);
    assert.equal(
      canResolveConflict({ column: 'todo', prUrl: 'https://github.com/org/repo/pull/42' }),
      true,
    );
    assert.equal(
      canResolveConflict({ column: 'done', prUrl: 'https://github.com/org/repo/pull/99' }),
      true,
    );
    assert.equal(canResolveConflict({ column: 'triage' }), false);
    assert.equal(canResolveConflict({ column: 'todo', prUrl: '   ' }), false);
    assert.equal(canResolveConflict({ column: 'in_progress' }), false);
    assert.equal(canResolveConflict({ column: 'done' }), false);
    assert.equal(canResolveConflict({ column: 'cancelled' }), false);
    assert.equal(
      canResolveConflict({ column: 'cancelled', prUrl: 'https://github.com/org/repo/pull/99' }),
      false,
    );
  });

  it('defines cancelled as a terminal column that does not auto-schedule or run', async () => {
    const cancelledCol = COLUMNS.find((c) => c.id === 'cancelled');
    assert.ok(cancelledCol);
    assert.equal(cancelledCol.title, 'Cancelled');
    assert.equal(isTerminalColumn('done'), true);
    assert.equal(isTerminalColumn('cancelled'), true);
    assert.equal(isTerminalColumn('triage'), false);
    assert.equal(isTerminalColumn('todo'), false);
    assert.equal(isTerminalColumn('in_progress'), false);
    assert.equal(isTerminalColumn('pr_review'), false);
    assert.equal(isTerminalColumn('request_ai_update'), false);

    const card = store.createCard({ title: 'Cancelled task', column: 'cancelled' });
    scheduleCardIfEligible(card.id, { promoteFromTriage: true });
    assert.equal(store.getCard(card.id)?.agentStatus, 'idle');
    assert.equal(store.getCard(card.id)?.column, 'cancelled');

    await runAgentForCard(card.id);
    assert.equal(store.getCard(card.id)?.agentStatus, 'idle');
    assert.equal(store.getCard(card.id)?.column, 'cancelled');
    assert.equal(store.getCard(card.id)?.comments.length, 0);

    // Moving a queued card to cancelled resets it to idle
    const queuedCard = store.createCard({ title: 'Will be cancelled', column: 'todo' });
    scheduleCardIfEligible(queuedCard.id);
    assert.equal(store.getCard(queuedCard.id)?.agentStatus, 'queued');
    store.updateCard(queuedCard.id, { column: 'cancelled' });
    scheduleCardIfEligible(queuedCard.id);
    assert.equal(store.getCard(queuedCard.id)?.agentStatus, 'idle');
    assert.equal(store.getCard(queuedCard.id)?.column, 'cancelled');
  });

  it('resolves agent task mode correctly', () => {
    assert.equal(resolveAgentTaskMode({ column: 'pr_review' }, 'resolve_conflict'), 'resolve_conflict');
    assert.equal(resolveAgentTaskMode({ column: 'request_ai_update' }, 'resolve_conflict'), 'resolve_conflict');
    assert.equal(resolveAgentTaskMode({ column: 'request_ai_update' }), 'update');
    assert.equal(resolveAgentTaskMode({ column: 'todo' }), 'implement');
    assert.equal(resolveAgentTaskMode({ column: 'pr_review' }), 'implement');
  });

  it('builds a conflict-resolution prompt including PR URL when present', () => {
    const card = createTestCard('pr_review', 'https://github.com/org/repo/pull/7');
    const prompt = buildPrompt(card, 'Run npm test', 'resolve_conflict');
    assert.match(prompt, /Repository Context:\nRun npm test/);
    assert.match(prompt, /PR URL: https:\/\/github\.com\/org\/repo\/pull\/7/);
    assert.match(prompt, /Resolve any merge conflicts/);

    const cardNoPr = createTestCard('pr_review', '   ');
    const promptNoPr = buildPrompt(cardNoPr, '', 'resolve_conflict');
    assert.doesNotMatch(promptNoPr, /PR URL:/);
    assert.match(promptNoPr, /Resolve any merge conflicts/);

    // Falls back to PR URL extracted from agent comments when card.prUrl is empty
    const cardCommentPr = createTestCard('pr_review');
    store.addComment(
      cardCommentPr.id,
      'agent',
      'Opened PR for review.\nPR_URL: https://github.com/org/repo/pull/88',
    );
    const promptCommentPr = buildPrompt(
      store.getCard(cardCommentPr.id)!,
      '',
      'resolve_conflict',
    );
    assert.match(promptCommentPr, /PR URL: https:\/\/github\.com\/org\/repo\/pull\/88/);

    const updateCard = createTestCard('request_ai_update');
    assert.match(buildPrompt(updateCard, ''), /Apply the requested updates/);

    const todoCard = createTestCard('todo');
    assert.match(buildPrompt(todoCard, ''), /Implement this task on a branch/);
  });

  it('runs conflict resolution, passes prompt to agent, logs progress, and returns to pr_review', async () => {
    const promptOutFile = path.join(tempDir, 'captured-prompt.txt');
    const captureScript = path.join(tempDir, 'capture-agent.mjs');
    fs.writeFileSync(
      captureScript,
      `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(promptOutFile)}, process.argv.at(-1) ?? ''); process.exit(0);`,
      'utf8',
    );
    store.updateConfig({ agentCommand: `node ${captureScript}` });

    const card = createTestCard('pr_review', 'https://github.com/org/repo/pull/12');
    const transitions: string[] = [];
    const unsubscribe = store.subscribe((state) => {
      const updated = state.cards.find((c) => c.id === card.id);
      if (updated && transitions.at(-1) !== updated.column) {
        transitions.push(updated.column);
      }
    });

    const runPromise = runAgentForCard(card.id, { mode: 'resolve_conflict' });
    assert.equal(isCardRunning(card.id), true);
    await runPromise;
    unsubscribe();

    assert.equal(isCardRunning(card.id), false);
    assert.deepEqual(transitions, ['in_progress', 'pr_review']);
    const updated = store.getCard(card.id);
    assert.equal(updated?.agentStatus, 'idle');
    assert.match(updated?.comments[0]?.text ?? '', /Resolving merge conflicts/);
    assert.match(updated?.comments.at(-1)?.text ?? '', /Merge conflicts resolved \(exit 0\)/);

    const capturedPrompt = fs.readFileSync(promptOutFile, 'utf8');
    assert.match(capturedPrompt, /PR URL: https:\/\/github\.com\/org\/repo\/pull\/12/);
    assert.match(capturedPrompt, /Resolve any merge conflicts/);
  });

  it('marks card error when conflict resolution exits non-zero', async () => {
    store.updateConfig({ agentCommand: 'node -e process.exit(2)' });
    const card = createTestCard('pr_review');

    await runAgentForCard(card.id, { mode: 'resolve_conflict' });

    const updated = store.getCard(card.id);
    assert.equal(isCardRunning(card.id), false);
    assert.equal(updated?.agentStatus, 'error');
    assert.match(updated?.comments.at(-1)?.text ?? '', /exited with code 2/);
  });

  it('records error without moving card when repoPath is invalid', async () => {
    store.updateConfig({ repoPath: path.join(tempDir, 'missing-repo') });
    const card = createTestCard('pr_review');

    await runAgentForCard(card.id, { mode: 'resolve_conflict' });

    const updated = store.getCard(card.id);
    assert.equal(updated?.column, 'pr_review');
    assert.equal(updated?.agentStatus, 'error');
    assert.match(updated?.comments.at(-1)?.text ?? '', /invalid or missing local repo path/);
  });

  it('records error without wedging when agentCommand is empty', async () => {
    assert.match(validateAgentCommand('   ') ?? '', /agent CLI command is empty/i);
    assert.equal(validateAgentCommand('agy -p'), null);

    store.updateConfig({ agentCommand: '   ' });
    const card = createTestCard('pr_review');

    await runAgentForCard(card.id, { mode: 'resolve_conflict' });

    assert.equal(isCardRunning(card.id), false);
    const updated = store.getCard(card.id);
    assert.equal(updated?.column, 'pr_review');
    assert.equal(updated?.agentStatus, 'error');
    assert.match(updated?.comments.at(-1)?.text ?? '', /agent CLI command is empty/i);
  });

  it('reconciles stale persisted running/queued agent state on startup or stop', () => {
    const staleRunning = createTestCard('pr_review');
    store.updateCard(staleRunning.id, {
      agentStatus: 'running',
      agentProgress: {
        pid: 99999,
        mode: 'resolve_conflict',
        command: 'agy -p',
        streamFormat: 'stream-json',
        startedAt: '2026-12-28T01:00:00.000Z',
        lastActivityAt: '2026-12-28T01:00:05.000Z',
        lastHeartbeatAt: '2026-12-28T01:00:05.000Z',
        phase: 'running',
        currentActivity: 'Rebasing...',
        eventCount: 1,
        outputBytes: 42,
        recentSteps: [],
      },
    });

    const reconciled = reconcileStaleAgentState();
    assert.ok(reconciled.includes(staleRunning.id));
    const afterReconcile = store.getCard(staleRunning.id);
    assert.equal(afterReconcile?.agentStatus, 'idle');
    assert.equal(afterReconcile?.agentProgress?.phase, 'stopped');
    assert.ok(afterReconcile?.agentProgress?.finishedAt);

    // Also verify stopAgentForCard clears stale running state if called directly
    store.updateCard(staleRunning.id, { agentStatus: 'running' });
    assert.equal(stopAgentForCard(staleRunning.id), true);
    assert.equal(store.getCard(staleRunning.id)?.agentStatus, 'idle');
  });

  it('cancels pending scheduled run and ignores duplicate concurrent calls', async () => {
    const slowScript = path.join(tempDir, 'slow-agent.mjs');
    fs.writeFileSync(slowScript, 'setTimeout(() => process.exit(0), 250);\n', 'utf8');
    store.updateConfig({ agentCommand: `node ${slowScript}`, autoPickDelaySec: 60 });

    const card = createTestCard('request_ai_update');
    scheduleCardIfEligible(card.id);
    assert.equal(store.getCard(card.id)?.agentStatus, 'queued');

    const first = runAgentForCard(card.id, { mode: 'resolve_conflict' });
    const second = runAgentForCard(card.id, { mode: 'resolve_conflict' });
    await Promise.all([first, second]);

    const updated = store.getCard(card.id);
    const startComments = updated?.comments.filter((c) =>
      c.text.includes('Resolving merge conflicts'),
    );
    assert.equal(startComments?.length, 1);
    assert.equal(updated?.column, 'pr_review');
    assert.equal(updated?.agentStatus, 'idle');
  });
});

describe('card progress tracking and heartbeats', () => {
  beforeEach(() => {
    for (const id of createdCardIds.splice(0)) {
      stopAgentForCard(id);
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
    for (const id of createdCardIds.splice(0)) {
      stopAgentForCard(id);
    }
  });

  it('parses live stream-json events into card.agentProgress and formatted logs', async () => {
    const streamScript = path.join(tempDir, 'stream-agent.mjs');
    fs.writeFileSync(
      streamScript,
      [
        `console.log(JSON.stringify({ type: 'init', model: 'Gemini Neon' }));`,
        `console.log(JSON.stringify({ type: 'tool_use', tool_name: 'run_command', parameters: { CommandLine: 'npm test' } }));`,
        `console.log(JSON.stringify({ type: 'tool_result', tool_name: 'run_command', status: 'success' }));`,
        `console.log(JSON.stringify({ type: 'result', status: 'success', result: 'All done\\nPR_URL: https://github.com/acme/ideas-board/pull/42', stats: { input_tokens: 300, output_tokens: 90 } }));`,
      ].join('\n'),
      'utf8',
    );
    store.updateConfig({ agentCommand: `node ${streamScript}` });

    const card = createTestCard('todo');
    await runAgentForCard(card.id, { heartbeatIntervalMs: 0 });

    const updated = store.getCard(card.id);
    assert.equal(updated?.column, 'pr_review');
    assert.equal(updated?.agentStatus, 'idle');
    assert.ok(updated?.agentProgress);
    assert.equal(updated.agentProgress.phase, 'completed');
    assert.equal(updated.agentProgress.eventCount, 4);
    assert.ok(updated.agentProgress.outputBytes > 0);
    assert.ok(typeof updated.agentProgress.pid === 'number');
    assert.ok(updated.agentProgress.finishedAt);
    assert.ok(
      updated.agentProgress.recentSteps.some((s) => s.includes('run_command: npm test')),
      `expected tool step in ${JSON.stringify(updated.agentProgress.recentSteps)}`,
    );

    const progressLog = updated.comments[0]?.text ?? '';
    assert.match(progressLog, /Session started \(Gemini Neon\)/);
    assert.match(progressLog, /🔧 run_command: npm test/);
    assert.match(progressLog, /PR_URL: https:\/\/github\.com\/acme\/ideas-board\/pull\/42/);
  });

  it('updates heartbeat status while a silent agent is running and clears it on exit', async () => {
    const quietScript = path.join(tempDir, 'quiet-agent.mjs');
    fs.writeFileSync(quietScript, 'setTimeout(() => process.exit(0), 220);\n', 'utf8');
    store.updateConfig({ agentCommand: `node ${quietScript}` });

    const card = createTestCard('todo');
    let sawHeartbeatFooter = false;
    let initialHeartbeat = '';
    let heartbeatUpdated = false;

    const unsubscribe = store.subscribe((state) => {
      const current = state.cards.find((c) => c.id === card.id);
      if (!current?.agentProgress) return;
      if (!initialHeartbeat) {
        initialHeartbeat = current.agentProgress.lastHeartbeatAt;
      } else if (current.agentProgress.lastHeartbeatAt !== initialHeartbeat) {
        heartbeatUpdated = true;
      }
      if (current.comments.some((c) => c.text.includes('⏳'))) {
        sawHeartbeatFooter = true;
      }
    });

    await runAgentForCard(card.id, { heartbeatIntervalMs: 45 });
    unsubscribe();

    assert.equal(heartbeatUpdated, true, 'expected heartbeat timestamp to advance');
    assert.equal(sawHeartbeatFooter, true, 'expected live heartbeat footer in progress comment');

    const finalCard = store.getCard(card.id);
    assert.equal(finalCard?.agentProgress?.phase, 'completed');
    assert.doesNotMatch(finalCard?.comments[0]?.text ?? '', /⏳/);
  });

  it('marks agentProgress phase as stopped when killed and error on non-zero exit', async () => {
    store.updateConfig({ agentCommand: 'node -e setInterval(()=>{},1000)' });
    const killedCard = createTestCard('todo');
    const runPromise = runAgentForCard(killedCard.id, { heartbeatIntervalMs: 0 });
    await waitFor(() => isAgentRunning(killedCard.id), 3000, 'agent to start');
    stopAgentForCard(killedCard.id, { reason: 'Stopped for test' });
    await runPromise;

    const stoppedState = store.getCard(killedCard.id);
    assert.equal(stoppedState?.agentProgress?.phase, 'stopped');
    assert.ok(stoppedState?.agentProgress?.finishedAt);

    store.updateConfig({ agentCommand: 'node -e process.exit(3)' });
    const failingCard = createTestCard('todo');
    await runAgentForCard(failingCard.id, { heartbeatIntervalMs: 0 });

    const failedState = store.getCard(failingCard.id);
    assert.equal(failedState?.agentStatus, 'error');
    assert.equal(failedState?.agentProgress?.phase, 'error');
    assert.match(failedState?.agentProgress?.currentActivity ?? '', /Exited with code 3/);
  });

  it('captures PR_URL from agent output even across truncation and triggers ready-for-review hook', async () => {
    const prScript = path.join(tempDir, 'pr-url-agent.mjs');
    fs.writeFileSync(
      prScript,
      [
        `console.log('PR_URL: https://github.com/acme/ideas-board/pull/88');`,
        `console.log('x'.repeat(9000));`,
        `process.exit(0);`,
      ].join('\n'),
      'utf8',
    );
    store.updateConfig({ agentCommand: `node ${prScript}` });

    const card = createTestCard('todo');
    const readyIds: string[] = [];
    setOnCardReadyForReview((id) => readyIds.push(id));
    try {
      await runAgentForCard(card.id, { heartbeatIntervalMs: 0 });
    } finally {
      setOnCardReadyForReview(null);
    }

    const updated = store.getCard(card.id)!;
    assert.equal(updated.column, 'pr_review');
    assert.equal(updated.prUrl, 'https://github.com/acme/ideas-board/pull/88');
    assert.deepEqual(readyIds, [card.id]);
    assert.match(
      updated.comments.at(-1)?.text ?? '',
      /PR ready for review: https:\/\/github\.com\/acme\/ideas-board\/pull\/88/,
    );
  });

  it('keeps card in in_progress as error when CLI exits 0 after headless permission denial', async () => {
    const deniedScript = path.join(tempDir, 'denied-agent.mjs');
    fs.writeFileSync(
      deniedScript,
      `console.error('agy: no output produced — a tool required the "command" permission that headless mode cannot prompt for, so it was auto-denied.'); process.exit(0);\n`,
      'utf8',
    );
    store.updateConfig({ agentCommand: `node ${deniedScript}` });

    const card = createTestCard('todo');
    await runAgentForCard(card.id, { heartbeatIntervalMs: 0 });

    const updated = store.getCard(card.id)!;
    assert.equal(updated.column, 'in_progress');
    assert.equal(updated.agentStatus, 'error');
    assert.equal(updated.agentProgress?.phase, 'error');
    assert.match(updated.comments.at(-1)?.text ?? '', /headless tool permission denial/);
  });
});

describe('auto-pickup pause and resume', () => {
  beforeEach(() => {
    for (const id of createdCardIds.splice(0)) {
      stopAgentForCard(id);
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
    for (const id of createdCardIds.splice(0)) {
      stopAgentForCard(id);
    }
    setAutoPickupPaused(false);
  });

  it('prevents scheduling triage, todo, and request_ai_update cards while paused', () => {
    const result = setAutoPickupPaused(true);
    assert.equal(result.autoPickupPaused, true);
    assert.equal(isAutoPickupPaused(), true);

    const triageCard = createTestCard('triage');
    const todoCard = createTestCard('todo');
    const updateCard = createTestCard('request_ai_update');

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(triageCard.id, { promoteFromTriage: true });
      scheduleCardIfEligible(todoCard.id);
      scheduleCardIfEligible(updateCard.id);

      assert.equal(store.getCard(triageCard.id)?.agentStatus, 'idle');
      assert.equal(store.getCard(todoCard.id)?.agentStatus, 'idle');
      assert.equal(store.getCard(updateCard.id)?.agentStatus, 'idle');

      mock.timers.tick(15000);
      assert.equal(store.getCard(triageCard.id)?.column, 'triage');
      assert.equal(store.getCard(todoCard.id)?.column, 'todo');
      assert.equal(store.getCard(updateCard.id)?.column, 'request_ai_update');
    } finally {
      mock.timers.reset();
    }
  });

  it('cancels queued cards on pause without interrupting already-running agents', async () => {
    const slowScript = path.join(tempDir, 'slow-pause-test.mjs');
    fs.writeFileSync(slowScript, 'setTimeout(() => process.exit(0), 200);\n', 'utf8');
    store.updateConfig({ agentCommand: `node ${slowScript}`, autoPickDelaySec: 10 });

    const runningCard = createTestCard('todo');
    const queuedTodoCard = createTestCard('todo');
    const queuedTriageCard = createTestCard('triage');

    const runPromise = runAgentForCard(runningCard.id);
    await waitFor(() => isAgentRunning(runningCard.id), 3000, 'running agent to start');

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(queuedTodoCard.id);
      scheduleCardIfEligible(queuedTriageCard.id, { promoteFromTriage: true });
      assert.equal(store.getCard(queuedTodoCard.id)?.agentStatus, 'queued');
      assert.equal(store.getCard(queuedTriageCard.id)?.agentStatus, 'queued');

      const pauseResult = setAutoPickupPaused(true);
      assert.equal(pauseResult.autoPickupPaused, true);
      assert.ok(pauseResult.cancelledCardIds.includes(queuedTodoCard.id));
      assert.ok(pauseResult.cancelledCardIds.includes(queuedTriageCard.id));
      assert.equal(store.getCard(queuedTodoCard.id)?.agentStatus, 'idle');
      assert.equal(store.getCard(queuedTriageCard.id)?.agentStatus, 'idle');

      // Already-running agent must stay running
      assert.equal(isAgentRunning(runningCard.id), true);
      assert.equal(store.getCard(runningCard.id)?.agentStatus, 'running');

      mock.timers.tick(15000);
      assert.equal(store.getCard(queuedTodoCard.id)?.column, 'todo');
      assert.equal(store.getCard(queuedTriageCard.id)?.column, 'triage');
    } finally {
      mock.timers.reset();
    }

    await runPromise;
    assert.equal(store.getCard(runningCard.id)?.column, 'pr_review');
    assert.equal(store.getCard(runningCard.id)?.agentStatus, 'idle');
  });

  it('still allows manual runAgentForCard while auto-pickup is paused', async () => {
    setAutoPickupPaused(true);
    const card = createTestCard('todo');

    await runAgentForCard(card.id);

    const updated = store.getCard(card.id);
    assert.equal(updated?.column, 'pr_review');
    assert.equal(updated?.agentStatus, 'idle');
  });

  it('schedules waiting idle todo and request_ai_update cards on resume, leaving triage and error cards untouched', () => {
    setAutoPickupPaused(true);

    const todoIdle = createTestCard('todo');
    const updateIdle = createTestCard('request_ai_update');
    const todoError = createTestCard('todo');
    store.updateCard(todoError.id, { agentStatus: 'error' });
    const triageIdle = createTestCard('triage');
    const doneIdle = createTestCard('done');
    const cancelledIdle = createTestCard('cancelled');

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const resumeResult = setAutoPickupPaused(false);
      assert.equal(resumeResult.autoPickupPaused, false);
      assert.deepEqual(
        new Set(resumeResult.scheduledCardIds),
        new Set([todoIdle.id, updateIdle.id]),
      );

      assert.equal(store.getCard(todoIdle.id)?.agentStatus, 'queued');
      assert.equal(store.getCard(updateIdle.id)?.agentStatus, 'queued');
      assert.equal(store.getCard(todoError.id)?.agentStatus, 'error');
      assert.equal(store.getCard(triageIdle.id)?.agentStatus, 'idle');
      assert.equal(store.getCard(doneIdle.id)?.agentStatus, 'idle');
      assert.equal(store.getCard(cancelledIdle.id)?.agentStatus, 'idle');

      // Calling setAutoPickupPaused(false) again when already unpaused is a no-op
      cancelScheduledCard(todoIdle.id);
      store.updateCard(todoIdle.id, { agentStatus: 'idle' });
      const repeatResume = setAutoPickupPaused(false);
      assert.deepEqual(repeatResume.scheduledCardIds, []);
      assert.equal(store.getCard(todoIdle.id)?.agentStatus, 'idle');

      // Cleanup remaining timer
      pauseAutoPickup();
      assert.equal(resumeAutoPickup().length, 2);
      pauseAutoPickup();
    } finally {
      mock.timers.reset();
    }
  });
});

describe('server hot reload agent recovery', () => {
  beforeEach(() => {
    for (const id of createdCardIds.splice(0)) {
      stopAgentForCard(id);
      store.deleteCard(id);
    }
    store.updateConfig({
      repoPath: tempDir,
      repoPrompt: '',
      agentCommand: 'node -e process.exit(0)',
      autoPickDelaySec: 60,
      autoPickupPaused: true,
    });
  });

  after(() => {
    for (const id of createdCardIds.splice(0)) {
      stopAgentForCard(id);
    }
  });

  it('detaches on hot reload, reattaches to a still-running agent, streams post-reload output, and completes to pr_review', async () => {
    const gateFile = path.join(tempDir, `gate-reattach-${Date.now()}.txt`);
    const agentScript = path.join(tempDir, `reattach-agent-${Date.now()}.mjs`);
    fs.writeFileSync(
      agentScript,
      [
        `import fs from 'node:fs';`,
        `console.log(JSON.stringify({ type: 'init', model: 'Test Reload Model' }));`,
        `console.log(JSON.stringify({ type: 'tool_use', tool_name: 'read_file', parameters: { Path: 'src/server/server.ts' } }));`,
        `const timer = setInterval(() => {`,
        `  if (fs.existsSync(${JSON.stringify(gateFile)})) {`,
        `    clearInterval(timer);`,
        `    console.log(JSON.stringify({ type: 'tool_use', tool_name: 'run_command', parameters: { CommandLine: 'npm test' } }));`,
        `    console.log(JSON.stringify({ type: 'result', status: 'success', result: 'Done after reload\\nPR_URL: https://github.com/acme/ideas-board/pull/321' }));`,
        `    process.exit(0);`,
        `  }`,
        `}, 25);`,
      ].join('\n'),
      'utf8',
    );

    store.updateConfig({ agentCommand: `node ${agentScript}` });
    const card = createTestCard('todo');
    const initialRun = runAgentForCard(card.id, { heartbeatIntervalMs: 0 });

    await waitFor(
      () =>
        isAgentRunning(card.id) &&
        (store.getCard(card.id)?.agentProgress?.currentActivity.includes('src/server/server.ts') ??
          false),
      4000,
      'pre-reload step to appear',
    );

    const runId = store.getCard(card.id)?.agentProgress?.runId;
    assert.ok(runId, 'expected persisted runId on running card');

    // Simulate server hot reload: detach active watchers without killing the detached agent.
    const detached = detachAllActiveAgents();
    await initialRun;
    assert.ok(detached.includes(card.id));
    assert.equal(isAgentRunning(card.id), false);
    assert.equal(store.getCard(card.id)?.agentStatus, 'running');

    // Simulate new server instance booting and catching back running agents.
    const readyIds: string[] = [];
    setOnCardReadyForReview((id) => readyIds.push(id));
    try {
      const recovery = recoverAgentsOnStartup({ heartbeatIntervalMs: 0 });
      assert.deepEqual(recovery.reattached, [card.id]);
      assert.deepEqual(recovery.finalized, []);
      assert.deepEqual(recovery.reconciled, []);
      assert.equal(isAgentRunning(card.id), true);
      assert.equal(isCardRunning(card.id), true);

      const reattachedCard = store.getCard(card.id);
      assert.equal(reattachedCard?.agentStatus, 'running');
      assert.ok(reattachedCard?.agentProgress?.reattachedAt);
      assert.ok(
        reattachedCard?.agentProgress?.recentSteps.some((s) =>
          s.includes('Reattached after server reload'),
        ),
      );

      // Duplicate runs must be ignored while reattached agent is still active.
      await runAgentForCard(card.id, { heartbeatIntervalMs: 0 });
      assert.equal(store.getCard(card.id)?.comments.length, 1);

      // Release gate file so the detached agent emits post-reload output and exits 0.
      fs.writeFileSync(gateFile, 'go', 'utf8');
      await waitForActiveRun(card.id);
    } finally {
      setOnCardReadyForReview(null);
    }

    assert.equal(isAgentRunning(card.id), false);
    const finalCard = store.getCard(card.id)!;
    assert.equal(finalCard.column, 'pr_review');
    assert.equal(finalCard.agentStatus, 'idle');
    assert.equal(finalCard.prUrl, 'https://github.com/acme/ideas-board/pull/321');
    assert.equal(finalCard.agentProgress?.phase, 'completed');
    assert.ok(finalCard.agentProgress?.reattachedAt);
    assert.match(finalCard.comments[0]?.text ?? '', /read_file: src\/server\/server\.ts/);
    assert.match(finalCard.comments[0]?.text ?? '', /run_command: npm test/);
    assert.match(
      finalCard.comments.at(-1)?.text ?? '',
      /PR ready for review: https:\/\/github\.com\/acme\/ideas-board\/pull\/321/,
    );
    assert.deepEqual(readyIds, [card.id]);
    assert.equal(fs.existsSync(path.join(getRunsDir(), runId)), false);
  });

  it('finalizes an agent that finished while the server was restarting', async () => {
    const gateFile = path.join(tempDir, `gate-mid-restart-${Date.now()}.txt`);
    const agentScript = path.join(tempDir, `mid-restart-agent-${Date.now()}.mjs`);
    fs.writeFileSync(
      agentScript,
      [
        `import fs from 'node:fs';`,
        `console.log('BEFORE_RELOAD');`,
        `const timer = setInterval(() => {`,
        `  if (fs.existsSync(${JSON.stringify(gateFile)})) {`,
        `    clearInterval(timer);`,
        `    console.log('FINISHED_DURING_RELOAD');`,
        `    console.log('PR_URL: https://github.com/acme/ideas-board/pull/654');`,
        `    process.exit(0);`,
        `  }`,
        `}, 20);`,
      ].join('\n'),
      'utf8',
    );

    store.updateConfig({ agentCommand: `node ${agentScript}` });
    const card = createTestCard('todo');
    const initialRun = runAgentForCard(card.id, { heartbeatIntervalMs: 0 });

    await waitFor(
      () => store.getCard(card.id)?.comments.some((c) => c.text.includes('BEFORE_RELOAD')) ?? false,
      4000,
      'agent output before reload',
    );

    const runId = store.getCard(card.id)!.agentProgress!.runId!;
    const exitFile = path.join(getRunsDir(), runId, 'exit.json');

    detachAllActiveAgents();
    await initialRun;

    // Let the detached agent finish completely while the server is offline.
    fs.writeFileSync(gateFile, 'finish', 'utf8');
    await waitFor(() => fs.existsSync(exitFile), 4000, 'detached agent to write exit.json');

    const recovery = recoverAgentsOnStartup({ heartbeatIntervalMs: 0 });
    assert.deepEqual(recovery.reattached, []);
    assert.deepEqual(recovery.finalized, [card.id]);
    assert.deepEqual(recovery.reconciled, []);

    const finalCard = store.getCard(card.id)!;
    assert.equal(finalCard.column, 'pr_review');
    assert.equal(finalCard.agentStatus, 'idle');
    assert.equal(finalCard.prUrl, 'https://github.com/acme/ideas-board/pull/654');
    assert.equal(finalCard.agentProgress?.phase, 'completed');
    assert.match(finalCard.comments[0]?.text ?? '', /FINISHED_DURING_RELOAD/);
    assert.equal(fs.existsSync(path.join(getRunsDir(), runId)), false);
  });

  it('kills a reattached running agent cleanly after hot reload', async () => {
    store.updateConfig({
      agentCommand: "node -e console.log('REATTACH_KILL_READY');setInterval(()=>{},1000)",
    });

    const card = createTestCard('todo');
    const initialRun = runAgentForCard(card.id, { heartbeatIntervalMs: 0 });

    await waitFor(
      () =>
        store.getCard(card.id)?.comments.some((c) => c.text.includes('REATTACH_KILL_READY')) ??
        false,
      4000,
      'agent ready before reload',
    );

    detachAllActiveAgents();
    await initialRun;

    const recovery = recoverAgentsOnStartup({ heartbeatIntervalMs: 0 });
    assert.deepEqual(recovery.reattached, [card.id]);
    assert.equal(isAgentRunning(card.id), true);

    const activePromise = waitForActiveRun(card.id);
    assert.ok(activePromise);
    assert.equal(stopAgentForCard(card.id, { reason: 'Stopped after reload.' }), true);
    await activePromise;

    assert.equal(isAgentRunning(card.id), false);
    const updated = store.getCard(card.id)!;
    assert.equal(updated.agentStatus, 'idle');
    assert.equal(updated.agentProgress?.phase, 'stopped');
    assert.match(updated.comments.at(-1)?.text ?? '', /Stopped after reload\./);
  });

  it('reconciles a dead persisted run without exit.json and cleans up its run directory', () => {
    const card = createTestCard('in_progress');
    const deadRunId = `run_dead_${Date.now()}`;
    const deadRunDir = path.join(getRunsDir(), deadRunId);
    fs.mkdirSync(deadRunDir, { recursive: true });
    fs.writeFileSync(
      path.join(deadRunDir, 'spec.json'),
      JSON.stringify({
        runId: deadRunId,
        cardId: card.id,
        mode: 'implement',
        command: 'agy -p',
        streamFormat: 'text',
        cmd: 'agy',
        args: ['-p', 'hi'],
        cwd: tempDir,
        startedAt: '2026-01-01T00:00:00.000Z',
        initialLog: 'Starting...',
        initialActivity: 'Starting...',
      }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(deadRunDir, 'runner.json'),
      JSON.stringify({
        runId: deadRunId,
        runnerPid: 999998,
        childPid: 999999,
        startedAt: '2026-01-01T00:00:00.000Z',
      }),
      'utf8',
    );

    store.updateCard(card.id, {
      agentStatus: 'running',
      agentProgress: {
        runId: deadRunId,
        pid: 999999,
        mode: 'implement',
        command: 'agy -p',
        streamFormat: 'text',
        startedAt: '2026-01-01T00:00:00.000Z',
        lastActivityAt: '2026-01-01T00:00:00.000Z',
        lastHeartbeatAt: '2026-01-01T00:00:00.000Z',
        phase: 'running',
        currentActivity: 'Working...',
        eventCount: 0,
        outputBytes: 0,
        recentSteps: [],
      },
    });

    const recovery = recoverAgentsOnStartup({ heartbeatIntervalMs: 0 });
    assert.deepEqual(recovery.reattached, []);
    assert.deepEqual(recovery.finalized, []);
    assert.ok(recovery.reconciled.includes(card.id));

    const updated = store.getCard(card.id)!;
    assert.equal(updated.agentStatus, 'idle');
    assert.equal(updated.agentProgress?.phase, 'stopped');
    assert.equal(fs.existsSync(deadRunDir), false);
  });
});

after(() => {
  for (const id of createdCardIds.splice(0)) {
    stopAgentForCard(id);
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
});
