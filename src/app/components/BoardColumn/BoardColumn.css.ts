import { style } from '@vanilla-extract/css';

import { borders, surfaces, text, tones } from '../../styles/tokens/tokens';

export const column = style({
  display: 'flex',
  flexDirection: 'column',
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  borderRadius: '10px',
  minHeight: 0,
  transition: 'border-color 0.2s',
});

export const columnPickupPaused = style({
  borderColor: borders.cautionLight,
  background: tones.caution.background,
});

export const columnCancelled = style({
  borderStyle: 'dashed',
  borderColor: borders.standard,
  background: surfaces.muted,
});

export const columnHeader = style({
  padding: '12px 14px',
  minHeight: '46px',
  borderBottom: `1px solid ${borders.standard}`,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
  selectors: {
    [`${columnPickupPaused} &`]: {
      borderBottomColor: borders.cautionLight,
    },
    [`${columnCancelled} &`]: {
      borderBottomColor: borders.standard,
    },
  },
});

export const columnTitle = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  fontWeight: 600,
  fontSize: '0.9rem',
  whiteSpace: 'nowrap',
  flexShrink: 0,
  selectors: {
    [`${columnCancelled} &`]: {
      color: text.secondary,
    },
  },
});

export const columnTitleIcon = style({
  flexShrink: 0,
  opacity: 0.85,
});

export const columnPickupBtn = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  padding: '2px 7px',
  borderRadius: '999px',
  border: `1px solid ${borders.standard}`,
  background: surfaces.surface,
  color: text.secondary,
  fontSize: '0.7rem',
  fontWeight: 600,
  whiteSpace: 'nowrap',
  flexShrink: 0,
  cursor: 'pointer',
  selectors: {
    '&:hover:not(:disabled)': {
      borderColor: borders.caution,
      color: text.caution,
    },
    '&:disabled': {
      opacity: 0.55,
      cursor: 'not-allowed',
    },
  },
});

export const columnPickupBtnPaused = style({
  background: tones.caution.background,
  borderColor: borders.caution,
  color: tones.caution.color,
  selectors: {
    '&:hover:not(:disabled)': {
      background: surfaces.cautionLight,
    },
  },
});

export const columnPlanBtn = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  padding: '2px 7px',
  borderRadius: '999px',
  border: `1px solid ${borders.standard}`,
  background: surfaces.surface,
  color: text.secondary,
  fontSize: '0.7rem',
  fontWeight: 600,
  whiteSpace: 'nowrap',
  flexShrink: 0,
  cursor: 'pointer',
  selectors: {
    '&:hover:not(:disabled)': {
      borderColor: borders.promote,
      color: text.promote,
    },
    '&:disabled': {
      opacity: 0.55,
      cursor: 'not-allowed',
    },
  },
});

export const columnPlanBtnActive = style({
  background: tones.promote.background,
  borderColor: borders.promote,
  color: tones.promote.color,
  selectors: {
    '&:hover:not(:disabled)': {
      background: surfaces.promoteLight,
    },
  },
});

export const columnEmptyHint = style({
  fontSize: '0.76rem',
  lineHeight: 1.45,
  color: text.secondary,
  background: surfaces.surface,
  border: `1px dashed ${borders.standard}`,
  borderRadius: '8px',
  padding: '10px 11px',
});

export const columnHeaderMeta = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  whiteSpace: 'nowrap',
  flexShrink: 0,
});

export const columnWarningPill = style({
  fontSize: '0.7rem',
  fontWeight: 600,
  color: tones.caution.color,
  background: tones.caution.background,
  border: `1px solid ${tones.caution.border}`,
  padding: '1px 6px',
  borderRadius: '999px',
  whiteSpace: 'nowrap',
  flexShrink: 0,
});

export const columnSyncBtn = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  padding: '2px 7px',
  borderRadius: '999px',
  border: `1px solid ${tones.accent.border}`,
  background: tones.accent.background,
  color: tones.accent.color,
  fontSize: '0.7rem',
  fontWeight: 600,
  whiteSpace: 'nowrap',
  flexShrink: 0,
  cursor: 'pointer',
  selectors: {
    '&:hover:not(:disabled)': {
      background: surfaces.accentSoftHover,
      color: text.linkHover,
    },
    '&:disabled': {
      opacity: 0.55,
      cursor: 'not-allowed',
    },
  },
});

export const columnCount = style({
  fontSize: '0.75rem',
  color: text.secondary,
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  padding: '2px 7px',
  borderRadius: '999px',
  whiteSpace: 'nowrap',
  flexShrink: 0,
});

export const columnBody = style({
  padding: '10px',
  display: 'flex',
  flexDirection: 'column',
  gap: '10px',
  overflowY: 'auto',
  flex: 1,
});
