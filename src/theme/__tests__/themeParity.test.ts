/**
 * Theme parity unit test (Task 2.4, capsule-case-review-ui spec).
 *
 * Validates that the MUI Capsule theme (`capsule.theme.ts`) stays
 * pixel-identical to the visual reference `public/website/index.html`
 * by comparing every themed value against the machine-extracted parity
 * constants (`themeParity.constants.ts`). Any drift between the reference
 * page and the theme must fail this test.
 *
 * Note: `capsule.effects.ts` is created by a sibling task; until it
 * lands, only the effects-related values that live inside the theme
 * (mono stack, easing, motion duration) are covered here.
 */

import { capsuleTheme } from '../capsule.theme';
import {
    ParityTokenKey,
    PARITY_PALETTE,
    PARITY_MONO_FONT_STACK,
    PARITY_BODY_FONT,
    PARITY_HEADLINE,
    PARITY_RADII,
    PARITY_EASING,
    PARITY_MOTION,
    PARITY_CONSOLE,
    PARITY_CHIP,
    PARITY_CHIP_HOT,
    PARITY_APPROVE,
    PARITY_CTA,
} from '../themeParity.constants';

describe('capsule theme parity with the reference page', () => {
    describe('palette', () => {
        it('maps the background tokens to the reference :root colors', () => {
            expect(capsuleTheme.palette.background.default).toBe(
                PARITY_PALETTE[ParityTokenKey.Bg],
            );
            expect(capsuleTheme.palette.background.paper).toBe(
                PARITY_PALETTE[ParityTokenKey.Panel],
            );
        });

        it('maps the text tokens to the reference ink and dim colors', () => {
            expect(capsuleTheme.palette.text.primary).toBe(
                PARITY_PALETTE[ParityTokenKey.Ink],
            );
            expect(capsuleTheme.palette.text.secondary).toBe(
                PARITY_PALETTE[ParityTokenKey.Dim],
            );
        });

        it('maps the accent to primary with the reference CTA contrast text', () => {
            expect(capsuleTheme.palette.primary.main).toBe(
                PARITY_PALETTE[ParityTokenKey.Accent],
            );
            expect(capsuleTheme.palette.primary.contrastText).toBe(
                PARITY_CTA.text,
            );
        });

        it('maps the semantic status colors', () => {
            expect(capsuleTheme.palette.success.main).toBe(
                PARITY_PALETTE[ParityTokenKey.Ok],
            );
            expect(capsuleTheme.palette.warning.main).toBe(
                PARITY_PALETTE[ParityTokenKey.Warn],
            );
            expect(capsuleTheme.palette.error.main).toBe(
                PARITY_PALETTE[ParityTokenKey.Denied],
            );
        });

        it('maps the divider to the reference hairline color', () => {
            expect(capsuleTheme.palette.divider).toBe(
                PARITY_PALETTE[ParityTokenKey.Line],
            );
        });

        it('uses dark mode', () => {
            expect(capsuleTheme.palette.mode).toBe('dark');
        });
    });

    describe('typography', () => {
        it('uses the reference body family and metrics', () => {
            expect(capsuleTheme.typography.fontFamily).toBe(
                PARITY_BODY_FONT.family,
            );
            expect(capsuleTheme.typography.body1.fontSize).toBe(
                PARITY_BODY_FONT.sizePx,
            );
            expect(capsuleTheme.typography.body1.lineHeight).toBe(
                PARITY_BODY_FONT.lineHeight,
            );
        });

        it('uses the reference headline clamp and rhythm', () => {
            expect(capsuleTheme.typography.h1.fontSize).toBe(
                PARITY_HEADLINE.clamp,
            );
            expect(capsuleTheme.typography.h1.lineHeight).toBe(
                PARITY_HEADLINE.lineHeight,
            );
            expect(capsuleTheme.typography.h1.letterSpacing).toBe(
                PARITY_HEADLINE.letterSpacing,
            );
        });

        it('uses the reference mono font stack for the mono variant', () => {
            const mono = capsuleTheme.typography.mono;
            expect(mono.fontFamily).toBe(PARITY_MONO_FONT_STACK);
        });
    });

    describe('shape and motion', () => {
        it('uses the CTA radius as the global shape radius', () => {
            expect(capsuleTheme.shape.borderRadius).toBe(PARITY_RADII.cta);
        });

        it('uses the reference easing for transitions', () => {
            expect(capsuleTheme.transitions.easing.easeOut).toBe(
                PARITY_EASING,
            );
        });

        it('uses the console tilt duration for screen transitions', () => {
            expect(capsuleTheme.transitions.duration.enteringScreen).toBe(
                PARITY_MOTION.consoleTilt.durationMs,
            );
        });
    });

    describe('component defaults', () => {
        const components = capsuleTheme.components ?? {};

        it('declares the chip variants with the reference base chip style', () => {
            const variants = (components.MuiChip as { variants: Array<{ props: Record<string, unknown>; style: Record<string, unknown> }> }).variants;
            const base = variants.find(
                (v) => v.props.variant === 'capsule-standard',
            );
            expect(base?.style.border).toBe(
                `1px solid ${PARITY_CHIP.border}`,
            );
            expect(base?.style.backgroundColor).toBe(PARITY_CHIP.background);
            expect(base?.style.color).toBe(PARITY_CHIP.color);
            expect(base?.style.borderRadius).toBe(PARITY_RADII.chip);
        });

        it('declares the hot chip variant with the reference accent tone', () => {
            const variants = (components.MuiChip as { variants: Array<{ props: Record<string, unknown>; style: Record<string, unknown> }> }).variants;
            const hot = variants.find((v) => v.props.variant === 'hot');
            expect(hot?.style.border).toBe(
                `1px solid ${PARITY_CHIP_HOT.border}`,
            );
            expect(hot?.style.backgroundColor).toBe(PARITY_CHIP_HOT.background);
            expect(hot?.style.color).toBe(PARITY_CHIP_HOT.color);
        });

        it('styles the console paper with the reference gradient, border and radius', () => {
            const root = (components.MuiPaper as {
                styleOverrides: { root: Record<string, Record<string, unknown>> };
            }).styleOverrides.root;
            const console = root['&.capsule-console'];
            expect(console.background).toBe(
                `linear-gradient(180deg, ${PARITY_CONSOLE.gradientTop}, ${PARITY_CONSOLE.gradientBottom})`,
            );
            expect(console.border).toBe(
                `1px solid ${PARITY_PALETTE[ParityTokenKey.Line]}`,
            );
            expect(console.borderRadius).toBe(PARITY_RADII.console);
        });

        it('styles the warning alert with the reference approve panel look', () => {
            const overrides = (components.MuiAlert as {
                styleOverrides: Record<string, Record<string, unknown>>;
            }).styleOverrides;
            expect(overrides.standardWarning.backgroundColor).toBe(
                PARITY_APPROVE.background,
            );
            expect(overrides.standardWarning.color).toBe(
                PARITY_APPROVE.text,
            );
            expect(overrides.standardWarning.border).toBe(
                PARITY_APPROVE.border,
            );
            expect(overrides.standardWarning.borderRadius).toBe(
                PARITY_RADII.approve,
            );
        });

        it('styles the CTA button with the accent fill, radius and hover lift', () => {
            const variants = (components.MuiButton as { variants: Array<{ props: Record<string, unknown>; style: Record<string, unknown> }> }).variants;
            const cta = variants.find((v) => v.props.variant === 'cta');
            expect(cta?.style.backgroundColor).toBe(
                PARITY_PALETTE[ParityTokenKey.Accent],
            );
            expect(cta?.style.color).toBe(PARITY_CTA.text);
            expect(cta?.style.borderRadius).toBe(PARITY_RADII.cta);
            const hover = (cta?.style['&:hover'] ?? {}) as Record<string, unknown>;
            expect(hover.boxShadow).toBe(
                `0 10px 34px ${PARITY_CTA.hoverShadow}`,
            );
            expect(hover.transform).toBe(
                `translateY(${PARITY_CTA.hoverLiftPx}px)`,
            );
        });

        it('fills the progress bar with the accent color', () => {
            const overrides = (components.MuiLinearProgress as {
                styleOverrides: { bar: Record<string, unknown> };
            }).styleOverrides;
            expect(overrides.bar.backgroundColor).toBe(
                PARITY_PALETTE[ParityTokenKey.Accent],
            );
        });
    });
});
