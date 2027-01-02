import { style } from '@vanilla-extract/css';

import {
  borders,
  fonts,
  surfaces,
  text,
  tones,
} from '../../styles/tokens/tokens';

export const planSection = style({
  background: surfaces.subtle,
  border: `1px solid ${tones.info.border}`,
  borderRadius: '8px',
  padding: '12px',
});

export const planSectionApproved = style({
  borderColor: tones.positive.border,
});

export const planSectionHeader = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
});

export const planHeaderRight = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
});

export const planSectionTitle = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  color: text.primary,
});

export const planStatusBadge = style({
  fontSize: '0.72rem',
  fontWeight: 600,
  padding: '2px 8px',
  borderRadius: '999px',
});

export const planStatusAwaiting = style({
  background: tones.caution.background,
  color: tones.caution.color,
  border: `1px solid ${tones.caution.border}`,
});

export const planStatusApproved = style({
  background: tones.positive.background,
  color: tones.positive.color,
  border: `1px solid ${tones.positive.border}`,
});

export const planContent = style({
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  borderRadius: '6px',
  padding: '12px 14px',
  fontSize: '0.85rem',
  lineHeight: 1.55,
  maxHeight: '360px',
  overflowY: 'auto',
});

export const planEmpty = style({
  fontSize: '0.82rem',
  color: text.secondary,
});

export const planActions = style({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '8px',
  marginTop: '6px',
});

export const planEditor = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
});

export const planEditorToolbar = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '8px',
});

export const planEditorTabs = style({
  display: 'inline-flex',
  gap: '4px',
});

export const planTabBtnActive = style({
  background: tones.accent.background,
  borderColor: borders.accent,
  color: tones.accent.color,
});

export const planEditorTextarea = style({
  fontFamily: fonts.mono,
  fontSize: '0.82rem',
  lineHeight: 1.5,
  minHeight: '180px',
  resize: 'vertical',
});

export const planFileInput = style({
  display: 'none',
});

export const btnApprove = style({
  background: surfaces.positive,
  borderColor: borders.positive,
  color: text.inverted,
  selectors: {
    '&:hover:not(:disabled)': {
      opacity: 0.92,
    },
  },
});
