import { keyframes, style, styleVariants } from '@vanilla-extract/css';
import { borders, surfaces, text, tones } from './tokens';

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
  quiet: {
    borderColor: tones.caution.border,
  },
  out_of_credit: {
    borderColor: tones.brandAccent.border,
  },
  possibly_stuck: {
    borderColor: borders.critical,
  },
  error: {
    borderColor: borders.critical,
  },
  done: {
    borderColor: tones.positive.border,
  },
  stopped: {
    borderColor: borders.standard,
  },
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
  done: {
    background: tones.positive.background,
    color: tones.positive.color,
  },
  quiet: {
    background: tones.caution.background,
    color: tones.caution.color,
  },
  out_of_credit: {
    background: tones.brandAccent.background,
    color: tones.brandAccent.color,
  },
  possibly_stuck: {
    background: tones.critical.background,
    color: tones.critical.color,
  },
  error: {
    background: tones.critical.background,
    color: tones.critical.color,
  },
  stopped: {
    background: tones.neutral.background,
    color: tones.neutral.color,
  },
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
