import { AlertTriangle, ExternalLink, RefreshCw } from 'lucide-react';

import { isTerminalColumn, type Card } from '../../../shared/types';
import {
  getPrStatusBadge,
  type CardSyncFeedback,
} from '../../pr-status/pr-status';
import { cx } from '../../styles/cx';

import * as baseStyles from '../../styles/base.css';
import * as modalStyles from '../../styles/modal.css';
import * as cardStyles from '../BoardCard/BoardCard.css';
import * as prStyles from './CardPrSection.css';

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
    <div className={modalStyles.field}>
      <label className={modalStyles.fieldLabel}>
        Pull Request URL (tracked by auto-refresh for merged → Done &amp; closed
        → Triage)
      </label>
      <form onSubmit={onSavePrUrl} className={modalStyles.inputRow}>
        <input
          className={modalStyles.input}
          placeholder="https://github.com/owner/repo/pull/123"
          value={prUrlDraft}
          onChange={(e) => onChangePrUrlDraft(e.target.value)}
        />
        {prUrlDirty && (
          <button
            type="submit"
            className={cx(baseStyles.btn, baseStyles.btnPrimary)}
            disabled={savingPrUrl}
          >
            {savingPrUrl ? 'Saving...' : 'Save'}
          </button>
        )}
        {!isTerminalColumn(card.column) && (
          <button
            type="button"
            className={baseStyles.btn}
            onClick={onCheckPrStatus}
            disabled={checkingPrStatus}
            title="Check GitHub PR status and auto-move card if merged or closed"
          >
            <RefreshCw
              size={13}
              className={checkingPrStatus ? baseStyles.spin : undefined}
            />
            {checkingPrStatus ? 'Checking...' : 'Check Status'}
          </button>
        )}
      </form>
      {(card.prUrl || (prStatusBadge && card.column !== 'cancelled')) && (
        <div className={prStyles.prLinkRow}>
          {card.prUrl && (
            <a
              className={prStyles.prLink}
              data-testid="pr-link"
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
              className={cx(
                cardStyles.cardPrStatus,
                cardStyles.cardPrStatusVariant[prStatusBadge.tone],
              )}
              data-testid="card-pr-status"
              data-tone={prStatusBadge.tone}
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
          className={cx(
            prStyles.prSyncFeedback,
            prStyles.prSyncFeedbackVariant[prSyncFeedback.tone],
          )}
          data-testid="pr-sync-feedback"
          data-tone={prSyncFeedback.tone}
          role={prSyncFeedback.tone === 'error' ? 'alert' : 'status'}
        >
          {prSyncFeedback.message}
        </div>
      )}
    </div>
  );
}
