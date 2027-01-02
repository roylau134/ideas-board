import { useEffect, useState } from 'react';
import { Check, Link2 } from 'lucide-react';
import { buildCardShareUrl } from '../../shared/card-key';
import type { Card } from '../../shared/types';
import * as cardStyles from './CardKeyBadge.css';
import { cx } from '../styles/cx';

interface CardKeyBadgeProps {
  card: Pick<Card, 'id' | 'key'>;
  showCopyLink?: boolean;
}

export function CardKeyBadge({ card, showCopyLink = false }: CardKeyBadgeProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [card.id]);

  if (!card.key) return null;

  async function handleCopyLink(e: React.MouseEvent) {
    e.stopPropagation();
    const url = buildCardShareUrl(card, window.location.origin);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for environments where clipboard API is unavailable
      const input = document.createElement('input');
      input.value = url;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <span className={cardStyles.cardKeyGroup}>
      <span
        className={cardStyles.cardKeyBadge}
        data-testid="card-key-badge"
        title={`Card ID: ${card.key}`}
      >
        {card.key}
      </span>
      {showCopyLink && (
        <button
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
          <span>{copied ? 'Copied!' : 'Copy link'}</span>
        </button>
      )}
    </span>
  );
}
