import { globalStyle } from '@vanilla-extract/css';

import { borders, tones } from './tokens/tokens';

globalStyle('.credit-alert', {
  display: 'flex',
  alignItems: 'flex-start',
  gap: '10px',
  padding: '10px 18px',
  borderTop: `1px solid ${tones.brandAccent.border}`,
  background: tones.brandAccent.background,
  fontSize: '0.82rem',
  color: tones.brandAccent.color,
  flexShrink: 0,
});

globalStyle('.credit-alert strong', {
  color: tones.brandAccent.color,
});

globalStyle('.modal-feedback-banner', {
  display: 'flex',
  alignItems: 'flex-start',
  gap: '10px',
  padding: '10px 18px',
  borderTop: `1px solid ${borders.standard}`,
  fontSize: '0.82rem',
  flexShrink: 0,
});

globalStyle('.modal-feedback-icon', {
  display: 'inline-flex',
  alignItems: 'center',
  paddingTop: '2px',
  flexShrink: 0,
});

globalStyle('.modal-feedback-copy', {
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
  minWidth: 0,
});

globalStyle('.modal-feedback-title', {
  fontSize: '0.83rem',
});

globalStyle('.modal-feedback-detail', {
  fontSize: '0.78rem',
  opacity: 0.9,
  wordBreak: 'break-word',
});

globalStyle('.modal-feedback-info', {
  background: tones.info.background,
  borderTopColor: tones.info.border,
  color: tones.info.color,
});

globalStyle('.modal-feedback-running, .modal-feedback-warning', {
  background: tones.caution.background,
  borderTopColor: tones.caution.border,
  color: tones.caution.color,
});

globalStyle('.modal-feedback-success', {
  background: tones.positive.background,
  borderTopColor: tones.positive.border,
  color: tones.positive.color,
});

globalStyle('.modal-feedback-error', {
  background: tones.critical.background,
  borderTopColor: tones.critical.border,
  color: tones.critical.color,
});
