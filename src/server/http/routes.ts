import type http from 'node:http';

import {
  DEFAULT_NEW_CARD_COLUMN,
  isTerminalColumn,
} from '../../shared/types.js';
import {
  drainQueue,
  isAutoPickupPaused,
  pauseAutoPickup,
  resumeAutoPickup,
  scheduleCardIfEligible,
  setAutoPickupPaused,
  stopAgentForCard,
} from '../agent/agent.js';
import { fetchCliArgs } from '../cli-args/cli-args.js';
import { scanAndStoreLocalModels } from '../models/models.js';
import {
  extractExplicitPrUrl,
  parseGithubPrUrl,
  syncTracker,
  type SyncOptions,
} from '../pr-sync/pr-sync.js';
import { store } from '../store.js';

import { handleAgentActionRoutes } from './agent-routes.js';
import { handleAttachmentRoutes } from './attachments.js';
import { readBody, sendJson, serveStaticFrontend } from './utils.js';

export interface RouteContext {
  distDir: string;
  syncIntervalMs: number;
  syncOptions: SyncOptions;
  getBoardStatePayload: () => Record<string, unknown>;
}

const triggerCardSyncIfEnabled = (ctx: RouteContext, cardId: string): void => {
  if (Number.isFinite(ctx.syncIntervalMs) && ctx.syncIntervalMs > 0) {
    void syncTracker.runSync({ ...ctx.syncOptions, cardId });
  }
};

const handleCardMutationRoutes = async (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  ctx: RouteContext,
): Promise<boolean> => {
  const cardMatch = pathname.match(/^\/api\/cards\/([^/]+)$/);
  if (cardMatch) {
    const id = decodeURIComponent(cardMatch[1]);
    if (req.method === 'GET') {
      const card = store.getCard(id);
      if (!card) {
        sendJson(res, 404, { error: 'Card not found' });
        return true;
      }
      sendJson(res, 200, card);
      return true;
    }

    if (req.method === 'PATCH') {
      const body = await readBody(req);
      const patch: Record<string, unknown> = { ...body };
      let prUrlUpdated = false;
      if (typeof body.repoId === 'string') {
        const trimmedRepoId = body.repoId.trim();
        patch.repoId = trimmedRepoId || undefined;
      }
      if (typeof body.prUrl === 'string') {
        const trimmed = body.prUrl.trim();
        if (!trimmed) {
          patch.prUrl = undefined;
        } else {
          const parsed = parseGithubPrUrl(trimmed);
          patch.prUrl = parsed ? parsed.canonicalUrl : trimmed;
          prUrlUpdated = Boolean(parsed);
        }
      }
      const card = store.updateCard(id, patch);
      if (!card) {
        sendJson(res, 404, { error: 'Card not found' });
        return true;
      }
      if (body.column === 'done') {
        stopAgentForCard(card.id, {
          reason: 'Agent stopped because card was moved to Done.',
        });
        if (card.agentStatus === 'out_of_credit') {
          store.updateCard(card.id, {
            agentStatus: 'idle',
            creditError: undefined,
          });
        }
      } else if (body.column === 'cancelled') {
        stopAgentForCard(card.id, {
          reason: 'Agent stopped because card was moved to Cancelled.',
        });
        if (card.agentStatus === 'out_of_credit') {
          store.updateCard(card.id, {
            agentStatus: 'idle',
            creditError: undefined,
          });
        }
      } else if (body.column) {
        scheduleCardIfEligible(card.id);
      }
      const latestCard = store.getCard(id) ?? card;
      if (
        (prUrlUpdated ||
          (body.column === 'pr_review' && Boolean(latestCard.prUrl))) &&
        !isTerminalColumn(latestCard.column)
      ) {
        triggerCardSyncIfEnabled(ctx, latestCard.id);
      }
      sendJson(res, 200, latestCard);
      return true;
    }

    if (req.method === 'DELETE') {
      const target = store.getCard(id);
      if (target) {
        stopAgentForCard(target.id);
      }
      const ok = store.deleteCard(id);
      sendJson(res, ok ? 200 : 404, { ok });
      return true;
    }
  }

  const commentMatch = pathname.match(/^\/api\/cards\/([^/]+)\/comments$/);
  if (commentMatch && req.method === 'POST') {
    const body = await readBody(req);
    if (typeof body.text !== 'string' || !body.text.trim()) {
      sendJson(res, 400, { error: 'text is required' });
      return true;
    }
    const trimmedText = body.text.trim();
    const comment = store.addComment(commentMatch[1], 'user', trimmedText);
    if (!comment) {
      sendJson(res, 404, { error: 'Card not found' });
      return true;
    }
    const explicitPrUrl = extractExplicitPrUrl(trimmedText);
    if (explicitPrUrl) {
      const updated = store.updateCard(commentMatch[1], {
        prUrl: explicitPrUrl,
      });
      if (updated && !isTerminalColumn(updated.column)) {
        triggerCardSyncIfEnabled(ctx, updated.id);
      }
    }
    sendJson(res, 201, comment);
    return true;
  }

  const cardSyncMatch = pathname.match(/^\/api\/cards\/([^/]+)\/sync$/);
  if (cardSyncMatch && req.method === 'POST') {
    const id = cardSyncMatch[1];
    if (!store.getCard(id)) {
      sendJson(res, 404, { error: 'Card not found' });
      return true;
    }
    const result = await syncTracker.runSync({
      ...ctx.syncOptions,
      cardId: id,
    });
    sendJson(res, 200, {
      ok: true,
      ...result,
      card: store.getCard(id),
      syncStatus: syncTracker.getStatus(store),
      state: ctx.getBoardStatePayload(),
    });
    return true;
  }

  return false;
};

