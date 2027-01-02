import type { Card, Comment } from '../../shared/types.js';

export interface RecentUserComment {
  cardId: string;
  comment: Comment;
}

/**
 * Returns the user comment that is eligible for the post-comment
 * "Continue with comment" action button, or null if the button should not be shown.
 *
 * The action is ONLY offered directly after the user submits a comment on this card,
 * while the card is not cancelled, the agent is not currently running, and no
 * subsequent agent comment has arrived yet.
 */
export const getPendingCommentContinueAction = (
  card: Pick<Card, 'id' | 'column' | 'agentStatus' | 'comments'>,
  recentUserComment: RecentUserComment | null,
): Comment | null => {
  if (!recentUserComment) return null;
  if (recentUserComment.cardId !== card.id) return null;
  if (recentUserComment.comment.author !== 'user') return null;
  if (card.column === 'cancelled') return null;
  if (card.agentStatus === 'running') return null;

  const idx = card.comments.findIndex(
    (c) => c.id === recentUserComment.comment.id,
  );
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
};
