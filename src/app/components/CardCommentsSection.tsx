import { Bot, MessageSquare, Play, Server, User, X } from 'lucide-react';
import { useState, type KeyboardEvent, type RefObject } from 'react';

import type { Card, Comment } from '../../shared/types';
import {
  getPendingCommentContinueAction,
  type RecentUserComment,
} from '../comment-action/comment-action';
import {
  filterComments,
  getCommentCounts,
  segmentAgentComment,
  type CommentFilter,
} from '../comment-format/comment-format';
import { formatLogTimestamp } from '../date/date';

import { MarkdownRenderer } from './MarkdownRenderer';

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
  const [recentUserComment, setRecentUserComment] =
    useState<RecentUserComment | null>(null);
  const [continuing, setContinuing] = useState(false);
  const [rawCommentIds, setRawCommentIds] = useState<Record<string, boolean>>(
    {},
  );
  const [filter, setFilter] = useState<CommentFilter>('all');

  function toggleRawLog(commentId: string) {
    setRawCommentIds((prev) => ({ ...prev, [commentId]: !prev[commentId] }));
  }

  const pendingContinueComment = getPendingCommentContinueAction(
    card,
    recentUserComment,
  );
  const counts = getCommentCounts(card.comments);
  const visibleComments = filterComments(card.comments, filter);

  async function submitComment() {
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

  function addComment(e: React.FormEvent) {
    e.preventDefault();
    void submitComment();
  }

  function handleComposerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void submitComment();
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
  }

  return (
    <>
      <div className="jira-comments-header">
        <span className="jira-comments-title">
          <MessageSquare size={15} />
          Activity ({counts.all})
        </span>
        <div
          className="jira-comments-tabs"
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
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              className={`jira-tab-btn ${filter === tab.id ? 'active' : ''}`}
              onClick={() => setFilter(tab.id)}
            >
              {tab.label}
              <span className="jira-tab-count">{tab.count}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="comments jira-comments-list" ref={commentsRef}>
        {visibleComments.length === 0 ? (
          <div className="jira-comments-empty">
            {counts.all === 0
              ? 'No comments or agent updates yet.'
              : `No ${filter === 'user' ? 'user comments' : filter === 'system' ? 'server updates' : 'agent updates'} yet.`}
          </div>
        ) : (
          visibleComments.map((c) => {
            const isAgent = c.author === 'agent';
            const isSystem = c.author === 'system';
            const showRaw = Boolean(rawCommentIds[c.id]);
            const segments =
              isAgent && !showRaw ? segmentAgentComment(c.text) : null;
            return (
              <article
                key={c.id}
                className={`comment jira-comment comment-${c.author}`}
              >
                <div
                  className={`jira-comment-avatar jira-comment-avatar-${c.author}`}
                  aria-hidden="true"
                >
                  {isAgent ? (
                    <Bot size={15} />
                  ) : isSystem ? (
                    <Server size={15} />
                  ) : (
                    <User size={15} />
                  )}
                </div>
                <div className="jira-comment-card">
                  <div className="comment-header jira-comment-header">
                    <span className="jira-comment-author">
                      <strong>
                        {isAgent ? 'Agent' : isSystem ? 'Server' : 'You'}
                      </strong>
                      <span
                        className={`jira-role-badge jira-role-badge-${c.author}`}
                      >
                        {isAgent ? 'AI' : isSystem ? 'System' : 'Author'}
                      </span>
                    </span>
                    <span className="comment-header-meta">
                      {isAgent && (
                        <button
                          type="button"
                          className="comment-raw-toggle"
                          onClick={() => toggleRawLog(c.id)}
                          title={
                            showRaw
                              ? 'Switch to readable view'
                              : 'Show raw output'
                          }
                        >
                          {showRaw ? 'Readable' : 'Raw'}
                        </button>
                      )}
                      <time
                        dateTime={c.createdAt}
                        title={new Date(c.createdAt).toLocaleString()}
                      >
                        {formatLogTimestamp(c.createdAt, now)}
                      </time>
                    </span>
                  </div>

                  <div className="jira-comment-content">
                    {isAgent ? (
                      showRaw ? (
                        <div className="comment-raw-text">{c.text}</div>
                      ) : (
                        segments?.map((segment, segIdx) =>
                          segment.type === 'log' ? (
                            <div
                              key={`${c.id}-log-${segIdx}`}
                              className="agent-log-list"
                            >
                              {segment.entries.map((entry, idx) => (
                                <div
                                  key={`${c.id}-${segIdx}-${idx}`}
                                  className={`agent-log-row agent-log-row-${entry.kind} agent-log-row-source-${entry.source}`}
                                  title={entry.raw}
                                >
                                  <span
                                    className={`log-source-badge log-source-badge-${entry.source}`}
                                  >
                                    {entry.source === 'server'
                                      ? 'Server'
                                      : 'LLM'}
                                  </span>
                                  {entry.timestamp && (
                                    <span className="log-time">
                                      {entry.timestamp}
                                    </span>
                                  )}
                                  {entry.icon && (
                                    <span className="log-icon">
                                      {entry.icon}
                                    </span>
                                  )}
                                  <span className="log-text">{entry.text}</span>
                                  {entry.count && entry.count > 1 && (
                                    <span
                                      className="log-repeat-badge"
                                      title={`Repeated ${entry.count} times`}
                                    >
                                      ×{entry.count}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <MarkdownRenderer
                              key={`${c.id}-md-${segIdx}`}
                              content={segment.content}
                              className="comment-markdown"
                            />
                          ),
                        )
                      )
                    ) : (
                      <MarkdownRenderer
                        content={c.text}
                        className="comment-markdown"
                      />
                    )}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>

      <div className="jira-comment-composer">
        <form onSubmit={addComment} className="comment-form jira-comment-form">
          <textarea
            className="textarea jira-comment-textarea"
            placeholder="Leave a comment or feedback for the AI..."
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            onKeyDown={handleComposerKeyDown}
          />
          <div className="jira-comment-form-footer">
            <span className="jira-comment-hint">
              Markdown supported · ⌘/Ctrl + Enter to send
            </span>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submittingComment || !commentText.trim()}
            >
              {submittingComment ? 'Sending...' : 'Send'}
            </button>
          </div>
        </form>

        {pendingContinueComment && (
          <div
            className="comment-continue-bar"
            role="region"
            aria-label="Continue with comment"
          >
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
      </div>
    </>
  );
}
