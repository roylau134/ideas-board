import { style } from '@vanilla-extract/css';

import { borders, surfaces, text } from '../../styles/tokens/tokens';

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

export const headerActionBtn = style({
  height: '40px',
  minHeight: '40px',
  padding: '6px 12px',
  whiteSpace: 'nowrap',
});

export const badge = style({
  display: 'inline-flex',
  alignItems: 'center',
});

export const repoPill = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  height: '40px',
  minHeight: '40px',
  maxWidth: '260px',
  padding: '6px 10px',
  borderRadius: '6px',
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  color: text.secondary,
  fontSize: '0.85rem',
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  selectors: {
    '&:hover': {
      borderColor: borders.accent,
      color: text.primary,
    },
  },
});

export const repoPillIcon = style({
  flexShrink: 0,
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
  height: '40px',
  minHeight: '40px',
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

export const repoFilterOption = style({
  background: surfaces.surface,
  color: text.primary,
});

export const repoFilterColorDot = style({
  width: '8px',
  height: '8px',
  borderRadius: '999px',
  flexShrink: 0,
  border: '1px solid rgba(0, 0, 0, 0.14)',
});
