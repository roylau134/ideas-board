import { style, styleVariants } from '@vanilla-extract/css';

import {
  borders,
  fonts,
  surfaces,
  text,
  tones,
} from '../../styles/tokens/tokens';

import { field } from '../../styles/modal.css';

export const settingsTabsBar = style({
  padding: '0 18px',
  background: surfaces.surface,
  flexShrink: 0,
});

export const settingsSectionGroup = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
  padding: '14px',
  borderRadius: '8px',
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
});

export const settingsSectionHeading = style({
  paddingBottom: '6px',
  borderBottom: `1px solid ${borders.standard}`,
});

export const cliArgsBox = style({
  marginTop: '4px',
  padding: '10px 12px',
  borderRadius: '8px',
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
});

export const cliArgsHeader = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
  fontSize: '0.76rem',
  fontWeight: 600,
  color: text.secondary,
});

export const cliArgsCode = style({
  fontFamily: fonts.mono,
  color: text.primary,
});

export const cliArgsRefreshBtn = style({
  padding: '2px 8px',
  fontSize: '0.72rem',
  gap: '4px',
});

export const cliArgsList = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
  maxHeight: '180px',
  overflowY: 'auto',
  paddingRight: '4px',
});

export const cliArgItem = style({
  display: 'flex',
  alignItems: 'flex-start',
  gap: '8px',
  fontSize: '0.8rem',
  fontWeight: 400,
  color: text.primary,
  cursor: 'pointer',
  padding: '3px 4px',
  borderRadius: '5px',
  selectors: {
    '&:hover': {
      background: surfaces.hover,
    },
    [`${field} &`]: {
      display: 'flex',
      alignItems: 'flex-start',
      gap: '8px',
      fontSize: '0.8rem',
      fontWeight: 400,
      color: text.primary,
      cursor: 'pointer',
      padding: '3px 4px',
      borderRadius: '5px',
    },
  },
});

export const cliArgCheckbox = style({
  width: '14px',
  height: '14px',
  marginTop: '2px',
  flexShrink: 0,
  accentColor: surfaces.formAccent,
  cursor: 'pointer',
});

export const cliArgText = style({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  gap: '6px',
  lineHeight: 1.35,
});

export const cliArgFlag = style({
  fontFamily: fonts.mono,
  fontSize: '0.76rem',
  color: tones.info.color,
  background: tones.info.background,
  border: `1px solid ${tones.info.border}`,
  borderRadius: '4px',
  padding: '0 5px',
});

export const cliArgDesc = style({
  fontSize: '0.76rem',
  color: text.secondary,
});

export const modelScanStatus = style({
  fontSize: '0.78rem',
  padding: '5px 9px',
  borderRadius: '6px',
  border: '1px solid transparent',
});

export const modelScanStatusVariant = styleVariants({
  idle: {
    color: tones.neutral.color,
    background: tones.neutral.background,
    borderColor: tones.neutral.border,
  },
  scanning: {
    color: tones.info.color,
    background: tones.info.background,
    borderColor: tones.info.border,
  },
  success: {
    color: tones.positive.color,
    background: tones.positive.background,
    borderColor: tones.positive.border,
  },
  warning: {
    color: tones.caution.color,
    background: tones.caution.background,
    borderColor: tones.caution.border,
  },
  error: {
    color: tones.critical.color,
    background: tones.critical.background,
    borderColor: tones.critical.border,
  },
});
