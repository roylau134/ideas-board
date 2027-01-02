import { globalStyle, style, styleVariants } from '@vanilla-extract/css';
import { borders, fonts, scrim, surfaces, text, tones } from './tokens';
import { btnContinue } from './base.css';

export const prLink = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  color: text.link,
  fontSize: '0.85rem',
  textDecoration: 'none',
  wordBreak: 'break-all',
  selectors: {
    '&:hover': {
      color: text.linkHover,
      textDecoration: 'underline',
    },
  },
});

export const prLinkRow = style({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '8px',
});

export const inputRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
});

export const modelModalScanBtn = style({
  flexShrink: 0,
  whiteSpace: 'nowrap',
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

export const prSyncFeedback = style({
  fontSize: '0.78rem',
  padding: '6px 10px',
  borderRadius: '6px',
  border: '1px solid transparent',
});

export const prSyncFeedbackVariant = styleVariants({
  success: {
    background: tones.positive.background,
    borderColor: tones.positive.border,
    color: tones.positive.color,
  },
  info: {
    background: tones.info.background,
    borderColor: tones.info.border,
    color: tones.info.color,
  },
  warning: {
    background: tones.caution.background,
    borderColor: tones.caution.border,
    color: tones.caution.color,
  },
  error: {
    background: tones.critical.background,
    borderColor: tones.critical.border,
    color: tones.critical.color,
  },
});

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

export const checkboxLabel = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '8px',
  fontSize: '0.85rem',
  fontWeight: 500,
  color: text.primary,
  cursor: 'pointer',
});

globalStyle(`${field} label${checkboxLabel}`, {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '8px',
  fontSize: '0.85rem',
  fontWeight: 500,
  color: text.primary,
  cursor: 'pointer',
});

globalStyle(`${checkboxLabel} input[type='checkbox']`, {
  width: '15px',
  height: '15px',
  accentColor: surfaces.formAccent,
  cursor: 'pointer',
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

export const statusSelectRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
});

export const cancelledNotice = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  fontSize: '0.8rem',
  color: text.secondary,
  background: surfaces.muted,
  border: `1px dashed ${borders.standard}`,
  borderRadius: '6px',
  padding: '7px 10px',
});

export const commentAgent = style({
  borderColor: tones.info.border,
});

export const commentContinueBar = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '8px',
  padding: '7px 10px',
  borderRadius: '8px',
  background: tones.info.background,
  border: `1px solid ${tones.info.border}`,
});

export const commentContinueLabel = style({
  fontSize: '0.78rem',
  color: tones.info.color,
});

export const commentContinueActions = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
});

globalStyle(`${commentContinueBar} ${btnContinue}`, {
  background: surfaces.formAccent,
  borderColor: borders.accent,
  color: text.inverted,
  fontSize: '0.76rem',
  padding: '4px 9px',
});

globalStyle(`${commentContinueBar} ${btnContinue}:hover:not(:disabled)`, {
  background: surfaces.formAccentHover,
  borderColor: borders.accent,
});

export const commentContinueDismiss = style({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '24px',
  height: '24px',
  padding: 0,
  borderRadius: '5px',
  border: '1px solid transparent',
  background: 'transparent',
  color: text.secondary,
  cursor: 'pointer',
  selectors: {
    '&:hover': {
      borderColor: borders.standard,
      background: surfaces.hover,
      color: text.primary,
    },
  },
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

export const actionError = style({
  color: tones.critical.color,
  fontSize: '0.85rem',
  background: tones.critical.background,
  border: `1px solid ${tones.critical.border}`,
  borderRadius: '6px',
  padding: '8px 10px',
});

globalStyle('.repo-editor-list', {
  display: 'flex',
  flexDirection: 'column',
  gap: '10px',
});

globalStyle('.repo-editor-header', {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
});

globalStyle('.repo-editor-item', {
  display: 'flex',
  flexDirection: 'column',
  gap: '10px',
  padding: '12px',
  borderRadius: '8px',
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
});

globalStyle('.repo-editor-item-header', {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '8px',
});
