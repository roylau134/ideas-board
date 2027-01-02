import { globalStyle } from '@vanilla-extract/css';

import { borders, surfaces, text, tones } from './tokens/tokens';

globalStyle('.modal-card-detail', {
  maxWidth: 'min(1160px, 95vw)',
  height: 'min(88vh, 860px)',
});

globalStyle('.modal-body-card-detail', {
  padding: 0,
  overflow: 'hidden',
  flex: 1,
  minHeight: 0,
  display: 'block',
});

globalStyle('.card-detail-layout', {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.05fr)',
  height: '100%',
  minHeight: 0,
});

globalStyle('.card-detail-main', {
  padding: '18px',
  overflowY: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: '14px',
  borderRight: `1px solid ${borders.standard}`,
  minHeight: 0,
});

globalStyle('.card-detail-description', {
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  borderRadius: '8px',
  padding: '10px 12px',
  fontSize: '0.85rem',
  lineHeight: 1.55,
});

globalStyle('.card-detail-comments', {
  padding: '16px 18px',
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
  minHeight: 0,
  overflow: 'hidden',
  background: surfaces.subtle,
});

globalStyle('.jira-comments-header', {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '8px',
  flexShrink: 0,
});

globalStyle('.jira-comments-title', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  fontSize: '0.84rem',
  fontWeight: 600,
  color: text.primary,
});

globalStyle('.jira-comments-tabs', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  borderRadius: '7px',
  padding: '2px',
});

globalStyle('.jira-tab-btn', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '5px',
  background: 'transparent',
  border: 'none',
  borderRadius: '5px',
  padding: '4px 9px',
  fontSize: '0.75rem',
  fontWeight: 500,
  color: text.secondary,
  cursor: 'pointer',
});

globalStyle('.jira-tab-btn:hover', {
  color: text.primary,
  background: surfaces.hover,
});

globalStyle('.jira-tab-btn.active', {
  background: tones.accent.background,
  color: tones.accent.color,
  fontWeight: 600,
});

globalStyle('.jira-tab-count', {
  fontSize: '0.7rem',
  padding: '0 5px',
  borderRadius: '999px',
  background: surfaces.muted,
  color: 'inherit',
});

globalStyle('.jira-comments-list', {
  flex: 1,
  minHeight: 0,
  maxHeight: 'none',
  overflowY: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
  paddingRight: '4px',
});

globalStyle('.jira-comments-empty', {
  padding: '28px 16px',
  textAlign: 'center',
  fontSize: '0.82rem',
  color: text.secondary,
  border: `1px dashed ${borders.standard}`,
  borderRadius: '8px',
});

globalStyle('.jira-comment', {
  display: 'flex',
  alignItems: 'flex-start',
  gap: '10px',
  background: 'transparent',
  border: 'none',
  padding: 0,
  whiteSpace: 'normal',
});

globalStyle('.jira-comment-avatar', {
  width: '30px',
  height: '30px',
  borderRadius: '999px',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  marginTop: '2px',
  border: `1px solid ${borders.standard}`,
});

globalStyle('.jira-comment-avatar-agent', {
  background: tones.info.background,
  borderColor: tones.info.border,
  color: tones.info.color,
});

globalStyle('.jira-comment-avatar-user', {
  background: tones.neutral.background,
  borderColor: tones.neutral.border,
  color: text.primary,
});

globalStyle('.jira-comment-avatar-system', {
  background: tones.caution.background,
  borderColor: tones.caution.border,
  color: tones.caution.color,
});

globalStyle('.jira-comment-card', {
  flex: 1,
  minWidth: 0,
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  borderRadius: '8px',
  padding: '10px 12px',
});

globalStyle('.comment-agent .jira-comment-card', {
  borderColor: tones.info.border,
});

globalStyle('.comment-system .jira-comment-card', {
  borderColor: tones.caution.border,
});

globalStyle('.jira-comment-header', {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
  marginBottom: '6px',
  fontSize: '0.76rem',
  color: text.secondary,
});

globalStyle('.jira-comment-author', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  color: text.primary,
  fontWeight: 600,
});

globalStyle('.jira-role-badge', {
  fontSize: '0.66rem',
  fontWeight: 600,
  padding: '1px 6px',
  borderRadius: '999px',
  textTransform: 'uppercase',
  letterSpacing: '0.03em',
});

globalStyle('.jira-role-badge-agent', {
  background: tones.info.background,
  color: tones.info.color,
  border: `1px solid ${tones.info.border}`,
});

globalStyle('.jira-role-badge-user', {
  background: tones.neutral.background,
  color: tones.neutral.color,
  border: `1px solid ${tones.neutral.border}`,
});

globalStyle('.jira-role-badge-system', {
  background: tones.caution.background,
  color: tones.caution.color,
  border: `1px solid ${tones.caution.border}`,
});

globalStyle('.jira-comment-content', {
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
  fontSize: '0.84rem',
  lineHeight: 1.55,
  overflowWrap: 'anywhere',
});

globalStyle('.comment-markdown', {
  fontSize: '0.84rem',
  lineHeight: 1.55,
});

globalStyle('.jira-comment-composer', {
  flexShrink: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
  paddingTop: '10px',
  borderTop: `1px solid ${borders.standard}`,
});

globalStyle('.jira-comment-form', {
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
});

globalStyle('.jira-comment-textarea', {
  minHeight: '68px',
  maxHeight: '160px',
  resize: 'vertical',
  fontFamily: 'inherit',
  lineHeight: 1.45,
});

globalStyle('.jira-comment-form-footer', {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
});

globalStyle('.jira-comment-hint', {
  fontSize: '0.72rem',
  color: text.secondary,
});

globalStyle('.modal-card-detail', {
  '@media': {
    '(max-width: 860px)': {
      height: 'auto',
      maxHeight: '92vh',
    },
  },
});

globalStyle('.modal-body-card-detail', {
  '@media': {
    '(max-width: 860px)': {
      overflowY: 'auto',
    },
  },
});

globalStyle('.card-detail-layout', {
  '@media': {
    '(max-width: 860px)': {
      gridTemplateColumns: '1fr',
      height: 'auto',
    },
  },
});

globalStyle('.card-detail-main', {
  '@media': {
    '(max-width: 860px)': {
      borderRight: 'none',
      borderBottom: `1px solid ${borders.standard}`,
      overflowY: 'visible',
    },
  },
});

globalStyle('.card-detail-comments', {
  '@media': {
    '(max-width: 860px)': {
      overflow: 'visible',
    },
  },
});

globalStyle('.jira-comments-list', {
  '@media': {
    '(max-width: 860px)': {
      maxHeight: '360px',
    },
  },
});
