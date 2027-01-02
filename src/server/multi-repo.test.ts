import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tempDir = fs.mkdtempSync(
  path.join(os.tmpdir(), 'ideas-board-multi-repo-'),
);
const repoAlphaDir = path.join(tempDir, 'repo-alpha');
const repoBetaDir = path.join(tempDir, 'repo-beta');
fs.mkdirSync(repoAlphaDir, { recursive: true });
fs.mkdirSync(repoBetaDir, { recursive: true });

process.env.IDEAS_BOARD_DATA_FILE = path.join(tempDir, 'state.json');
process.env.IDEAS_BOARD_SYNC_INTERVAL_MS = '0';

// Seed a legacy single-repo config file before importing store.
fs.writeFileSync(
  process.env.IDEAS_BOARD_DATA_FILE,
  JSON.stringify(
    {
      config: {
        repoPath: repoAlphaDir,
        repoPrompt: 'Legacy alpha prompt',
        agentCommand: 'agy chat',
        autoPickDelaySec: 5,
        autoPickupPaused: true,
        maxConcurrentCards: 2,
        requirePlanApproval: false,
      },
      cards: [],
      nextCardNumber: 1,
    },
    null,
    2,
  ),
  'utf8',
);

const { store } = await import('./store.js');
const { runAgentForCard, stopAgentForCard } = await import('./agent/agent.js');
const { syncMergedPrs } = await import('./pr-sync/pr-sync.js');
const { createRequestHandler } = await import('./http/routes.js');

