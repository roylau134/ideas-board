import { globalStyle } from '@vanilla-extract/css';

import { borders, surfaces, text, tones } from './tokens/tokens';

globalStyle('.board', {
  display: 'grid',
  gridAutoFlow: 'column',
  gridAutoColumns: 'minmax(240px, 1fr)',
  gap: '14px',
  padding: '16px 20px',
  overflowX: 'auto',
  flex: 1,
});

globalStyle('.column', {
  display: 'flex',
  flexDirection: 'column',
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  borderRadius: '10px',
  minHeight: 0,
  transition: 'border-color 0.2s',
});

globalStyle('.column-pickup-paused', {
  borderColor: borders.cautionLight,
  background: tones.caution.background,
});

globalStyle('.column-pickup-paused .column-header', {
  borderBottomColor: borders.cautionLight,
});

globalStyle('.column-cancelled', {
  borderStyle: 'dashed',
  borderColor: borders.standard,
  background: surfaces.muted,
});

globalStyle('.column-cancelled .column-header', {
  borderBottomColor: borders.standard,
});

globalStyle('.column-cancelled .column-title', {
  color: text.secondary,
});

globalStyle('.column-title-icon', {
  flexShrink: 0,
  opacity: 0.85,
});

globalStyle('.column-pickup-btn', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  padding: '2px 7px',
  borderRadius: '999px',
  border: `1px solid ${borders.standard}`,
  background: surfaces.surface,
  color: text.secondary,
  fontSize: '0.7rem',
  fontWeight: 600,
  whiteSpace: 'nowrap',
  flexShrink: 0,
  cursor: 'pointer',
});

globalStyle('.column-pickup-btn:hover:not(:disabled)', {
  borderColor: borders.caution,
  color: text.caution,
});

globalStyle('.column-pickup-btn.paused', {
  background: tones.caution.background,
  borderColor: borders.caution,
  color: tones.caution.color,
});

globalStyle('.column-pickup-btn.paused:hover:not(:disabled)', {
  background: surfaces.cautionLight,
});

globalStyle('.column-pickup-btn:disabled', {
  opacity: 0.55,
  cursor: 'not-allowed',
});

globalStyle('.column-plan-btn', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  padding: '2px 7px',
  borderRadius: '999px',
  border: `1px solid ${borders.standard}`,
  background: surfaces.surface,
  color: text.secondary,
  fontSize: '0.7rem',
  fontWeight: 600,
  whiteSpace: 'nowrap',
  flexShrink: 0,
  cursor: 'pointer',
});

globalStyle('.column-plan-btn:hover:not(:disabled)', {
  borderColor: borders.promote,
  color: text.promote,
});

globalStyle('.column-plan-btn.active', {
  background: tones.promote.background,
  borderColor: borders.promote,
  color: tones.promote.color,
});

globalStyle('.column-plan-btn.active:hover:not(:disabled)', {
  background: surfaces.promoteLight,
});

globalStyle('.column-plan-btn:disabled', {
  opacity: 0.55,
  cursor: 'not-allowed',
});

globalStyle('.column-empty-hint', {
  fontSize: '0.76rem',
  lineHeight: 1.45,
  color: text.secondary,
  background: surfaces.surface,
  border: `1px dashed ${borders.standard}`,
  borderRadius: '8px',
  padding: '10px 11px',
});

globalStyle('.column-header', {
  padding: '12px 14px',
  minHeight: '46px',
  borderBottom: `1px solid ${borders.standard}`,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
});

globalStyle('.column-title', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  fontWeight: 600,
  fontSize: '0.9rem',
  whiteSpace: 'nowrap',
  flexShrink: 0,
});

globalStyle('.column-header-meta', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  whiteSpace: 'nowrap',
  flexShrink: 0,
});

globalStyle('.column-warning-pill', {
  fontSize: '0.7rem',
  fontWeight: 600,
  color: tones.caution.color,
  background: tones.caution.background,
  border: `1px solid ${tones.caution.border}`,
  padding: '1px 6px',
  borderRadius: '999px',
  whiteSpace: 'nowrap',
  flexShrink: 0,
});

globalStyle('.column-sync-btn', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  padding: '2px 7px',
  borderRadius: '999px',
  border: `1px solid ${tones.accent.border}`,
  background: tones.accent.background,
  color: tones.accent.color,
  fontSize: '0.7rem',
  fontWeight: 600,
  whiteSpace: 'nowrap',
  flexShrink: 0,
  cursor: 'pointer',
});

globalStyle('.column-sync-btn:hover:not(:disabled)', {
  background: surfaces.accentSoftHover,
  color: text.linkHover,
});

globalStyle('.column-sync-btn:disabled', {
  opacity: 0.55,
  cursor: 'not-allowed',
});

globalStyle('.column-count', {
  fontSize: '0.75rem',
  color: text.secondary,
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  padding: '2px 7px',
  borderRadius: '999px',
  whiteSpace: 'nowrap',
  flexShrink: 0,
});

globalStyle('.column-body', {
  padding: '10px',
  display: 'flex',
  flexDirection: 'column',
  gap: '10px',
  overflowY: 'auto',
  flex: 1,
});
