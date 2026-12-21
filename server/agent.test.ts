import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it, mock } from 'node:test';
import { DEFAULT_NEW_CARD_COLUMN } from '../src/types.js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-agent-test-'));
const dataFile = path.join(tempDir, 'state.json');
process.env.IDEAS_BOARD_DATA_FILE = dataFile;

const { store } = await import('./store.js');
const { buildPrompt, cancelScheduledCard, runAgentForCard, scheduleCardIfEligible } =
  await import('./agent.js');

const createdCardIds: string[] = [];

function createTestCard(column?: 'triage' | 'todo' | 'done') {
  const card = store.createCard({ title: 'Test card', description: 'desc', column });
  createdCardIds.push(card.id);
  return card;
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

describe('PR creation and link pinning in agent runner', () => {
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

  it('includes PR_URL instructions and existing prUrl in buildPrompt', () => {
    const todoCard = createTestCard('todo');
    const createPrompt = buildPrompt(todoCard, 'Run tests');
    assert.match(createPrompt, /gh pr create/);
    assert.match(createPrompt, /PR_URL: <url>/);

    const updateCard = store.updateCard(todoCard.id, {
      column: 'request_ai_update',
      prUrl: 'https://github.com/org/repo/pull/42',
    })!;
    const updatePrompt = buildPrompt(updateCard, 'Run tests');
    assert.match(updatePrompt, /PR URL: https:\/\/github\.com\/org\/repo\/pull\/42/);
    assert.match(updatePrompt, /existing PR\/branch/);
  });

  it('captures PR URL from stdout even when output is truncated after 8000 chars', async () => {
    const scriptPath = path.join(tempDir, 'emit-long-pr.cjs');
    fs.writeFileSync(
      scriptPath,
      [
        "console.log('PR_URL: https://github.com/roylau134/ideas-board/pull/101');",
        "console.log('x'.repeat(10000));",
      ].join('\n'),
      'utf8',
    );
    store.updateConfig({
      repoPath: tempDir,
      agentCommand: `node ${scriptPath}`,
    });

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
    const scriptPath = path.join(tempDir, 'emit-split-pr.cjs');
    fs.writeFileSync(
      scriptPath,
      [
        "process.stdout.write('Opened https://github.com/roylau134/ideas-');",
        "setTimeout(() => { process.stdout.write('board/pull/202\\n'); }, 20);",
      ].join('\n'),
      'utf8',
    );
    store.updateConfig({
      repoPath: tempDir,
      agentCommand: `node ${scriptPath}`,
    });

    const card = createTestCard('todo');
    await runAgentForCard(card.id);

    const updated = store.getCard(card.id);
    assert.equal(updated?.column, 'pr_review');
    assert.equal(updated?.prUrl, 'https://github.com/roylau134/ideas-board/pull/202');
  });

  it('marks error instead of moving to pr_review on headless permission denial', async () => {
    const scriptPath = path.join(tempDir, 'emit-denied.cjs');
    fs.writeFileSync(
      scriptPath,
      "console.log('jetski: no output produced — a tool required the \"command\" permission that headless mode cannot prompt for, so it was auto-denied.');\n",
      'utf8',
    );
    store.updateConfig({
      repoPath: tempDir,
      agentCommand: `node ${scriptPath}`,
    });

    const card = createTestCard('todo');
    await runAgentForCard(card.id);

    const updated = store.getCard(card.id);
    assert.equal(updated?.column, 'in_progress');
    assert.equal(updated?.agentStatus, 'error');
    assert.equal(updated?.prUrl, undefined);
    assert.match(updated?.comments.at(-1)?.text ?? '', /headless mode/);
  });

  it('pushes branch and creates PR automatically in a git repo when agent forgets to open PR', async () => {
    const bareRemote = path.join(tempDir, 'origin.git');
    const repoDir = path.join(tempDir, 'repo');
    const fakeBinDir = path.join(tempDir, 'bin');
    fs.mkdirSync(repoDir, { recursive: true });
    fs.mkdirSync(fakeBinDir, { recursive: true });

    execFileSync('git', ['init', '--bare', '-b', 'main', bareRemote]);
    execFileSync('git', ['init', '-b', 'main', repoDir]);
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
    execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir });
    execFileSync('git', ['remote', 'add', 'origin', bareRemote], { cwd: repoDir });
    fs.writeFileSync(path.join(repoDir, 'README.md'), '# init\n', 'utf8');
    execFileSync('git', ['add', 'README.md'], { cwd: repoDir });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir });
    execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: repoDir });
    execFileSync('git', ['remote', 'set-head', 'origin', 'main'], { cwd: repoDir });

    const fakeGh = path.join(fakeBinDir, 'gh');
    fs.writeFileSync(
      fakeGh,
      [
        '#!/bin/sh',
        'if [ "$1" = "pr" ] && [ "$2" = "view" ]; then exit 1; fi',
        'if [ "$1" = "pr" ] && [ "$2" = "create" ]; then echo "https://github.com/roylau134/ideas-board/pull/303"; exit 0; fi',
        'exit 1',
      ].join('\n'),
      'utf8',
    );
    fs.chmodSync(fakeGh, 0o755);

    const agentScript = path.join(tempDir, 'make-branch-commit.cjs');
    fs.writeFileSync(
      agentScript,
      [
        "const { execFileSync } = require('node:child_process');",
        "const fs = require('node:fs');",
        "execFileSync('git', ['checkout', '-b', 'feat/agent-change']);",
        "fs.writeFileSync('feature.txt', 'hello\\n', 'utf8');",
        "execFileSync('git', ['add', 'feature.txt']);",
        "execFileSync('git', ['commit', '-m', 'add feature']);",
      ].join('\n'),
      'utf8',
    );

    const originalPath = process.env.PATH ?? '';
    process.env.PATH = `${fakeBinDir}${path.delimiter}${originalPath}`;
    try {
      store.updateConfig({
        repoPath: repoDir,
        agentCommand: `node ${agentScript}`,
      });

      const card = createTestCard('todo');
      await runAgentForCard(card.id);

      const updated = store.getCard(card.id);
      assert.equal(updated?.column, 'pr_review');
      assert.equal(updated?.agentStatus, 'idle');
      assert.equal(updated?.prUrl, 'https://github.com/roylau134/ideas-board/pull/303');
      assert.match(updated?.comments.at(-1)?.text ?? '', /Automatically opened PR/);
    } finally {
      process.env.PATH = originalPath;
    }
  });
});

after(() => {
  for (const id of createdCardIds.splice(0)) {
    cancelScheduledCard(id);
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
});
