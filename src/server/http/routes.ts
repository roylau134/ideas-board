import type http from 'node:http';
import { isCardOutOfCredit } from '../../shared/credit-error.js';
import {
  DEFAULT_NEW_CARD_COLUMN,
  isTerminalColumn,
  type AgentTaskMode,
  type RunMode,
} from '../../shared/types.js';
import {
  isAutoPickupPaused,
  isCardRunning,
  pauseAutoPickup,
  resumeAutoPickup,
  runAgentForCard,
  scheduleCardIfEligible,
  setAutoPickupPaused,
  stopAgentForCard,
  validateAgentCommand,
  validateAgentRepoPath,
} from '../agent.js';
import {
  extractExplicitPrUrl,
  parseGithubPrUrl,
  syncTracker,
  type SyncOptions,
} from '../pr-sync.js';
import { store } from '../store.js';
import { readBody, sendJson, serveStaticFrontend } from './utils.js';

export interface RouteContext {
  distDir: string;
  syncIntervalMs: number;
  syncOptions: SyncOptions;
  getBoardStatePayload: () => Record<string, unknown>;
}

function triggerCardSyncIfEnabled(ctx: RouteContext, cardId: string): void {
  if (Number.isFinite(ctx.syncIntervalMs) && ctx.syncIntervalMs > 0) {
    void syncTracker.runSync({ ...ctx.syncOptions, cardId });
  }
}

