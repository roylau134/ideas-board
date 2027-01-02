import { globalStyle } from '@vanilla-extract/css';

import { borders, fonts, surfaces, text } from './tokens/tokens';

globalStyle('.progress-panel-footer', {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: '8px',
});

globalStyle('.progress-prompt-btn', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  fontSize: '0.76rem',
});

globalStyle('.prompt-modal-backdrop', {
  zIndex: 60,
});

globalStyle('.prompt-modal', {
  maxWidth: '740px',
});

globalStyle('.prompt-modal-header-actions', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '8px',
});

globalStyle('.prompt-modal-body', {
  gap: '10px',
});

globalStyle('.prompt-modal-meta', {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '8px',
  fontSize: '0.78rem',
  color: text.secondary,
});

globalStyle('.prompt-modal-meta code', {
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  borderRadius: '4px',
  padding: '1px 6px',
  color: text.primary,
  fontSize: '0.76rem',
});

globalStyle('.prompt-modal-content', {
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
