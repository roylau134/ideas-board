import { AlertTriangle, ExternalLink, RefreshCw } from 'lucide-react';

import { isTerminalColumn, type Card } from '../../shared/types';
import {
  getPrStatusBadge,
  type CardSyncFeedback,
} from '../pr-status/pr-status';

interface CardPrSectionProps {
  card: Card;
  prUrlDraft: string;
  onChangePrUrlDraft: (value: string) => void;
  savingPrUrl: boolean;
  checkingPrStatus: boolean;
  prSyncFeedback: CardSyncFeedback | null;
  onSavePrUrl: (e: React.FormEvent) => void;
  onCheckPrStatus: () => void;
}

export function CardPrSection({
  card,
  prUrlDraft,
  onChangePrUrlDraft,
  savingPrUrl,
  checkingPrStatus,
  prSyncFeedback,
  onSavePrUrl,
  onCheckPrStatus,
}: CardPrSectionProps) {
  const prUrlDirty = prUrlDraft.trim() !== (card.prUrl ?? '').trim();
  const prStatusBadge = getPrStatusBadge(card.prStatus);

  return (
    <div className="field">
      <label>
        Pull Request URL (tracked by auto-refresh for merged → Done &amp; closed
        → Triage)
      </label>
      <form onSubmit={onSavePrUrl} className="pr-input-row">
        <input
          className="input"
          placeholder="https://github.com/owner/repo/pull/123"
          value={prUrlDraft}
          onChange={(e) => onChangePrUrlDraft(e.target.value)}
        />
        {prUrlDirty && (
          <button
            type="submit"
            className="btn btn-primary"
            disabled={savingPrUrl}
          >
            {savingPrUrl ? 'Saving...' : 'Save'}
          </button>
        )}
        {!isTerminalColumn(card.column) && (
          <button
            type="button"
            className="btn"
            onClick={onCheckPrStatus}
            disabled={checkingPrStatus}
            title="Check GitHub PR status and auto-move card if merged or closed"
          >
            <RefreshCw size={13} className={checkingPrStatus ? 'spin' : ''} />
            {checkingPrStatus ? 'Checking...' : 'Check Status'}
          </button>
        )}
      </form>
      {(card.prUrl || (prStatusBadge && card.column !== 'cancelled')) && (
        <div className="pr-link-row">
          {card.prUrl && (
            <a
              className="pr-link"
              href={card.prUrl}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink size={14} />
              {card.prUrl}
            </a>
          )}
          {prStatusBadge && card.column !== 'cancelled' && (
            <span
              className={`card-pr-status card-pr-status-${prStatusBadge.tone}`}
              title={prStatusBadge.title}
            >
              {prStatusBadge.tone === 'conflict' && (
                <AlertTriangle size={10} aria-hidden="true" />
              )}
              {prStatusBadge.label}
            </span>
          )}
        </div>
      )}
      {prSyncFeedback && (
        <div
          className={`pr-sync-feedback pr-sync-feedback-${prSyncFeedback.tone}`}
          role={prSyncFeedback.tone === 'error' ? 'alert' : 'status'}
        >
          {prSyncFeedback.message}
        </div>
      )}
    </div>
  );
}
