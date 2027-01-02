import { globalStyle, keyframes } from '@vanilla-extract/css';

import { borders, surfaces, text, tones } from './tokens/tokens';

const refreshPulseDot = keyframes({
  '0%': { opacity: 1, transform: 'scale(1)' },
  '70%': { opacity: 0.45, transform: 'scale(1.25)' },
  '100%': { opacity: 1, transform: 'scale(1)' },
});

globalStyle('.header', {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  padding: '12px 20px',
  borderBottom: `1px solid ${borders.standard}`,
  background: surfaces.surface,
  gap: '12px 16px',
});

globalStyle('.header-left', {
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '10px 12px',
  minWidth: 0,
});

globalStyle('.header-title', {
  fontSize: '1.1rem',
  fontWeight: 700,
  margin: 0,
});

globalStyle('.header-actions', {
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
});

globalStyle('.header-actions .btn', {
  height: '40px',
  minHeight: '40px',
  padding: '6px 12px',
  whiteSpace: 'nowrap',
});

globalStyle('.badge, .badge.offline', {
  display: 'inline-flex',
  alignItems: 'center',
});

globalStyle('.refresh-pill', {
  position: 'relative',
  display: 'inline-flex',
  flexDirection: 'column',
  justifyContent: 'space-between',
  height: '40px',
  minHeight: '40px',
  borderRadius: '6px',
  border: `1px solid ${borders.standard}`,
  background: surfaces.subtle,
  overflow: 'hidden',
  fontSize: '0.75rem',
  lineHeight: 1.2,
  whiteSpace: 'nowrap',
  transition: 'border-color 0.2s, background 0.2s',
});

globalStyle('.refresh-pill-row', {
  display: 'inline-flex',
  alignItems: 'stretch',
  flex: 1,
});

globalStyle('.refresh-trigger-btn', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '5px',
  padding: '4px 8px',
  minHeight: '28px',
  border: 'none',
  background: 'transparent',
  color: 'inherit',
  cursor: 'pointer',
  transition: 'background 0.15s',
});

globalStyle('.refresh-trigger-btn:hover:not(:disabled)', {
  background: surfaces.hover,
});

globalStyle('.refresh-trigger-btn:disabled', {
  opacity: 0.75,
  cursor: 'wait',
});

globalStyle('.refresh-label', {
  fontWeight: 600,
  fontVariantNumeric: 'tabular-nums',
});

globalStyle('.refresh-detail', {
  color: text.secondary,
  fontSize: '0.68rem',
  fontVariantNumeric: 'tabular-nums',
});

globalStyle('.refresh-dot', {
  width: '6px',
  height: '6px',
  borderRadius: '999px',
  background: surfaces.positive,
  flexShrink: 0,
  animation: `${refreshPulseDot} 2s ease-out infinite`,
});

globalStyle('.refresh-active', {
  borderColor: borders.positiveLight,
});

globalStyle('.refresh-syncing', {
  borderColor: borders.accentLight,
  background: tones.accent.background,
  color: tones.accent.color,
});

globalStyle('.refresh-syncing .refresh-detail', {
  color: tones.accent.color,
});

globalStyle('.refresh-paused', {
  borderColor: borders.cautionLight,
  color: tones.caution.color,
});

globalStyle('.refresh-error, .refresh-offline', {
  borderColor: borders.criticalLight,
  background: tones.critical.background,
  color: tones.critical.color,
});

globalStyle('.refresh-toggle-btn', {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '24px',
  padding: 0,
  border: 'none',
  borderLeft: `1px solid ${borders.standard}`,
  borderRadius: 0,
  background: 'transparent',
  color: text.secondary,
  cursor: 'pointer',
  transition: 'background 0.15s, color 0.15s',
});

globalStyle('.refresh-toggle-btn:hover', {
  background: surfaces.hover,
  color: text.primary,
});

globalStyle('.refresh-progress-track', {
  display: 'block',
  width: '100%',
  height: '2px',
  background: surfaces.muted,
});

globalStyle('.refresh-progress-fill', {
  display: 'block',
  height: '100%',
  background: surfaces.positive,
  transition: 'width 0.22s linear',
});

