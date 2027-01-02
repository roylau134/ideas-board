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

export const repoColorDot = style({
  width: '10px',
  height: '10px',
  borderRadius: '999px',
  flexShrink: 0,
  border: '1px solid rgba(0, 0, 0, 0.14)',
});

export const repoColorPicker = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
});

export const repoColorPickerLabel = style({
  fontSize: '0.8rem',
  fontWeight: 600,
  color: text.secondary,
});

export const repoColorControls = style({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '6px',
});

export const repoColorAutoBtn = style({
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
  selectors: {
    '&:hover': {
      borderColor: borders.accent,
      color: text.primary,
    },
  },
});

export const repoColorAutoBtnActive = style({
  borderColor: borders.accent,
  background: surfaces.accentSoft,
  color: text.primary,
});

export const repoColorSwatch = style({
  width: '22px',
  height: '22px',
  borderRadius: '999px',
  border: '2px solid transparent',
  padding: 0,
  cursor: 'pointer',
  transition: 'transform 0.12s, box-shadow 0.12s',
  selectors: {
    '&:hover': {
      transform: 'scale(1.12)',
    },
  },
});

export const repoColorSwatchActive = style({
  boxShadow: `0 0 0 2px ${surfaces.surface}, 0 0 0 4px ${text.primary}`,
});

export const repoColorCustomLabel = style({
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

export const repoColorCustomLabelActive = style({
  borderColor: borders.accent,
  background: surfaces.accentSoft,
  color: text.primary,
});

export const repoColorCustomInput = style({
  width: '18px',
  height: '18px',
  padding: 0,
  border: 'none',
  background: 'transparent',
  cursor: 'pointer',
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
