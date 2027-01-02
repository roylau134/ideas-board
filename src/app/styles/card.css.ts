import { globalStyle } from '@vanilla-extract/css';

import { borders, fonts, surfaces, text, tones } from './tokens/tokens';

globalStyle('.card', {
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  borderRadius: '8px',
  padding: '12px',
  cursor: 'pointer',
  transition:
    'border-color 0.15s, background 0.15s, box-shadow 0.15s, transform 0.1s',
});

globalStyle('.card:hover', {
  borderColor: borders.accent,
});

globalStyle('.card-conflict', {
  borderColor: borders.critical,
  background: tones.critical.background,
  boxShadow: `inset 3px 0 0 ${borders.critical}`,
});

globalStyle('.card-conflict:hover', {
  borderColor: borders.critical,
});

globalStyle('.card-cancelled', {
  opacity: 0.78,
  background: surfaces.muted,
  borderColor: borders.standard,
});

globalStyle('.card-cancelled:hover', {
  opacity: 0.96,
  borderColor: borders.strong,
});

globalStyle('.card-cancelled .card-title', {
  textDecoration: 'line-through',
  color: text.secondary,
});

globalStyle('.card-header-row', {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '6px',
  marginBottom: '4px',
});

globalStyle('.card-repo-badge', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  padding: '1px 6px',
  borderRadius: '4px',
  background: tones.info.background,
  border: `1px solid ${tones.info.border}`,
  color: tones.info.color,
  fontSize: '0.68rem',
  fontWeight: 600,
  maxWidth: '130px',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

globalStyle('.card-key-group', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
});

globalStyle('.card-key-badge', {
  display: 'inline-flex',
  alignItems: 'center',
  padding: '1px 6px',
  borderRadius: '4px',
  background: tones.neutral.background,
  border: `1px solid ${tones.neutral.border}`,
  color: text.primary,
  fontFamily: fonts.mono,
  fontSize: '0.7rem',
  fontWeight: 700,
  letterSpacing: '0.02em',
  lineHeight: 1.3,
  whiteSpace: 'nowrap',
});

globalStyle('.card-copy-link-btn', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  padding: '2px 7px',
  borderRadius: '4px',
  border: `1px solid ${borders.standard}`,
  background: surfaces.subtle,
  color: text.secondary,
  fontSize: '0.72rem',
  fontWeight: 600,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  transition: 'border-color 0.15s, color 0.15s, background 0.15s',
});

globalStyle('.card-copy-link-btn:hover', {
  borderColor: borders.accent,
  color: text.primary,
  background: surfaces.accentSoft,
});

globalStyle('.card-copy-link-btn-copied', {
  borderColor: tones.positive.border,
  color: tones.positive.color,
  background: tones.positive.background,
});

globalStyle('.card-title', {
  fontWeight: 600,
  fontSize: '0.9rem',
  marginBottom: '6px',
  color: text.primary,
});

globalStyle('.card-meta', {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '6px 8px',
  fontSize: '0.75rem',
  color: text.secondary,
});

globalStyle('.card-meta-left', {
  display: 'inline-flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '6px',
  minWidth: 0,
});

globalStyle('.card-pr-pill', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '3px',
  padding: '1px 6px',
  borderRadius: '4px',
  background: tones.info.background,
  border: `1px solid ${tones.info.border}`,
  color: tones.info.color,
  fontSize: '0.7rem',
  fontWeight: 600,
  textDecoration: 'none',
  whiteSpace: 'nowrap',
});

globalStyle('.card-pr-pill:hover', {
  background: surfaces.accentSoftHover,
  textDecoration: 'underline',
});

globalStyle('.card-pr-pill-conflict', {
  background: tones.critical.background,
  borderColor: tones.critical.border,
  color: tones.critical.color,
});

globalStyle('.card-pr-pill-conflict:hover', {
  background: surfaces.criticalSoftHover,
});

