import { globalStyle } from '@vanilla-extract/css';

import { borders, fonts, surfaces, text, tones } from './tokens/tokens';

globalStyle('.plan-section', {
  background: surfaces.subtle,
  border: `1px solid ${tones.info.border}`,
  borderRadius: '8px',
  padding: '12px',
});

globalStyle('.plan-section-approved', {
  borderColor: tones.positive.border,
});

globalStyle('.plan-section-header', {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
});

globalStyle('.plan-header-right', {
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
});

globalStyle('.plan-section-title', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  color: text.primary,
});

globalStyle('.plan-status-badge', {
  fontSize: '0.72rem',
  fontWeight: 600,
  padding: '2px 8px',
  borderRadius: '999px',
});

globalStyle('.plan-status-awaiting', {
  background: tones.caution.background,
  color: tones.caution.color,
  border: `1px solid ${tones.caution.border}`,
});

globalStyle('.plan-status-approved', {
  background: tones.positive.background,
  color: tones.positive.color,
  border: `1px solid ${tones.positive.border}`,
});

globalStyle('.plan-content', {
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  borderRadius: '6px',
  padding: '12px 14px',
  fontSize: '0.85rem',
  lineHeight: 1.55,
  maxHeight: '360px',
  overflowY: 'auto',
});

globalStyle('.plan-empty', {
  fontSize: '0.82rem',
  color: text.secondary,
});

globalStyle('.plan-actions', {
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '8px',
  marginTop: '6px',
});

globalStyle('.plan-editor', {
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
});

globalStyle('.plan-editor-toolbar', {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '8px',
});

globalStyle('.plan-editor-tabs', {
  display: 'inline-flex',
  gap: '4px',
});

globalStyle('.plan-tab-btn.active', {
  background: tones.accent.background,
  borderColor: borders.accent,
  color: tones.accent.color,
});

globalStyle('.plan-editor-textarea', {
  fontFamily: fonts.mono,
  fontSize: '0.82rem',
  lineHeight: 1.5,
  minHeight: '180px',
  resize: 'vertical',
});

globalStyle('.plan-file-input', {
  display: 'none',
});

globalStyle('.btn-approve', {
  background: surfaces.positive,
  borderColor: borders.positive,
  color: text.inverted,
});

globalStyle('.btn-approve:hover:not(:disabled)', {
  opacity: 0.92,
});

globalStyle('.md-body > *:first-child', {
  marginTop: 0,
});

globalStyle('.md-body > *:last-child', {
  marginBottom: 0,
});

globalStyle('.md-h1, .md-h2, .md-h3, .md-h4', {
  color: text.primary,
  margin: '12px 0 6px',
  fontWeight: 600,
  lineHeight: 1.3,
});

globalStyle('.md-h1', {
  fontSize: '1.15rem',
  borderBottom: `1px solid ${borders.standard}`,
  paddingBottom: '4px',
});

globalStyle('.md-h2', {
  fontSize: '1.02rem',
});

globalStyle('.md-h3', {
  fontSize: '0.93rem',
});

globalStyle('.md-h4', {
  fontSize: '0.86rem',
});

globalStyle('.md-p', {
  margin: '6px 0',
  whiteSpace: 'pre-wrap',
});

globalStyle('.md-list', {
  margin: '6px 0',
  paddingLeft: '20px',
});

globalStyle('.md-list li', {
  margin: '3px 0',
});

globalStyle('.md-inline-code', {
  background: surfaces.muted,
  border: `1px solid ${borders.standard}`,
  borderRadius: '4px',
  padding: '1px 5px',
  fontFamily: fonts.mono,
  fontSize: '0.8rem',
  color: text.primary,
});

globalStyle('.md-code-block', {
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  borderRadius: '6px',
  padding: '10px 12px',
  margin: '8px 0',
  overflowX: 'auto',
  fontFamily: fonts.mono,
  fontSize: '0.79rem',
  lineHeight: 1.45,
  color: text.primary,
});

globalStyle('.md-blockquote', {
  margin: '8px 0',
  padding: '4px 12px',
  borderLeft: `3px solid ${borders.accent}`,
  color: text.secondary,
  background: surfaces.subtle,
  borderRadius: '0 4px 4px 0',
});

globalStyle('.md-link', {
  color: text.link,
  textDecoration: 'underline',
});

globalStyle('.md-hr', {
  border: 'none',
  borderTop: `1px solid ${borders.standard}`,
  margin: '10px 0',
});

globalStyle('.md-table-wrap', {
  overflowX: 'auto',
  margin: '8px 0',
});

globalStyle('.md-table', {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: '0.8rem',
});

globalStyle('.md-table th, .md-table td', {
  border: `1px solid ${borders.standard}`,
  padding: '6px 8px',
  textAlign: 'left',
});

globalStyle('.md-table th', {
  background: surfaces.muted,
  fontWeight: 600,
});

globalStyle('.md-image-link', {
  display: 'inline-block',
  margin: '6px 0',
});

globalStyle('.md-image', {
  maxWidth: '100%',
  maxHeight: '280px',
  borderRadius: '6px',
  border: `1px solid ${borders.standard}`,
  display: 'block',
});

globalStyle('.md-mermaid-diagram', {
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  borderRadius: '6px',
  padding: '10px',
  margin: '8px 0',
  overflowX: 'auto',
  display: 'flex',
  justifyContent: 'center',
});

globalStyle('.md-mermaid-diagram svg', {
  maxWidth: '100%',
  height: 'auto',
});

globalStyle('.md-mermaid-loading', {
  fontSize: '0.78rem',
  color: text.secondary,
  padding: '8px',
});

globalStyle('.md-mermaid-error', {
  fontSize: '0.76rem',
  color: text.critical,
  marginBottom: '4px',
});
