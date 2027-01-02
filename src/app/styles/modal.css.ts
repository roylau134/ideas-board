import { globalStyle } from '@vanilla-extract/css';

import { borders, fonts, scrim, surfaces, text, tones } from './tokens/tokens';

globalStyle('.pr-link', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  color: text.link,
  fontSize: '0.85rem',
  textDecoration: 'none',
  wordBreak: 'break-all',
});

globalStyle('.pr-link:hover', {
  color: text.linkHover,
  textDecoration: 'underline',
});

globalStyle('.pr-link-row', {
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '8px',
});

globalStyle('.pr-input-row, .model-input-row', {
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
});

globalStyle('.model-modal-scan-btn', {
  flexShrink: 0,
  whiteSpace: 'nowrap',
});

globalStyle('.model-scan-status', {
  fontSize: '0.78rem',
  padding: '5px 9px',
  borderRadius: '6px',
  border: '1px solid transparent',
});

globalStyle('.model-scan-status-idle', {
  color: tones.neutral.color,
  background: tones.neutral.background,
  borderColor: tones.neutral.border,
});

globalStyle('.model-scan-status-scanning', {
  color: tones.info.color,
  background: tones.info.background,
  borderColor: tones.info.border,
});

globalStyle('.model-scan-status-success', {
  color: tones.positive.color,
  background: tones.positive.background,
  borderColor: tones.positive.border,
});

globalStyle('.model-scan-status-warning', {
  color: tones.caution.color,
  background: tones.caution.background,
  borderColor: tones.caution.border,
});

globalStyle('.model-scan-status-error', {
  color: tones.critical.color,
  background: tones.critical.background,
  borderColor: tones.critical.border,
});

globalStyle('.pr-sync-feedback', {
  fontSize: '0.78rem',
  padding: '6px 10px',
  borderRadius: '6px',
  border: '1px solid transparent',
});

globalStyle('.pr-sync-feedback-success', {
  background: tones.positive.background,
  borderColor: tones.positive.border,
  color: tones.positive.color,
});

globalStyle('.pr-sync-feedback-info', {
  background: tones.info.background,
  borderColor: tones.info.border,
  color: tones.info.color,
});

globalStyle('.pr-sync-feedback-warning', {
  background: tones.caution.background,
  borderColor: tones.caution.border,
  color: tones.caution.color,
});

globalStyle('.pr-sync-feedback-error', {
  background: tones.critical.background,
  borderColor: tones.critical.border,
  color: tones.critical.color,
});

globalStyle('.modal-backdrop', {
  position: 'fixed',
  inset: 0,
  background: scrim.modalBackdrop,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '20px',
  zIndex: 50,
});

globalStyle('.modal', {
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

globalStyle('.modal-header', {
  padding: '14px 18px',
  borderBottom: `1px solid ${borders.standard}`,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '10px',
  flexShrink: 0,
});

globalStyle('.modal-header-title', {
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  minWidth: 0,
  flexWrap: 'wrap',
});

globalStyle('.modal-body', {
  padding: '18px',
  overflowY: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: '14px',
});

globalStyle('.field', {
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
});

globalStyle('.field label', {
  fontSize: '0.8rem',
  fontWeight: 600,
  color: text.secondary,
});

globalStyle('.field-hint', {
  fontSize: '0.75rem',
  color: text.secondary,
});

globalStyle('.field-hint code', {
  fontFamily: fonts.mono,
  color: text.primary,
});

globalStyle('.field label.checkbox-label', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '8px',
  fontSize: '0.85rem',
  fontWeight: 500,
  color: text.primary,
  cursor: 'pointer',
});

globalStyle(".field label.checkbox-label input[type='checkbox']", {
  width: '15px',
  height: '15px',
  accentColor: surfaces.formAccent,
  cursor: 'pointer',
});

globalStyle('.input, .textarea, .select', {
  background: surfaces.surface,
  border: `1px solid ${borders.field}`,
  borderRadius: '6px',
  padding: '8px 10px',
  fontSize: '0.9rem',
  color: text.primary,
  width: '100%',
});

globalStyle('.status-select-row', {
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
});

globalStyle('.cancelled-notice', {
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

globalStyle('.textarea', {
  minHeight: '90px',
  resize: 'vertical',
});

globalStyle('.comments', {
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
  maxHeight: '260px',
  overflowY: 'auto',
});

globalStyle('.comment', {
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  borderRadius: '8px',
  padding: '10px',
  fontSize: '0.85rem',
  whiteSpace: 'pre-wrap',
});

globalStyle('.comment-agent', {
  borderColor: tones.info.border,
});

globalStyle('.comment-header', {
  display: 'flex',
  justifyContent: 'space-between',
  fontSize: '0.75rem',
  color: text.secondary,
  marginBottom: '4px',
});

globalStyle('.comment-form', {
  display: 'flex',
  gap: '8px',
});

globalStyle('.comment-continue-bar', {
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

globalStyle('.comment-continue-label', {
  fontSize: '0.78rem',
  color: tones.info.color,
});

globalStyle('.comment-continue-actions', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
});

globalStyle('.comment-continue-bar .btn-continue', {
  background: surfaces.formAccent,
  borderColor: borders.accent,
  color: text.inverted,
  fontSize: '0.76rem',
  padding: '4px 9px',
});

globalStyle('.comment-continue-bar .btn-continue:hover:not(:disabled)', {
  background: surfaces.formAccentHover,
  borderColor: borders.accent,
});

globalStyle('.comment-continue-dismiss', {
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
});

globalStyle('.comment-continue-dismiss:hover', {
  borderColor: borders.standard,
  background: surfaces.hover,
  color: text.primary,
});

globalStyle('.modal-footer', {
  padding: '12px 18px',
  borderTop: `1px solid ${borders.standard}`,
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '10px',
  flexShrink: 0,
});

globalStyle('.modal-footer-actions', {
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '8px',
});

globalStyle('.modal-footer .btn', {
  minHeight: '40px',
  whiteSpace: 'nowrap',
});

globalStyle('.modal-footer > button, .modal-footer-actions > button', {
  width: 'auto',
});

globalStyle('.action-error', {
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
