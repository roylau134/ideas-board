import { Box } from 'braid-design-system';
import { MessageSquare, Play, X } from 'lucide-react';
import { useState, type KeyboardEvent, type RefObject } from 'react';

import type { Card, Comment } from '../../../shared/types';
import {
  getPendingCommentContinueAction,
  type RecentUserComment,
} from '../../comment-action/comment-action';
import {
  filterComments,
  getCommentCounts,
  type CommentFilter,
} from '../../comment-format/comment-format';
import { cx } from '../../styles/cx';

import { CardCommentItem } from './CardCommentItem';

import * as baseStyles from '../../styles/base.css';
import * as modalStyles from '../../styles/modal.css';
import * as detailStyles from './CardCommentsSection.css';

interface CardCommentsSectionProps {
  card: Card;
  now: Date;
  commentsRef: RefObject<HTMLDivElement | null>;
  onCardUpdated: (updated: Card) => void;
  onActionError: (error: string | null) => void;
}

export const CardCommentsSection = ({
  card,
  now,
  commentsRef,
  onCardUpdated,
  onActionError,
}: CardCommentsSectionProps) => {
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [recentUserComment, setRecentUserComment] =
    useState<RecentUserComment | null>(null);
  const [continuing, setContinuing] = useState(false);
  const [rawCommentIds, setRawCommentIds] = useState<Record<string, boolean>>(
    {},
  );
  const [filter, setFilter] = useState<CommentFilter>('all');

  const toggleRawLog = (commentId: string) => {
    setRawCommentIds((prev) => ({ ...prev, [commentId]: !prev[commentId] }));
  };

  const pendingContinueComment = getPendingCommentContinueAction(
    card,
    recentUserComment,
  );
  const counts = getCommentCounts(card.comments);
  const visibleComments = filterComments(card.comments, filter);

  const submitComment = async () => {
    const trimmed = commentText.trim();
    if (!trimmed || submittingComment) return;
    onActionError(null);
    setSubmittingComment(true);
    try {
      const res = await fetch(`/api/cards/${card.id}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        onActionError(data.error ?? `Failed to add comment (${res.status}).`);
        return;
      }
      const created = (await res.json()) as Comment;
      setCommentText('');
      if (created.author === 'user') {
        setRecentUserComment({ cardId: card.id, comment: created });
      }
      window.requestAnimationFrame(() => {
        if (commentsRef.current) {
          commentsRef.current.scrollTop = commentsRef.current.scrollHeight;
        }
      });
    } catch {
      onActionError('Failed to add comment.');
    } finally {
      setSubmittingComment(false);
    }
  };

  const addComment = (e: React.FormEvent) => {
    e.preventDefault();
    void submitComment();
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void submitComment();
    }
  };

  const continueWithComment = async () => {
    if (!pendingContinueComment || continuing) return;
    onActionError(null);
    setContinuing(true);
    try {
      const res = await fetch(`/api/cards/${card.id}/continue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commentId: pendingContinueComment.id }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        card?: Card;
      };
      if (data.card) {
        onCardUpdated(data.card);
      }
      if (!res.ok) {
        onActionError(
          data.error ?? `Failed to continue with comment (${res.status}).`,
        );
        return;
      }
      setRecentUserComment(null);
    } catch {
      onActionError('Failed to continue with comment.');
    } finally {
      setContinuing(false);
    }
  };

  return (
    <>
      <Box className={detailStyles.jiraCommentsHeader}>
        <Box component="span" className={detailStyles.jiraCommentsTitle}>
          <MessageSquare size={15} />
          Activity ({counts.all})
        </Box>
        <Box
          className={detailStyles.jiraCommentsTabs}
          data-testid="jira-comments-tabs"
          role="tablist"
          aria-label="Filter activity"
        >
          {(
            [
              { id: 'all', label: 'All', count: counts.all },
              { id: 'user', label: 'Comments', count: counts.user },
              { id: 'agent', label: 'Agent', count: counts.agent },
              { id: 'system', label: 'Server', count: counts.system },
            ] as const
          ).map((tab) => (
            <Box
              component="button"
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              className={cx(
                detailStyles.jiraTabBtn,
                filter === tab.id && detailStyles.jiraTabBtnActive,
              )}
              onClick={() => setFilter(tab.id)}
            >
              {tab.label}
              <Box component="span" className={detailStyles.jiraTabCount}>
                {tab.count}
              </Box>
            </Box>
          ))}
        </Box>
      </Box>

      <Box
        className={detailStyles.jiraCommentsList}
        data-testid="comments-list"
        ref={commentsRef}
      >
        {visibleComments.length === 0 ? (
          <Box className={detailStyles.jiraCommentsEmpty}>
            {counts.all === 0
              ? 'No comments or agent updates yet.'
              : `No ${filter === 'user' ? 'user comments' : filter === 'system' ? 'server updates' : 'agent updates'} yet.`}
          </Box>
        ) : (
          visibleComments.map((c) => (
            <CardCommentItem
              key={c.id}
              comment={c}
              now={now}
              showRaw={Boolean(rawCommentIds[c.id])}
              onToggleRaw={toggleRawLog}
            />
          ))
        )}
      </Box>

      <Box className={detailStyles.jiraCommentComposer}>
        <Box
          component="form"
          onSubmit={addComment}
          className={detailStyles.jiraCommentForm}
        >
          <Box
            component="textarea"
            className={cx(
              modalStyles.textarea,
              detailStyles.jiraCommentTextarea,
            )}
            placeholder="Leave a comment or feedback for the AI..."
            value={commentText}
            onChange={(e) =>
              setCommentText((e.currentTarget as HTMLTextAreaElement).value)
            }
            onKeyDown={handleComposerKeyDown}
          />
          <Box className={detailStyles.jiraCommentFormFooter}>
            <Box component="span" className={detailStyles.jiraCommentHint}>
              Markdown supported · ⌘/Ctrl + Enter to send
            </Box>
            <Box
              component="button"
              type="submit"
              className={cx(baseStyles.btn, baseStyles.btnPrimary)}
              disabled={submittingComment || !commentText.trim()}
            >
              {submittingComment ? 'Sending...' : 'Send'}
            </Box>
          </Box>
        </Box>

        {pendingContinueComment && (
          <Box
            className={detailStyles.commentContinueBar}
            data-testid="comment-continue-bar"
            role="region"
            aria-label="Continue with comment"
          >
            <Box component="span" className={detailStyles.commentContinueLabel}>
              Comment added
            </Box>
            <Box className={detailStyles.commentContinueActions}>
              <Box
                component="button"
                type="button"
                className={cx(
                  baseStyles.btn,
                  baseStyles.btnSm,
                  baseStyles.btnContinue,
                  detailStyles.commentContinueBtn,
                )}
                onClick={() => void continueWithComment()}
                disabled={continuing}
                title="Directly trigger the LLM to continue work with your comment"
              >
                <Play size={12} />
                {continuing ? 'Starting...' : 'Continue with comment'}
              </Box>
              <Box
                component="button"
                type="button"
                className={detailStyles.commentContinueDismiss}
                onClick={() => setRecentUserComment(null)}
                title="Dismiss"
                aria-label="Dismiss continue prompt"
              >
                <X size={13} />
              </Box>
            </Box>
          </Box>
        )}
      </Box>
    </>
  );
};
