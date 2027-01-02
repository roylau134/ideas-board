import { style, styleVariants } from '@vanilla-extract/css';

import { tones } from '../../styles/tokens/tokens';

export const braidBanners = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
});

export const syncBanner = style({
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '4px 12px',
  padding: '5px 12px',
  borderRadius: '6px',
  border: '1px solid transparent',
});

export const syncBannerTone = styleVariants({
  caution: {
    background: tones.caution.background,
    borderColor: tones.caution.border,
    color: tones.caution.color,
  },
  critical: {
    background: tones.critical.background,
    borderColor: tones.critical.border,
    color: tones.critical.color,
  },
  positive: {
    background: tones.positive.background,
    borderColor: tones.positive.border,
    color: tones.positive.color,
  },
});

export const syncBannerBtn = style({
  minHeight: '26px',
  height: '26px',
  padding: '0 10px',
  fontSize: '0.78rem',
});

export const syncBannerDismiss = style({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'transparent',
  border: 'none',
  color: 'inherit',
  cursor: 'pointer',
  padding: '2px',
  borderRadius: '4px',
  opacity: 0.75,
  selectors: {
    '&:hover': {
      opacity: 1,
    },
  },
});
