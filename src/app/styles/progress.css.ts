import { globalStyle, keyframes } from '@vanilla-extract/css';

import { borders, surfaces, text, tones } from './tokens/tokens';

const pulseDot = keyframes({
  '0%, 100%': { opacity: 1, transform: 'scale(1)' },
  '50%': { opacity: 0.45, transform: 'scale(0.85)' },
});

globalStyle('.progress-dot', {
  display: 'inline-block',
  width: '7px',
  height: '7px',
  borderRadius: '999px',
  flexShrink: 0,
});

globalStyle('.progress-dot-active', {
  background: surfaces.positive,
  animation: `${pulseDot} 1.4s ease-in-out infinite`,
});

globalStyle('.progress-dot-quiet', {
  background: surfaces.caution,
  animation: `${pulseDot} 2s ease-in-out infinite`,
});

globalStyle('.progress-dot-possibly_stuck', {
  background: surfaces.critical,
  animation: `${pulseDot} 0.9s ease-in-out infinite`,
});

globalStyle('.card-progress', {
  marginBottom: '8px',
  padding: '7px 8px',
  borderRadius: '6px',
  background: surfaces.subtle,
  border: `1px solid ${tones.info.border}`,
  display: 'flex',
  flexDirection: 'column',
  gap: '3px',
});

globalStyle('.card-progress-quiet', {
  borderColor: tones.caution.border,
});

globalStyle('.card-progress-possibly_stuck', {
  borderColor: borders.critical,
  background: tones.critical.background,
});

globalStyle('.card-progress-row', {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '4px 6px',
  fontSize: '0.7rem',
  fontWeight: 600,
});

globalStyle('.card-progress-status', {
  display: 'inline-flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '4px 5px',
  color: text.primary,
  minWidth: 0,
});

globalStyle('.card-progress-timer', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '3px',
  color: text.secondary,
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
  flexShrink: 0,
});

globalStyle('.card-progress-activity', {
  fontSize: '0.74rem',
  color: text.primary,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
});

globalStyle('.card-progress-sub', {
  fontSize: '0.68rem',
  color: text.secondary,
});

globalStyle('.card-progress-possibly_stuck .card-progress-sub', {
  color: text.critical,
  fontWeight: 600,
});

globalStyle('.progress-panel', {
  background: surfaces.subtle,
  border: `1px solid ${tones.info.border}`,
  borderRadius: '8px',
  padding: '12px',
  display: 'flex',
  flexDirection: 'column',
  gap: '10px',
});

globalStyle('.progress-panel-quiet', {
  borderColor: tones.caution.border,
});

globalStyle('.progress-panel-out_of_credit', {
  borderColor: tones.brandAccent.border,
});

globalStyle('.progress-panel-possibly_stuck, .progress-panel-error', {
  borderColor: borders.critical,
});

globalStyle('.progress-panel-done', {
  borderColor: tones.positive.border,
});

globalStyle('.progress-panel-stopped', {
  borderColor: borders.standard,
});

globalStyle('.progress-panel-header', {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
  flexWrap: 'wrap',
});

globalStyle('.progress-panel-title', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  fontSize: '0.85rem',
});

globalStyle('.progress-panel-tags', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
});

globalStyle('.progress-tag', {
  fontSize: '0.7rem',
  padding: '2px 7px',
  borderRadius: '999px',
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  color: text.secondary,
});

globalStyle('.progress-badge', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '5px',
  fontSize: '0.7rem',
  fontWeight: 600,
  padding: '2px 8px',
  borderRadius: '999px',
});

globalStyle('.progress-badge-active, .progress-badge-done', {
  background: tones.positive.background,
  color: tones.positive.color,
});

globalStyle('.progress-badge-quiet', {
  background: tones.caution.background,
  color: tones.caution.color,
});

globalStyle('.progress-badge-out_of_credit', {
  background: tones.brandAccent.background,
  color: tones.brandAccent.color,
});

globalStyle('.progress-badge-possibly_stuck, .progress-badge-error', {
  background: tones.critical.background,
  color: tones.critical.color,
});

globalStyle('.progress-badge-stopped', {
  background: tones.neutral.background,
  color: tones.neutral.color,
});

globalStyle('.progress-metrics', {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
  gap: '8px',
});

globalStyle('.progress-metric', {
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  borderRadius: '6px',
  padding: '6px 8px',
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
  fontSize: '0.78rem',
});

globalStyle('.progress-metric-label', {
  fontSize: '0.68rem',
  color: text.secondary,
  textTransform: 'uppercase',
  letterSpacing: '0.03em',
});

globalStyle('.progress-current', {
  fontSize: '0.82rem',
  fontWeight: 500,
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  borderRadius: '6px',
  padding: '7px 10px',
  color: text.primary,
  overflowX: 'auto',
  whiteSpace: 'nowrap',
});
