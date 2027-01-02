import { keyframes, style, styleVariants } from '@vanilla-extract/css';

import {
  borders,
  fonts,
  surfaces,
  text,
  tones,
} from '../../styles/tokens/tokens';

const pulseDot = keyframes({
  '0%, 100%': { opacity: 1, transform: 'scale(1)' },
  '50%': { opacity: 0.45, transform: 'scale(0.85)' },
});

export const progressDot = style({
  display: 'inline-block',
  width: '7px',
  height: '7px',
  borderRadius: '999px',
  flexShrink: 0,
});

export const progressDotHealth = styleVariants({
  active: {
    background: surfaces.positive,
    animation: `${pulseDot} 1.4s ease-in-out infinite`,
  },
  quiet: {
    background: surfaces.caution,
    animation: `${pulseDot} 2s ease-in-out infinite`,
  },
  possibly_stuck: {
    background: surfaces.critical,
    animation: `${pulseDot} 0.9s ease-in-out infinite`,
  },
});

export const progressPanel = style({
  background: surfaces.subtle,
  border: `1px solid ${tones.info.border}`,
  borderRadius: '8px',
  padding: '12px',
  display: 'flex',
  flexDirection: 'column',
  gap: '10px',
});

export const progressPanelState = styleVariants({
  active: {},
  quiet: { borderColor: tones.caution.border },
  out_of_credit: { borderColor: tones.brandAccent.border },
  possibly_stuck: { borderColor: borders.critical },
  error: { borderColor: borders.critical },
  done: { borderColor: tones.positive.border },
  stopped: { borderColor: borders.standard },
});

export const progressPanelHeader = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
  flexWrap: 'wrap',
});

export const progressPanelTitle = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  fontSize: '0.85rem',
});

export const progressPanelTags = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
});

export const progressTag = style({
  fontSize: '0.7rem',
  padding: '2px 7px',
  borderRadius: '999px',
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  color: text.secondary,
});

export const progressBadge = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '5px',
  fontSize: '0.7rem',
  fontWeight: 600,
  padding: '2px 8px',
  borderRadius: '999px',
});

export const progressBadgeState = styleVariants({
  active: {
    background: tones.positive.background,
    color: tones.positive.color,
  },
  done: { background: tones.positive.background, color: tones.positive.color },
  quiet: { background: tones.caution.background, color: tones.caution.color },
  out_of_credit: {
    background: tones.brandAccent.background,
    color: tones.brandAccent.color,
  },
  possibly_stuck: {
    background: tones.critical.background,
    color: tones.critical.color,
  },
  error: { background: tones.critical.background, color: tones.critical.color },
  stopped: { background: tones.neutral.background, color: tones.neutral.color },
});

export const progressMetrics = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
  gap: '8px',
});

export const progressMetric = style({
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  borderRadius: '6px',
  padding: '6px 8px',
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
  fontSize: '0.78rem',
});

export const progressMetricLabel = style({
  fontSize: '0.68rem',
  color: text.secondary,
  textTransform: 'uppercase',
  letterSpacing: '0.03em',
});

export const progressCurrent = style({
  fontSize: '0.82rem',
  fontWeight: 500,
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  borderRadius: '6px',
  padding: '7px 10px',
  color: text.primary,
  overflowX: 'auto',
  whiteSpace: 'nowrap',
});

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
  tool_done: { color: text.secondary },
  error: { color: text.critical },
  warning: { color: text.critical },
  result: { color: text.positive },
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

export const logSourceBadge = style({
  flexShrink: 0,
  fontSize: '0.62rem',
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: '0.03em',
  borderRadius: '999px',
  padding: '0 6px',
  lineHeight: 1.5,
  border: `1px solid ${borders.standard}`,
});

export const logSourceBadgeVariant = styleVariants({
  server: {
    background: tones.neutral.background,
    borderColor: tones.neutral.border,
    color: tones.neutral.color,
  },
  llm: {
    background: tones.info.background,
    borderColor: tones.info.border,
    color: tones.info.color,
  },
});

export const logSourceServer = style({
  color: text.secondary,
});

export const runModeVariant = styleVariants({
  plan: { background: tones.promote.background, color: tones.promote.color },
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

export const progressPanelFooter = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: '8px',
});

export const progressPromptBtn = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  fontSize: '0.76rem',
});
