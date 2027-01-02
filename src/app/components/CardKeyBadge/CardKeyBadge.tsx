import { Box } from 'braid-design-system';
import { Check, Link2 } from 'lucide-react';
import { useState } from 'react';

import { buildCardShareUrl } from '../../../shared/card-key/card-key';
import type { Card } from '../../../shared/types';
import { cx } from '../../styles/cx';

import * as cardStyles from './CardKeyBadge.css';

interface CardKeyBadgeProps {
  card: Pick<Card, 'id' | 'key'>;
  showCopyLink?: boolean;
}

export const CardKeyBadge = ({
  card,
  showCopyLink = false,
}: CardKeyBadgeProps) => {
  const [copiedCardId, setCopiedCardId] = useState<string | null>(null);
  const copied = copiedCardId === card.id;

  if (!card.key) return null;

  const handleCopyLink = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const url = buildCardShareUrl(card, window.location.origin);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCardId(card.id);
      window.setTimeout(() => setCopiedCardId(null), 2000);
    } catch {
      // Fallback for environments where clipboard API is unavailable
      const input = document.createElement('input');
      input.value = url;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopiedCardId(card.id);
      window.setTimeout(() => setCopiedCardId(null), 2000);
    }
  };

  return (
    <Box component="span" className={cardStyles.cardKeyGroup}>
      <Box
        component="span"
        className={cardStyles.cardKeyBadge}
        data-testid="card-key-badge"
        title={`Card ID: ${card.key}`}
      >
        {card.key}
      </Box>
      {showCopyLink && (
        <Box
          component="button"
          type="button"
          className={cx(
            cardStyles.cardCopyLinkBtn,
            copied && cardStyles.cardCopyLinkBtnCopied,
          )}
          onClick={(e) => void handleCopyLink(e)}
          title={`Copy link to ${card.key}`}
          aria-label={`Copy link to ${card.key}`}
        >
          {copied ? <Check size={12} /> : <Link2 size={12} />}
          <Box component="span">{copied ? 'Copied!' : 'Copy link'}</Box>
        </Box>
      )}
    </Box>
  );
};
