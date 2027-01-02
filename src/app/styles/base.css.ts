import { globalStyle, keyframes, style } from '@vanilla-extract/css';
import { borders, fonts, surfaces, text, tones } from './tokens';

const spinKeyframes = keyframes({
  from: { transform: 'rotate(0deg)' },
  to: { transform: 'rotate(360deg)' },
});

globalStyle('*', {
  boxSizing: 'border-box',
});

globalStyle('body', {
  margin: 0,
  fontFamily: fonts.sans,
  background: surfaces.body,
  color: text.primary,
  lineHeight: 1.5,
});

globalStyle('button, input, textarea, select', {
  font: 'inherit',
  color: 'inherit',
});

export const braidBtnInner = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
});

export const braidBanners = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
});

export const syncBannerWrap = style({
  width: '100%',
});

export const syncBannerRow = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '10px 16px',
});

export const app = style({
  display: 'flex',
  flexDirection: 'column',
  height: '100vh',
});

export const btn = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  padding: '7px 12px',
  borderRadius: '6px',
  border: `1px solid ${borders.standard}`,
  background: surfaces.surface,
  color: text.primary,
  cursor: 'pointer',
  fontSize: '0.875rem',
  fontWeight: 500,
  selectors: {
    '&:hover': {
      background: surfaces.hover,
    },
    '&:disabled': {
      opacity: 0.55,
      cursor: 'not-allowed',
    },
  },
});

export const btnSm = style({
  padding: '4px 8px',
  fontSize: '0.78rem',
});

export const btnPrimary = style({
  background: surfaces.formAccent,
  borderColor: borders.accent,
  color: text.inverted,
  selectors: {
    '&:hover': {
      background: surfaces.formAccentHover,
    },
  },
});

export const btnContinue = style({
  background: surfaces.brandAccent,
  borderColor: borders.brandAccent,
  color: text.inverted,
  selectors: {
    '&:hover:not(:disabled)': {
      background: surfaces.brandAccentHover,
      borderColor: borders.brandAccent,
    },
  },
});

export const btnDanger = style({
  background: tones.critical.background,
  borderColor: tones.critical.border,
  color: tones.critical.color,
});

export const btnWarning = style({
  background: tones.caution.background,
  borderColor: tones.caution.border,
  color: tones.caution.color,
  selectors: {
    '&:hover:not(:disabled)': {
      background: surfaces.cautionLight,
      borderColor: borders.caution,
    },
  },
});

export const btnWarningActive = style({
  opacity: 1,
  background: tones.caution.background,
  borderColor: borders.caution,
  color: tones.caution.color,
  boxShadow: `0 0 0 1px ${borders.cautionLight}`,
  cursor: 'progress',
  selectors: {
    '&:disabled': {
      opacity: 1,
      background: tones.caution.background,
      borderColor: borders.caution,
      color: tones.caution.color,
      boxShadow: `0 0 0 1px ${borders.cautionLight}`,
      cursor: 'progress',
    },
  },
});

export const btnConflict = style({
  background: tones.critical.background,
  borderColor: borders.critical,
  color: tones.critical.color,
  selectors: {
    '&:hover:not(:disabled)': {
      background: surfaces.critical,
      borderColor: borders.critical,
      color: text.inverted,
    },
  },
});

export const btnMuted = style({
  background: tones.neutral.background,
  borderColor: tones.neutral.border,
  color: tones.neutral.color,
  whiteSpace: 'nowrap',
  selectors: {
    '&:hover:not(:disabled)': {
      background: surfaces.hover,
      borderColor: borders.strong,
      color: text.primary,
    },
  },
});

export const spin = style({
  animation: `${spinKeyframes} 1s linear infinite`,
});
