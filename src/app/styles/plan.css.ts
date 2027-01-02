import { globalStyle, style } from '@vanilla-extract/css';
import { borders, fonts, surfaces, text, tones } from './tokens';

export const planSection = style({
  background: surfaces.subtle,
  border: `1px solid ${tones.info.border}`,
  borderRadius: '8px',
  padding: '12px',
});

export const planSectionApproved = style({
  borderColor: tones.positive.border,
});

export const planSectionHeader = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
});

export const planHeaderRight = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
});

export const planSectionTitle = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  color: text.primary,
});

export const planStatusBadge = style({
  fontSize: '0.72rem',
  fontWeight: 600,
  padding: '2px 8px',
  borderRadius: '999px',
});

export const planStatusAwaiting = style({
  background: tones.caution.background,
  color: tones.caution.color,
  border: `1px solid ${tones.caution.border}`,
});

export const planStatusApproved = style({
  background: tones.positive.background,
  color: tones.positive.color,
  border: `1px solid ${tones.positive.border}`,
});

export const planContent = style({
  background: surfaces.surface,
  border: `1px solid ${borders.standard}`,
  borderRadius: '6px',
  padding: '12px 14px',
  fontSize: '0.85rem',
  lineHeight: 1.55,
  maxHeight: '360px',
  overflowY: 'auto',
});

export const planEmpty = style({
  fontSize: '0.82rem',
  color: text.secondary,
});

export const planActions = style({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '8px',
  marginTop: '6px',
});

export const planEditor = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
});

export const planEditorToolbar = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '8px',
});

export const planEditorTabs = style({
  display: 'inline-flex',
  gap: '4px',
});

export const planTabBtnActive = style({
  background: tones.accent.background,
  borderColor: borders.accent,
  color: tones.accent.color,
});

export const planEditorTextarea = style({
  fontFamily: fonts.mono,
  fontSize: '0.82rem',
  lineHeight: 1.5,
  minHeight: '180px',
  resize: 'vertical',
});

export const planFileInput = style({
  display: 'none',
});

export const btnApprove = style({
  background: surfaces.positive,
  borderColor: borders.positive,
  color: text.inverted,
  selectors: {
    '&:hover:not(:disabled)': {
      opacity: 0.92,
    },
  },
});

export const mdBody = style({});

globalStyle(`${mdBody} > *:first-child`, {
  marginTop: 0,
});

globalStyle(`${mdBody} > *:last-child`, {
  marginBottom: 0,
});

const mdHeadingBase = {
  color: text.primary,
  margin: '12px 0 6px',
  fontWeight: 600,
  lineHeight: 1.3,
} as const;

export const mdH1 = style({
  ...mdHeadingBase,
  fontSize: '1.15rem',
  borderBottom: `1px solid ${borders.standard}`,
  paddingBottom: '4px',
});

export const mdH2 = style({
  ...mdHeadingBase,
  fontSize: '1.02rem',
});

export const mdH3 = style({
  ...mdHeadingBase,
  fontSize: '0.93rem',
});

export const mdH4 = style({
  ...mdHeadingBase,
  fontSize: '0.86rem',
});

export const mdP = style({
  margin: '6px 0',
  whiteSpace: 'pre-wrap',
});

export const mdList = style({
  margin: '6px 0',
  paddingLeft: '20px',
});

globalStyle(`${mdList} li`, {
  margin: '3px 0',
});

export const mdInlineCode = style({
  background: surfaces.muted,
  border: `1px solid ${borders.standard}`,
  borderRadius: '4px',
  padding: '1px 5px',
  fontFamily: fonts.mono,
  fontSize: '0.8rem',
  color: text.primary,
});

export const mdCodeBlock = style({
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

export const mdBlockquote = style({
  margin: '8px 0',
  padding: '4px 12px',
  borderLeft: `3px solid ${borders.accent}`,
  color: text.secondary,
  background: surfaces.subtle,
  borderRadius: '0 4px 4px 0',
});

export const mdLink = style({
  color: text.link,
  textDecoration: 'underline',
});

export const mdHr = style({
  border: 'none',
  borderTop: `1px solid ${borders.standard}`,
  margin: '10px 0',
});

export const mdTableWrap = style({
  overflowX: 'auto',
  margin: '8px 0',
});

export const mdTable = style({
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: '0.8rem',
});

globalStyle(`${mdTable} th, ${mdTable} td`, {
  border: `1px solid ${borders.standard}`,
  padding: '6px 8px',
  textAlign: 'left',
});

globalStyle(`${mdTable} th`, {
  background: surfaces.muted,
  fontWeight: 600,
});

export const mdImageLink = style({
  display: 'inline-block',
  margin: '6px 0',
});

export const mdImage = style({
  maxWidth: '100%',
  maxHeight: '280px',
  borderRadius: '6px',
  border: `1px solid ${borders.standard}`,
  display: 'block',
});

export const mdMermaidDiagram = style({
  background: surfaces.subtle,
  border: `1px solid ${borders.standard}`,
  borderRadius: '6px',
  padding: '10px',
  margin: '8px 0',
  overflowX: 'auto',
  display: 'flex',
  justifyContent: 'center',
});

globalStyle(`${mdMermaidDiagram} svg`, {
  maxWidth: '100%',
  height: 'auto',
});

export const mdMermaidLoading = style({
  fontSize: '0.78rem',
  color: text.secondary,
  padding: '8px',
});

export const mdMermaidError = style({
  fontSize: '0.76rem',
  color: text.critical,
  marginBottom: '4px',
});
