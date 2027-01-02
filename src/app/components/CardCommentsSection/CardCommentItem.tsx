import { Bot, Server, User } from 'lucide-react';

import type { Comment } from '../../../shared/types';
import { segmentAgentComment } from '../../comment-format/comment-format';
import { formatLogTimestamp } from '../../date/date';
import { cx } from '../../styles/cx';
import { MarkdownRenderer } from '../MarkdownRenderer/MarkdownRenderer';

import * as progressLogsStyles from '../AgentProgressPanel/AgentProgressPanel.css';
import * as detailStyles from './CardCommentsSection.css';

interface CardCommentItemProps {
  comment: Comment;
  now: Date;
  showRaw: boolean;
  onToggleRaw: (commentId: string) => void;
}

export function CardCommentItem({
  comment: c,
  now,
  showRaw,
  onToggleRaw,
}: CardCommentItemProps) {
  const isAgent = c.author === 'agent';
  const isSystem = c.author === 'system';
  const segments = isAgent && !showRaw ? segmentAgentComment(c.text) : null;

  return (
    <article
      className={cx(
        detailStyles.jiraComment,
        isAgent && detailStyles.commentAgent,
        isSystem && detailStyles.commentSystem,
      )}
      data-testid="jira-comment"
      data-author={c.author}
    >
      <div
        className={cx(
          detailStyles.jiraCommentAvatar,
          isAgent
            ? detailStyles.jiraCommentAvatarAgent
            : isSystem
              ? detailStyles.jiraCommentAvatarSystem
              : detailStyles.jiraCommentAvatarUser,
        )}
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
      <div className={detailStyles.jiraCommentCard}>
        <div className={detailStyles.jiraCommentHeader}>
          <span className={detailStyles.jiraCommentAuthor}>
            <strong>{isAgent ? 'Agent' : isSystem ? 'Server' : 'You'}</strong>
            <span
              className={cx(
                detailStyles.jiraRoleBadge,
                isAgent
                  ? detailStyles.jiraRoleBadgeAgent
                  : isSystem
                    ? detailStyles.jiraRoleBadgeSystem
                    : detailStyles.jiraRoleBadgeUser,
              )}
              data-testid="jira-role-badge"
              data-author={c.author}
            >
              {isAgent ? 'AI' : isSystem ? 'System' : 'Author'}
            </span>
          </span>
          <span className={detailStyles.commentHeaderMeta}>
            {isAgent && (
              <button
                type="button"
                className={detailStyles.commentRawToggle}
                onClick={() => onToggleRaw(c.id)}
                title={showRaw ? 'Switch to readable view' : 'Show raw output'}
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

        <div className={detailStyles.jiraCommentContent}>
          {isAgent ? (
            showRaw ? (
              <div
                className={detailStyles.commentRawText}
                data-testid="comment-raw-text"
              >
                {c.text}
              </div>
            ) : (
              segments?.map((segment, segIdx) =>
                segment.type === 'log' ? (
                  <div
                    key={`${c.id}-log-${segIdx}`}
                    className={detailStyles.agentLogList}
                  >
                    {segment.entries.map((entry, idx) => (
                      <div
                        key={`${c.id}-${segIdx}-${idx}`}
                        className={cx(
                          detailStyles.agentLogRow,
                          detailStyles.agentLogRowKind[
                            entry.kind as keyof typeof detailStyles.agentLogRowKind
                          ],
                          entry.source === 'server' &&
                            progressLogsStyles.logSourceServer,
                        )}
                        data-testid="agent-log-row"
                        data-source={entry.source}
                        title={entry.raw}
                      >
                        <span
                          className={cx(
                            progressLogsStyles.logSourceBadge,
                            progressLogsStyles.logSourceBadgeVariant[
                              entry.source
                            ],
                          )}
                          data-testid="log-source-badge"
                          data-source={entry.source}
                        >
                          {entry.source === 'server' ? 'Server' : 'LLM'}
                        </span>
                        {entry.timestamp && (
                          <span className={progressLogsStyles.logTime}>
                            {entry.timestamp}
                          </span>
                        )}
                        {entry.icon && (
                          <span className={progressLogsStyles.logIcon}>
                            {entry.icon}
                          </span>
                        )}
                        <span className={progressLogsStyles.logText}>
                          {entry.text}
                        </span>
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
}
