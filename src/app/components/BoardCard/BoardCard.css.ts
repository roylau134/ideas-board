import { style, styleVariants } from '@vanilla-extract/css';

import { borders, surfaces, text, tones } from '../../styles/tokens/tokens';

export const cardRepoAccentWrap = style({
  borderRadius: '8px',
  position: 'relative',
});

export const card = style({
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  borderRadius: '8px',
  padding: '12px',
  cursor: 'pointer',
  transition:
    'border-color 0.15s, background 0.15s, box-shadow 0.15s, transform 0.1s',
  selectors: {
    '&:hover': {
      borderColor: borders.accent,
    },
  },
});

export const cardConflict = style({
  borderColor: borders.critical,
  background: tones.critical.background,
  boxShadow: `inset 3px 0 0 ${borders.critical}`,
  selectors: {
    '&:hover': {
      borderColor: borders.critical,
    },
  },
});

export const cardCancelled = style({
  opacity: 0.78,
  background: surfaces.muted,
  borderColor: borders.standard,
  selectors: {
    '&:hover': {
      opacity: 0.96,
      borderColor: borders.strong,
    },
  },
});

export const cardTitle = style({
  fontWeight: 600,
  fontSize: '0.9rem',
  marginBottom: '6px',
  color: text.primary,
  selectors: {
    [`${cardCancelled} &`]: {
      textDecoration: 'line-through',
      color: text.secondary,
    },
  },
});

export const cardHeaderRow = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '6px',
  marginBottom: '4px',
});

export const cardRepoBadge = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  padding: '1px 6px',
  borderRadius: '4px',
  background: tones.info.background,
  border: `1px solid ${tones.info.border}`,
  color: tones.info.color,
  fontSize: '0.68rem',
  fontWeight: 600,
  maxWidth: '130px',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const cardMeta = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '6px 8px',
  fontSize: '0.75rem',
  color: text.secondary,
});

export const cardMetaLeft = style({
  display: 'inline-flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '6px',
  minWidth: 0,
});

export const cardPrPill = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '3px',
  padding: '1px 6px',
  borderRadius: '4px',
  background: tones.info.background,
  border: `1px solid ${tones.info.border}`,
  color: tones.info.color,
  fontSize: '0.7rem',
  fontWeight: 600,
  textDecoration: 'none',
  whiteSpace: 'nowrap',
  selectors: {
    '&:hover': {
      background: surfaces.accentSoftHover,
      textDecoration: 'underline',
    },
  },
});

export const cardPrPillConflict = style({
  background: tones.critical.background,
  borderColor: tones.critical.border,
  color: tones.critical.color,
  selectors: {
    '&:hover': {
      background: surfaces.criticalSoftHover,
    },
  },
});

export const cardPrMissing = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '3px',
  padding: '1px 6px',
  borderRadius: '4px',
  background: tones.caution.background,
  border: `1px solid ${tones.caution.border}`,
  color: tones.caution.color,
  fontSize: '0.7rem',
  fontWeight: 600,
  lineHeight: 1.3,
  whiteSpace: 'nowrap',
});

export const cardPrStatus = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '3px',
  padding: '1px 6px',
  borderRadius: '4px',
  fontSize: '0.68rem',
  fontWeight: 600,
  lineHeight: 1.3,
  whiteSpace: 'nowrap',
  border: '1px solid transparent',
});

export const cardPrStatusVariant = styleVariants({
  open: {
    background: tones.info.background,
    borderColor: tones.info.border,
    color: tones.info.color,
  },
  draft: {
    background: tones.neutral.background,
    borderColor: tones.neutral.border,
    color: tones.neutral.color,
  },
  approved: {
    background: tones.positive.background,
    borderColor: tones.positive.border,
    color: tones.positive.color,
  },
  merged: {
    background: tones.positive.background,
    borderColor: tones.positive.border,
    color: tones.positive.color,
  },
  changes: {
    background: tones.caution.background,
    borderColor: tones.caution.border,
    color: tones.caution.color,
  },
  conflict: {
    background: tones.critical.background,
    borderColor: borders.critical,
    color: tones.critical.color,
  },
  closed: {
    background: tones.neutral.background,
    borderColor: tones.neutral.border,
    color: tones.neutral.color,
  },
});

