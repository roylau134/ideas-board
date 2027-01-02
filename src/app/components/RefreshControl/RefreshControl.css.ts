import { keyframes, style, styleVariants } from '@vanilla-extract/css';

import { borders, surfaces, text, tones } from '../../styles/tokens/tokens';

const refreshPulseDot = keyframes({
  '0%': { opacity: 1, transform: 'scale(1)' },
  '70%': { opacity: 0.45, transform: 'scale(1.25)' },
  '100%': { opacity: 1, transform: 'scale(1)' },
});

export const refreshPill = style({
  position: 'relative',
  display: 'inline-flex',
  flexDirection: 'column',
  justifyContent: 'space-between',
  height: '40px',
  minHeight: '40px',
  borderRadius: '6px',
  border: `1px solid ${borders.standard}`,
  background: surfaces.subtle,
  overflow: 'hidden',
  fontSize: '0.75rem',
  lineHeight: 1.2,
  whiteSpace: 'nowrap',
  transition: 'border-color 0.2s, background 0.2s',
});

export const refreshState = styleVariants({
  active: {
    borderColor: borders.positiveLight,
  },
  syncing: {
    borderColor: borders.accentLight,
    background: tones.accent.background,
    color: tones.accent.color,
  },
  paused: {
    borderColor: borders.cautionLight,
    color: tones.caution.color,
  },
  error: {
    borderColor: borders.criticalLight,
    background: tones.critical.background,
    color: tones.critical.color,
  },
  offline: {
    borderColor: borders.criticalLight,
    background: tones.critical.background,
    color: tones.critical.color,
  },
});

export const refreshPillRow = style({
  display: 'inline-flex',
  alignItems: 'stretch',
  flex: 1,
});

export const refreshTriggerBtn = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '5px',
  padding: '4px 8px',
  minHeight: '28px',
  border: 'none',
  background: 'transparent',
  color: 'inherit',
  cursor: 'pointer',
  transition: 'background 0.15s',
  selectors: {
    '&:hover:not(:disabled)': {
      background: surfaces.hover,
    },
    '&:disabled': {
      opacity: 0.75,
      cursor: 'wait',
    },
  },
});

export const refreshLabel = style({
  fontWeight: 600,
  fontVariantNumeric: 'tabular-nums',
});

export const refreshDetail = style({
  color: text.secondary,
  fontSize: '0.68rem',
  fontVariantNumeric: 'tabular-nums',
  selectors: {
    [`${refreshState.syncing} &`]: {
      color: tones.accent.color,
    },
  },
});

export const refreshDot = style({
  width: '6px',
  height: '6px',
  borderRadius: '999px',
  background: surfaces.positive,
  flexShrink: 0,
  animation: `${refreshPulseDot} 2s ease-out infinite`,
});

export const refreshToggleBtn = style({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '24px',
  padding: 0,
  border: 'none',
  borderLeft: `1px solid ${borders.standard}`,
  borderRadius: 0,
  background: 'transparent',
  color: text.secondary,
  cursor: 'pointer',
  transition: 'background 0.15s, color 0.15s',
  selectors: {
    '&:hover': {
      background: surfaces.hover,
      color: text.primary,
    },
  },
});

export const refreshProgressTrack = style({
  display: 'block',
  width: '100%',
  height: '2px',
  background: surfaces.muted,
});

export const refreshProgressFill = style({
  display: 'block',
  height: '100%',
  background: surfaces.positive,
  transition: 'width 0.22s linear',
  selectors: {
    [`${refreshState.syncing} &`]: {
      background: surfaces.formAccent,
    },
    [`${refreshState.error} &, ${refreshState.offline} &`]: {
      background: surfaces.critical,
    },
    [`${refreshState.paused} &`]: {
      background: surfaces.caution,
    },
  },
});