export const createRequestHandler = (
  ctx: RouteContext,
): http.RequestListener => {
  return async (req, res) => {
    const url = new URL(
      req.url ?? '/',
      `http://${req.headers.host ?? '127.0.0.1'}`,
    );
    const { pathname } = url;

    try {
      if (pathname === '/api/state' && req.method === 'GET') {
        return sendJson(res, 200, ctx.getBoardStatePayload());
      }

      if (pathname === '/api/sync/status' && req.method === 'GET') {
        return sendJson(res, 200, syncTracker.getStatus(store));
      }

      if (pathname === '/api/cli-args' && req.method === 'GET') {
        const agentCommand =
          url.searchParams.get('agentCommand') ??
          store.getState().config.agentCommand;
        const refresh =
          url.searchParams.get('refresh') === '1' ||
          url.searchParams.get('refresh') === 'true';
        const result = await fetchCliArgs({ agentCommand, refresh });
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/models' && req.method === 'GET') {
        if (
          url.searchParams.get('scan') === '1' ||
          url.searchParams.get('scan') === 'true'
        ) {
          const agentCommand =
            url.searchParams.get('agentCommand') ?? undefined;
          const localModels = await scanAndStoreLocalModels({ agentCommand });
          return sendJson(res, 200, localModels);
        }
        return sendJson(
          res,
          200,
          store.getState().localModels ?? { models: [], scannedAt: null },
        );
      }

      if (pathname === '/api/models/scan' && req.method === 'POST') {
        const body = await readBody(req);
        const agentCommand =
          typeof body.agentCommand === 'string' ? body.agentCommand : undefined;
        const localModels = await scanAndStoreLocalModels({ agentCommand });
        return sendJson(res, 200, {
          ok: true,
          localModels,
          state: ctx.getBoardStatePayload(),
        });
      }

      if (pathname === '/api/config' && req.method === 'PUT') {
        const body = await readBody(req);
        const prevPaused = isAutoPickupPaused();
        const config = store.updateConfig(body);
        const nextPaused = Boolean(config.autoPickupPaused);
        if (nextPaused && !prevPaused) {
          pauseAutoPickup();
        } else if (!nextPaused && prevPaused) {
          resumeAutoPickup();
        }
        drainQueue();
        return sendJson(res, 200, config);
      }

      if (pathname === '/api/pickup' && req.method === 'POST') {
        const body = await readBody(req);
        if (body.paused !== undefined && typeof body.paused !== 'boolean') {
          return sendJson(res, 400, { error: 'paused must be a boolean' });
        }
        const nextPaused =
          typeof body.paused === 'boolean'
            ? body.paused
            : !isAutoPickupPaused();
        const result = setAutoPickupPaused(nextPaused);
        return sendJson(res, 200, { ok: true, ...result });
      }

      if (pathname === '/api/cards' && req.method === 'POST') {
        const body = await readBody(req);
        if (typeof body.title !== 'string' || !body.title.trim()) {
          return sendJson(res, 400, { error: 'title is required' });
        }
        const card = store.createCard({
          title: body.title,
          description:
            typeof body.description === 'string' ? body.description : '',
          column:
            typeof body.column === 'string'
              ? (body.column as never)
              : DEFAULT_NEW_CARD_COLUMN,
          repoId:
            typeof body.repoId === 'string' && body.repoId.trim()
              ? body.repoId.trim()
              : undefined,
        });
        scheduleCardIfEligible(card.id, { promoteFromTriage: true });
        return sendJson(res, 201, card);
      }

      if (pathname === '/api/sync' && req.method === 'POST') {
        const result = await syncTracker.runSync(ctx.syncOptions);
        return sendJson(res, 200, {
          ok: true,
          ...result,
          syncStatus: syncTracker.getStatus(store),
          state: ctx.getBoardStatePayload(),
        });
      }

      if (await handleCardMutationRoutes(req, res, pathname, ctx)) {
        return;
      }

      if (await handleAttachmentRoutes(req, res, pathname)) {
        return;
      }

      if (await handleAgentActionRoutes(req, res, pathname)) {
        return;
      }

      if (serveStaticFrontend(ctx.distDir, pathname, res)) {
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      console.error(err);
      sendJson(res, 500, { error: 'Internal server error' });
    }
  };
};
