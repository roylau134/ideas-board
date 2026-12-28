import type { RefObject } from 'react';
import type { Comment } from '../../shared/types';
import { formatLogTimestamp } from '../date';

interface CardCommentsSectionProps {
  comments: Comment[];
  now: Date;
  commentsRef: RefObject<HTMLDivElement | null>;
  commentText: string;
  onChangeCommentText: (value: string) => void;
  onSubmitComment: (e: React.FormEvent) => void;
}

export function CardCommentsSection({
  comments,
  now,
  commentsRef,
  commentText,
  onChangeCommentText,
  onSubmitComment,
}: CardCommentsSectionProps) {
  return (
    <>
      <div className="field">
        <label>Comments &amp; Agent Updates ({comments.length})</label>
        <div className="comments" ref={commentsRef}>
          {comments.map((c) => (
            <div
              key={c.id}
              className={`comment ${c.author === 'agent' ? 'comment-agent' : ''}`}
            >
              <div className="comment-header">
                <strong>{c.author === 'agent' ? '🤖 Agent' : '👤 You'}</strong>
                <time dateTime={c.createdAt} title={new Date(c.createdAt).toLocaleString()}>
                  {formatLogTimestamp(c.createdAt, now)}
                </time>
              </div>
              {c.text}
            </div>
          ))}
        </div>
      </div>

      <form onSubmit={onSubmitComment} style={{ display: 'flex', gap: 8 }}>
        <input
          className="input"
          placeholder="Leave a comment or feedback for the AI..."
          value={commentText}
          onChange={(e) => onChangeCommentText(e.target.value)}
        />
        <button type="submit" className="btn btn-primary">
          Send
        </button>
      </form>
    </>
  );
}