export const statusPill = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  padding: '2px 7px',
  borderRadius: '4px',
  fontSize: '0.7rem',
  fontWeight: 600,
  whiteSpace: 'nowrap',
});

export const statusVariant = styleVariants({
  running: {
    background: tones.info.background,
    color: tones.info.color,
  },
  resolving: {
    background: tones.caution.background,
    border: `1px solid ${tones.caution.border}`,
    color: tones.caution.color,
  },
  queued: {
    background: tones.caution.background,
    color: tones.caution.color,
  },
  out_of_credit: {
    background: tones.brandAccent.background,
    border: `1px solid ${tones.brandAccent.border}`,
    color: tones.brandAccent.color,
  },
  error: {
    background: tones.critical.background,
    color: tones.critical.color,
  },
  plan_ready: {
    background: tones.promote.background,
    color: tones.promote.color,
  },
});

export const cardStatusGroup = style({
  display: 'inline-flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '6px',
  maxWidth: '100%',
});

export const cardResolveBtn = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '3px',
  padding: '2px 7px',
  borderRadius: '4px',
  border: `1px solid ${borders.critical}`,
  background: tones.critical.background,
  color: tones.critical.color,
  fontSize: '0.7rem',
  fontWeight: 600,
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  transition: 'background 0.15s, border-color 0.15s',
  selectors: {
    '&:hover:not(:disabled)': {
      background: surfaces.critical,
      borderColor: borders.critical,
      color: text.inverted,
    },
    '&:disabled': {
      opacity: 0.55,
      cursor: 'not-allowed',
    },
  },
});

export const cardResolveBtnActive = style({
  opacity: 1,
  background: tones.caution.background,
  borderColor: borders.caution,
  color: tones.caution.color,
  cursor: 'progress',
  selectors: {
    '&:disabled': {
      opacity: 1,
      background: tones.caution.background,
      borderColor: borders.caution,
      color: tones.caution.color,
      cursor: 'progress',
    },
  },
});

export const cardStopBtn = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '3px',
  padding: '1px 6px',
  borderRadius: '4px',
  border: `1px solid ${tones.critical.border}`,
  background: tones.critical.background,
  color: tones.critical.color,
  fontSize: '0.7rem',
  fontWeight: 600,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  selectors: {
    '&:hover': {
      background: surfaces.criticalSoftHover,
    },
  },
});

export const cardProgress = style({
  marginBottom: '8px',
  padding: '7px 8px',
  borderRadius: '6px',
  background: surfaces.subtle,
  border: `1px solid ${tones.info.border}`,
  display: 'flex',
  flexDirection: 'column',
  gap: '3px',
});

export const cardProgressHealth = styleVariants({
  active: {},
  quiet: {
    borderColor: tones.caution.border,
  },
  possibly_stuck: {
    borderColor: borders.critical,
    background: tones.critical.background,
  },
});

export const cardProgressRow = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '4px 6px',
  fontSize: '0.7rem',
  fontWeight: 600,
});

export const cardProgressStatus = style({
  display: 'inline-flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '4px 5px',
  color: text.primary,
  minWidth: 0,
});

export const cardProgressTimer = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '3px',
  color: text.secondary,
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
  flexShrink: 0,
});

export const cardProgressActivity = style({
  fontSize: '0.74rem',
  color: text.primary,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
});

export const cardProgressSub = style({
  fontSize: '0.68rem',
  color: text.secondary,
  selectors: {
    [`${cardProgressHealth.possibly_stuck} &`]: {
      color: text.critical,
      fontWeight: 600,
    },
  },
});

export const cardModeTag = style({
  fontSize: '0.64rem',
  fontWeight: 600,
  padding: '1px 5px',
  borderRadius: '999px',
  border: `1px solid ${borders.standard}`,
  whiteSpace: 'nowrap',
});
