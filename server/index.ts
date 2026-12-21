import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { store } from './store.js';
import { cancelScheduledCard, runAgentForCard, scheduleCardIfEligible } from './agent.js';
import { DEFAULT_NEW_CARD_COLUMN } from '../src/types.js';
import { normalizePrUrl } from '../src/pr.js';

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

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
  const { pathname } = url;

  try {
    if (pathname === '/api/state' && req.method === 'GET') {
      return sendJson(res, 200, store.getState());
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
        const patch: Record<string, unknown> = { ...body };
        if ('prUrl' in patch) {
          if (patch.prUrl === null || patch.prUrl === '') {
            patch.prUrl = undefined;
          } else if (typeof patch.prUrl === 'string') {
            const normalized = normalizePrUrl(patch.prUrl);
            if (!normalized) {
              return sendJson(res, 400, { error: 'prUrl must be a valid http(s) URL' });
            }
            patch.prUrl = normalized;
          } else {
            return sendJson(res, 400, { error: 'prUrl must be a string or null' });
          }
        }
        const card = store.updateCard(id, patch);
        if (!card) return sendJson(res, 404, { error: 'Card not found' });
        if (body.column) scheduleCardIfEligible(card.id);
        return sendJson(res, 200, card);
      }
      if (req.method === 'DELETE') {
        cancelScheduledCard(id);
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
      const comment = store.addComment(commentMatch[1], 'user', body.text.trim());
      if (!comment) return sendJson(res, 404, { error: 'Card not found' });
      return sendJson(res, 201, comment);
    }

    const runMatch = pathname.match(/^\/api\/cards\/([^/]+)\/run$/);
    if (runMatch && req.method === 'POST') {
      void runAgentForCard(runMatch[1]);
      return sendJson(res, 202, { ok: true });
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
  ws.send(JSON.stringify({ type: 'state', data: store.getState() }));
});

store.subscribe((state) => {
  const payload = JSON.stringify({ type: 'state', data: state });
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      client.send(payload);
    }
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`IDEAS.md board running at http://127.0.0.1:${PORT}`);
});
