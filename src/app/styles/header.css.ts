import { globalStyle, keyframes, style, styleVariants } from '@vanilla-extract/css';
import { borders, surfaces, text, tones } from './tokens';
import { btn } from './base.css';

const refreshPulseDot = keyframes({
  '0%': { opacity: 1, transform: 'scale(1)' },
  '70%': { opacity: 0.45, transform: 'scale(1.25)' },
  '100%': { opacity: 1, transform: 'scale(1)' },
});

export const header = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  padding: '12px 20px',
  borderBottom: `1px solid ${borders.standard}`,
  background: surfaces.surface,
  gap: '12px 16px',
});

export const headerLeft = style({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '10px 12px',
  minWidth: 0,
});

export const headerTitle = style({
  fontSize: '1.1rem',
  fontWeight: 700,
  margin: 0,
});

export const headerActions = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
});

globalStyle(`${headerActions} ${btn}`, {
  minHeight: '36px',
  padding: '6px 12px',
});

export const badge = style({
  display: 'inline-flex',
  alignItems: 'center',
});

export const refreshPill = style({
  position: 'relative',
  display: 'inline-flex',
  flexDirection: 'column',
  justifyContent: 'space-between',
  minHeight: '32px',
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

export const repoPill = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  minHeight: '36px',
  maxWidth: '260px',
  padding: '6px 10px',
  borderRadius: '6px',
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  color: text.secondary,
  fontSize: '0.85rem',
  cursor: 'pointer',
  selectors: {
    '&:hover': {
      borderColor: borders.accent,
      color: text.primary,
    },
  },
});

export const repoPillText = style({
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
});

export const repoFilter = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  minHeight: '36px',
  padding: '4px 8px',
  borderRadius: '6px',
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  color: text.secondary,
  fontSize: '0.82rem',
  selectors: {
    '&:hover, &:focus-within': {
      borderColor: borders.accent,
    },
  },
});

export const repoFilterIcon = style({
  color: text.secondary,
  flexShrink: 0,
});

export const repoFilterSelect = style({
  background: 'transparent',
  border: 'none',
  color: text.primary,
  fontSize: '0.82rem',
  maxWidth: '200px',
  padding: '2px 4px',
  outline: 'none',
  cursor: 'pointer',
});

globalStyle(`${repoFilterSelect} option`, {
  background: surfaces.surface,
  color: text.primary,
});

export const modelSelector = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  minHeight: '36px',
  padding: '4px 6px 4px 8px',
  borderRadius: '6px',
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  color: text.secondary,
  fontSize: '0.82rem',
  selectors: {
    '&:hover, &:focus-within': {
      borderColor: borders.accent,
    },
  },
});

export const modelSelectorError = style({
  borderColor: borders.critical,
});

export const modelSelectorIcon = style({
  color: text.secondary,
  flexShrink: 0,
});

export const modelSelect = style({
  background: 'transparent',
  border: 'none',
  color: text.primary,
  fontSize: '0.82rem',
  maxWidth: '210px',
  minWidth: '120px',
  padding: '2px 4px',
  outline: 'none',
  cursor: 'pointer',
});

globalStyle(`${modelSelect} option`, {
  background: surfaces.surface,
  color: text.primary,
});

export const modelScanBtn = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  padding: '3px 7px',
  borderRadius: '4px',
  border: `1px solid ${borders.standard}`,
  background: surfaces.surface,
  color: text.secondary,
  fontSize: '0.75rem',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  selectors: {
    '&:hover:not(:disabled)': {
      borderColor: borders.accent,
      color: text.primary,
    },
    '&:disabled': {
      opacity: 0.65,
      cursor: 'wait',
    },
  },
});
