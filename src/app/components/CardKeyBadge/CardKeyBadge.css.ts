import { style } from '@vanilla-extract/css';

import {
  borders,
  fonts,
  surfaces,
  text,
  tones,
} from '../../styles/tokens/tokens';

export const cardKeyGroup = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
});

export const cardKeyBadge = style({
  display: 'inline-flex',
  alignItems: 'center',
  padding: '1px 6px',
  borderRadius: '4px',
  background: tones.neutral.background,
  border: `1px solid ${tones.neutral.border}`,
  color: text.primary,
  fontFamily: fonts.mono,
  fontSize: '0.7rem',
  fontWeight: 700,
  letterSpacing: '0.02em',
  lineHeight: 1.3,
  whiteSpace: 'nowrap',
});

export const cardCopyLinkBtn = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  padding: '2px 7px',
  borderRadius: '4px',
  border: `1px solid ${borders.standard}`,
  background: surfaces.subtle,
  color: text.secondary,
  fontSize: '0.72rem',
  fontWeight: 600,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  transition: 'border-color 0.15s, color 0.15s, background 0.15s',
  selectors: {
    '&:hover': {
      borderColor: borders.accent,
      color: text.primary,
      background: surfaces.accentSoft,
    },
  },
});

export const cardCopyLinkBtnCopied = style({
  borderColor: tones.positive.border,
  color: tones.positive.color,
  background: tones.positive.background,
});