globalStyle('.refresh-syncing .refresh-progress-fill', {
  background: surfaces.formAccent,
});

globalStyle(
  '.refresh-error .refresh-progress-fill, .refresh-offline .refresh-progress-fill',
  {
    background: surfaces.critical,
  },
);

globalStyle('.refresh-paused .refresh-progress-fill', {
  background: surfaces.caution,
});

globalStyle('.sync-banner', {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '12px',
  padding: '8px 20px',
  fontSize: '0.82rem',
  borderBottom: `1px solid ${borders.standard}`,
});

globalStyle('.sync-banner-text', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '8px',
  minWidth: 0,
});

globalStyle('.sync-banner-error', {
  background: tones.critical.background,
  borderBottomColor: tones.critical.border,
  color: tones.critical.color,
});

globalStyle('.sync-banner-success', {
  background: tones.positive.background,
  borderBottomColor: tones.positive.border,
  color: tones.positive.color,
});

globalStyle('.sync-banner-warning', {
  background: tones.caution.background,
  borderBottomColor: tones.caution.border,
  color: tones.caution.color,
});

globalStyle(
  '.sync-banner-wrap.sync-banner-error, .sync-banner-wrap.sync-banner-success, .sync-banner-wrap.sync-banner-warning',
  {
    background: 'transparent',
    borderBottom: 'none',
    color: 'inherit',
  },
);

globalStyle('.repo-pill', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  height: '40px',
  minHeight: '40px',
  maxWidth: '260px',
  padding: '6px 10px',
  borderRadius: '6px',
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  color: text.secondary,
  fontSize: '0.85rem',
  whiteSpace: 'nowrap',
  cursor: 'pointer',
});

globalStyle('.repo-pill svg', {
  flexShrink: 0,
});

globalStyle('.repo-pill-text', {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
});

globalStyle('.repo-pill:hover', {
  borderColor: borders.accent,
  color: text.primary,
});

globalStyle('.repo-filter', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  height: '40px',
  minHeight: '40px',
  padding: '4px 8px',
  borderRadius: '6px',
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  color: text.secondary,
  fontSize: '0.82rem',
});

globalStyle('.repo-filter:hover, .repo-filter:focus-within', {
  borderColor: borders.accent,
});

globalStyle('.repo-filter-icon', {
  color: text.secondary,
  flexShrink: 0,
});

globalStyle('.repo-filter-select', {
  background: 'transparent',
  border: 'none',
  color: text.primary,
  fontSize: '0.82rem',
  maxWidth: '200px',
  padding: '2px 4px',
  outline: 'none',
  cursor: 'pointer',
});

globalStyle('.repo-filter-select option', {
  background: surfaces.surface,
  color: text.primary,
});

globalStyle('.model-selector', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  height: '40px',
  minHeight: '40px',
  padding: '4px 6px 4px 8px',
  borderRadius: '6px',
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  color: text.secondary,
  fontSize: '0.82rem',
});

globalStyle('.model-selector:hover, .model-selector:focus-within', {
  borderColor: borders.accent,
});

globalStyle('.model-selector-error', {
  borderColor: borders.critical,
});

globalStyle('.model-selector-icon', {
  color: text.secondary,
  flexShrink: 0,
});

globalStyle('.model-select', {
  background: 'transparent',
  border: 'none',
  color: text.primary,
  fontSize: '0.82rem',
  maxWidth: '210px',
  minWidth: '120px',
  padding: '2px 4px',
  outline: 'none',
  cursor: 'pointer',
});

globalStyle('.model-select option', {
  background: surfaces.surface,
  color: text.primary,
});

globalStyle('.model-scan-btn', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  padding: '3px 7px',
  borderRadius: '4px',
  border: `1px solid ${borders.standard}`,
  background: surfaces.surface,
  color: text.secondary,
  fontSize: '0.75rem',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
});

globalStyle('.model-scan-btn:hover:not(:disabled)', {
  borderColor: borders.accent,
  color: text.primary,
});

globalStyle('.model-scan-btn:disabled', {
  opacity: 0.65,
  cursor: 'wait',
});
