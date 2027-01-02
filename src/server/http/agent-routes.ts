import type http from 'node:http';

import { isCardOutOfCredit } from '../../shared/credit-error/credit-error.js';
import { resolveCardRepo } from '../../shared/repos/repos.js';
import type { AgentTaskMode, RunMode } from '../../shared/types.js';
import {
  isCardQueued,
  isCardRunning,
  runAgentForCard,
  stopAgentForCard,
  validateAgentCommand,
  validateAgentRepoPath,
} from '../agent/agent.js';
import { store } from '../store.js';

import { readBody, sendJson } from './utils.js';

const startCardAgentAction = (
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
): true => {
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
  if (!isCardRunning(id) && !isCardQueued(id)) {
    const cfg = store.getState().config;
    const latestCard = store.getCard(id) ?? existing;
    const cardRepo = resolveCardRepo(latestCard, cfg);
    const error =
      validateAgentRepoPath(cardRepo.path) ??
      validateAgentCommand(cfg.agentCommand) ??
      options.fallbackError;
    sendJson(res, 400, { ok: false, error, card: latestCard });
    return true;
  }
  sendJson(res, 202, {
    ok: true,
    ...options.responseExtra,
    queued: !isCardRunning(id),
    card: store.getCard(id),
  });
  return true;
};

export const handleAgentActionRoutes = async (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
): Promise<boolean> => {
  const runMatch = pathname.match(/^\/api\/cards\/([^/]+)\/run$/);
  if (runMatch && req.method === 'POST') {
    return startCardAgentAction(res, runMatch[1], {
      runMode: 'run',
      cancelledError:
        'Cannot run agent on a cancelled card. Move it out of Cancelled first.',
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

  const planMatch = pathname.match(/^\/api\/cards\/([^/]+)\/plan$/);
  if (planMatch && req.method === 'POST') {
    return startCardAgentAction(res, planMatch[1], {
      mode: 'plan',
      runMode: 'run',
      cancelledError:
        'Cannot draft a plan on a cancelled card. Move it out of Cancelled first.',
      fallbackError: 'Failed to start planning',
      responseExtra: { mode: 'plan' },
    });
  }

  if (planMatch && req.method === 'PUT') {
    const id = planMatch[1];
    const existing = store.getCard(id);
    if (!existing) {
      sendJson(res, 404, { error: 'Card not found' });
      return true;
    }
    if (existing.column === 'cancelled') {
      sendJson(res, 400, {
        ok: false,
        error:
          'Cannot edit plan on a cancelled card. Move it out of Cancelled first.',
        card: existing,
      });
      return true;
    }
    const body = await readBody(req);
    if (typeof body.content !== 'string') {
      sendJson(res, 400, { error: 'content must be a string' });
      return true;
    }
    const nowIso = new Date().toISOString();
    const updated = store.updateCard(id, {
      plan: {
        content: body.content,
        status: existing.plan?.status ?? 'awaiting_approval',
        generatedAt: existing.plan?.generatedAt ?? nowIso,
        updatedAt: nowIso,
        ...(existing.plan?.approvedAt
          ? { approvedAt: existing.plan.approvedAt }
          : {}),
      },
    });
    sendJson(res, 200, { ok: true, card: updated });
    return true;
  }

  const approvePlanMatch = pathname.match(
    /^\/api\/cards\/([^/]+)\/approve-plan$/,
  );
  if (approvePlanMatch && req.method === 'POST') {
    const id = approvePlanMatch[1];
    const existing = store.getCard(id);
    if (!existing) {
      sendJson(res, 404, { error: 'Card not found' });
      return true;
    }
    if (existing.column === 'cancelled') {
      sendJson(res, 400, {
        ok: false,
        error:
          'Cannot approve plan on a cancelled card. Move it out of Cancelled first.',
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
    const cfg = store.getState().config;
    const validationError =
      validateAgentRepoPath(cfg.repoPath) ??
      validateAgentCommand(cfg.agentCommand);
    if (validationError) {
      sendJson(res, 400, { ok: false, error: validationError, card: existing });
      return true;
    }
    const nowIso = new Date().toISOString();
    if (existing.plan) {
      store.updateCard(id, {
        plan: {
          ...existing.plan,
          status: 'approved',
          approvedAt: nowIso,
        },
      });
    }
    store.addComment(
      id,
      'user',
      '✅ Plan approved. Proceeding to implementation.',
    );
    return startCardAgentAction(res, id, {
      mode: 'implement',
      runMode: 'run',
      cancelledError:
        'Cannot approve plan on a cancelled card. Move it out of Cancelled first.',
      fallbackError: 'Failed to start implementation after plan approval',
      responseExtra: { mode: 'implement', planApproved: true },
    });
  }

  const resolveConflictMatch = pathname.match(
    /^\/api\/cards\/([^/]+)\/resolve-conflict$/,
  );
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
        error:
          'Cannot continue work on a cancelled card. Move it out of Cancelled first.',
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
        sendJson(res, 400, {
          error: 'Only user comments can trigger continue',
        });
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
};
