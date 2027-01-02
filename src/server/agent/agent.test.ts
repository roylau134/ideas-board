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
} from '../../shared/types.js';

const tempDir = fs.mkdtempSync(
  path.join(os.tmpdir(), 'ideas-board-agent-test-'),
);
process.env.IDEAS_BOARD_DATA_FILE = path.join(tempDir, 'state.json');

const { store } = await import('../store.js');
const { AgentProgressTracker } = await import('../agent-progress/tracker.js');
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

const createTestCard = (column?: ColumnId, prUrl?: string) => {
  const card = store.createCard({
    title: 'Test card',
    description: 'desc',
    column,
  });
  if (prUrl !== undefined) {
    store.updateCard(card.id, { prUrl });
  }
  createdCardIds.push(card.id);
  return store.getCard(card.id)!;
};

describe('resolve conflict helpers and runner', () => {
  beforeEach(() => {
    createdCardIds.splice(0).forEach((id) => {
      stopAgentForCard(id);
      store.deleteCard(id);
    });
    store.updateConfig({
      repoPath: tempDir,
      repoPrompt: 'Always run tests',
      agentCommand: 'node -e process.exit(0)',
      autoPickDelaySec: 5,
      requirePlanApproval: false,
    });
  });

  after(() => {
    createdCardIds.splice(0).forEach((id) => {
      stopAgentForCard(id);
    });
  });

  it('enables Resolve Conflict for pr_review, request_ai_update, or cards with prUrl', () => {
    assert.equal(canResolveConflict({ column: 'pr_review' }), true);
    assert.equal(canResolveConflict({ column: 'request_ai_update' }), true);
    assert.equal(
      canResolveConflict({
        column: 'todo',
        prUrl: 'https://github.com/org/repo/pull/42',
      }),
      true,
    );
    assert.equal(
      canResolveConflict({
        column: 'done',
        prUrl: 'https://github.com/org/repo/pull/99',
      }),
      true,
    );
    assert.equal(canResolveConflict({ column: 'triage' }), false);
    assert.equal(canResolveConflict({ column: 'todo', prUrl: '   ' }), false);
    assert.equal(canResolveConflict({ column: 'in_progress' }), false);
    assert.equal(canResolveConflict({ column: 'done' }), false);
    assert.equal(canResolveConflict({ column: 'cancelled' }), false);
    assert.equal(
      canResolveConflict({
        column: 'cancelled',
        prUrl: 'https://github.com/org/repo/pull/99',
      }),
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
    assert.equal(
      resolveAgentTaskMode({ column: 'pr_review' }, 'resolve_conflict'),
      'resolve_conflict',
    );
    assert.equal(
      resolveAgentTaskMode({ column: 'request_ai_update' }, 'resolve_conflict'),
      'resolve_conflict',
    );
    assert.equal(
      resolveAgentTaskMode({ column: 'request_ai_update' }),
      'update',
    );
    assert.equal(resolveAgentTaskMode({ column: 'todo' }), 'implement');
    assert.equal(resolveAgentTaskMode({ column: 'pr_review' }), 'implement');
  });

  it('builds a conflict-resolution prompt including PR URL when present', () => {
    const card = createTestCard(
      'pr_review',
      'https://github.com/org/repo/pull/7',
    );
    const prompt = buildPrompt(card, 'Run npm test', 'resolve_conflict');
    assert.match(prompt, /Repository Context:\nRun npm test/);
    assert.match(prompt, /PR URL: https:\/\/github\.com\/org\/repo\/pull\/7/);
    assert.match(prompt, /Resolve any merge conflicts/);
    assert.match(prompt, /do NOT rebase or force-push/i);
    assert.match(prompt, /git merge/);
    assert.doesNotMatch(prompt, /merge or rebase|rebase onto/i);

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
    assert.match(
      promptCommentPr,
      /PR URL: https:\/\/github\.com\/org\/repo\/pull\/88/,
    );

    const updateCard = createTestCard('request_ai_update');
    assert.match(buildPrompt(updateCard, ''), /Apply the requested updates/);

    const todoCard = createTestCard('todo');
    assert.match(buildPrompt(todoCard, ''), /Implement this task on a branch/);
  });

  it('includes PR screenshot guidance for implement, update, and continue modes but not resolve_conflict', () => {
    const todoCard = createTestCard('todo');
    const implementPrompt = buildPrompt(todoCard, '', 'implement');
    assert.match(implementPrompt, /pr-screenshots/);
    assert.match(implementPrompt, /\?raw=true/);

    const updateCard = createTestCard('request_ai_update');
    const updatePrompt = buildPrompt(updateCard, '', 'update');
    assert.match(updatePrompt, /pr-screenshots/);
    assert.match(updatePrompt, /\?raw=true/);

    const continueCard = createTestCard('pr_review');
    const continuePrompt = buildPrompt(continueCard, '', 'continue');
    assert.match(continuePrompt, /pr-screenshots/);
    assert.match(continuePrompt, /\?raw=true/);

    const implementRunContinuePrompt = buildPrompt(todoCard, '', 'implement', {
      runMode: 'continue',
    });
    assert.match(implementRunContinuePrompt, /pr-screenshots/);
    assert.match(implementRunContinuePrompt, /\?raw=true/);

    const conflictCard = createTestCard(
      'pr_review',
      'https://github.com/org/repo/pull/7',
    );
    const conflictPrompt = buildPrompt(conflictCard, '', 'resolve_conflict');
    assert.doesNotMatch(conflictPrompt, /pr-screenshots/);
    assert.doesNotMatch(conflictPrompt, /\?raw=true/);
  });

  it('enforces append-only new commits and merge-only base sync across all non-plan modes (run & continue), and omits it in plan mode', () => {
    const todoCard = createTestCard('todo');
    const prCard = createTestCard(
      'pr_review',
      'https://github.com/org/repo/pull/7',
    );
    const updateCard = createTestCard(
      'request_ai_update',
      'https://github.com/org/repo/pull/8',
    );

    const nonPlanCases: Array<{
      card: ReturnType<typeof createTestCard>;
      mode: 'implement' | 'update' | 'continue' | 'resolve_conflict';
      runMode: 'run' | 'continue';
    }> = [
      { card: todoCard, mode: 'implement', runMode: 'run' },
      { card: todoCard, mode: 'implement', runMode: 'continue' },
      { card: updateCard, mode: 'update', runMode: 'run' },
      { card: updateCard, mode: 'update', runMode: 'continue' },
      { card: prCard, mode: 'continue', runMode: 'run' },
      { card: prCard, mode: 'continue', runMode: 'continue' },
      { card: prCard, mode: 'resolve_conflict', runMode: 'run' },
      { card: prCard, mode: 'resolve_conflict', runMode: 'continue' },
    ];

    nonPlanCases.forEach(({ card, mode, runMode }) => {
      const prompt = buildPrompt(card, '', mode, { runMode });
      assert.match(
        prompt,
        /Git History Policy \(strict\):/,
        `${mode}/${runMode} should include Git History Policy`,
      );
      assert.match(
        prompt,
        /new commit/i,
        `${mode}/${runMode} should require new commits`,
      );
      assert.match(
        prompt,
        /do NOT amend/i,
        `${mode}/${runMode} should forbid amending`,
      );
      assert.match(
        prompt,
        /No rebase at all/i,
        `${mode}/${runMode} should forbid rebasing`,
      );
      assert.match(
        prompt,
        /always use `git merge`/i,
        `${mode}/${runMode} should require git merge`,
      );
      assert.match(
        prompt,
        /`main`\/`master`/,
        `${mode}/${runMode} should mention main/master`,
      );
      assert.doesNotMatch(
        prompt,
        /merge or rebase|rebase onto/i,
        `${mode}/${runMode} must not suggest rebasing`,
      );
    });

    (['run', 'continue'] as const).forEach((runMode) => {
      const planPrompt = buildPrompt(todoCard, '', 'plan', { runMode });
      assert.doesNotMatch(
        planPrompt,
        /Git History Policy \(strict\):/,
        `plan/${runMode} should omit Git History Policy`,
      );
      assert.doesNotMatch(
        planPrompt,
        /merge or rebase|rebase onto/i,
        `plan/${runMode} must not suggest rebasing`,
      );
    });
  });

  it('does not add pre-PR merge conflict check ceremony to prompts (server guards PR conflicts instead)', () => {
    const todoCard = createTestCard('todo');
    const implementPrompt = buildPrompt(todoCard, '', 'implement');
    assert.doesNotMatch(
      implementPrompt,
      /Before PR Creation \/ Push \(Merge Conflict Check\):/,
    );

    const updateCard = createTestCard('request_ai_update');
    const updatePrompt = buildPrompt(updateCard, '', 'update');
    assert.doesNotMatch(
      updatePrompt,
      /Before PR Creation \/ Push \(Merge Conflict Check\):/,
    );

    const continueCard = createTestCard('pr_review');
    const continuePrompt = buildPrompt(continueCard, '', 'continue');
    assert.doesNotMatch(
      continuePrompt,
      /Before PR Creation \/ Push \(Merge Conflict Check\):/,
    );
    assert.match(continuePrompt, /do NOT rebase or force-push/);

    const implementRunContinuePrompt = buildPrompt(todoCard, '', 'implement', {
      runMode: 'continue',
    });
    assert.doesNotMatch(
      implementRunContinuePrompt,
      /Before PR Creation \/ Push \(Merge Conflict Check\):/,
    );

    const planPrompt = buildPrompt(todoCard, '', 'plan');
    assert.doesNotMatch(
      planPrompt,
      /Before PR Creation \/ Push \(Merge Conflict Check\):/,
    );

    const conflictCard = createTestCard(
      'pr_review',
      'https://github.com/org/repo/pull/7',
    );
    const conflictPrompt = buildPrompt(conflictCard, '', 'resolve_conflict');
    assert.doesNotMatch(
      conflictPrompt,
      /Before PR Creation \/ Push \(Merge Conflict Check\):/,
    );
    assert.match(conflictPrompt, /always use `git merge`/);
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

    const card = createTestCard(
      'pr_review',
      'https://github.com/org/repo/pull/12',
    );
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
    assert.match(
      updated?.comments.at(-1)?.text ?? '',
      /Merge conflicts resolved \(exit 0\)/,
    );

    const capturedPrompt = fs.readFileSync(promptOutFile, 'utf8');
    assert.match(
      capturedPrompt,
      /PR URL: https:\/\/github\.com\/org\/repo\/pull\/12/,
    );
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
    assert.match(
      updated?.comments.at(-1)?.text ?? '',
      /invalid or missing local repo path/,
    );
  });

  it('records error without wedging when agentCommand is empty', async () => {
    assert.match(
      validateAgentCommand('   ') ?? '',
      /agent CLI command is empty/i,
    );
    assert.equal(validateAgentCommand('agy -p'), null);

    store.updateConfig({ agentCommand: '   ' });
    const card = createTestCard('pr_review');

    await runAgentForCard(card.id, { mode: 'resolve_conflict' });

    assert.equal(isCardRunning(card.id), false);
    const updated = store.getCard(card.id);
    assert.equal(updated?.column, 'pr_review');
    assert.equal(updated?.agentStatus, 'error');
    assert.match(
      updated?.comments.at(-1)?.text ?? '',
      /agent CLI command is empty/i,
    );
  });

  it('cancels pending scheduled run and ignores duplicate concurrent calls', async () => {
    const slowScript = path.join(tempDir, 'slow-agent.mjs');
    fs.writeFileSync(
      slowScript,
      'setTimeout(() => process.exit(0), 250);\n',
      'utf8',
    );
    store.updateConfig({
      agentCommand: `node ${slowScript}`,
      autoPickDelaySec: 60,
    });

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

describe('out-of-credit handling and continue flow', () => {
  const quotaErrorLine =
    'error: Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 10h17m59s.';
  const agyErrorLine =
    'AGY_ERROR: {"short_error":"RESOURCE_EXHAUSTED (code 429): Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 10h17m59s.","status":"RESOURCE_EXHAUSTED","error_code":429,"code_kind":"http","retryable":true,"error_id":"test-id"}';

  beforeEach(() => {
    createdCardIds.splice(0).forEach((id) => {
      stopAgentForCard(id);
      store.deleteCard(id);
    });
    store.updateConfig({
      repoPath: tempDir,
      repoPrompt: 'Always run tests',
      agentCommand: 'node -e process.exit(0)',
      autoPickDelaySec: 5,
      requirePlanApproval: false,
    });
  });

  it('builds distinct continuation prompts for implement, update, resolve_conflict, and continue modes', () => {
    const card = createTestCard('todo');
    const runPrompt = buildPrompt(card, 'repo ctx', undefined, 'run');
    const continuePrompt = buildPrompt(card, 'repo ctx', undefined, 'continue');

    assert.match(runPrompt, /Implement this task on a branch/);
    assert.doesNotMatch(runPrompt, /ran out of credit/);
    assert.match(continuePrompt, /ran out of credit\/quota/);
    assert.match(
      continuePrompt,
      /continue from where the previous run stopped/i,
    );

    const updateCard = store.updateCard(card.id, {
      column: 'request_ai_update',
    })!;
    const continueUpdatePrompt = buildPrompt(
      updateCard,
      'repo ctx',
      undefined,
      'continue',
    );
    assert.match(
      continueUpdatePrompt,
      /continue applying the requested updates/i,
    );

    const conflictPrompt = buildPrompt(
      card,
      'repo ctx',
      'resolve_conflict',
      'continue',
    );
    assert.match(conflictPrompt, /continue resolving the merge conflicts/i);

    const commentResumePrompt = buildPrompt(
      card,
      'repo ctx',
      'continue',
      'continue',
    );
    assert.match(commentResumePrompt, /ran out of credit\/quota/);
    assert.match(commentResumePrompt, /continue addressing the user comment/i);

    // Preserves prior resolve_conflict task mode when continuing an in_progress card
    assert.equal(
      resolveAgentTaskMode(
        {
          column: 'in_progress',
          agentProgress: {
            mode: 'resolve_conflict',
            command: 'agy -p',
            streamFormat: 'text',
            startedAt: '2026-12-28T00:00:00.000Z',
            lastActivityAt: '2026-12-28T00:00:01.000Z',
            lastHeartbeatAt: '2026-12-28T00:00:01.000Z',
            phase: 'out_of_credit',
            currentActivity: 'Paused',
            eventCount: 1,
            outputBytes: 10,
            recentSteps: [],
          },
        },
        undefined,
        'continue',
      ),
      'resolve_conflict',
    );
  });

  it('marks card out_of_credit with resetHint when agent exits non-zero due to quota error', async () => {
    const scriptPath = path.join(tempDir, 'quota-fail.mjs');
    fs.writeFileSync(
      scriptPath,
      `console.error(${JSON.stringify(quotaErrorLine)});\nconsole.error(${JSON.stringify(agyErrorLine)});\nprocess.exit(3);\n`,
      'utf8',
    );
    store.updateConfig({ agentCommand: `node ${scriptPath}` });

    const card = createTestCard('todo');
    await runAgentForCard(card.id);

    const updated = store.getCard(card.id);
    assert.equal(updated?.agentStatus, 'out_of_credit');
    assert.equal(updated?.agentProgress?.phase, 'out_of_credit');
    assert.equal(updated?.creditError?.resetHint, 'Resets in 10h17m59s.');
    assert.match(updated?.creditError?.message ?? '', /RESOURCE_EXHAUSTED/);
    assert.match(
      updated?.comments.at(-1)?.text ?? '',
      /Click \*\*Continue\*\*/,
    );
    assert.doesNotMatch(updated?.comments.at(-1)?.text ?? '', /and retry\./);
  });

  it('clears creditError, preserves resolve_conflict mode, and passes continuation prompt on continue', async () => {
    const quotaScript = path.join(tempDir, 'quota-conflict.mjs');
    fs.writeFileSync(
      quotaScript,
      `console.error(${JSON.stringify(agyErrorLine)});\nprocess.exit(3);\n`,
      'utf8',
    );
    const promptCapturePath = path.join(
      tempDir,
      'captured-credit-continue-prompt.txt',
    );
    const continueScript = path.join(tempDir, 'continue-pass.mjs');
    fs.writeFileSync(
      continueScript,
      `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(promptCapturePath)}, process.argv.at(-1) ?? ''); process.exit(0);\n`,
      'utf8',
    );

    store.updateConfig({ agentCommand: `node ${quotaScript}` });
    const card = createTestCard(
      'pr_review',
      'https://github.com/org/repo/pull/7',
    );
    await runAgentForCard(card.id, { mode: 'resolve_conflict' });
    assert.equal(store.getCard(card.id)?.agentStatus, 'out_of_credit');
    assert.equal(
      store.getCard(card.id)?.agentProgress?.mode,
      'resolve_conflict',
    );

    store.updateConfig({ agentCommand: `node ${continueScript}` });
    await runAgentForCard(card.id, { runMode: 'continue' });

    const resumed = store.getCard(card.id);
    assert.equal(resumed?.agentStatus, 'idle');
    assert.equal(resumed?.column, 'pr_review');
    assert.equal(resumed?.creditError, undefined);
    assert.match(
      resumed?.comments.map((c) => c.text).join('\n') ?? '',
      /▶️ Continuing conflict resolution/,
    );
    const capturedPrompt = fs.readFileSync(promptCapturePath, 'utf8');
    assert.match(capturedPrompt, /ran out of credit\/quota/);
    assert.match(capturedPrompt, /continue resolving the merge conflicts/i);
  });

  it('transitions from out_of_credit to regular error and clears creditError on generic failure', async () => {
    const quotaScript = path.join(tempDir, 'quota-then-err-1.mjs');
    fs.writeFileSync(
      quotaScript,
      `console.error(${JSON.stringify(agyErrorLine)});\nprocess.exit(3);\n`,
      'utf8',
    );
    const genericErrScript = path.join(tempDir, 'quota-then-err-2.mjs');
    fs.writeFileSync(
      genericErrScript,
      'console.error("build failed"); process.exit(1);\n',
      'utf8',
    );

    store.updateConfig({ agentCommand: `node ${quotaScript}` });
    const card = createTestCard('todo');
    await runAgentForCard(card.id);
    assert.equal(store.getCard(card.id)?.agentStatus, 'out_of_credit');

    store.updateConfig({ agentCommand: `node ${genericErrScript}` });
    await runAgentForCard(card.id, { runMode: 'continue' });

    const updated = store.getCard(card.id);
    assert.equal(updated?.agentStatus, 'error');
    assert.equal(updated?.creditError, undefined);
    assert.match(updated?.comments.at(-1)?.text ?? '', /and retry\./);
  });

  it('never marks exit-0 runs as out_of_credit even if output mentions RESOURCE_EXHAUSTED', async () => {
    const okScript = path.join(tempDir, 'exit0-mention-quota.mjs');
    fs.writeFileSync(
      okScript,
      `console.log(${JSON.stringify(agyErrorLine)});\nprocess.exit(0);\n`,
      'utf8',
    );
    store.updateConfig({ agentCommand: `node ${okScript}` });

    const card = createTestCard('todo');
    await runAgentForCard(card.id);

    const updated = store.getCard(card.id);
    assert.equal(updated?.agentStatus, 'idle');
    assert.equal(updated?.column, 'pr_review');
    assert.equal(updated?.creditError, undefined);
  });
});

describe('continue from user comment mode', () => {
  beforeEach(() => {
    createdCardIds.splice(0).forEach((id) => {
      stopAgentForCard(id);
      store.deleteCard(id);
    });
    store.updateConfig({
      repoPath: tempDir,
      repoPrompt: 'Cover changes with tests',
      agentCommand: 'node -e process.exit(0)',
      autoPickDelaySec: 5,
    });
  });

  after(() => {
    createdCardIds.splice(0).forEach((id) => {
      stopAgentForCard(id);
    });
  });

  it('resolves continue task mode explicitly regardless of column', () => {
    assert.equal(
      resolveAgentTaskMode({ column: 'pr_review' }, 'continue'),
      'continue',
    );
    assert.equal(
      resolveAgentTaskMode({ column: 'triage' }, 'continue'),
      'continue',
    );
    assert.equal(
      resolveAgentTaskMode({ column: 'todo' }, 'continue'),
      'continue',
    );
    assert.equal(
      resolveAgentTaskMode({ column: 'request_ai_update' }, 'continue'),
      'continue',
    );
  });

  it('builds a continue prompt highlighting the specified user comment', () => {
    const card = createTestCard(
      'pr_review',
      'https://github.com/org/repo/pull/21',
    );
    const firstUser = store.addComment(card.id, 'user', 'Initial feedback')!;
    const agentNote = store.addComment(card.id, 'agent', 'Agent note')!;
    const secondUser = store.addComment(
      card.id,
      'user',
      'Add a small Continue button',
    )!;

    const latestCard = store.getCard(card.id)!;
    const targetedPrompt = buildPrompt(
      latestCard,
      'Cover changes with tests',
      'continue',
      {
        triggerCommentId: firstUser.id,
      },
    );
    assert.match(
      targetedPrompt,
      /PR URL: https:\/\/github\.com\/org\/repo\/pull\/21/,
    );
    assert.match(
      targetedPrompt,
      /User Comment to Continue From:\nInitial feedback/,
    );
    assert.match(
      targetedPrompt,
      /Continue working on this task by addressing the user comment above/,
    );

    // Falls back to latest user comment when triggerCommentId is omitted
    const fallbackPrompt = buildPrompt(latestCard, '', 'continue');
    assert.match(
      fallbackPrompt,
      /User Comment to Continue From:\nAdd a small Continue button/,
    );

    // Does not treat an agent comment ID as a user trigger comment
    const agentIdPrompt = buildPrompt(latestCard, '', 'continue', {
      triggerCommentId: agentNote.id,
    });
    assert.doesNotMatch(agentIdPrompt, /User Comment to Continue From:/);
    assert.equal(secondUser.author, 'user');
  });

  it('runs continue mode with triggerCommentId, passes prompt to agent, and returns to pr_review', async () => {
    const promptOutFile = path.join(
      tempDir,
      'captured-comment-continue-prompt.txt',
    );
    const captureScript = path.join(tempDir, 'capture-continue-agent.mjs');
    fs.writeFileSync(
      captureScript,
      `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(promptOutFile)}, process.argv.at(-1) ?? ''); process.exit(0);`,
      'utf8',
    );
    store.updateConfig({
      agentCommand: `node ${captureScript}`,
      autoPickDelaySec: 60,
    });

    const card = createTestCard(
      'pr_review',
      'https://github.com/org/repo/pull/35',
    );
    const userComment = store.addComment(
      card.id,
      'user',
      'Please also add keyboard accessibility to the modal',
    )!;

    const transitions: string[] = [];
    const unsubscribe = store.subscribe((state) => {
      const updated = state.cards.find((c) => c.id === card.id);
      if (updated && transitions.at(-1) !== updated.column) {
        transitions.push(updated.column);
      }
    });

    await runAgentForCard(card.id, {
      mode: 'continue',
      triggerCommentId: userComment.id,
      heartbeatIntervalMs: 0,
    });
    unsubscribe();

    assert.deepEqual(transitions, ['in_progress', 'pr_review']);
    const updated = store.getCard(card.id);
    assert.equal(updated?.agentStatus, 'idle');
    assert.equal(updated?.agentProgress?.mode, 'continue');
    assert.equal(updated?.agentProgress?.phase, 'completed');
    assert.ok(
      updated?.comments.some((c) =>
        c.text.includes('Continuing work from comment'),
      ),
    );
    assert.match(
      updated?.comments.at(-1)?.text ?? '',
      /Continued work from comment \(exit 0\)/,
    );

    const capturedPrompt = fs.readFileSync(promptOutFile, 'utf8');
    assert.match(
      capturedPrompt,
      /User Comment to Continue From:\nPlease also add keyboard accessibility to the modal/,
    );
    assert.match(
      capturedPrompt,
      /PR URL: https:\/\/github\.com\/org\/repo\/pull\/35/,
    );
    assert.match(capturedPrompt, /do NOT rebase or force-push/i);
  });

  it('includes conflict-resolution guidance in continue prompts and surfaces conflicting PR status', () => {
    const card = createTestCard(
      'pr_review',
      'https://github.com/org/repo/pull/42',
    );
    store.updateCard(card.id, {
      prStatus: {
        number: 42,
        state: 'open',
        mergeable: 'conflicting',
        checkedAt: new Date().toISOString(),
      },
    });
    const userComment = store.addComment(
      card.id,
      'user',
      'Please fix the typo too',
    )!;
    const latestCard = store.getCard(card.id)!;

    const continuePrompt = buildPrompt(latestCard, '', 'continue', {
      triggerCommentId: userComment.id,
    });
    assert.match(
      continuePrompt,
      /PR Merge Status: Merge conflicts detected against the base branch/,
    );
    assert.match(
      continuePrompt,
      /fetch the latest base branch, merge it into the task branch \(do NOT rebase or force-push/i,
    );
    assert.doesNotMatch(continuePrompt, /merge or rebase|rebase onto/i);

    const resumeContinuePrompt = buildPrompt(latestCard, '', 'continue', {
      runMode: 'continue',
      triggerCommentId: userComment.id,
    });
    assert.match(
      resumeContinuePrompt,
      /PR Merge Status: Merge conflicts detected against the base branch/,
    );
    assert.match(resumeContinuePrompt, /do NOT rebase or force-push/i);
    assert.match(
      resumeContinuePrompt,
      /resolve all conflict markers cleanly before pushing/i,
    );
    assert.doesNotMatch(resumeContinuePrompt, /merge or rebase|rebase onto/i);

    const resumeResolveConflictPrompt = buildPrompt(
      latestCard,
      '',
      'resolve_conflict',
      {
        runMode: 'continue',
      },
    );
    assert.match(
      resumeResolveConflictPrompt,
      /Always merge the base branch into the task branch \(do NOT rebase or force-push\)/i,
    );
    assert.doesNotMatch(
      resumeResolveConflictPrompt,
      /merge or rebase|rebase onto/i,
    );

    // Plan mode does not include PR conflict merge instructions
    const planPrompt = buildPrompt(latestCard, '', 'plan');
    assert.doesNotMatch(
      planPrompt,
      /PR Merge Status: Merge conflicts detected/,
    );

    // Non-conflicting PR omits the PR Merge Status warning
    store.updateCard(card.id, {
      prStatus: {
        number: 42,
        state: 'open',
        mergeable: 'mergeable',
        checkedAt: new Date().toISOString(),
      },
    });
    const cleanPrompt = buildPrompt(store.getCard(card.id)!, '', 'continue', {
      triggerCommentId: userComment.id,
    });
    assert.doesNotMatch(
      cleanPrompt,
      /PR Merge Status: Merge conflicts detected/,
    );
  });

  it('allows resolving conflicts cleanly after a continue-with-comment run finishes', async () => {
    const quickScript = path.join(tempDir, 'quick-agent.mjs');
    fs.writeFileSync(quickScript, 'process.exit(0);\n', 'utf8');
    store.updateConfig({
      agentCommand: `node ${quickScript}`,
      autoPickDelaySec: 60,
    });

    const card = createTestCard(
      'pr_review',
      'https://github.com/org/repo/pull/43',
    );
    const userComment = store.addComment(card.id, 'user', 'Update the copy')!;

    await runAgentForCard(card.id, {
      mode: 'continue',
      triggerCommentId: userComment.id,
      heartbeatIntervalMs: 0,
    });
    assert.equal(store.getCard(card.id)?.column, 'pr_review');
    assert.equal(store.getCard(card.id)?.agentProgress?.mode, 'continue');

    await runAgentForCard(card.id, {
      mode: 'resolve_conflict',
      heartbeatIntervalMs: 0,
    });
    const afterResolve = store.getCard(card.id);
    assert.equal(afterResolve?.column, 'pr_review');
    assert.equal(afterResolve?.agentStatus, 'idle');
    assert.equal(afterResolve?.agentProgress?.mode, 'resolve_conflict');
    assert.equal(afterResolve?.agentProgress?.phase, 'completed');
    assert.match(
      afterResolve?.comments.at(-1)?.text ?? '',
      /Merge conflicts resolved \(exit 0\)/,
    );
  });
});

describe('AgentProgressTracker PR URL detection', () => {
  it('ignores PR URLs inside stream-json tool_result payloads while detecting assistant/result PR URLs', () => {
    const tracker = new AgentProgressTracker({
      mode: 'implement',
      command: 'agy -p',
      streamFormat: 'stream-json',
      initialLog: 'Starting...\n',
    });

    // Simulate a tool_result event containing test fixture file contents with PR_URL
    const toolResultLine = JSON.stringify({
      type: 'tool_result',
      tool_name: 'read_file',
      status: 'success',
      output:
        "store.addComment(id, 'agent', 'PR_URL: https://github.com/acme/app/pull/11');",
    });
    tracker.onChunk('stdout', `${toolResultLine}\n`);
    assert.equal(tracker.getDetectedExplicitPrUrl(), undefined);
    assert.equal(tracker.getDetectedPrUrl(), undefined);

    // Simulate an assistant/result event with a real PR URL
    const resultLine = JSON.stringify({
      type: 'result',
      status: 'success',
      result:
        'Opened PR\nPR_URL: https://github.com/roylau134/ideas-board/pull/99',
    });
    tracker.onChunk('stdout', `${resultLine}\n`);
    assert.equal(
      tracker.getDetectedExplicitPrUrl(),
      'https://github.com/roylau134/ideas-board/pull/99',
    );
    assert.equal(
      tracker.getDetectedPrUrl(),
      'https://github.com/roylau134/ideas-board/pull/99',
    );
  });

  it('filters PR URLs by expectedGithubRepo when configured (case-insensitive)', () => {
    const tracker = new AgentProgressTracker({
      mode: 'implement',
      command: 'node stub.mjs',
      streamFormat: 'text',
      initialLog: 'Starting...\n',
      expectedGithubRepo: 'roylau134/ideas-board',
    });

    // Foreign-repo explicit and bare PR URLs should be ignored
    tracker.onChunk('stdout', 'PR_URL: https://github.com/acme/app/pull/11\n');
    tracker.onChunk(
      'stdout',
      'See https://github.com/other/repo/pull/22 for context\n',
    );
    assert.equal(tracker.getDetectedExplicitPrUrl(), undefined);
    assert.equal(tracker.getDetectedPrUrl(), undefined);

    // Matching-repo bare PR URL (different casing) should be accepted
    tracker.onChunk(
      'stdout',
      'Created https://github.com/RoyLau134/Ideas-Board/pull/99\n',
    );
    assert.equal(tracker.getDetectedExplicitPrUrl(), undefined);
    assert.equal(
      tracker.getDetectedPrUrl(),
      'https://github.com/RoyLau134/Ideas-Board/pull/99',
    );

    // Matching-repo explicit PR URL should be accepted
    tracker.onChunk(
      'stdout',
      'PR_URL: https://github.com/roylau134/ideas-board/pull/100\n',
    );
    assert.equal(
      tracker.getDetectedExplicitPrUrl(),
      'https://github.com/roylau134/ideas-board/pull/100',
    );
    assert.equal(
      tracker.getDetectedPrUrl(),
      'https://github.com/roylau134/ideas-board/pull/100',
    );
  });

  it('accepts any valid GitHub PR URL when expectedGithubRepo is omitted', () => {
    const tracker = new AgentProgressTracker({
      mode: 'implement',
      command: 'node stub.mjs',
      streamFormat: 'text',
      initialLog: 'Starting...\n',
    });

    tracker.onChunk('stdout', 'PR_URL: https://github.com/acme/app/pull/11\n');
    assert.equal(
      tracker.getDetectedExplicitPrUrl(),
      'https://github.com/acme/app/pull/11',
    );
    assert.equal(
      tracker.getDetectedPrUrl(),
      'https://github.com/acme/app/pull/11',
    );
  });
});

after(() => {
  createdCardIds.splice(0).forEach((id) => {
    stopAgentForCard(id);
  });
  fs.rmSync(tempDir, { recursive: true, force: true });
});
