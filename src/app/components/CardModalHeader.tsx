import { Heading } from 'braid-design-system';
import { RefreshCw, X } from 'lucide-react';

import type { Card } from '../../shared/types';
import type { CardStatusBadge } from '../resolve-conflict/resolve-conflict';

import { CardKeyBadge } from './CardKeyBadge/CardKeyBadge';

interface CardModalHeaderProps {
  card: Pick<Card, 'id' | 'key' | 'title'>;
  headerStatusBadge: CardStatusBadge | null;
  onClose: () => void;
}

export function CardModalHeader({
  card,
  headerStatusBadge,
  onClose,
}: CardModalHeaderProps) {
  return (
    <div className="modal-header">
      <div className="modal-header-title">
        <CardKeyBadge card={card} showCopyLink />
        <Heading level="4">{card.title}</Heading>
        {headerStatusBadge && (
          <span className={`status-pill status-${headerStatusBadge.variant}`}>
            {headerStatusBadge.spinning && (
              <RefreshCw size={10} className="spin" />
            )}
            {headerStatusBadge.label}
          </span>
        )}
      </div>
      <button
        type="button"
        className="btn"
        onClick={onClose}
        aria-label="Close card modal"
      >
        <X size={15} />
      </button>
    </div>
  );
}
