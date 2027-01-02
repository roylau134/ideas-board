import {
  Box,
  Button,
  Inline,
  Stack,
  Text,
  TextField,
  TextLink,
} from 'braid-design-system';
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
    <Stack space="xsmall">
      <Box
        component="form"
        onSubmit={onSavePrUrl}
        className={modalStyles.inputRow}
      >
        <Box flexGrow={1}>
          <TextField
            id="card-pr-url"
            label="Pull Request URL (tracked by auto-refresh for merged → Done & closed → Triage)"
            placeholder="https://github.com/owner/repo/pull/123"
            value={prUrlDraft}
            onChange={(e) => onChangePrUrlDraft(e.currentTarget.value)}
          />
        </Box>
        {prUrlDirty && (
          <Button
            type="submit"
            size="small"
            variant="solid"
            loading={savingPrUrl}
          >
            {savingPrUrl ? 'Saving...' : 'Save'}
          </Button>
        )}
        {!isTerminalColumn(card.column) && (
          <Button
            type="button"
            size="small"
            variant="soft"
            onClick={onCheckPrStatus}
            loading={checkingPrStatus}
          >
            <Box component="span" className={baseStyles.braidBtnInner}>
              <RefreshCw
                size={13}
                className={checkingPrStatus ? baseStyles.spin : undefined}
              />
              {checkingPrStatus ? 'Checking...' : 'Check Status'}
            </Box>
          </Button>
        )}
      </Box>
      {(Boolean(card.prUrl) ||
        (Boolean(prStatusBadge) && card.column !== 'cancelled')) && (
        <Inline space="small" alignY="center">
          {Boolean(card.prUrl) && (
            <Text size="small">
              <TextLink
                data={{ testid: 'pr-link' }}
                href={card.prUrl!}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink size={14} /> {card.prUrl}
              </TextLink>
            </Text>
          )}
          {prStatusBadge && card.column !== 'cancelled' && (
            <Box
              component="span"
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
            </Box>
          )}
        </Inline>
      )}
      {prSyncFeedback && (
        <Box
          className={cx(
            prStyles.prSyncFeedback,
            prStyles.prSyncFeedbackVariant[prSyncFeedback.tone],
          )}
          data-testid="pr-sync-feedback"
          data-tone={prSyncFeedback.tone}
          role={prSyncFeedback.tone === 'error' ? 'alert' : 'status'}
        >
          {prSyncFeedback.message}
        </Box>
      )}
    </Stack>
  );
}
