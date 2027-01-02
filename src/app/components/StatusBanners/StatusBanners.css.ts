import { globalStyle, style } from '@vanilla-extract/css';

export const braidBanners = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
});

export const syncBannerWrap = style({
  width: '100%',
});

globalStyle(`${braidBanners} ${syncBannerWrap} > div`, {
  paddingTop: '5px',
  paddingBottom: '5px',
  paddingLeft: '12px',
  paddingRight: '12px',
});

export const syncBannerRow = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '4px 12px',
});

globalStyle(`${braidBanners} ${syncBannerRow} button`, {
  minHeight: '26px',
  height: '26px',
  paddingTop: '0',
  paddingBottom: '0',
  paddingLeft: '10px',
  paddingRight: '10px',
});
