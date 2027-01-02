import { style, styleVariants } from '@vanilla-extract/css';
import { borders, fonts, surfaces, text, tones } from './tokens';

export const progressSteps = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
  maxHeight: '140px',
  overflowY: 'auto',
  fontSize: '0.78rem',
  color: text.primary,
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  borderRadius: '6px',
  padding: '7px 9px',
});

export const progressStep = style({
  display: 'flex',
  alignItems: 'baseline',
  gap: '6px',
  lineHeight: 1.35,
  minWidth: 0,
});

export const progressStepKind = styleVariants({
  tool_done: {
    color: text.secondary,
  },
  error: {
    color: text.critical,
  },
  warning: {
    color: text.critical,
  },
  result: {
    color: text.positive,
  },
});

export const logTime = style({
  fontFamily: fonts.mono,
  fontSize: '0.7rem',
  color: text.secondary,
  fontVariantNumeric: 'tabular-nums',
  flexShrink: 0,
});

export const logIcon = style({
  flexShrink: 0,
  fontSize: '0.78rem',
});

export const logText = style({
  minWidth: 0,
  wordBreak: 'break-word',
  selectors: {
    [`${progressStep} &`]: {
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
    },
  },
});

export const logRepeatBadge = style({
  flexShrink: 0,
  fontSize: '0.68rem',
  fontWeight: 600,
  fontVariantNumeric: 'tabular-nums',
  color: text.secondary,
  background: surfaces.muted,
  border: `1px solid ${borders.standard}`,
  borderRadius: '999px',
  padding: '0 6px',
});

export const cardModeTag = style({
  fontSize: '0.64rem',
  fontWeight: 600,
  padding: '1px 5px',
  borderRadius: '999px',
  border: `1px solid ${borders.standard}`,
  whiteSpace: 'nowrap',
});

export const runModeVariant = styleVariants({
  plan: {
    background: tones.promote.background,
    color: tones.promote.color,
  },
  resolve_conflict: {
    background: tones.caution.background,
    borderColor: tones.caution.border,
    color: tones.caution.color,
  },
  update: {
    background: tones.info.background,
    borderColor: tones.info.border,
    color: tones.info.color,
  },
  continue: {
    background: tones.info.background,
    borderColor: tones.info.border,
    color: tones.info.color,
  },
});

export const commentHeaderMeta = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '8px',
});

export const commentRawToggle = style({
  background: 'transparent',
  border: `1px solid ${borders.standard}`,
  borderRadius: '999px',
  color: text.secondary,
  fontSize: '0.68rem',
  padding: '1px 7px',
  cursor: 'pointer',
  selectors: {
    '&:hover': {
      color: text.primary,
      borderColor: borders.strong,
    },
  },
});

export const agentLogList = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
  whiteSpace: 'normal',
});

export const agentLogRow = style({
  display: 'flex',
  alignItems: 'baseline',
  gap: '6px',
  fontSize: '0.82rem',
  lineHeight: 1.4,
  color: text.primary,
});

export const agentLogRowKind = styleVariants({
  tool_done: {
    color: text.secondary,
    fontSize: '0.78rem',
  },
  thinking: {
    color: text.secondary,
    fontStyle: 'italic',
  },
  warning: {
    color: text.caution,
  },
  error: {
    color: text.critical,
  },
  result: {
    color: text.positive,
    fontWeight: 500,
  },
});

export const commentRawText = style({
  fontFamily: fonts.mono,
  fontSize: '0.76rem',
  color: text.secondary,
  whiteSpace: 'pre-wrap',
});
