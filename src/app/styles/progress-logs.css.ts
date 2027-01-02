import { globalStyle } from '@vanilla-extract/css';

import { borders, fonts, surfaces, text, tones } from './tokens/tokens';

globalStyle('.progress-steps', {
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
  maxHeight: '140px',
  overflowY: 'auto',
  fontSize: '0.78rem',
  color: text.primary,
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  borderRadius: '6px',
  padding: '7px 9px',
});

globalStyle('.progress-step', {
  display: 'flex',
  alignItems: 'baseline',
  gap: '6px',
  lineHeight: 1.35,
  minWidth: 0,
});

globalStyle('.progress-step .log-text', {
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
});

globalStyle('.progress-step-tool_done', {
  color: text.secondary,
});

globalStyle('.progress-step-error, .progress-step-warning', {
  color: text.critical,
});

globalStyle('.progress-step-result', {
  color: text.positive,
});

globalStyle('.log-source-badge', {
  flexShrink: 0,
  fontSize: '0.62rem',
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: '0.03em',
  borderRadius: '999px',
  padding: '0 6px',
  lineHeight: 1.5,
  border: `1px solid ${borders.standard}`,
});

globalStyle('.log-source-badge-server', {
  background: tones.neutral.background,
  borderColor: tones.neutral.border,
  color: tones.neutral.color,
});

globalStyle('.log-source-badge-llm', {
  background: tones.info.background,
  borderColor: tones.info.border,
  color: tones.info.color,
});

globalStyle('.progress-step-source-server, .agent-log-row-source-server', {
  color: text.secondary,
});

globalStyle('.log-time', {
  fontFamily: fonts.mono,
  fontSize: '0.7rem',
  color: text.secondary,
  fontVariantNumeric: 'tabular-nums',
  flexShrink: 0,
});

globalStyle('.log-icon', {
  flexShrink: 0,
  fontSize: '0.78rem',
});

globalStyle('.log-text', {
  minWidth: 0,
  wordBreak: 'break-word',
});

globalStyle('.log-repeat-badge', {
  flexShrink: 0,
  fontSize: '0.68rem',
  fontWeight: 600,
  fontVariantNumeric: 'tabular-nums',
  color: text.secondary,
  background: surfaces.muted,
  border: `1px solid ${borders.standard}`,
  borderRadius: '999px',
  padding: '0 6px',
});

globalStyle('.card-mode-tag', {
  fontSize: '0.64rem',
  fontWeight: 600,
  padding: '1px 5px',
  borderRadius: '999px',
  border: `1px solid ${borders.standard}`,
  whiteSpace: 'nowrap',
});

globalStyle(
  '.card-mode-resolve_conflict, .progress-tag-mode-resolve_conflict',
  {
    background: tones.caution.background,
    borderColor: tones.caution.border,
    color: tones.caution.color,
  },
);

globalStyle(
  '.card-mode-update, .progress-tag-mode-update, .card-mode-continue, .progress-tag-mode-continue',
  {
    background: tones.info.background,
    borderColor: tones.info.border,
    color: tones.info.color,
  },
);

globalStyle('.comment-header-meta', {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '8px',
});

globalStyle('.comment-raw-toggle', {
  background: 'transparent',
  border: `1px solid ${borders.standard}`,
  borderRadius: '999px',
  color: text.secondary,
  fontSize: '0.68rem',
  padding: '1px 7px',
  cursor: 'pointer',
});

globalStyle('.comment-raw-toggle:hover', {
  color: text.primary,
  borderColor: borders.strong,
});

globalStyle('.agent-log-list', {
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
  whiteSpace: 'normal',
});

globalStyle('.agent-log-row', {
  display: 'flex',
  alignItems: 'baseline',
  gap: '6px',
  fontSize: '0.82rem',
  lineHeight: 1.4,
  color: text.primary,
});

globalStyle('.agent-log-row-tool_done', {
  color: text.secondary,
  fontSize: '0.78rem',
});

globalStyle('.agent-log-row-thinking', {
  color: text.secondary,
  fontStyle: 'italic',
});

globalStyle('.agent-log-row-warning', {
  color: text.caution,
});

globalStyle('.agent-log-row-error', {
  color: text.critical,
});

globalStyle('.agent-log-row-result', {
  color: text.positive,
  fontWeight: 500,
});

globalStyle('.comment-raw-text', {
  fontFamily: fonts.mono,
  fontSize: '0.76rem',
  color: text.secondary,
  whiteSpace: 'pre-wrap',
});
