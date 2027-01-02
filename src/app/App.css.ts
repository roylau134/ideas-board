import { style } from '@vanilla-extract/css';

export const app = style({
  display: 'flex',
  flexDirection: 'column',
  height: '100vh',
});

export const board = style({
  display: 'grid',
  gridAutoFlow: 'column',
  gridAutoColumns: 'minmax(220px, 1fr)',
  gap: '14px',
  padding: '16px 20px',
  overflowX: 'auto',
  flex: 1,
});
