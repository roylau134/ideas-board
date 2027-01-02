import { style } from '@vanilla-extract/css';

import { borders, surfaces, text } from '../../styles/tokens/tokens';

export const repoEditorList = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '10px',
});

export const repoEditorHeader = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
});

export const repoEditorItem = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '10px',
  padding: '12px',
  borderRadius: '8px',
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
});

export const repoEditorItemHeader = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '8px',
});

export const repoEditorToggle = style({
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
  selectors: {
    '&:hover': {
      background: surfaces.hover,
    },
  },
});
