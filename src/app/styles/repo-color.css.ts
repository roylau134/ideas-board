import { globalStyle } from '@vanilla-extract/css';

import { borders, surfaces, text } from './tokens/tokens';

globalStyle('.repo-color-dot', {
  width: '10px',
  height: '10px',
  borderRadius: '999px',
  flexShrink: 0,
  border: '1px solid rgba(0, 0, 0, 0.14)',
});

globalStyle('.repo-filter-color-dot', {
  width: '8px',
  height: '8px',
  borderRadius: '999px',
  flexShrink: 0,
  border: '1px solid rgba(0, 0, 0, 0.14)',
});

globalStyle('.repo-color-picker', {
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
});

globalStyle('.repo-color-picker-label', {
  fontSize: '0.8rem',
  fontWeight: 600,
  color: text.secondary,
});

globalStyle('.repo-color-controls', {
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '6px',
});

globalStyle('.repo-color-auto-btn', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  height: '26px',
  padding: '0 8px',
  borderRadius: '6px',
  border: `1px solid ${borders.standard}`,
  background: surfaces.surface,
  color: text.secondary,
  fontSize: '0.75rem',
  fontWeight: 600,
  cursor: 'pointer',
  transition: 'border-color 0.15s, background 0.15s, color 0.15s',
});

globalStyle('.repo-color-auto-btn:hover', {
  borderColor: borders.accent,
  color: text.primary,
});

globalStyle('.repo-color-auto-btn.active', {
  borderColor: borders.accent,
  background: surfaces.accentSoft,
  color: text.primary,
});

globalStyle('.repo-color-swatch', {
  width: '22px',
  height: '22px',
  borderRadius: '999px',
  border: '2px solid transparent',
  padding: 0,
  cursor: 'pointer',
  transition: 'transform 0.12s, box-shadow 0.12s',
});

globalStyle('.repo-color-swatch:hover', {
  transform: 'scale(1.12)',
});

globalStyle('.repo-color-swatch.active', {
  boxShadow: `0 0 0 2px ${surfaces.surface}, 0 0 0 4px ${text.primary}`,
});

globalStyle('.repo-color-custom-label', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  height: '26px',
  padding: '0 7px',
  borderRadius: '6px',
  border: `1px solid ${borders.standard}`,
  background: surfaces.surface,
  color: text.secondary,
  fontSize: '0.75rem',
  fontWeight: 500,
  cursor: 'pointer',
});

globalStyle('.repo-color-custom-label.active', {
  borderColor: borders.accent,
  background: surfaces.accentSoft,
  color: text.primary,
});

globalStyle('.repo-color-custom-input', {
  width: '18px',
  height: '18px',
  padding: 0,
  border: 'none',
  background: 'transparent',
  cursor: 'pointer',
});

globalStyle('.card-repo-accent-wrap', {
  borderRadius: '8px',
  position: 'relative',
});
