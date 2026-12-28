import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { store } from './store.js';
import {
  isCardRunning,
  runAgentForCard,
  scheduleCardIfEligible,
  stopAgentForCard,
} from './agent.js';
import { createSyncScheduler, parseGithubPrUrl, syncTracker } from './pr-sync.js';
import { AUTO_REFRESH_INTERVAL_MS, DEFAULT_NEW_CARD_COLUMN } from '../src/types.js';
import { extractExplicitPrUrl, normalizePrUrl } from '../src/pr.js';
import type { CardUpdatePatch } from './store.js';

const PORT = Number(process.env.PORT ?? 4173);
const DIST_DIR = path.join(process.cwd(), 'dist');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function sendJson(res: http.ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(chunk as Buffer);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

function getBoardStatePayload() {
  return {
    ...store.getState(),
    syncStatus: syncTracker.getStatus(store),
  };
}

const syncOptions = {
  store,
  onBeforeMarkDone: (id: string) => {
    stopAgentForCard(id, { reason: 'Agent stopped because PR was merged.' });
  },
};

const syncIntervalMs =
  process.env.IDEAS_BOARD_SYNC_INTERVAL_MS !== undefined
    ? Number(process.env.IDEAS_BOARD_SYNC_INTERVAL_MS)
    : AUTO_REFRESH_INTERVAL_MS;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
  const { pathname } = url;

  try {
    if (pathname === '/api/state' && req.method === 'GET') {
      return sendJson(res, 200, getBoardStatePayload());
    }

    if (pathname === '/api/sync/status' && req.method === 'GET') {
      return sendJson(res, 200, syncTracker.getStatus(store));
    }

    if (pathname === '/api/config' && req.method === 'PUT') {
      const body = await readBody(req);
      const config = store.updateConfig(body);
      return sendJson(res, 200, config);
    }

    if (pathname === '/api/cards' && req.method === 'POST') {
      const body = await readBody(req);
      if (typeof body.title !== 'string' || !body.title.trim()) {
        return sendJson(res, 400, { error: 'title is required' });
      }
      const card = store.createCard({
        title: body.title,
        description: typeof body.description === 'string' ? body.description : '',
        column: typeof body.column === 'string' ? (body.column as never) : DEFAULT_NEW_CARD_COLUMN,
      });
      scheduleCardIfEligible(card.id, { promoteFromTriage: true });
      return sendJson(res, 201, card);
    }

    const cardMatch = pathname.match(/^\/api\/cards\/([^/]+)$/);
    if (cardMatch) {
      const id = cardMatch[1];
      if (req.method === 'PATCH') {
        const body = await readBody(req);
        const patch: CardUpdatePatch = {};
        let prUrlUpdated = false;
        if (typeof body.title === 'string') patch.title = body.title;
        if (typeof body.description === 'string') patch.description = body.description;
        if (typeof body.column === 'string') patch.column = body.column as never;
        if (typeof body.agentStatus === 'string') patch.agentStatus = body.agentStatus as never;
        if ('prUrl' in body && body.prUrl !== undefined) {
          if (body.prUrl === null || (typeof body.prUrl === 'string' && !body.prUrl.trim())) {
            patch.prUrl = null;
          } else if (typeof body.prUrl === 'string') {
            const normalized = normalizePrUrl(body.prUrl);
            if (!normalized) {
              return sendJson(res, 400, { error: 'Invalid PR URL' });
            }
            patch.prUrl = normalized;
            prUrlUpdated = Boolean(parseGithubPrUrl(normalized));
          } else {
            return sendJson(res, 400, { error: 'Invalid PR URL' });
          }
        }
        const card = store.updateCard(id, patch);
        if (!card) return sendJson(res, 404, { error: 'Card not found' });
        if (patch.column === 'done') {
          stopAgentForCard(card.id, { reason: 'Agent stopped because card was moved to Done.' });
        } else if (patch.column) {
          scheduleCardIfEligible(card.id);
        }
        if (
          prUrlUpdated &&
          card.column !== 'done' &&
          Number.isFinite(syncIntervalMs) &&
          syncIntervalMs > 0
        ) {
          void syncTracker.runSync(syncOptions);
        }
        return sendJson(res, 200, card);
      }
      if (req.method === 'DELETE') {
        stopAgentForCard(id);
        const ok = store.deleteCard(id);
        return sendJson(res, ok ? 200 : 404, { ok });
      }
    }

    const commentMatch = pathname.match(/^\/api\/cards\/([^/]+)\/comments$/);
    if (commentMatch && req.method === 'POST') {
      const body = await readBody(req);
      if (typeof body.text !== 'string' || !body.text.trim()) {
        return sendJson(res, 400, { error: 'text is required' });
      }
      const trimmedText = body.text.trim();
      const comment = store.addComment(commentMatch[1], 'user', trimmedText);
      if (!comment) return sendJson(res, 404, { error: 'Card not found' });
      const explicitPrUrl = extractExplicitPrUrl(trimmedText);
      if (explicitPrUrl) {
        const updatedCard = store.updateCard(commentMatch[1], { prUrl: explicitPrUrl });
        if (
          updatedCard &&
          updatedCard.column !== 'done' &&
          parseGithubPrUrl(explicitPrUrl) &&
          Number.isFinite(syncIntervalMs) &&
          syncIntervalMs > 0
        ) {
          void syncTracker.runSync(syncOptions);
        }
      }
      return sendJson(res, 201, comment);
    }

    const runMatch = pathname.match(/^\/api\/cards\/([^/]+)\/run$/);
    if (runMatch && req.method === 'POST') {
      void runAgentForCard(runMatch[1]);
      return sendJson(res, 202, { ok: true });
    }

    const stopMatch = pathname.match(/^\/api\/cards\/([^/]+)\/stop$/);
    if (stopMatch && req.method === 'POST') {
      const id = stopMatch[1];
      if (!store.getCard(id)) return sendJson(res, 404, { error: 'Card not found' });
      const stopped = stopAgentForCard(id);
      return sendJson(res, 200, { ok: true, stopped });
    }

    if (pathname === '/api/sync' && req.method === 'POST') {
      const result = await syncTracker.runSync(syncOptions);
      return sendJson(res, 200, {
        ok: true,
        ...result,
        syncStatus: syncTracker.getStatus(store),
        state: getBoardStatePayload(),
      });
    }

    const resolveConflictMatch = pathname.match(/^\/api\/cards\/([^/]+)\/resolve-conflict$/);
    if (resolveConflictMatch && req.method === 'POST') {
      const id = resolveConflictMatch[1];
      if (!store.getCard(id)) {
        return sendJson(res, 404, { error: 'Card not found' });
      }
      if (isCardRunning(id)) {
        return sendJson(res, 409, { error: 'Agent is already running for this card' });
      }
      void runAgentForCard(id, { mode: 'resolve_conflict' });
      return sendJson(res, 202, { ok: true, mode: 'resolve_conflict' });
    }

    // Serve static frontend from dist/
    const filePath = path.join(DIST_DIR, pathname === '/' ? 'index.html' : pathname);
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    const indexHtml = path.join(DIST_DIR, 'index.html');
    if (fs.existsSync(indexHtml)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      fs.createReadStream(indexHtml).pipe(res);
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error(err);
    sendJson(res, 500, { error: 'Internal server error' });
  }
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'state', data: getBoardStatePayload() }));
});

store.subscribe(() => {
  const payload = JSON.stringify({ type: 'state', data: getBoardStatePayload() });
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      client.send(payload);
    }
  }
});

syncTracker.subscribe((syncStatus) => {
  const payload = JSON.stringify({ type: 'sync', data: syncStatus });
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      client.send(payload);
    }
  }
});

const syncScheduler = createSyncScheduler({
  intervalMs: syncIntervalMs,
  tracker: syncTracker,
  syncOptions,
});
server.on('close', () => syncScheduler.stop());

server.listen(PORT, '127.0.0.1', () => {
  console.log(`IDEAS.md board running at http://127.0.0.1:${PORT}`);
});
