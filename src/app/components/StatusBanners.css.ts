import { style } from '@vanilla-extract/css';

export const braidBanners = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
});

export const syncBannerWrap = style({
  width: '100%',
});

export const syncBannerRow = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '10px 16px',
});
