/**
 * System Diagram (Agent Runner, Queueing, Live PR Capture & Stop/Kill)
 *
 *   [Card Created / Column Changed / Run / Resolve Conflict]
 *                           |
 *                           v
 *     scheduleCardIfEligible() / runAgentForCard() (server/agent.ts)
 *       - Triage -> (delay) -> TODO -> In Progress
 *       - buildPrompt(): injects PR URL (direct or comment fallback) + PR_URL instruction
 *       - spawn() detached CLI process:
 *           stdout/stderr chunks -> overlap PR scanner -> immediate store.updateCard({ prUrl })
 *                                -> truncated 8KB logBuffer -> store.updateComment()
 *       - stopAgentForCard(): SIGTERM -> (forceKillAfterMs) -> SIGKILL (preserves prUrl)
 *       - close(0): move to `pr_review`, persist & preserve prUrl
 *       - close(!=0): mark `error`, preserve any captured/existing prUrl
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it, mock } from 'node:test';
import { canResolveConflict, DEFAULT_NEW_CARD_COLUMN, type ColumnId } from '../src/types.js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-agent-test-'));
const dataFile = path.join(tempDir, 'state.json');
process.env.IDEAS_BOARD_DATA_FILE = dataFile;

const { store } = await import('./store.js');
const {
  buildPrompt,
  cancelScheduledCard,
  isAgentRunning,
  isCardRunning,
  resolveAgentTaskMode,
  runAgentForCard,
  scheduleCardIfEligible,
  stopAgentForCard,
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

describe('PR URL capture and persistence in agent runner', () => {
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
    });
  });

  after(() => {
    for (const id of createdCardIds.splice(0)) {
      stopAgentForCard(id);
    }
  });

  it('includes PR_URL instructions and falls back to comment PR URL in buildPrompt', () => {
    const todoCard = createTestCard('todo');
    const implPrompt = buildPrompt(todoCard, '');
    assert.match(implPrompt, /PR_URL: <url>/);

    const cardWithCommentPr = createTestCard('request_ai_update');
    store.addComment(
      cardWithCommentPr.id,
      'agent',
      'PR_URL: https://github.com/acme/ideas-board/pull/77',
    );
    const updatePrompt = buildPrompt(store.getCard(cardWithCommentPr.id)!, '');
    assert.match(updatePrompt, /PR URL: https:\/\/github\.com\/acme\/ideas-board\/pull\/77/);
    assert.match(updatePrompt, /PR_URL: <url>/);
  });

  it('captures PR_URL from stdout even when output exceeds 8000-char log truncation', async () => {
    const scriptPath = path.join(tempDir, 'emit-long-pr.mjs');
    fs.writeFileSync(
      scriptPath,
      [
        "console.log('PR_URL: https://github.com/roylau134/ideas-board/pull/101');",
        "console.log('x'.repeat(10000));",
      ].join('\n'),
      'utf8',
    );
    store.updateConfig({ agentCommand: `node ${scriptPath}` });

    const card = createTestCard('todo');
    await runAgentForCard(card.id);

    const updated = store.getCard(card.id);
    assert.equal(updated?.column, 'pr_review');
    assert.equal(updated?.agentStatus, 'idle');
    assert.equal(updated?.prUrl, 'https://github.com/roylau134/ideas-board/pull/101');
    assert.match(
      updated?.comments.at(-1)?.text ?? '',
      /https:\/\/github\.com\/roylau134\/ideas-board\/pull\/101/,
    );
  });

  it('captures PR URL split across multiple stdout chunks', async () => {
    const scriptPath = path.join(tempDir, 'emit-split-pr.mjs');
    fs.writeFileSync(
      scriptPath,
      [
        "process.stdout.write('Opened https://github.com/roylau134/ideas-');",
        "setTimeout(() => { process.stdout.write('board/pull/202\\n'); }, 20);",
      ].join('\n'),
      'utf8',
    );
    store.updateConfig({ agentCommand: `node ${scriptPath}` });

    const card = createTestCard('todo');
    await runAgentForCard(card.id);

    const updated = store.getCard(card.id);
    assert.equal(updated?.column, 'pr_review');
    assert.equal(updated?.prUrl, 'https://github.com/roylau134/ideas-board/pull/202');
  });

  it('persists PR URL immediately even if agent exits non-zero or is stopped mid-run', async () => {
    const failScript = path.join(tempDir, 'emit-pr-then-fail.mjs');
    fs.writeFileSync(
      failScript,
      [
        "console.log('PR_URL: https://github.com/roylau134/ideas-board/pull/303');",
        'process.exit(1);',
      ].join('\n'),
      'utf8',
    );
    store.updateConfig({ agentCommand: `node ${failScript}` });

    const failingCard = createTestCard('todo');
    await runAgentForCard(failingCard.id);
    assert.equal(store.getCard(failingCard.id)?.agentStatus, 'error');
    assert.equal(
      store.getCard(failingCard.id)?.prUrl,
      'https://github.com/roylau134/ideas-board/pull/303',
    );

    const hangScript = path.join(tempDir, 'emit-pr-then-hang.mjs');
    fs.writeFileSync(
      hangScript,
      [
        "console.log('PR_URL: https://github.com/roylau134/ideas-board/pull/304');",
        'setInterval(() => {}, 1000);',
      ].join('\n'),
      'utf8',
    );
    store.updateConfig({ agentCommand: `node ${hangScript}` });

    const killedCard = createTestCard('todo');
    const runPromise = runAgentForCard(killedCard.id);
    await waitFor(
      () => store.getCard(killedCard.id)?.prUrl === 'https://github.com/roylau134/ideas-board/pull/304',
      3000,
      'live PR URL capture during agent run',
    );
    stopAgentForCard(killedCard.id, { reason: 'Stopped after PR opened.' });
    await runPromise;

    assert.equal(store.getCard(killedCard.id)?.agentStatus, 'idle');
    assert.equal(
      store.getCard(killedCard.id)?.prUrl,
      'https://github.com/roylau134/ideas-board/pull/304',
    );
  });

  it('preserves existing card.prUrl across subsequent runs that do not print a PR URL', async () => {
    store.updateConfig({ agentCommand: 'node -e process.exit(0)' });
    const card = createTestCard(
      'request_ai_update',
      'https://github.com/roylau134/ideas-board/pull/404',
    );

    await runAgentForCard(card.id);

    const updated = store.getCard(card.id);
    assert.equal(updated?.column, 'pr_review');
    assert.equal(updated?.prUrl, 'https://github.com/roylau134/ideas-board/pull/404');
  });
});

after(() => {
  for (const id of createdCardIds.splice(0)) {
    stopAgentForCard(id);
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
});
