import { globalStyle, style } from '@vanilla-extract/css';

import { borders, surfaces, text } from '../../styles/tokens/tokens';

export const modelSelector = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  height: '40px',
  minHeight: '40px',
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
