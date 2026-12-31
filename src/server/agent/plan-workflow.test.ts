import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';
import type { ChildProcess } from 'node:child_process';
import type { BoardState, Card } from '../../shared/types.js';
import {
  getFreePort,
  startTestServer,
  stopChildGracefully,
  waitForServer,
} from '../test-helpers.js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-plan-workflow-'));
const dataFile = path.join(tempDir, 'state.json');
const promptLogFile = path.join(tempDir, 'prompts.jsonl');

// Stub CLI script: records received prompt and outputs either a plan or a PR_URL
const stubCliPath = path.join(tempDir, 'stub-agent.mjs');
fs.writeFileSync(
  stubCliPath,
  `import fs from 'node:fs';
const args = process.argv.slice(2);
const prompt = args[args.length - 1] ?? '';
fs.appendFileSync(${JSON.stringify(promptLogFile)}, JSON.stringify({ prompt }) + '\\n');
if (prompt.includes('do NOT modify any files')) {
  console.log('Analyzing repo...');
  console.log('PLAN_START');
  console.log('1. Update shared types\\n2. Add Plan Review column\\n3. Add tests');
  console.log('PLAN_END');
} else {
  console.log('Implementing approved plan...');
  console.log('PR_URL: https://github.com/acme/demo/pull/42');
}
`,
  'utf8',
);

async function waitForCard(
  baseUrl: string,
  cardId: string,
  predicate: (card: Card) => boolean,
  timeoutMs = 10_000,
): Promise<Card> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${baseUrl}/api/state`);
    const state = (await res.json()) as BoardState;
    const card = state.cards.find((c) => c.id === cardId);
    if (card && predicate(card)) {
      return card;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for card ${cardId}`);
}

describe('Plan Review workflow (HTTP + Agent integration)', () => {
  let baseUrl = '';
  let child: ChildProcess | undefined;

  beforeEach(async () => {
    if (fs.existsSync(promptLogFile)) {
      fs.unlinkSync(promptLogFile);
    }
  });

  after(async () => {
    if (child) {
      await stopChildGracefully(child);
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('drafts a plan into Plan Review when requirePlanApproval is enabled, then implements on approval', async () => {
    const port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    child = await startTestServer({ port, dataFile });
    await waitForServer(baseUrl);

    const cfgRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: `${process.execPath} ${stubCliPath}`,
        autoPickupPaused: true,
        requirePlanApproval: true,
      }),
    });
    assert.equal(cfgRes.status, 200);
    const cfg = (await cfgRes.json()) as BoardState['config'];
    assert.equal(cfg.requirePlanApproval, true);

    // Create card in TODO
    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Add plan review workflow',
        description: 'Ask user to approve plan before code changes',
        column: 'todo',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as Card;

    // Running card with requirePlanApproval=true should draft a plan and move to plan_review
    const runRes = await fetch(`${baseUrl}/api/cards/${created.id}/run`, { method: 'POST' });
    assert.equal(runRes.status, 202);

    const plannedCard = await waitForCard(
      baseUrl,
      created.id,
      (c) => c.column === 'plan_review' && c.agentStatus === 'idle',
    );
    assert.equal(plannedCard.plan?.status, 'awaiting_approval');
    assert.match(plannedCard.plan?.content ?? '', /Update shared types/);
    assert.equal(plannedCard.prUrl, undefined);

    // Approve plan -> implements with approved plan in prompt -> moves to pr_review
    const approveRes = await fetch(`${baseUrl}/api/cards/${created.id}/approve-plan`, {
      method: 'POST',
    });
    assert.equal(approveRes.status, 202);

    const implementedCard = await waitForCard(
      baseUrl,
      created.id,
      (c) => c.column === 'pr_review' && c.agentStatus === 'idle',
    );
    assert.equal(implementedCard.plan?.status, 'approved');
    assert.ok(implementedCard.plan?.approvedAt);
    assert.equal(implementedCard.prUrl, 'https://github.com/acme/demo/pull/42');

    // Verify both prompts sent to stub CLI
    const prompts = fs
      .readFileSync(promptLogFile, 'utf8')
      .trim()
      .split('\n')
      .map((line) => (JSON.parse(line) as { prompt: string }).prompt);
    assert.equal(prompts.length, 2);
    assert.match(prompts[0], /do NOT modify any files/i);
    assert.match(prompts[1], /Approved Implementation Plan:/);
    assert.match(prompts[1], /Update shared types/);

    // Cancelled cards reject /plan and /approve-plan with 400
    const cancelledRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Cancelled plan card', column: 'cancelled' }),
    });
    const cancelledCard = (await cancelledRes.json()) as Card;

    const planCancelled = await fetch(`${baseUrl}/api/cards/${cancelledCard.id}/plan`, {
      method: 'POST',
    });
    assert.equal(planCancelled.status, 400);

    const approveCancelled = await fetch(`${baseUrl}/api/cards/${cancelledCard.id}/approve-plan`, {
      method: 'POST',
    });
    assert.equal(approveCancelled.status, 400);
  });
});
