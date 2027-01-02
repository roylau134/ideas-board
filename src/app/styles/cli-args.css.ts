import { globalStyle } from '@vanilla-extract/css';

import { borders, fonts, surfaces, text, tones } from './tokens/tokens';

globalStyle('.cli-args-box', {
  marginTop: '4px',
  padding: '10px 12px',
  borderRadius: '8px',
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
});

globalStyle('.cli-args-header', {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
  fontSize: '0.76rem',
  fontWeight: 600,
  color: text.secondary,
});

globalStyle('.cli-args-refresh-btn', {
  padding: '2px 8px',
  fontSize: '0.72rem',
  gap: '4px',
});

globalStyle('.cli-args-header code', {
  fontFamily: fonts.mono,
  color: text.primary,
});

globalStyle('.cli-args-list', {
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
  maxHeight: '180px',
  overflowY: 'auto',
  paddingRight: '4px',
});

globalStyle('.field label.cli-arg-item', {
  display: 'flex',
  alignItems: 'flex-start',
  gap: '8px',
  fontSize: '0.8rem',
  fontWeight: 400,
  color: text.primary,
  cursor: 'pointer',
  padding: '3px 4px',
  borderRadius: '5px',
});

globalStyle('.field label.cli-arg-item:hover', {
  background: surfaces.hover,
});

globalStyle(".field label.cli-arg-item input[type='checkbox']", {
  width: '14px',
  height: '14px',
  marginTop: '2px',
  flexShrink: 0,
  accentColor: surfaces.formAccent,
  cursor: 'pointer',
});

globalStyle('.cli-arg-text', {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  gap: '6px',
  lineHeight: 1.35,
});

globalStyle('.cli-arg-flag', {
  fontFamily: fonts.mono,
  fontSize: '0.76rem',
  color: tones.info.color,
  background: tones.info.background,
  border: `1px solid ${tones.info.border}`,
  borderRadius: '4px',
  padding: '0 5px',
});

globalStyle('.cli-arg-desc', {
  fontSize: '0.76rem',
  color: text.secondary,
});
