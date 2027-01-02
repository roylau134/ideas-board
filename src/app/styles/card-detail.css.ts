import { style } from '@vanilla-extract/css';
import { borders, surfaces, text, tones } from './tokens';
import { commentAgent } from './modal.css';

export const modalCardDetail = style({
  maxWidth: 'min(1160px, 95vw)',
  height: 'min(88vh, 860px)',
  '@media': {
    '(max-width: 860px)': {
      height: 'auto',
      maxHeight: '92vh',
    },
  },
});

export const modalBodyCardDetail = style({
  padding: 0,
  overflow: 'hidden',
  flex: 1,
  minHeight: 0,
  display: 'block',
  '@media': {
    '(max-width: 860px)': {
      overflowY: 'auto',
    },
  },
});

export const cardDetailLayout = style({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.05fr)',
  height: '100%',
  minHeight: 0,
  '@media': {
    '(max-width: 860px)': {
      gridTemplateColumns: '1fr',
      height: 'auto',
    },
  },
});

export const cardDetailMain = style({
  padding: '18px',
  overflowY: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: '14px',
  borderRight: `1px solid ${borders.standard}`,
  minHeight: 0,
  '@media': {
    '(max-width: 860px)': {
      borderRight: 'none',
      borderBottom: `1px solid ${borders.standard}`,
      overflowY: 'visible',
    },
  },
});

export const cardDetailDescription = style({
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  borderRadius: '8px',
  padding: '10px 12px',
  fontSize: '0.85rem',
  lineHeight: 1.55,
});

export const cardDetailComments = style({
  padding: '16px 18px',
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
  minHeight: 0,
  overflow: 'hidden',
  background: surfaces.subtle,
  '@media': {
    '(max-width: 860px)': {
      overflow: 'visible',
    },
  },
});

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
