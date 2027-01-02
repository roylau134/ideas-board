import { globalStyle, style } from '@vanilla-extract/css';

import { borders, surfaces, text } from '../../styles/tokens/tokens';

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
