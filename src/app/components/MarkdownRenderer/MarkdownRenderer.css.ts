import { globalStyle, style } from '@vanilla-extract/css';

import { borders, fonts, surfaces, text } from '../../styles/tokens/tokens';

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

export const mdListItem = style({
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

export const mdTableCell = style({
  border: `1px solid ${borders.standard}`,
  padding: '6px 8px',
  textAlign: 'left',
});

export const mdTableHeader = style([
  mdTableCell,
  {
    background: surfaces.muted,
    fontWeight: 600,
  },
]);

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
