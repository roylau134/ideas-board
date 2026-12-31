import { vars } from 'braid-design-system/css';

export interface SemanticTone {
  background: string;
  border: string;
  color: string;
}

export const surfaces = {
  body: vars.backgroundColor.body,
  surface: vars.backgroundColor.surface,
  subtle: vars.backgroundColor.neutralLight,
  muted: vars.backgroundColor.neutralSoft,
  hover: vars.backgroundColor.neutralSoftHover,
  accentSoft: vars.backgroundColor.formAccentSoft,
  accentSoftHover: vars.backgroundColor.formAccentSoftHover,
  brandAccent: vars.backgroundColor.brandAccent,
  brandAccentHover: vars.backgroundColor.brandAccentHover,
  brandAccentSoft: vars.backgroundColor.brandAccentSoft,
  formAccent: vars.backgroundColor.formAccent,
  formAccentHover: vars.backgroundColor.formAccentHover,
  positive: vars.backgroundColor.positive,
  positiveLight: vars.backgroundColor.positiveLight,
  caution: vars.backgroundColor.caution,
  cautionLight: vars.backgroundColor.cautionLight,
  critical: vars.backgroundColor.critical,
  criticalHover: vars.backgroundColor.criticalHover,
  criticalLight: vars.backgroundColor.criticalLight,
  criticalSoft: vars.backgroundColor.criticalSoft,
  criticalSoftHover: vars.backgroundColor.criticalSoftHover,
  infoLight: vars.backgroundColor.infoLight,
  promoteLight: vars.backgroundColor.promoteLight,
} as const;

export const text = {
  primary: vars.foregroundColor.neutral,
  secondary: vars.foregroundColor.secondary,
  inverted: vars.foregroundColor.neutralInverted,
  accent: vars.foregroundColor.formAccent,
  link: vars.foregroundColor.link,
  linkHover: vars.foregroundColor.linkHover,
  brandAccent: vars.foregroundColor.brandAccent,
  positive: vars.foregroundColor.positive,
  caution: vars.foregroundColor.caution,
  critical: vars.foregroundColor.critical,
  info: vars.foregroundColor.info,
  promote: vars.foregroundColor.promote,
} as const;

export const borders = {
  standard: vars.borderColor.neutralLight,
  strong: vars.borderColor.neutral,
  field: vars.borderColor.field,
  focus: vars.borderColor.focus,
  accent: vars.borderColor.formAccent,
  accentLight: vars.borderColor.formAccentLight,
  brandAccent: vars.borderColor.brandAccent,
  brandAccentLight: vars.borderColor.brandAccentLight,
  positive: vars.borderColor.positive,
  positiveLight: vars.borderColor.positiveLight,
  caution: vars.borderColor.caution,
  cautionLight: vars.borderColor.cautionLight,
  critical: vars.borderColor.critical,
  criticalLight: vars.borderColor.criticalLight,
  info: vars.borderColor.info,
  infoLight: vars.borderColor.infoLight,
  promote: vars.borderColor.promote,
  promoteLight: vars.borderColor.promoteLight,
} as const;

export const tones = {
  neutral: {
    background: vars.backgroundColor.neutralSoft,
    border: vars.borderColor.neutralLight,
    color: vars.foregroundColor.secondary,
  },
  info: {
    background: vars.backgroundColor.infoLight,
    border: vars.borderColor.infoLight,
    color: vars.foregroundColor.info,
  },
  accent: {
    background: vars.backgroundColor.formAccentSoft,
    border: vars.borderColor.formAccentLight,
    color: vars.foregroundColor.formAccent,
  },
  positive: {
    background: vars.backgroundColor.positiveLight,
    border: vars.borderColor.positiveLight,
    color: vars.foregroundColor.positive,
  },
  caution: {
    background: vars.backgroundColor.cautionLight,
    border: vars.borderColor.cautionLight,
    color: vars.foregroundColor.caution,
  },
  critical: {
    background: vars.backgroundColor.criticalLight,
    border: vars.borderColor.criticalLight,
    color: vars.foregroundColor.critical,
  },
  promote: {
    background: vars.backgroundColor.promoteLight,
    border: vars.borderColor.promoteLight,
    color: vars.foregroundColor.promote,
  },
  brandAccent: {
    background: vars.backgroundColor.brandAccentSoft,
    border: vars.borderColor.brandAccentLight,
    color: vars.foregroundColor.brandAccent,
  },
} as const satisfies Record<string, SemanticTone>;

/** Translucent scrims not exposed as Braid vars tokens. */
export const scrim = {
  modalBackdrop: 'rgba(14, 19, 24, 0.45)',
} as const;

export const fonts = {
  sans: "'SeekSans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Helvetica, Arial, sans-serif",
  mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
} as const;
