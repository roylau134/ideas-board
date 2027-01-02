import { style, styleVariants } from '@vanilla-extract/css';

import { text, tones } from '../../styles/tokens/tokens';

export const prLink = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  color: text.link,
  fontSize: '0.85rem',
  textDecoration: 'none',
  wordBreak: 'break-all',
  selectors: {
    '&:hover': {
      color: text.linkHover,
      textDecoration: 'underline',
    },
  },
});

export const prLinkRow = style({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '8px',
});

export const prSyncFeedback = style({
  fontSize: '0.78rem',
  padding: '6px 10px',
  borderRadius: '6px',
  border: '1px solid transparent',
});

export const prSyncFeedbackVariant = styleVariants({
  success: {
    background: tones.positive.background,
    borderColor: tones.positive.border,
    color: tones.positive.color,
  },
  info: {
    background: tones.info.background,
    borderColor: tones.info.border,
    color: tones.info.color,
  },
  warning: {
    background: tones.caution.background,
    borderColor: tones.caution.border,
    color: tones.caution.color,
  },
  error: {
    background: tones.critical.background,
    borderColor: tones.critical.border,
    color: tones.critical.color,
  },
});