globalStyle('.card-pr-missing', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '3px',
  padding: '1px 6px',
  borderRadius: '4px',
  background: tones.caution.background,
  border: `1px solid ${tones.caution.border}`,
  color: tones.caution.color,
  fontSize: '0.7rem',
  fontWeight: 600,
  lineHeight: 1.3,
  whiteSpace: 'nowrap',
});

globalStyle('.card-pr-status', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '3px',
  padding: '1px 6px',
  borderRadius: '4px',
  fontSize: '0.68rem',
  fontWeight: 600,
  lineHeight: 1.3,
  whiteSpace: 'nowrap',
  border: '1px solid transparent',
});

globalStyle('.card-pr-status-open', {
  background: tones.info.background,
  borderColor: tones.info.border,
  color: tones.info.color,
});

globalStyle('.card-pr-status-draft', {
  background: tones.neutral.background,
  borderColor: tones.neutral.border,
  color: tones.neutral.color,
});

globalStyle('.card-pr-status-approved, .card-pr-status-merged', {
  background: tones.positive.background,
  borderColor: tones.positive.border,
  color: tones.positive.color,
});

globalStyle('.card-pr-status-changes', {
  background: tones.caution.background,
  borderColor: tones.caution.border,
  color: tones.caution.color,
});

globalStyle('.card-pr-status-conflict', {
  background: tones.critical.background,
  borderColor: borders.critical,
  color: tones.critical.color,
});

globalStyle('.card-pr-status-closed', {
  background: tones.neutral.background,
  borderColor: tones.neutral.border,
  color: tones.neutral.color,
});

globalStyle('.status-pill', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  padding: '2px 7px',
  borderRadius: '4px',
  fontSize: '0.7rem',
  fontWeight: 600,
  whiteSpace: 'nowrap',
});

globalStyle('.status-running', {
  background: tones.info.background,
  color: tones.info.color,
});

globalStyle('.status-resolving', {
  background: tones.caution.background,
  border: `1px solid ${tones.caution.border}`,
  color: tones.caution.color,
});

globalStyle('.status-queued', {
  background: tones.caution.background,
  color: tones.caution.color,
});

globalStyle('.status-out_of_credit', {
  background: tones.brandAccent.background,
  border: `1px solid ${tones.brandAccent.border}`,
  color: tones.brandAccent.color,
});

globalStyle('.status-error', {
  background: tones.critical.background,
  color: tones.critical.color,
});

globalStyle('.card-status-group', {
  display: 'inline-flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '6px',
  maxWidth: '100%',
});

globalStyle('.card-resolve-btn', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '3px',
  padding: '2px 7px',
  borderRadius: '4px',
  border: `1px solid ${borders.critical}`,
  background: tones.critical.background,
  color: tones.critical.color,
  fontSize: '0.7rem',
  fontWeight: 600,
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  transition: 'background 0.15s, border-color 0.15s',
});

globalStyle('.card-resolve-btn:hover:not(:disabled)', {
  background: surfaces.critical,
  borderColor: borders.critical,
  color: text.inverted,
});

globalStyle('.card-resolve-btn:disabled', {
  opacity: 0.55,
  cursor: 'not-allowed',
});

globalStyle('.card-resolve-btn-active, .card-resolve-btn-active:disabled', {
  opacity: 1,
  background: tones.caution.background,
  borderColor: borders.caution,
  color: tones.caution.color,
  cursor: 'progress',
});

globalStyle('.card-stop-btn', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '3px',
  padding: '1px 6px',
  borderRadius: '4px',
  border: `1px solid ${tones.critical.border}`,
  background: tones.critical.background,
  color: tones.critical.color,
  fontSize: '0.7rem',
  fontWeight: 600,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
});

globalStyle('.card-stop-btn:hover', {
  background: surfaces.criticalSoftHover,
});

globalStyle('.status-plan_ready, .card-mode-plan', {
  background: tones.promote.background,
  color: tones.promote.color,
});
