import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';

import type { ColumnId } from '../../../shared/types.js';

const tempDir = fs.mkdtempSync(
  path.join(os.tmpdir(), 'ideas-board-agent-recovery-test-'),
);
process.env.IDEAS_BOARD_DATA_FILE = path.join(tempDir, 'state.json');

const { store } = await import('../../store.js');
const {
  detachAllActiveAgents,
  getRunsDir,
  isAgentRunning,
  isCardRunning,
  reconcileStaleAgentState,
  recoverAgentsOnStartup,
  runAgentForCard,
  setOnCardReadyForReview,
  stopAgentForCard,
  waitForActiveRun,
} = await import('../agent.js');

const createdCardIds: string[] = [];

const createTestCard = (column?: ColumnId) => {
  const card = store.createCard({
    title: 'Recovery test card',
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

describe('server hot reload agent recovery', () => {
  beforeEach(() => {
    createdCardIds.splice(0).forEach((id) => {
      stopAgentForCard(id);
      store.deleteCard(id);
    });
    store.updateConfig({
      repoPath: tempDir,
      repoPrompt: '',
      agentCommand: 'node -e process.exit(0)',
      autoPickDelaySec: 60,
      autoPickupPaused: true,
      requirePlanApproval: false,
    });
  });

  after(() => {
    createdCardIds.splice(0).forEach((id) => {
      stopAgentForCard(id);
    });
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

    store.updateCard(staleRunning.id, { agentStatus: 'running' });
    assert.equal(stopAgentForCard(staleRunning.id), true);
    assert.equal(store.getCard(staleRunning.id)?.agentStatus, 'idle');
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
        (store
          .getCard(card.id)
          ?.agentProgress?.currentActivity.includes('src/server/server.ts') ??
          false),
      4000,
      'pre-reload step to appear',
    );

    const runId = store.getCard(card.id)?.agentProgress?.runId;
    assert.ok(runId, 'expected persisted runId on running card');

    const detached = detachAllActiveAgents();
    await initialRun;
    assert.ok(detached.includes(card.id));
    assert.equal(isAgentRunning(card.id), false);
    assert.equal(store.getCard(card.id)?.agentStatus, 'running');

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

      await runAgentForCard(card.id, { heartbeatIntervalMs: 0 });
      assert.equal(store.getCard(card.id)?.comments.length, 1);

      fs.writeFileSync(gateFile, 'go', 'utf8');
      await waitForActiveRun(card.id);
    } finally {
      setOnCardReadyForReview(null);
    }

    assert.equal(isAgentRunning(card.id), false);
    const finalCard = store.getCard(card.id)!;
    assert.equal(finalCard.column, 'pr_review');
    assert.equal(finalCard.agentStatus, 'idle');
    assert.equal(
      finalCard.prUrl,
      'https://github.com/acme/ideas-board/pull/321',
    );
    assert.equal(finalCard.agentProgress?.phase, 'completed');
    assert.ok(finalCard.agentProgress?.reattachedAt);
    assert.match(
      finalCard.comments[0]?.text ?? '',
      /read_file: src\/server\/server\.ts/,
    );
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
    const agentScript = path.join(
      tempDir,
      `mid-restart-agent-${Date.now()}.mjs`,
    );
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
      () =>
        store
          .getCard(card.id)
          ?.comments.some((c) => c.text.includes('BEFORE_RELOAD')) ?? false,
      4000,
      'agent output before reload',
    );

    const runId = store.getCard(card.id)!.agentProgress!.runId!;
    const exitFile = path.join(getRunsDir(), runId, 'exit.json');

    detachAllActiveAgents();
    await initialRun;

    fs.writeFileSync(gateFile, 'finish', 'utf8');
    await waitFor(
      () => fs.existsSync(exitFile),
      4000,
      'detached agent to write exit.json',
    );

    const recovery = recoverAgentsOnStartup({ heartbeatIntervalMs: 0 });
    assert.deepEqual(recovery.reattached, []);
    assert.deepEqual(recovery.finalized, [card.id]);
    assert.deepEqual(recovery.reconciled, []);

    const finalCard = store.getCard(card.id)!;
    assert.equal(finalCard.column, 'pr_review');
    assert.equal(finalCard.agentStatus, 'idle');
    assert.equal(
      finalCard.prUrl,
      'https://github.com/acme/ideas-board/pull/654',
    );
    assert.equal(finalCard.agentProgress?.phase, 'completed');
    assert.match(finalCard.comments[0]?.text ?? '', /FINISHED_DURING_RELOAD/);
    assert.equal(fs.existsSync(path.join(getRunsDir(), runId)), false);
  });

  it('kills a reattached running agent cleanly after hot reload', async () => {
    store.updateConfig({
      agentCommand:
        "node -e console.log('REATTACH_KILL_READY');setInterval(()=>{},1000)",
    });

    const card = createTestCard('todo');
    const initialRun = runAgentForCard(card.id, { heartbeatIntervalMs: 0 });

    await waitFor(
      () =>
        store
          .getCard(card.id)
          ?.comments.some((c) => c.text.includes('REATTACH_KILL_READY')) ??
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
    assert.equal(
      stopAgentForCard(card.id, { reason: 'Stopped after reload.' }),
      true,
    );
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
  createdCardIds.splice(0).forEach((id) => {
    stopAgentForCard(id);
  });
  fs.rmSync(tempDir, { recursive: true, force: true });
});
