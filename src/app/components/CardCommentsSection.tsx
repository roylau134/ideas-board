import { useEffect, useState, type RefObject } from 'react';
import { Play, X } from 'lucide-react';
import type { Card, Comment } from '../../shared/types';
import {
  getPendingCommentContinueAction,
  type RecentUserComment,
} from '../comment-action';
import { formatLogTimestamp } from '../date';
import { parseReadableLogBlock } from '../log-format';

interface CardCommentsSectionProps {
  card: Card;
  now: Date;
  commentsRef: RefObject<HTMLDivElement | null>;
  onCardUpdated: (updated: Card) => void;
  onActionError: (error: string | null) => void;
}

export function CardCommentsSection({
  card,
  now,
  commentsRef,
  onCardUpdated,
  onActionError,
}: CardCommentsSectionProps) {
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [recentUserComment, setRecentUserComment] = useState<RecentUserComment | null>(null);
  const [continuing, setContinuing] = useState(false);
  const [rawCommentIds, setRawCommentIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setCommentText('');
    setSubmittingComment(false);
    setRecentUserComment(null);
    setContinuing(false);
    setRawCommentIds({});
  }, [card.id]);

  function toggleRawLog(commentId: string) {
    setRawCommentIds((prev) => ({ ...prev, [commentId]: !prev[commentId] }));
  }

  const pendingContinueComment = getPendingCommentContinueAction(card, recentUserComment);

  async function addComment(e: React.FormEvent) {
    e.preventDefault();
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
  }

  async function continueWithComment() {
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
        onActionError(data.error ?? `Failed to continue with comment (${res.status}).`);
        return;
      }
      setRecentUserComment(null);
    } catch {
      onActionError('Failed to continue with comment.');
    } finally {
      setContinuing(false);
    }
  }

  return (
    <>
      <div className="field">
        <label>Comments &amp; Agent Updates ({card.comments.length})</label>
        <div className="comments" ref={commentsRef}>
          {card.comments.map((c) => {
            const isAgent = c.author === 'agent';
            const showRaw = Boolean(rawCommentIds[c.id]);
            const entries = isAgent && !showRaw ? parseReadableLogBlock(c.text) : null;
            return (
              <div
                key={c.id}
                className={`comment ${isAgent ? 'comment-agent' : ''}`}
              >
                <div className="comment-header">
                  <strong>{isAgent ? '🤖 Agent' : '👤 You'}</strong>
                  <span className="comment-header-meta">
                    {isAgent && (
                      <button
                        type="button"
                        className="comment-raw-toggle"
                        onClick={() => toggleRawLog(c.id)}
                        title={showRaw ? 'Switch to readable log view' : 'Show raw log output'}
                      >
                        {showRaw ? 'Readable' : 'Raw'}
                      </button>
                    )}
                    <time dateTime={c.createdAt} title={new Date(c.createdAt).toLocaleString()}>
                      {formatLogTimestamp(c.createdAt, now)}
                    </time>
                  </span>
                </div>
                {entries ? (
                  <div className="agent-log-list">
                    {entries.map((entry, idx) => (
                      <div
                        key={`${c.id}-${idx}`}
                        className={`agent-log-row agent-log-row-${entry.kind}`}
                        title={entry.raw}
                      >
                        {entry.timestamp && <span className="log-time">{entry.timestamp}</span>}
                        {entry.icon && <span className="log-icon">{entry.icon}</span>}
                        <span className="log-text">{entry.text}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className={isAgent ? 'comment-raw-text' : undefined}>{c.text}</div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <form onSubmit={(e) => void addComment(e)} className="comment-form">
        <input
          className="input"
          placeholder="Leave a comment or feedback for the AI..."
          value={commentText}
          onChange={(e) => setCommentText(e.target.value)}
        />
        <button
          type="submit"
          className="btn btn-primary"
          disabled={submittingComment || !commentText.trim()}
        >
          {submittingComment ? 'Sending...' : 'Send'}
        </button>
      </form>

      {pendingContinueComment && (
        <div className="comment-continue-bar" role="region" aria-label="Continue with comment">
          <span className="comment-continue-label">Comment added</span>
          <div className="comment-continue-actions">
            <button
              type="button"
              className="btn btn-sm btn-continue"
              onClick={() => void continueWithComment()}
              disabled={continuing}
              title="Directly trigger the LLM to continue work with your comment"
            >
              <Play size={12} />
              {continuing ? 'Starting...' : 'Continue with comment'}
            </button>
            <button
              type="button"
              className="comment-continue-dismiss"
              onClick={() => setRecentUserComment(null)}
              title="Dismiss"
              aria-label="Dismiss continue prompt"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