async function handleCardMutationRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  ctx: RouteContext,
): Promise<boolean> {
  const cardMatch = pathname.match(/^\/api\/cards\/([^/]+)$/);
  if (cardMatch) {
    const id = cardMatch[1];
    if (req.method === 'PATCH') {
      const body = await readBody(req);
      const patch: Record<string, unknown> = { ...body };
      let prUrlUpdated = false;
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
        stopAgentForCard(card.id, { reason: 'Agent stopped because card was moved to Done.' });
        if (card.agentStatus === 'out_of_credit') {
          store.updateCard(card.id, { agentStatus: 'idle', creditError: undefined });
        }
      } else if (body.column === 'cancelled') {
        stopAgentForCard(card.id, {
          reason: 'Agent stopped because card was moved to Cancelled.',
        });
        if (card.agentStatus === 'out_of_credit') {
          store.updateCard(card.id, { agentStatus: 'idle', creditError: undefined });
        }
      } else if (body.column) {
        scheduleCardIfEligible(card.id);
      }
      const latestCard = store.getCard(id) ?? card;
      if (
        (prUrlUpdated || (body.column === 'pr_review' && Boolean(latestCard.prUrl))) &&
        !isTerminalColumn(latestCard.column)
      ) {
        triggerCardSyncIfEnabled(ctx, latestCard.id);
      }
      sendJson(res, 200, latestCard);
      return true;
    }

    if (req.method === 'DELETE') {
      stopAgentForCard(id);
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
      const updated = store.updateCard(commentMatch[1], { prUrl: explicitPrUrl });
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
    const result = await syncTracker.runSync({ ...ctx.syncOptions, cardId: id });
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
}

function startCardAgentAction(
  res: http.ServerResponse,
  id: string,
  options: {
    mode?: AgentTaskMode;
    runMode?: RunMode;
    triggerCommentId?: string;
    cancelledError: string;
    fallbackError: string;
    responseExtra?: Record<string, unknown>;
  },
): true {
  const existing = store.getCard(id);
  if (!existing) {
    sendJson(res, 404, { error: 'Card not found' });
    return true;
  }
  if (existing.column === 'cancelled') {
    sendJson(res, 400, {
      ok: false,
      error: options.cancelledError,
      card: existing,
    });
    return true;
  }
  if (isCardRunning(id)) {
    sendJson(res, 409, {
      error: 'Agent is already running for this card',
      card: existing,
    });
    return true;
  }
  void runAgentForCard(id, {
    mode: options.mode,
    runMode: options.runMode,
    triggerCommentId: options.triggerCommentId,
  });
  if (!isCardRunning(id)) {
    const cfg = store.getState().config;
    const error =
      validateAgentRepoPath(cfg.repoPath) ??
      validateAgentCommand(cfg.agentCommand) ??
      options.fallbackError;
    sendJson(res, 400, { ok: false, error, card: store.getCard(id) });
    return true;
  }
  sendJson(res, 202, {
    ok: true,
    ...options.responseExtra,
    card: store.getCard(id),
  });
  return true;
}

async function handleAgentActionRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
): Promise<boolean> {
  const runMatch = pathname.match(/^\/api\/cards\/([^/]+)\/run$/);
  if (runMatch && req.method === 'POST') {
    return startCardAgentAction(res, runMatch[1], {
      runMode: 'run',
      cancelledError: 'Cannot run agent on a cancelled card. Move it out of Cancelled first.',
      fallbackError: 'Failed to start agent',
    });
  }

  const stopMatch = pathname.match(/^\/api\/cards\/([^/]+)\/stop$/);
  if (stopMatch && req.method === 'POST') {
    const id = stopMatch[1];
    if (!store.getCard(id)) {
      sendJson(res, 404, { error: 'Card not found' });
      return true;
    }
    const stopped = stopAgentForCard(id);
    sendJson(res, 200, { ok: true, stopped });
    return true;
  }

  const resolveConflictMatch = pathname.match(/^\/api\/cards\/([^/]+)\/resolve-conflict$/);
  if (resolveConflictMatch && req.method === 'POST') {
    return startCardAgentAction(res, resolveConflictMatch[1], {
      mode: 'resolve_conflict',
      runMode: 'run',
      cancelledError:
        'Cannot resolve conflicts on a cancelled card. Move it out of Cancelled first.',
      fallbackError: 'Failed to start conflict resolution',
      responseExtra: { mode: 'resolve_conflict' },
    });
  }

  const continueMatch = pathname.match(/^\/api\/cards\/([^/]+)\/continue$/);
  if (continueMatch && req.method === 'POST') {
    const id = continueMatch[1];
    const existing = store.getCard(id);
    if (!existing) {
      sendJson(res, 404, { error: 'Card not found' });
      return true;
    }
    if (existing.column === 'cancelled') {
      sendJson(res, 400, {
        ok: false,
        error: 'Cannot continue work on a cancelled card. Move it out of Cancelled first.',
        card: existing,
      });
      return true;
    }
    const body = await readBody(req);
    if (body.commentId !== undefined) {
      if (typeof body.commentId !== 'string' || !body.commentId.trim()) {
        sendJson(res, 400, { error: 'commentId is required' });
        return true;
      }
      const commentId = body.commentId.trim();
      const comment = existing.comments.find((c) => c.id === commentId);
      if (!comment) {
        sendJson(res, 404, { error: 'Comment not found' });
        return true;
      }
      if (comment.author !== 'user') {
        sendJson(res, 400, { error: 'Only user comments can trigger continue' });
        return true;
      }
      return startCardAgentAction(res, id, {
        mode: 'continue',
        runMode: 'run',
        triggerCommentId: comment.id,
        cancelledError:
          'Cannot continue work on a cancelled card. Move it out of Cancelled first.',
        fallbackError: 'Failed to continue work from comment',
        responseExtra: { mode: 'continue', commentId: comment.id },
      });
    }

    if (isCardRunning(id)) {
      sendJson(res, 409, {
        error: 'Agent is already running for this card',
        card: existing,
      });
      return true;
    }

    if (isCardOutOfCredit(existing)) {
      return startCardAgentAction(res, id, {
        runMode: 'continue',
        cancelledError:
          'Cannot continue agent on a cancelled card. Move it out of Cancelled first.',
        fallbackError: 'Failed to continue agent',
        responseExtra: { runMode: 'continue' },
      });
    }

    sendJson(res, 400, { error: 'commentId is required' });
    return true;
  }

  return false;
}

export function createRequestHandler(ctx: RouteContext): http.RequestListener {
  return async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
    const { pathname } = url;

    try {
      if (pathname === '/api/state' && req.method === 'GET') {
        return sendJson(res, 200, ctx.getBoardStatePayload());
      }

      if (pathname === '/api/sync/status' && req.method === 'GET') {
        return sendJson(res, 200, syncTracker.getStatus(store));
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
        return sendJson(res, 200, config);
      }

      if (pathname === '/api/pickup' && req.method === 'POST') {
        const body = await readBody(req);
        if (body.paused !== undefined && typeof body.paused !== 'boolean') {
          return sendJson(res, 400, { error: 'paused must be a boolean' });
        }
        const nextPaused =
          typeof body.paused === 'boolean' ? body.paused : !isAutoPickupPaused();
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
          description: typeof body.description === 'string' ? body.description : '',
          column: typeof body.column === 'string' ? (body.column as never) : DEFAULT_NEW_CARD_COLUMN,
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
}
