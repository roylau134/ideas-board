import { globalStyle, style } from '@vanilla-extract/css';
import { borders, fonts, surfaces, text } from './tokens';

export const progressPanelFooter = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: '8px',
});

export const progressPromptBtn = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  fontSize: '0.76rem',
});

export const promptModalBackdrop = style({
  zIndex: 60,
});

export const promptModal = style({
  maxWidth: '740px',
});

export const promptModalHeaderActions = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '8px',
});

export const promptModalBody = style({
  gap: '10px',
});

export const promptModalMeta = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '8px',
  fontSize: '0.78rem',
  color: text.secondary,
});

globalStyle(`${promptModalMeta} code`, {
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  borderRadius: '4px',
  padding: '1px 6px',
  color: text.primary,
  fontSize: '0.76rem',
});

export const promptModalContent = style({
  margin: 0,
  padding: '12px 14px',
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  borderRadius: '8px',
  fontFamily: fonts.mono,
  fontSize: '0.8rem',
  lineHeight: 1.5,
  color: text.primary,
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-word',
  overflowY: 'auto',
  maxHeight: '60vh',
});
