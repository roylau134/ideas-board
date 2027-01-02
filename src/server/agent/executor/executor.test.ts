import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it, mock } from 'node:test';

import type { ColumnId } from '../../../shared/types.js';

const tempDir = fs.mkdtempSync(
  path.join(os.tmpdir(), 'ideas-board-agent-exec-test-'),
);
process.env.IDEAS_BOARD_DATA_FILE = path.join(tempDir, 'state.json');

const { store } = await import('../../store.js');
const {
  isAgentRunning,
  runAgentForCard,
  scheduleCardIfEligible,
  setOnCardReadyForReview,
  stopAgentForCard,
} = await import('../agent.js');

const createdCardIds: string[] = [];

const createTestCard = (column?: ColumnId) => {
  const card = store.createCard({
    title: 'Test card',
    description: 'desc',
    column,
  });
  createdCardIds.push(card.id);
  return store.getCard(card.id)!;
};

const waitFor = async (
  predicate: () => boolean,
  timeoutMs = 5000,
  label = 'condition',
): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for ${label}`);
};

describe('stopAgentForCard', () => {
  beforeEach(() => {
    createdCardIds.splice(0).forEach((id) => {
      stopAgentForCard(id);
      store.deleteCard(id);
    });
    store.updateConfig({
      repoPath: tempDir,
      repoPrompt: '',
      agentCommand: 'node -e setInterval(()=>{},1000)',
      autoPickDelaySec: 5,
      requirePlanApproval: false,
    });
  });

  after(() => {
    createdCardIds.splice(0).forEach((id) => {
      stopAgentForCard(id);
    });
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
      agentCommand:
        "node -e console.log('AGENT_'+'ALIVE');setInterval(()=>{},1000)",
    });
    const card = createTestCard('todo');
    const runPromise = runAgentForCard(card.id);

    await waitFor(
      () =>
        isAgentRunning(card.id) &&
        (store
          .getCard(card.id)
          ?.comments.some((c) => c.text.includes('AGENT_ALIVE')) ??
          false),
      3000,
      'agent to start running',
    );
    assert.equal(store.getCard(card.id)?.column, 'in_progress');
    assert.equal(store.getCard(card.id)?.agentStatus, 'running');

    const stopped = stopAgentForCard(card.id, {
      reason: 'Stopped during test.',
    });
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
        (store
          .getCard(card.id)
          ?.comments.some((c) => c.text.includes('SIG_READY')) ??
          false),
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

    assert.ok(
      Date.now() - startedAt >= 80,
      'expected SIGKILL escalation delay',
    );
    assert.equal(isAgentRunning(card.id), false);
    const updated = store.getCard(card.id);
    assert.equal(updated?.agentStatus, 'idle');
    assert.match(
      updated?.comments.at(-1)?.text ?? '',
      /Force killed stubborn agent\./,
    );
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

describe('card progress tracking and heartbeats', () => {
  beforeEach(() => {
    createdCardIds.splice(0).forEach((id) => {
      stopAgentForCard(id);
      store.deleteCard(id);
    });
    store.updateConfig({
      repoPath: tempDir,
      repoPrompt: '',
      agentCommand: 'node -e process.exit(0)',
      autoPickDelaySec: 5,
      autoPickupPaused: false,
    });
  });

  after(() => {
    createdCardIds.splice(0).forEach((id) => {
      stopAgentForCard(id);
    });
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
    assert.ok(updated.agentProgress.initialPrompt);
    assert.match(updated.agentProgress.initialPrompt, /Task Title: Test card/);
    assert.match(updated.agentProgress.initialPrompt, /Task Description:/);
    assert.ok(
      updated.agentProgress.recentSteps.some((s) =>
        s.includes('run_command: npm test'),
      ),
      `expected tool step in ${JSON.stringify(updated.agentProgress.recentSteps)}`,
    );

    const progressLog = updated.comments[0]?.text ?? '';
    assert.match(progressLog, /Session started \(Gemini Neon\)/);
    assert.match(progressLog, /🔧 run_command: npm test/);
    assert.match(
      progressLog,
      /PR_URL: https:\/\/github\.com\/acme\/ideas-board\/pull\/42/,
    );
  });

  it('updates heartbeat status while a silent agent is running and clears it on exit', async () => {
    const quietScript = path.join(tempDir, 'quiet-agent.mjs');
    fs.writeFileSync(
      quietScript,
      'setTimeout(() => process.exit(0), 220);\n',
      'utf8',
    );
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

    assert.equal(
      heartbeatUpdated,
      true,
      'expected heartbeat timestamp to advance',
    );
    assert.equal(
      sawHeartbeatFooter,
      true,
      'expected live heartbeat footer in progress comment',
    );

    const finalCard = store.getCard(card.id);
    assert.equal(finalCard?.agentProgress?.phase, 'completed');
    assert.doesNotMatch(finalCard?.comments[0]?.text ?? '', /⏳/);
  });

  it('marks agentProgress phase as stopped when killed and error on non-zero exit', async () => {
    store.updateConfig({ agentCommand: 'node -e setInterval(()=>{},1000)' });
    const killedCard = createTestCard('todo');
    const runPromise = runAgentForCard(killedCard.id, {
      heartbeatIntervalMs: 0,
    });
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
    assert.match(
      failedState?.agentProgress?.currentActivity ?? '',
      /Exited with code 3/,
    );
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
    assert.match(
      updated.comments.at(-1)?.text ?? '',
      /headless tool permission denial/,
    );
  });
});

after(() => {
  createdCardIds.splice(0).forEach((id) => {
    stopAgentForCard(id);
  });
  fs.rmSync(tempDir, { recursive: true, force: true });
});
