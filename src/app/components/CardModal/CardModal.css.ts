import { style } from '@vanilla-extract/css';

import { borders, surfaces, text } from '../../styles/tokens/tokens';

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

export const statusSelectRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
});

export const cancelledNotice = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  fontSize: '0.8rem',
  color: text.secondary,
  background: surfaces.muted,
  border: `1px dashed ${borders.standard}`,
  borderRadius: '6px',
  padding: '7px 10px',
});
