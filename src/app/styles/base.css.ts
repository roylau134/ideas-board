import { globalStyle, keyframes } from '@vanilla-extract/css';

import { borders, fonts, surfaces, text, tones } from './tokens/tokens';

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

globalStyle('.braid-btn-inner', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  whiteSpace: 'nowrap',
});

globalStyle('.braid-banners', {
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
});

globalStyle('.sync-banner-wrap', {
  width: '100%',
});

globalStyle('.braid-banners .sync-banner-wrap > div', {
  paddingTop: '5px',
  paddingBottom: '5px',
  paddingLeft: '12px',
  paddingRight: '12px',
});

globalStyle('.sync-banner-row', {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '4px 12px',
});

globalStyle('.braid-banners .sync-banner-row button', {
  minHeight: '26px',
  height: '26px',
  paddingTop: '0',
  paddingBottom: '0',
  paddingLeft: '10px',
  paddingRight: '10px',
});

globalStyle('button, input, textarea, select', {
  font: 'inherit',
  color: 'inherit',
});

globalStyle('.app', {
  display: 'flex',
  flexDirection: 'column',
  height: '100vh',
});

globalStyle('.btn', {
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
  lineHeight: 1.2,
  whiteSpace: 'nowrap',
});

globalStyle('.btn:hover', {
  background: surfaces.hover,
});

globalStyle('.btn-sm', {
  padding: '4px 8px',
  fontSize: '0.78rem',
});

globalStyle('.btn-primary', {
  background: surfaces.formAccent,
  borderColor: borders.accent,
  color: text.inverted,
});

globalStyle('.btn-primary:hover', {
  background: surfaces.formAccentHover,
});

globalStyle('.btn-continue', {
  background: surfaces.brandAccent,
  borderColor: borders.brandAccent,
  color: text.inverted,
});

globalStyle('.btn-continue:hover:not(:disabled)', {
  background: surfaces.brandAccentHover,
  borderColor: borders.brandAccent,
});

globalStyle('.btn-danger', {
  background: tones.critical.background,
  borderColor: tones.critical.border,
  color: tones.critical.color,
});

globalStyle('.btn-warning', {
  background: tones.caution.background,
  borderColor: tones.caution.border,
  color: tones.caution.color,
});

globalStyle('.btn-warning:hover:not(:disabled)', {
  background: surfaces.cautionLight,
  borderColor: borders.caution,
});

globalStyle('.btn-warning-active, .btn-warning-active:disabled', {
  opacity: 1,
  background: tones.caution.background,
  borderColor: borders.caution,
  color: tones.caution.color,
  boxShadow: `0 0 0 1px ${borders.cautionLight}`,
  cursor: 'progress',
});

globalStyle('.btn-conflict', {
  background: tones.critical.background,
  borderColor: borders.critical,
  color: tones.critical.color,
});

globalStyle('.btn-conflict:hover:not(:disabled)', {
  background: surfaces.critical,
  borderColor: borders.critical,
  color: text.inverted,
});

globalStyle('.btn-muted', {
  background: tones.neutral.background,
  borderColor: tones.neutral.border,
  color: tones.neutral.color,
  whiteSpace: 'nowrap',
});

globalStyle('.btn-muted:hover:not(:disabled)', {
  background: surfaces.hover,
  borderColor: borders.strong,
  color: text.primary,
});

globalStyle('.btn:disabled', {
  opacity: 0.55,
  cursor: 'not-allowed',
});

globalStyle('.spin', {
  animation: `${spinKeyframes} 1s linear infinite`,
});
