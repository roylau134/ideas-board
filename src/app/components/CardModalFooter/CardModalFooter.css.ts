import { globalStyle, style, styleVariants } from '@vanilla-extract/css';

import { borders, tones } from '../../styles/tokens/tokens';

export const creditAlert = style({
  display: 'flex',
  alignItems: 'flex-start',
  gap: '10px',
  padding: '10px 18px',
  borderTop: `1px solid ${tones.brandAccent.border}`,
  background: tones.brandAccent.background,
  fontSize: '0.82rem',
  color: tones.brandAccent.color,
  flexShrink: 0,
});

globalStyle(`${creditAlert} strong`, {
  color: tones.brandAccent.color,
});

export const modalFeedbackBanner = style({
  display: 'flex',
  alignItems: 'flex-start',
  gap: '10px',
  padding: '10px 18px',
  borderTop: `1px solid ${borders.standard}`,
  fontSize: '0.82rem',
  flexShrink: 0,
});

export const modalFeedbackIcon = style({
  display: 'inline-flex',
  alignItems: 'center',
  paddingTop: '2px',
  flexShrink: 0,
});

export const modalFeedbackCopy = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
  minWidth: 0,
});

export const modalFeedbackTitle = style({
  fontSize: '0.83rem',
});

export const modalFeedbackDetail = style({
  fontSize: '0.78rem',
  opacity: 0.9,
  wordBreak: 'break-word',
});

export const modalFeedbackTone = styleVariants({
  info: {
    background: tones.info.background,
    borderTopColor: tones.info.border,
    color: tones.info.color,
  },
  running: {
    background: tones.caution.background,
    borderTopColor: tones.caution.border,
    color: tones.caution.color,
  },
  warning: {
    background: tones.caution.background,
    borderTopColor: tones.caution.border,
    color: tones.caution.color,
  },
  success: {
    background: tones.positive.background,
    borderTopColor: tones.positive.border,
    color: tones.positive.color,
  },
  error: {
    background: tones.critical.background,
    borderTopColor: tones.critical.border,
    color: tones.critical.color,
  },
});
