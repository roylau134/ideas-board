import { useEffect, useState, type KeyboardEvent, type RefObject } from 'react';
import { Bot, MessageSquare, Play, User, X } from 'lucide-react';
import type { Card, Comment } from '../../shared/types';
import {
  getPendingCommentContinueAction,
  type RecentUserComment,
} from '../comment-action';
import {
  filterComments,
  getCommentCounts,
  segmentAgentComment,
  type CommentFilter,
} from '../comment-format';
import { formatLogTimestamp } from '../date';
import * as baseStyles from '../styles/base.css';
import * as detailStyles from '../styles/card-detail.css';
import { cx } from '../styles/cx';
import * as modalStyles from '../styles/modal.css';
import * as progressLogsStyles from '../styles/progress-logs.css';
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
  const [recentUserComment, setRecentUserComment] = useState<RecentUserComment | null>(null);
  const [continuing, setContinuing] = useState(false);
  const [rawCommentIds, setRawCommentIds] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState<CommentFilter>('all');

  useEffect(() => {
    setCommentText('');
    setSubmittingComment(false);
    setRecentUserComment(null);
    setContinuing(false);
    setRawCommentIds({});
    setFilter('all');
  }, [card.id]);

  function toggleRawLog(commentId: string) {
    setRawCommentIds((prev) => ({ ...prev, [commentId]: !prev[commentId] }));
  }

  const pendingContinueComment = getPendingCommentContinueAction(card, recentUserComment);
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
      <div className={detailStyles.jiraCommentsHeader}>
        <span className={detailStyles.jiraCommentsTitle}>
          <MessageSquare size={15} />
          Activity ({counts.all})
        </span>
        <div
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
            ] as const
          ).map((tab) => (
            <button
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
              <span className={detailStyles.jiraTabCount}>{tab.count}</span>
            </button>
          ))}
        </div>
      </div>

      <div className={detailStyles.jiraCommentsList} data-testid="comments-list" ref={commentsRef}>
        {visibleComments.length === 0 ? (
          <div className={detailStyles.jiraCommentsEmpty}>
            {counts.all === 0
              ? 'No comments or agent updates yet.'
              : `No ${filter === 'user' ? 'user comments' : 'agent updates'} yet.`}
          </div>
        ) : (
          visibleComments.map((c) => {
            const isAgent = c.author === 'agent';
            const showRaw = Boolean(rawCommentIds[c.id]);
            const segments = isAgent && !showRaw ? segmentAgentComment(c.text) : null;
            return (
              <article
                key={c.id}
                className={cx(detailStyles.jiraComment, isAgent && modalStyles.commentAgent)}
                data-testid="jira-comment"
                data-author={c.author}
              >
                <div
                  className={cx(
                    detailStyles.jiraCommentAvatar,
                    isAgent
                      ? detailStyles.jiraCommentAvatarAgent
                      : detailStyles.jiraCommentAvatarUser,
                  )}
                  aria-hidden="true"
                >
                  {isAgent ? <Bot size={15} /> : <User size={15} />}
                </div>
                <div className={detailStyles.jiraCommentCard}>
                  <div className={detailStyles.jiraCommentHeader}>
                    <span className={detailStyles.jiraCommentAuthor}>
                      <strong>{isAgent ? 'Agent' : 'You'}</strong>
                      <span
                        className={cx(
                          detailStyles.jiraRoleBadge,
                          isAgent
                            ? detailStyles.jiraRoleBadgeAgent
                            : detailStyles.jiraRoleBadgeUser,
                        )}
                      >
                        {isAgent ? 'AI' : 'Author'}
                      </span>
                    </span>
                    <span className={progressLogsStyles.commentHeaderMeta}>
                      {isAgent && (
                        <button
                          type="button"
                          className={progressLogsStyles.commentRawToggle}
                          onClick={() => toggleRawLog(c.id)}
                          title={showRaw ? 'Switch to readable view' : 'Show raw output'}
                        >
                          {showRaw ? 'Readable' : 'Raw'}
                        </button>
                      )}
                      <time dateTime={c.createdAt} title={new Date(c.createdAt).toLocaleString()}>
                        {formatLogTimestamp(c.createdAt, now)}
                      </time>
                    </span>
                  </div>

                  <div className={detailStyles.jiraCommentContent}>
                    {isAgent ? (
                      showRaw ? (
                        <div className={progressLogsStyles.commentRawText} data-testid="comment-raw-text">
                          {c.text}
                        </div>
                      ) : (
                        segments?.map((segment, segIdx) =>
                          segment.type === 'log' ? (
                            <div
                              key={`${c.id}-log-${segIdx}`}
                              className={progressLogsStyles.agentLogList}
                            >
                              {segment.entries.map((entry, idx) => (
                                <div
                                  key={`${c.id}-${segIdx}-${idx}`}
                                  className={cx(
                                    progressLogsStyles.agentLogRow,
                                    progressLogsStyles.agentLogRowKind[
                                      entry.kind as keyof typeof progressLogsStyles.agentLogRowKind
                                    ],
                                  )}
                                  data-testid="agent-log-row"
                                  title={entry.raw}
                                >
                                  {entry.timestamp && (
                                    <span className={progressLogsStyles.logTime}>
                                      {entry.timestamp}
                                    </span>
                                  )}
                                  {entry.icon && (
                                    <span className={progressLogsStyles.logIcon}>{entry.icon}</span>
                                  )}
                                  <span className={progressLogsStyles.logText}>{entry.text}</span>
                                  {entry.count && entry.count > 1 && (
                                    <span
                                      className={progressLogsStyles.logRepeatBadge}
                                      data-testid="log-repeat-badge"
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
                              className={detailStyles.commentMarkdown}
                            />
                          ),
                        )
                      )
                    ) : (
                      <MarkdownRenderer
                        content={c.text}
                        className={detailStyles.commentMarkdown}
                      />
                    )}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>

      <div className={detailStyles.jiraCommentComposer}>
        <form onSubmit={addComment} className={detailStyles.jiraCommentForm}>
          <textarea
            className={cx(modalStyles.textarea, detailStyles.jiraCommentTextarea)}
            placeholder="Leave a comment or feedback for the AI..."
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            onKeyDown={handleComposerKeyDown}
          />
          <div className={detailStyles.jiraCommentFormFooter}>
            <span className={detailStyles.jiraCommentHint}>
              Markdown supported · ⌘/Ctrl + Enter to send
            </span>
            <button
              type="submit"
              className={cx(baseStyles.btn, baseStyles.btnPrimary)}
              disabled={submittingComment || !commentText.trim()}
            >
              {submittingComment ? 'Sending...' : 'Send'}
            </button>
          </div>
        </form>

        {pendingContinueComment && (
          <div
            className={modalStyles.commentContinueBar}
            data-testid="comment-continue-bar"
            role="region"
            aria-label="Continue with comment"
          >
            <span className={modalStyles.commentContinueLabel}>Comment added</span>
            <div className={modalStyles.commentContinueActions}>
              <button
                type="button"
                className={cx(baseStyles.btn, baseStyles.btnSm, baseStyles.btnContinue)}
                onClick={() => void continueWithComment()}
                disabled={continuing}
                title="Directly trigger the LLM to continue work with your comment"
              >
                <Play size={12} />
                {continuing ? 'Starting...' : 'Continue with comment'}
              </button>
              <button
                type="button"
                className={modalStyles.commentContinueDismiss}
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
