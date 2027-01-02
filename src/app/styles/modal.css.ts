import { globalStyle, style } from '@vanilla-extract/css';

import { borders, fonts, scrim, surfaces, text, tones } from './tokens/tokens';

import { btn } from './base.css';

export const modalBackdrop = style({
  position: 'fixed',
  inset: 0,
  background: scrim.modalBackdrop,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '20px',
  zIndex: 50,
});

export const modal = style({
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  borderRadius: '12px',
  width: '100%',
  maxWidth: '680px',
  maxHeight: '90vh',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
});

export const modalHeader = style({
  padding: '14px 18px',
  borderBottom: `1px solid ${borders.standard}`,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '10px',
  flexShrink: 0,
});

export const modalHeaderTitle = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  minWidth: 0,
  flexWrap: 'wrap',
});

export const modalBody = style({
  padding: '18px',
  overflowY: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: '14px',
});

export const modalFooter = style({
  padding: '12px 18px',
  borderTop: `1px solid ${borders.standard}`,
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '10px',
  flexShrink: 0,
});

export const modalFooterActions = style({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '8px',
});

globalStyle(`${modalFooter} ${btn}`, {
  minHeight: '40px',
  whiteSpace: 'nowrap',
});

globalStyle(`${modalFooter} > button, ${modalFooterActions} > button`, {
  width: 'auto',
});

export const field = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
});

globalStyle(`${field} label`, {
  fontSize: '0.8rem',
  fontWeight: 600,
  color: text.secondary,
});

export const fieldHint = style({
  fontSize: '0.75rem',
  color: text.secondary,
});

globalStyle(`${fieldHint} code`, {
  fontFamily: fonts.mono,
  color: text.primary,
});

export const inputRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
});

export const input = style({
  background: surfaces.surface,
  border: `1px solid ${borders.field}`,
  borderRadius: '6px',
  padding: '8px 10px',
  fontSize: '0.9rem',
  color: text.primary,
  width: '100%',
});

export const select = input;

export const textarea = style([
  input,
  {
    minHeight: '90px',
    resize: 'vertical',
  },
]);

export const actionError = style({
  color: tones.critical.color,
  fontSize: '0.85rem',
  background: tones.critical.background,
  border: `1px solid ${tones.critical.border}`,
  borderRadius: '6px',
  padding: '8px 10px',
});
