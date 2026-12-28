import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';
import {
  canResolveConflict,
  COLUMNS,
  isTerminalColumn,
  type ColumnId,
} from '../shared/types.js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-agent-test-'));
process.env.IDEAS_BOARD_DATA_FILE = path.join(tempDir, 'state.json');

const { store } = await import('./store.js');
const {
  buildPrompt,
  isCardRunning,
  resolveAgentTaskMode,
  runAgentForCard,
  scheduleCardIfEligible,
  stopAgentForCard,
  validateAgentCommand,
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

    const card = createTestCard('cancelled');
    scheduleCardIfEligible(card.id, { promoteFromTriage: true });
    assert.equal(store.getCard(card.id)?.agentStatus, 'idle');
    assert.equal(store.getCard(card.id)?.column, 'cancelled');

    await runAgentForCard(card.id);
    assert.equal(store.getCard(card.id)?.agentStatus, 'idle');
    assert.equal(store.getCard(card.id)?.column, 'cancelled');
    assert.equal(store.getCard(card.id)?.comments.length, 0);

    // Moving a queued card to cancelled resets it to idle
    const queuedCard = createTestCard('todo');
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

after(() => {
  for (const id of createdCardIds.splice(0)) {
    stopAgentForCard(id);
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
});
