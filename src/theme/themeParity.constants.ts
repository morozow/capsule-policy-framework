/**
 * Machine check-list of the visual reference `public/website/index.html`.
 *
 * Every constant below is traceable to a concrete CSS rule or `:root`
 * variable of the reference page. This module is the single source of
 * truth consumed by the theme-parity test (Task 2.4); the production
 * theme (`capsule.theme.ts`) is validated against these values, so any
 * drift between the reference and the MUI theme is caught mechanically.
 */

/** Discriminated token keys of the reference palette. */
export enum ParityTokenKey {
  Bg = 'bg',
  Panel = 'panel',
  Line = 'line',
  Ink = 'ink',
  Dim = 'dim',
  Lede = 'lede',
  Accent = 'accent',
  Ok = 'ok',
  Warn = 'warn',
  Denied = 'denied',
}

/** Named keyframe animations declared in the reference. */
export enum ParityAnimationName {
  /** Feed line reveal animation. */
  Ln = 'ln',
  /** Terminal cursor blink animation. */
  Blink = 'blink',
}

/**
 * `:root` palette of the reference (index.html lines 15-25).
 * Traces: --bg #0a0c10, --panel #10141b, --line #1f2632, --ink #e8ecf3,
 * --dim #7d8797, --accent #ffba66, --ok #4ade80, --warn #fbbf24.
 * Lede color: `.lede { color: #b9c1cd }`.
 * Denied color: `.denied { color: #f87171 }`.
 */
export const PARITY_PALETTE: Readonly<Record<ParityTokenKey, string>> = {
  [ParityTokenKey.Bg]: '#0a0c10',
  [ParityTokenKey.Panel]: '#10141b',
  [ParityTokenKey.Line]: '#1f2632',
  [ParityTokenKey.Ink]: '#e8ecf3',
  [ParityTokenKey.Dim]: '#7d8797',
  [ParityTokenKey.Lede]: '#b9c1cd',
  [ParityTokenKey.Accent]: '#ffba66',
  [ParityTokenKey.Ok]: '#4ade80',
  [ParityTokenKey.Warn]: '#fbbf24',
  [ParityTokenKey.Denied]: '#f87171',
} as const;

/** Mono font stack: `--mono` (index.html line 23). */
export const PARITY_MONO_FONT_STACK =
  'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/** Body base typography: `body { font: 16px/1.55 system-ui, sans-serif }`. */
export const PARITY_BODY_FONT = {
  sizePx: 16,
  lineHeight: 1.55,
  family: 'system-ui, sans-serif',
} as const;

/** Headline: `h1 { font-size: clamp(2.4rem, 5.4vw, 4.3rem) }` plus rhythm. */
export const PARITY_HEADLINE = {
  clamp: 'clamp(2.4rem, 5.4vw, 4.3rem)',
  minRem: 2.4,
  preferredVw: 5.4,
  maxRem: 4.3,
  lineHeight: 1,
  letterSpacing: '-.03em',
} as const;

/** Lede paragraph metrics: `.lede { max-width: 52ch; font-size: 1.05rem }`. */
export const PARITY_LEDE = {
  maxWidthCh: 52,
  fontSizeRem: 1.05,
} as const;

/**
 * Border radii used by the reference.
 * Traces: `.cta` 10px, approve panel 12px, `.console` 16px, `.chip` 6px.
 */
export const PARITY_RADII = {
  chip: 6,
  cta: 10,
  approve: 12,
  console: 16,
} as const;

/** `--ease: cubic-bezier(.22, .61, .36, 1)` (index.html line 24). */
export const PARITY_EASING = 'cubic-bezier(.22, .61, .36, 1)';

/** Faint engineering grid: `body::before` 56px cell, #ffffff08 lines. */
export const PARITY_GRID = {
  stepPx: 56,
  lineColor: '#ffffff08',
} as const;

/**
 * Motion timings.
 * Traces: `.feed .ln` — `animation: ln .45s var(--ease) forwards`;
 * cursor caret — `animation: blink 1s steps(2) infinite`;
 * `.console` perspective transition — `transition: transform .6s var(--ease)`.
 */
export const PARITY_MOTION = {
  [ParityAnimationName.Ln]: { durationMs: 450, easing: PARITY_EASING, fill: 'forwards' },
  [ParityAnimationName.Blink]: { durationMs: 1000, timing: 'steps(2)', iteration: 'infinite' },
  consoleTilt: { durationMs: 600, easing: PARITY_EASING },
} as const;

/** Console panel: gradient body, bar color, drop shadow (`.console` rules). */
export const PARITY_CONSOLE = {
  gradientTop: '#131824',
  gradientBottom: '#0d1119',
  bar: '#0e131c',
  shadow: '#000000aa',
  perspectivePx: 1200,
  rotateYDeg: -4,
  rotateXDeg: 1.5,
  heightPx: 380,
} as const;

/** Base chip: `.chip` (border #2c3646, background #1a2230, color #aebccd). */
export const PARITY_CHIP = {
  border: '#2c3646',
  background: '#1a2230',
  color: '#aebccd',
  fontSizeRem: 0.72,
  padding: '1px 8px',
  margin: '1px 3px 1px 0',
} as const;

/** Hot chip: `.chip.hot` (border #ffba6688, background #2a2013). */
export const PARITY_CHIP_HOT = {
  border: '#ffba6688',
  background: '#2a2013',
  color: PARITY_PALETTE[ParityTokenKey.Accent],
} as const;

/** Approve panel: dashed border, background, text (approve rules, lines 303-308). */
export const PARITY_APPROVE = {
  border: '1px dashed #ffba6655',
  background: '#1a1509',
  text: '#d8c9a8',
} as const;

/** Primary call-to-action: text color and hover shadow (`.cta` rules). */
export const PARITY_CTA = {
  text: '#15110c',
  hoverShadow: '#ffba6633',
  hoverLiftPx: -2,
} as const;

/** Feed line layout: `.feed .ln` — 64px timestamp column, 14px gap. */
export const PARITY_FEED = {
  timestampColumnPx: 64,
  gapPx: 14,
} as const;

/** Feed token colors: `.feed .t` dim, `.feed .k` #8fa3bd, `.feed .v` ink. */
export const PARITY_FEED_COLORS = {
  timestamp: PARITY_PALETTE[ParityTokenKey.Dim],
  key: '#8fa3bd',
  value: PARITY_PALETTE[ParityTokenKey.Ink],
} as const;

/** Header metric: `padding: 18px clamp(16px, 4vw, 44px)`. */
export const PARITY_HEADER = {
  verticalPaddingPx: 18,
  horizontalPadding: 'clamp(16px, 4vw, 44px)',
} as const;
