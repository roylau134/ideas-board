import { globalStyle, style, styleVariants } from '@vanilla-extract/css';

import {
  borders,
  fonts,
  surfaces,
  text,
  tones,
} from '../../styles/tokens/tokens';

import { btnContinue } from '../../styles/base.css';

export const jiraCommentsHeader = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '8px',
  flexShrink: 0,
});

export const jiraCommentsTitle = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  fontSize: '0.84rem',
  fontWeight: 600,
  color: text.primary,
});

export const jiraCommentsTabs = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  borderRadius: '7px',
  padding: '2px',
});

export const jiraTabBtn = style({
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
  selectors: {
    '&:hover': {
      color: text.primary,
      background: surfaces.hover,
    },
  },
});

export const jiraTabBtnActive = style({
  background: tones.accent.background,
  color: tones.accent.color,
  fontWeight: 600,
});

export const jiraTabCount = style({
  fontSize: '0.7rem',
  padding: '0 5px',
  borderRadius: '999px',
  background: surfaces.muted,
  color: 'inherit',
});

export const jiraCommentsList = style({
  flex: 1,
  minHeight: 0,
  maxHeight: 'none',
  overflowY: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
  paddingRight: '4px',
  '@media': {
    '(max-width: 860px)': {
      maxHeight: '360px',
    },
  },
});

export const jiraCommentsEmpty = style({
  padding: '28px 16px',
  textAlign: 'center',
  fontSize: '0.82rem',
  color: text.secondary,
  border: `1px dashed ${borders.standard}`,
  borderRadius: '8px',
});

export const jiraComment = style({
  display: 'flex',
  alignItems: 'flex-start',
  gap: '10px',
  background: 'transparent',
  border: 'none',
  padding: 0,
  whiteSpace: 'normal',
});

export const commentAgent = style({
  borderColor: tones.info.border,
});

export const commentSystem = style({
  borderColor: tones.caution.border,
});

export const jiraCommentAvatar = style({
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

export const jiraCommentAvatarAgent = style({
  background: tones.info.background,
  borderColor: tones.info.border,
  color: tones.info.color,
});

export const jiraCommentAvatarUser = style({
  background: tones.neutral.background,
  borderColor: tones.neutral.border,
  color: text.primary,
});

export const jiraCommentAvatarSystem = style({
  background: tones.caution.background,
  borderColor: tones.caution.border,
  color: tones.caution.color,
});

export const jiraCommentCard = style({
  flex: 1,
  minWidth: 0,
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  borderRadius: '8px',
  padding: '10px 12px',
  selectors: {
    [`${commentAgent} &`]: {
      borderColor: tones.info.border,
    },
    [`${commentSystem} &`]: {
      borderColor: tones.caution.border,
    },
  },
});

export const jiraCommentHeader = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
  marginBottom: '6px',
  fontSize: '0.76rem',
  color: text.secondary,
});

export const jiraCommentAuthor = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  color: text.primary,
  fontWeight: 600,
});

export const jiraRoleBadge = style({
  fontSize: '0.66rem',
  fontWeight: 600,
  padding: '1px 6px',
  borderRadius: '999px',
  textTransform: 'uppercase',
  letterSpacing: '0.03em',
});

export const jiraRoleBadgeAgent = style({
  background: tones.info.background,
  color: tones.info.color,
  border: `1px solid ${tones.info.border}`,
});

export const jiraRoleBadgeUser = style({
  background: tones.neutral.background,
  color: tones.neutral.color,
  border: `1px solid ${tones.neutral.border}`,
});

export const jiraRoleBadgeSystem = style({
  background: tones.caution.background,
  color: tones.caution.color,
  border: `1px solid ${tones.caution.border}`,
});

export const jiraCommentContent = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
  fontSize: '0.84rem',
  lineHeight: 1.55,
  overflowWrap: 'anywhere',
});

export const commentMarkdown = style({
  fontSize: '0.84rem',
  lineHeight: 1.55,
});

export const commentHeaderMeta = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '8px',
});

export const commentRawToggle = style({
  background: 'transparent',
  border: `1px solid ${borders.standard}`,
  borderRadius: '999px',
  color: text.secondary,
  fontSize: '0.68rem',
  padding: '1px 7px',
  cursor: 'pointer',
  selectors: {
    '&:hover': {
      color: text.primary,
      borderColor: borders.strong,
    },
  },
});

export const agentLogList = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
  whiteSpace: 'normal',
});

export const agentLogRow = style({
  display: 'flex',
  alignItems: 'baseline',
  gap: '6px',
  fontSize: '0.82rem',
  lineHeight: 1.4,
  color: text.primary,
});

export const agentLogRowKind = styleVariants({
  tool_done: { color: text.secondary, fontSize: '0.78rem' },
  thinking: { color: text.secondary, fontStyle: 'italic' },
  warning: { color: text.caution },
  error: { color: text.critical },
  result: { color: text.positive, fontWeight: 500 },
});

export const commentRawText = style({
  fontFamily: fonts.mono,
  fontSize: '0.76rem',
  color: text.secondary,
  whiteSpace: 'pre-wrap',
});

export const jiraCommentComposer = style({
  flexShrink: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
  paddingTop: '10px',
  borderTop: `1px solid ${borders.standard}`,
});

export const jiraCommentForm = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
});

export const jiraCommentTextarea = style({
  minHeight: '68px',
  maxHeight: '160px',
  resize: 'vertical',
  fontFamily: 'inherit',
  lineHeight: 1.45,
});

export const jiraCommentFormFooter = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
});

export const jiraCommentHint = style({
  fontSize: '0.72rem',
  color: text.secondary,
});

export const commentContinueBar = style({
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

export const commentContinueLabel = style({
  fontSize: '0.78rem',
  color: tones.info.color,
});

export const commentContinueActions = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
});

globalStyle(`${commentContinueBar} ${btnContinue}`, {
  background: surfaces.formAccent,
  borderColor: borders.accent,
  color: text.inverted,
  fontSize: '0.76rem',
  padding: '4px 9px',
});

globalStyle(`${commentContinueBar} ${btnContinue}:hover:not(:disabled)`, {
  background: surfaces.formAccentHover,
  borderColor: borders.accent,
});

export const commentContinueDismiss = style({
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
  selectors: {
    '&:hover': {
      borderColor: borders.standard,
      background: surfaces.hover,
      color: text.primary,
    },
  },
});