describe('Multi-repo server integration', () => {
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    const handler = createRequestHandler({
      distDir: path.join(process.cwd(), 'dist'),
      syncIntervalMs: 0,
      syncOptions: {},
      getBoardStatePayload: () => ({ ...store.getState() }),
    });
    server = http.createServer(handler);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr !== 'string') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    for (const card of store.getState().cards) {
      stopAgentForCard(card.id);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('migrates legacy single-repo state on load and preserves backward-compatible PUT /api/config', async () => {
    const initial = store.getState().config;
    assert.equal(initial.repos?.length, 1);
    assert.equal(initial.defaultRepoId, 'default');
    assert.equal(initial.repos?.[0]?.path, repoAlphaDir);
    assert.equal(initial.repos?.[0]?.prompt, 'Legacy alpha prompt');

    // Legacy PUT /api/config without repos[] updates the default repo entry.
    const res = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: repoAlphaDir,
        repoPrompt: 'Updated alpha prompt',
      }),
    });
    assert.equal(res.status, 200);
    const updated = (await res.json()) as {
      repoPath: string;
      repoPrompt: string;
      repos?: Array<{ id: string; path: string; prompt: string }>;
    };
    assert.equal(updated.repoPath, repoAlphaDir);
    assert.equal(updated.repoPrompt, 'Updated alpha prompt');
    assert.equal(updated.repos?.[0]?.prompt, 'Updated alpha prompt');
  });

  it('persists multiple repos, creates/updates cards with repoId, and runs agents in each repo cwd with its own prompt', async () => {
    // Write a tiny stub CLI that prints its cwd and the prompt it received.
    const stubScript = path.join(tempDir, 'stub-agent.mjs');
    fs.writeFileSync(
      stubScript,
      [
        'import process from "node:process";',
        'const prompt = process.argv.slice(2).join(" ");',
        'console.log("CWD=" + process.cwd());',
        'console.log("HAS_ALPHA=" + prompt.includes("ALPHA_SECRET_PROMPT"));',
        'console.log("HAS_BETA=" + prompt.includes("BETA_SECRET_PROMPT"));',
      ].join('\n'),
      'utf8',
    );

    const cfgRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repos: [
          {
            id: 'alpha',
            name: 'Alpha Repo',
            path: repoAlphaDir,
            prompt: 'ALPHA_SECRET_PROMPT',
          },
          {
            id: 'beta',
            name: 'Beta Repo',
            path: repoBetaDir,
            prompt: 'BETA_SECRET_PROMPT',
          },
        ],
        defaultRepoId: 'alpha',
        agentCommand: `${process.execPath} ${stubScript}`,
        autoPickupPaused: true,
        requirePlanApproval: false,
      }),
    });
    assert.equal(cfgRes.status, 200);

    // Create card for beta repo via REST API.
    const createBetaRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Beta task',
        description: 'Run in beta',
        column: 'todo',
        repoId: 'beta',
      }),
    });
    assert.equal(createBetaRes.status, 201);
    const betaCard = (await createBetaRes.json()) as {
      id: string;
      repoId?: string;
    };
    assert.equal(betaCard.repoId, 'beta');

    // Create card without repoId -> defaults to defaultRepoId ('alpha').
    const createAlphaRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Alpha task',
        description: 'Run in alpha',
        column: 'todo',
      }),
    });
    assert.equal(createAlphaRes.status, 201);
    const alphaCard = (await createAlphaRes.json()) as {
      id: string;
      repoId?: string;
    };
    assert.equal(alphaCard.repoId, 'alpha');

    // Run both cards and verify each executes in its own repo cwd with its own repo prompt.
    await runAgentForCard(alphaCard.id);
    await runAgentForCard(betaCard.id);

    const alphaLogs = (store.getCard(alphaCard.id)?.comments ?? [])
      .map((c) => c.text)
      .join('\n');
    const betaLogs = (store.getCard(betaCard.id)?.comments ?? [])
      .map((c) => c.text)
      .join('\n');

    assert.ok(
      alphaLogs.includes(`CWD=${fs.realpathSync(repoAlphaDir)}`),
      `alpha logs: ${alphaLogs}`,
    );
    assert.ok(alphaLogs.includes('HAS_ALPHA=true'), `alpha logs: ${alphaLogs}`);
    assert.ok(alphaLogs.includes('HAS_BETA=false'), `alpha logs: ${alphaLogs}`);

    assert.ok(
      betaLogs.includes(`CWD=${fs.realpathSync(repoBetaDir)}`),
      `beta logs: ${betaLogs}`,
    );
    assert.ok(betaLogs.includes('HAS_BETA=true'), `beta logs: ${betaLogs}`);
    assert.ok(betaLogs.includes('HAS_ALPHA=false'), `beta logs: ${betaLogs}`);

    // Reassign alpha card to beta via PATCH.
    const patchRes = await fetch(`${baseUrl}/api/cards/${alphaCard.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repoId: 'beta' }),
    });
    assert.equal(patchRes.status, 200);
    const patched = (await patchRes.json()) as { repoId?: string };
    assert.equal(patched.repoId, 'beta');
  });

  it('syncs PRs independently across multiple configured repos (branch discovery + local git fallback)', async () => {
    const cardAlpha = store.createCard({
      title: 'Alpha PR card',
      column: 'pr_review',
      repoId: 'alpha',
    });
    store.addComment(
      cardAlpha.id,
      'agent',
      'Pushed branch `feat/alpha-only` for review.',
    );

    const cardBeta = store.createCard({
      title: 'Beta PR card',
      column: 'pr_review',
      repoId: 'beta',
    });
    store.updateCard(cardBeta.id, {
      prUrl: 'https://github.com/org/repo-beta/pull/42',
    });

    const localFallbackPaths: string[] = [];

    const syncResult = await syncMergedPrs({
      store,
      detectDefaultRepo: async (p) => {
        if (p === repoAlphaDir) return 'org/repo-alpha';
        if (p === repoBetaDir) return 'org/repo-beta';
        return null;
      },
      fetchPrStates: async (ownerRepo) => {
        if (ownerRepo === 'org/repo-alpha') {
          return new Map([
            [
              11,
              {
                number: 11,
                state: 'open',
                headRefName: 'feat/alpha-only',
                mergeable: 'mergeable',
              },
            ],
          ]);
        }
        throw new Error('gh unavailable for beta');
      },
      fetchLocalMerged: async (localPath) => {
        localFallbackPaths.push(localPath);
        if (localPath === repoBetaDir) return new Set([42]);
        return new Set();
      },
    });

    assert.equal(syncResult.checkedRepos, 2);
    assert.equal(
      store.getCard(cardAlpha.id)?.prUrl,
      'https://github.com/org/repo-alpha/pull/11',
    );
    assert.equal(store.getCard(cardBeta.id)?.column, 'done');
    assert.deepEqual(localFallbackPaths, [repoBetaDir]);
  });

  it('persists valid repo color overrides, sanitizes invalid values, and clears overrides back to auto', async () => {
    const putRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repos: [
          {
            id: 'alpha',
            name: 'Alpha Repo',
            path: repoAlphaDir,
            prompt: 'Alpha prompt',
            color: 'emerald',
          },
          {
            id: 'beta',
            name: 'Beta Repo',
            path: repoBetaDir,
            prompt: 'Beta prompt',
            color: '#ABCDEF',
          },
          {
            id: 'gamma',
            name: 'Gamma Repo',
            path: repoAlphaDir,
            prompt: '',
            color: 'not-a-color',
          },
        ],
        defaultRepoId: 'alpha',
      }),
    });
    assert.equal(putRes.status, 200);

    const stateRes = await fetch(`${baseUrl}/api/state`);
    assert.equal(stateRes.status, 200);
    const state = (await stateRes.json()) as {
      config: { repos?: Array<{ id: string; color?: string }> };
    };
    const byId = new Map(
      (state.config.repos ?? []).map((repo) => [repo.id, repo]),
    );
    assert.equal(byId.get('alpha')?.color, 'emerald');
    assert.equal(byId.get('beta')?.color, '#abcdef');
    assert.equal(byId.get('gamma')?.color, undefined);

    // Clearing color returns to auto (undefined).
    const clearRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repos: [
          {
            id: 'alpha',
            name: 'Alpha Repo',
            path: repoAlphaDir,
            prompt: 'Alpha prompt',
          },
          {
            id: 'beta',
            name: 'Beta Repo',
            path: repoBetaDir,
            prompt: 'Beta prompt',
            color: '',
          },
        ],
        defaultRepoId: 'alpha',
      }),
    });
    assert.equal(clearRes.status, 200);
    const cleared = (await clearRes.json()) as {
      repos?: Array<{ id: string; color?: string }>;
    };
    assert.equal(cleared.repos?.[0]?.color, undefined);
    assert.equal(cleared.repos?.[1]?.color, undefined);
  });
});
