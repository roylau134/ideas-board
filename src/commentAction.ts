import type { Card, Comment } from './types.js';

export interface RecentUserComment {
  cardId: string;
  comment: Comment;
}

/**
 * Returns the user comment that is eligible for the post-comment
 * "Continue with comment" action button, or null if the button should not be shown.
 *
 * The action is ONLY offered directly after the user submits a comment on this card,
 * while the agent is not currently running and has not already posted a follow-up comment.
 */
export function getPendingCommentContinueAction(
  card: Pick<Card, 'id' | 'agentStatus' | 'comments'>,
  recentUserComment: RecentUserComment | null,
): Comment | null {
  if (!recentUserComment) return null;
  if (recentUserComment.cardId !== card.id) return null;
  if (recentUserComment.comment.author !== 'user') return null;
  if (card.agentStatus === 'running') return null;

  const idx = card.comments.findIndex((c) => c.id === recentUserComment.comment.id);
  if (idx !== -1) {
    const hasSubsequentAgentComment = card.comments
      .slice(idx + 1)
      .some((c) => c.author === 'agent');
    if (hasSubsequentAgentComment) return null;
    return card.comments[idx];
  }

  // Handle brief window between POST /api/cards/:id/comments returning 201
  // and the next WebSocket/poll state snapshot arriving.
  const submittedTime = Date.parse(recentUserComment.comment.createdAt);
  if (!Number.isNaN(submittedTime)) {
    const hasNewerAgentComment = card.comments.some((c) => {
      if (c.author !== 'agent') return false;
      const commentTime = Date.parse(c.createdAt);
      return !Number.isNaN(commentTime) && commentTime > submittedTime;
    });
    if (hasNewerAgentComment) return null;
  }

  return recentUserComment.comment;
}
