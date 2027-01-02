import { globalStyle } from '@vanilla-extract/css';

import { borders, surfaces, text } from './tokens/tokens';

globalStyle('.settings-tabs-bar', {
  padding: '0 18px',
  background: surfaces.surface,
  flexShrink: 0,
});

globalStyle('.settings-section-group', {
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
  padding: '14px',
  borderRadius: '8px',
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
});

globalStyle('.settings-section-heading', {
  paddingBottom: '6px',
  borderBottom: `1px solid ${borders.standard}`,
});

globalStyle('.repo-editor-toggle', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  padding: '2px 4px',
  margin: '-2px -4px',
  border: 'none',
  borderRadius: '6px',
  background: 'transparent',
  color: text.primary,
  cursor: 'pointer',
  textAlign: 'left',
});

globalStyle('.repo-editor-toggle:hover', {
  background: surfaces.hover,
});
