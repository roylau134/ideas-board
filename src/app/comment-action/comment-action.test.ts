import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Card, Comment } from '../../shared/types.js';

import { getPendingCommentContinueAction } from './comment-action.js';

const makeComment = (
  overrides: Partial<Comment> & { id: string; author: 'user' | 'agent' },
): Comment => {
  return {
    text: 'Sample comment',
    createdAt: '2026-12-28T03:00:00.000Z',
    ...overrides,
  };
};

const makeCard = (overrides?: Partial<Card>): Card => {
  return {
    id: 'card_1',
    title: 'Sample card',
    description: '',
    column: 'pr_review',
    agentStatus: 'idle',
    comments: [],
    createdAt: '2026-12-28T02:00:00.000Z',
    updatedAt: '2026-12-28T02:00:00.000Z',
    ...overrides,
  };
};

describe('getPendingCommentContinueAction', () => {
  it('returns null when user has not directly submitted a comment in this card session', () => {
    const existingUserComment = makeComment({
      id: 'cmt_old',
      author: 'user',
      text: 'Old note',
    });
    const card = makeCard({ comments: [existingUserComment] });

    assert.equal(getPendingCommentContinueAction(card, null), null);
  });

  it('returns null when the recent user comment belongs to a different card', () => {
    const userComment = makeComment({
      id: 'cmt_1',
      author: 'user',
      text: 'Please update tests',
    });
    const card = makeCard({ id: 'card_2', comments: [userComment] });

    assert.equal(
      getPendingCommentContinueAction(card, {
        cardId: 'card_1',
        comment: userComment,
      }),
      null,
    );
  });

  it('returns null if the recent comment is authored by agent', () => {
    const agentComment = makeComment({
      id: 'cmt_agent',
      author: 'agent',
      text: 'Finished!',
    });
    const card = makeCard({ comments: [agentComment] });

    assert.equal(
      getPendingCommentContinueAction(card, {
        cardId: card.id,
        comment: agentComment,
      }),
      null,
    );
  });

  it('returns null when the card is cancelled', () => {
    const userComment = makeComment({
      id: 'cmt_1',
      author: 'user',
      text: 'Note on cancelled card',
    });
    const card = makeCard({ column: 'cancelled', comments: [userComment] });

    assert.equal(
      getPendingCommentContinueAction(card, {
        cardId: card.id,
        comment: userComment,
      }),
      null,
    );
  });

  it('returns null while the card agent is currently running', () => {
    const userComment = makeComment({
      id: 'cmt_1',
      author: 'user',
      text: 'One more tweak',
    });
    const card = makeCard({ agentStatus: 'running', comments: [userComment] });

    assert.equal(
      getPendingCommentContinueAction(card, {
        cardId: card.id,
        comment: userComment,
      }),
      null,
    );
  });

  it('returns the comment immediately after user submission, before and after WS state sync', () => {
    const priorAgent = makeComment({
      id: 'cmt_agent_0',
      author: 'agent',
      text: 'PR ready',
      createdAt: '2026-12-28T02:55:00.000Z',
    });
    const userComment = makeComment({
      id: 'cmt_user_1',
      author: 'user',
      text: 'Please rename the button',
      createdAt: '2026-12-28T03:00:00.000Z',
    });

    // Before WS/poll snapshot includes cmt_user_1
    const preSyncCard = makeCard({ comments: [priorAgent] });
    assert.deepEqual(
      getPendingCommentContinueAction(preSyncCard, {
        cardId: preSyncCard.id,
        comment: userComment,
      }),
      userComment,
    );

    // After WS/poll snapshot includes cmt_user_1
    const syncedCard = makeCard({ comments: [priorAgent, userComment] });
    assert.deepEqual(
      getPendingCommentContinueAction(syncedCard, {
        cardId: syncedCard.id,
        comment: userComment,
      }),
      userComment,
    );

    // Still eligible when card is queued or in error state
    assert.deepEqual(
      getPendingCommentContinueAction(
        makeCard({ agentStatus: 'queued', comments: [userComment] }),
        { cardId: 'card_1', comment: userComment },
      ),
      userComment,
    );
    assert.deepEqual(
      getPendingCommentContinueAction(
        makeCard({ agentStatus: 'error', comments: [userComment] }),
        { cardId: 'card_1', comment: userComment },
      ),
      userComment,
    );
  });

  it('returns null once an agent comment arrives after the user comment', () => {
    const userComment = makeComment({
      id: 'cmt_user_1',
      author: 'user',
      text: 'Fix linting',
      createdAt: '2026-12-28T03:00:00.000Z',
    });
    const agentReply = makeComment({
      id: 'cmt_agent_2',
      author: 'agent',
      text: '🤖 Continuing work from comment...',
      createdAt: '2026-12-28T03:00:05.000Z',
    });

    const cardWithReply = makeCard({
      agentStatus: 'idle',
      comments: [userComment, agentReply],
    });
    assert.equal(
      getPendingCommentContinueAction(cardWithReply, {
        cardId: cardWithReply.id,
        comment: userComment,
      }),
      null,
    );

    // Also hides if a newer agent comment exists before the user comment appears in card.comments
    const preSyncCardWithNewerAgent = makeCard({
      agentStatus: 'idle',
      comments: [agentReply],
    });
    assert.equal(
      getPendingCommentContinueAction(preSyncCardWithNewerAgent, {
        cardId: preSyncCardWithNewerAgent.id,
        comment: userComment,
      }),
      null,
    );
  });
});
