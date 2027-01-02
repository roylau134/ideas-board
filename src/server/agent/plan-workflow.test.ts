import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';

import type { BoardState, Card } from '../../shared/types.js';
import {
  getFreePort,
  startTestServer,
  stopChildGracefully,
  waitForServer,
} from '../test-helpers.js';

const tempDir = fs.mkdtempSync(
  path.join(os.tmpdir(), 'ideas-board-plan-workflow-'),
);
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

const waitForCard = async (
  baseUrl: string,
  cardId: string,
  predicate: (card: Card) => boolean,
  timeoutMs = 10_000,
): Promise<Card> => {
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
};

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
      }),
    });
    assert.equal(cfgRes.status, 200);
    const cfg = (await cfgRes.json()) as BoardState['config'];
    // New boards default to requirePlanApproval: true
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
    const runRes = await fetch(`${baseUrl}/api/cards/${created.id}/run`, {
      method: 'POST',
    });
    assert.equal(runRes.status, 202);

    const plannedCard = await waitForCard(
      baseUrl,
      created.id,
      (c) => c.column === 'plan_review' && c.agentStatus === 'idle',
    );
    assert.equal(plannedCard.plan?.status, 'awaiting_approval');
    assert.match(plannedCard.plan?.content ?? '', /Update shared types/);
    assert.equal(plannedCard.prUrl, undefined);

    // Upload a screenshot attachment for the card and verify it is served back
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const uploadRes = await fetch(
      `${baseUrl}/api/cards/${created.id}/attachments`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: 'mockup.png',
          dataUrl: `data:image/png;base64,${pngBase64}`,
        }),
      },
    );
    assert.equal(uploadRes.status, 201);
    const uploaded = (await uploadRes.json()) as {
      ok: boolean;
      url: string;
      markdown: string;
    };
    assert.equal(uploaded.ok, true);
    assert.match(uploaded.url, /^\/api\/attachments\//);
    assert.match(uploaded.markdown, /^!\[mockup\]\(\/api\/attachments\//);

    const imgRes = await fetch(`${baseUrl}${uploaded.url}`);
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers.get('content-type'), 'image/png');

    // Reject unsupported image MIME type
    const badUpload = await fetch(
      `${baseUrl}/api/cards/${created.id}/attachments`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: 'bad.svg',
          dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
        }),
      },
    );
    assert.equal(badUpload.status, 400);

    // Edit the plan markdown directly (including mermaid diagram + uploaded screenshot)
    const editedPlan = [
      '## Edited Plan',
      '- Update shared types',
      '',
      '```mermaid',
      'flowchart LR',
      '  TODO --> PlanReview --> InProgress',
      '```',
      '',
      uploaded.markdown,
    ].join('\n');
    const editRes = await fetch(`${baseUrl}/api/cards/${created.id}/plan`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: editedPlan }),
    });
    assert.equal(editRes.status, 200);
    const editedPayload = (await editRes.json()) as { ok: boolean; card: Card };
    assert.equal(editedPayload.ok, true);
    assert.equal(editedPayload.card.plan?.content, editedPlan);

    // Approve plan -> implements with edited approved plan in prompt -> moves to pr_review
    const approveRes = await fetch(
      `${baseUrl}/api/cards/${created.id}/approve-plan`,
      {
        method: 'POST',
      },
    );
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
    assert.match(prompts[0], /mermaid/i);
    assert.match(prompts[1], /Approved Implementation Plan:/);
    assert.match(prompts[1], /## Edited Plan/);

    // Cancelled cards reject /plan (POST & PUT) and /approve-plan with 400
    const cancelledRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Cancelled plan card',
        column: 'cancelled',
      }),
    });
    const cancelledCard = (await cancelledRes.json()) as Card;

    const planCancelled = await fetch(
      `${baseUrl}/api/cards/${cancelledCard.id}/plan`,
      {
        method: 'POST',
      },
    );
    assert.equal(planCancelled.status, 400);

    const editCancelled = await fetch(
      `${baseUrl}/api/cards/${cancelledCard.id}/plan`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'nope' }),
      },
    );
    assert.equal(editCancelled.status, 400);

    const approveCancelled = await fetch(
      `${baseUrl}/api/cards/${cancelledCard.id}/approve-plan`,
      {
        method: 'POST',
      },
    );
    assert.equal(approveCancelled.status, 400);
  });

  it('extracts clean Markdown and Mermaid from stream-json CLI output with escaped newlines and unicode', async () => {
    const streamStubPath = path.join(tempDir, 'stub-stream-plan.mjs');
    fs.writeFileSync(
      streamStubPath,
      `const plan = [
  'PLAN_START',
  '# Implementation Plan — Usability & Flow',
  '',
  '## System Flow',
  '\`\`\`mermaid',
  'flowchart TD',
  '    A["TODO"] --> B{"Plan\\\\nReview"}',
  '\`\`\`',
  'PLAN_END',
].join('\\n');
// Simulate Go encoding/json which escapes &, <, > as \\u0026, \\u003c, \\u003e
const jsonLine = JSON.stringify({
  type: 'assistant',
  message: { content: [{ type: 'text', text: plan }] },
})
  .replace(/&/g, '\\\\u0026')
  .replace(/>/g, '\\\\u003e')
  .replace(/</g, '\\\\u003c');
console.log(jsonLine);
`,
      'utf8',
    );

    const cfgRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: `${process.execPath} ${streamStubPath}`,
        autoPickupPaused: true,
        requirePlanApproval: true,
      }),
    });
    assert.equal(cfgRes.status, 200);

    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Stream-JSON plan card',
        description: 'Verify stream-json plan output is decoded cleanly',
        column: 'todo',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as Card;

    const runRes = await fetch(`${baseUrl}/api/cards/${created.id}/run`, {
      method: 'POST',
    });
    assert.equal(runRes.status, 202);

    const plannedCard = await waitForCard(
      baseUrl,
      created.id,
      (c) => c.column === 'plan_review' && c.agentStatus === 'idle',
    );
    const content = plannedCard.plan?.content ?? '';
    assert.match(content, /^# Implementation Plan — Usability & Flow/m);
    assert.match(content, /A\["TODO"\] --> B\{"Plan\\nReview"\}/);
    assert.doesNotMatch(content, /\\u0026|\\u003e/);
    assert.ok(
      content.includes('\n'),
      'Expected real newlines in extracted plan',
    );
  });

  it('auto-schedules plan drafting when moving a card without a plan into plan_review, and preserves existing plans or paused state', async () => {
    // Turn off requirePlanApproval (Manual mode) and enable auto-pickup with 1s delay
    const cfgRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: `${process.execPath} ${stubCliPath}`,
        autoPickDelaySec: 1,
        autoPickupPaused: false,
        requirePlanApproval: false,
      }),
    });
    assert.equal(cfgRes.status, 200);
    const savedCfg = (await cfgRes.json()) as BoardState['config'];
    assert.equal(savedCfg.requirePlanApproval, false);

    // Create a card in triage, then drag/move it into plan_review -> should auto-draft a plan even in Manual mode
    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Dragged into plan review',
        description: 'Should auto-draft plan when moved into plan_review',
        column: 'triage',
      }),
    });
    assert.equal(createRes.status, 201);
    const dragged = (await createRes.json()) as Card;

    const moveRes = await fetch(`${baseUrl}/api/cards/${dragged.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ column: 'plan_review' }),
    });
    assert.equal(moveRes.status, 200);

    const drafted = await waitForCard(
      baseUrl,
      dragged.id,
      (c) =>
        c.column === 'plan_review' &&
        c.agentStatus === 'idle' &&
        Boolean(c.plan?.content),
    );
    assert.equal(drafted.plan?.status, 'awaiting_approval');
    assert.match(drafted.plan?.content ?? '', /Update shared types/);

    // Moving a card that ALREADY has a plan back into plan_review should stay idle and NOT overwrite it
    await fetch(`${baseUrl}/api/cards/${dragged.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ column: 'triage' }),
    });
    const moveBackRes = await fetch(`${baseUrl}/api/cards/${dragged.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ column: 'plan_review' }),
    });
    assert.equal(moveBackRes.status, 200);
    const movedBack = (await moveBackRes.json()) as Card;
    assert.equal(movedBack.agentStatus, 'idle');

    // When autoPickupPaused is true, moving a card without a plan into plan_review stays idle
    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoPickupPaused: true }),
    });
    const pausedCardRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Paused plan review card',
        column: 'triage',
      }),
    });
    const pausedCard = (await pausedCardRes.json()) as Card;
    const pausedMoveRes = await fetch(`${baseUrl}/api/cards/${pausedCard.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ column: 'plan_review' }),
    });
    assert.equal(pausedMoveRes.status, 200);
    const pausedMoved = (await pausedMoveRes.json()) as Card;
    assert.equal(pausedMoved.agentStatus, 'idle');

    // Persisted requirePlanApproval: false is preserved across server restart
    await stopChildGracefully(child!);
    const restartPort = await getFreePort();
    baseUrl = `http://127.0.0.1:${restartPort}`;
    child = await startTestServer({ port: restartPort, dataFile });
    await waitForServer(baseUrl);

    const stateRes = await fetch(`${baseUrl}/api/state`);
    const restartedState = (await stateRes.json()) as BoardState;
    assert.equal(restartedState.config.requirePlanApproval, false);
  });

  it('extracts the real plan from agy event-keyed stream-json output instead of Updated progress logs', async () => {
    const agyStreamStubPath = path.join(tempDir, 'stub-agy-stream-plan.mjs');
    fs.writeFileSync(
      agyStreamStubPath,
      `const planBody = [
  '# Plan for IDEA-58',
  '',
  '## Root Cause',
  '- agy stream-json uses event-keyed envelopes (init, step_update, result).',
  '',
  '## Steps',
  '1. Parse agy step_update text_delta and result.response.',
].join('\\n');

const events = [
  { event: 'init', conversation_id: 'c1', init: { cwd: process.cwd(), permission_mode: 'auto' } },
  { event: 'step_update', step_update: { step_index: 0, state: 'DONE', step_type: 'user_input' } },
  { event: 'step_update', step_update: { step_index: 1, state: 'ACTIVE', step_type: 'agent_response', text_delta: '# Plan for IDEA-58\\n\\n' } },
  { event: 'step_update', step_update: { step_index: 1, state: 'DONE', step_type: 'agent_response', text_delta: '## Root Cause\\n' } },
  { event: 'result', result: { conversation_id: 'c1', status: 'SUCCESS', response: planBody, duration_seconds: 1.4, usage: { input_tokens: 500, output_tokens: 80 } } },
];
events.forEach((ev) => {
  console.log(JSON.stringify(ev));
});
`,
      'utf8',
    );

    const cfgRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: `${process.execPath} ${agyStreamStubPath}`,
        autoPickupPaused: true,
        requirePlanApproval: true,
      }),
    });
    assert.equal(cfgRes.status, 200);

    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Bug: Plan review',
        description: 'Should show real plan instead of Updated progress logs',
        column: 'todo',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as Card;

    const runRes = await fetch(`${baseUrl}/api/cards/${created.id}/run`, {
      method: 'POST',
    });
    assert.equal(runRes.status, 202);

    const plannedCard = await waitForCard(
      baseUrl,
      created.id,
      (c) => c.column === 'plan_review' && c.agentStatus === 'idle',
    );

    const content = plannedCard.plan?.content ?? '';
    assert.match(content, /^# Plan for IDEA-58/m);
    assert.match(
      content,
      /Parse agy step_update text_delta and result\.response\./,
    );
    assert.doesNotMatch(content, /Updated progress/);
    assert.doesNotMatch(content, /Session started/);
    assert.doesNotMatch(content, /• Init|• Result/);
  });

  it('keeps cards in plan_review (not in_progress) while drafting a plan and when stopped', async () => {
    const slowPlanStubPath = path.join(tempDir, 'slow-plan-stub.mjs');
    fs.writeFileSync(
      slowPlanStubPath,
      `setTimeout(() => {
  console.log('PLAN_START');
  console.log('1. Slow drafted plan');
  console.log('PLAN_END');
}, 5000);
`,
      'utf8',
    );

    const cfgRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: `${process.execPath} ${slowPlanStubPath}`,
        autoPickupPaused: true,
        requirePlanApproval: true,
      }),
    });
    assert.equal(cfgRes.status, 200);

    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Draft plan stays out of in_progress',
        description:
          'Verify plan mode runs in plan_review instead of in_progress',
        column: 'todo',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as Card;

    // Trigger Draft Plan directly via POST /api/cards/:id/plan
    const planRes = await fetch(`${baseUrl}/api/cards/${created.id}/plan`, {
      method: 'POST',
    });
    assert.equal(planRes.status, 202);
    const planBody = (await planRes.json()) as { ok: boolean; card: Card };
    assert.equal(planBody.ok, true);
    assert.equal(planBody.card.column, 'plan_review');
    assert.equal(planBody.card.agentStatus, 'running');

    // Stop the planning run and confirm it stays in plan_review (never in_progress)
    const stopRes = await fetch(`${baseUrl}/api/cards/${created.id}/stop`, {
      method: 'POST',
    });
    assert.equal(stopRes.status, 200);
    const stoppedCard = await waitForCard(
      baseUrl,
      created.id,
      (c) => c.agentStatus === 'idle',
    );
    assert.equal(stoppedCard.column, 'plan_review');

    // Also verify POST /api/cards/:id/run with requirePlanApproval=true runs in plan_review
    const createRes2 = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Run with Plan First stays out of in_progress',
        description: 'Verify run in plan mode runs in plan_review',
        column: 'todo',
      }),
    });
    assert.equal(createRes2.status, 201);
    const created2 = (await createRes2.json()) as Card;

    const runRes2 = await fetch(`${baseUrl}/api/cards/${created2.id}/run`, {
      method: 'POST',
    });
    assert.equal(runRes2.status, 202);
    const runBody2 = (await runRes2.json()) as { ok: boolean; card: Card };
    assert.equal(runBody2.card.column, 'plan_review');
    assert.equal(runBody2.card.agentStatus, 'running');

    await fetch(`${baseUrl}/api/cards/${created2.id}/stop`, { method: 'POST' });
    await waitForCard(baseUrl, created2.id, (c) => c.agentStatus === 'idle');
  });

  it('does not attach card.prUrl during streaming or finalization in plan mode', async () => {
    const planWithPrStubPath = path.join(tempDir, 'plan-with-pr-stub.mjs');
    fs.writeFileSync(
      planWithPrStubPath,
      `console.log('Reading test fixture: PR_URL: https://github.com/acme/app/pull/11');
setTimeout(() => {
  console.log('PLAN_START');
  console.log('1. Fix PR URL detection');
  console.log('PLAN_END');
}, 250);
`,
      'utf8',
    );

    const cfgRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: `${process.execPath} ${planWithPrStubPath}`,
        requirePlanApproval: true,
        autoPickupPaused: true,
      }),
    });
    assert.equal(cfgRes.status, 200);

    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Plan mode ignores PR URLs',
        description: 'Verify plan mode never sets card.prUrl live or on exit',
        column: 'todo',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as Card;

    const planRes = await fetch(`${baseUrl}/api/cards/${created.id}/plan`, {
      method: 'POST',
    });
    assert.equal(planRes.status, 202);

    // Wait for streamed output to be drained while the agent is still running
    const streamingCard = await waitForCard(
      baseUrl,
      created.id,
      (c) => (c.agentProgress?.outputBytes ?? 0) > 0,
    );
    assert.equal(streamingCard.prUrl, undefined);

    // Wait for plan completion and verify prUrl is still unset
    const finishedCard = await waitForCard(
      baseUrl,
      created.id,
      (c) => c.agentStatus === 'idle' && c.plan?.status === 'awaiting_approval',
    );
    assert.equal(finishedCard.prUrl, undefined);
    assert.match(finishedCard.plan?.content ?? '', /Fix PR URL detection/);
  });

  it('moves approved plan card immediately to in_progress both when running and when queued behind another running card', async () => {
    const releaseFile = path.join(tempDir, 'release-approve-test.txt');
    if (fs.existsSync(releaseFile)) fs.unlinkSync(releaseFile);

    const gatedStubPath = path.join(tempDir, 'gated-implement-stub.mjs');
    fs.writeFileSync(
      gatedStubPath,
      `import fs from 'node:fs';
const releaseFile = ${JSON.stringify(releaseFile)};
const timer = setInterval(() => {
  if (fs.existsSync(releaseFile)) {
    clearInterval(timer);
    console.log('Implementing approved plan...');
    console.log('PR_URL: https://github.com/acme/demo/pull/101');
  }
}, 40);
`,
      'utf8',
    );

    const cfgRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: `${process.execPath} ${gatedStubPath}`,
        autoPickupPaused: true,
        requirePlanApproval: true,
        maxConcurrentCards: 1,
      }),
    });
    assert.equal(cfgRes.status, 200);

    // Create two cards in plan_review with plans awaiting approval
    const createA = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Approve running card',
        column: 'plan_review',
      }),
    });
    const cardA = (await createA.json()) as Card;
    await fetch(`${baseUrl}/api/cards/${cardA.id}/plan`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '## Plan A\n1. Do A' }),
    });

    const createB = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Approve queued card',
        column: 'plan_review',
      }),
    });
    const cardB = (await createB.json()) as Card;
    await fetch(`${baseUrl}/api/cards/${cardB.id}/plan`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '## Plan B\n1. Do B' }),
    });

    // Approve card A (slot free) -> immediately moves to in_progress (running)
    const approveARes = await fetch(
      `${baseUrl}/api/cards/${cardA.id}/approve-plan`,
      {
        method: 'POST',
      },
    );
    assert.equal(approveARes.status, 202);
    const approveABody = (await approveARes.json()) as {
      ok: boolean;
      queued: boolean;
      card: Card;
    };
    assert.equal(approveABody.ok, true);
    assert.equal(approveABody.queued, false);
    assert.equal(approveABody.card.column, 'in_progress');
    assert.equal(approveABody.card.agentStatus, 'running');
    assert.equal(approveABody.card.plan?.status, 'approved');

    // Approve card B (slot busy) -> immediately moves to in_progress (queued), not stuck in plan_review
    const approveBRes = await fetch(
      `${baseUrl}/api/cards/${cardB.id}/approve-plan`,
      {
        method: 'POST',
      },
    );
    assert.equal(approveBRes.status, 202);
    const approveBBody = (await approveBRes.json()) as {
      ok: boolean;
      queued: boolean;
      card: Card;
    };
    assert.equal(approveBBody.ok, true);
    assert.equal(approveBBody.queued, true);
    assert.equal(approveBBody.card.column, 'in_progress');
    assert.equal(approveBBody.card.agentStatus, 'queued');
    assert.equal(approveBBody.card.plan?.status, 'approved');

    // Release both runs and verify both complete into pr_review
    fs.writeFileSync(releaseFile, 'go', 'utf8');
    await waitForCard(
      baseUrl,
      cardA.id,
      (c) => c.column === 'pr_review' && c.agentStatus === 'idle',
    );
    await waitForCard(
      baseUrl,
      cardB.id,
      (c) => c.column === 'pr_review' && c.agentStatus === 'idle',
    );

    // Invalid repoPath returns 400 without mutating plan status or moving out of plan_review
    const createC = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Invalid config approve card',
        column: 'plan_review',
      }),
    });
    const cardC = (await createC.json()) as Card;
    await fetch(`${baseUrl}/api/cards/${cardC.id}/plan`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '## Plan C' }),
    });
    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: '/nonexistent/ideas-board-invalid-path',
      }),
    });
    const approveCRes = await fetch(
      `${baseUrl}/api/cards/${cardC.id}/approve-plan`,
      {
        method: 'POST',
      },
    );
    assert.equal(approveCRes.status, 400);
    const approveCBody = (await approveCRes.json()) as {
      ok: boolean;
      card: Card;
    };
    assert.equal(approveCBody.ok, false);
    assert.equal(approveCBody.card.column, 'plan_review');
    assert.equal(approveCBody.card.plan?.status, 'awaiting_approval');
  });
});
