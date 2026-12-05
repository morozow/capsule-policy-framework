/**
 * Capsule Console theme — the single source of styling truth for the
 * Boundary Console UI. Every constant below is ported verbatim from the
 * visual reference `public/website/index.html` (`:root` block and component
 * rules) so that the parity test can compare theme values against the
 * reference CSS without duplication.
 *
 * Module responsibilities:
 *  - export the raw reference constants (palette, easing, motion) for the
 *    theme-parity unit test;
 *  - assemble the single `createTheme` (dark mode) used by `ThemeProvider`;
 *  - declare the theme-aware component defaults (button variants, chip
 *    variants, console paper, text field, checkbox, progress, alert).
 */
import { createTheme, type Theme } from '@mui/material/styles';

// ---------------------------------------------------------------------------
// Reference constants (parity-test surface). Values are pixel-identical to
// the `:root` custom properties and hard-coded rules of the reference page.
// ---------------------------------------------------------------------------

/** Canonical Capsule color constants extracted from the reference `:root`. */
export const CAPSULE_PALETTE = {
    /** Page background (radial highlight is injected via effects). */
    bg: '#0a0c10',
    /** Raised panel background. */
    panel: '#10141b',
    /** Hairline / border color. */
    line: '#1f2632',
    /** Primary text ink. */
    ink: '#e8ecf3',
    /** Secondary (dimmed) text. */
    dim: '#7d8797',
    /** Lede paragraph text. */
    lede: '#b9c1cd',
    /** Brand accent (amber). */
    accent: '#ffba66',
    /** Accent at 53% alpha (chip hot borders). */
    accentDim: '#ffba6688',
    /** Healthy / success color. */
    ok: '#4ade80',
    /** Warning color. */
    warn: '#fbbf24',
    /** Denied / error color. */
    denied: '#f87171',
    /** Neutral chip border. */
    chipBorder: '#2c3646',
    /** Neutral chip background. */
    chipBg: '#1a2230',
    /** Neutral chip text. */
    chipColor: '#aebccd',
    /** "Hot" (requested / attention) chip border. */
    chipHotBorder: '#ffba6688',
    /** "Hot" chip background. */
    chipHotBg: '#2a2013',
    /** Console paper gradient top stop. */
    consoleTop: '#131824',
    /** Console paper gradient bottom stop. */
    consoleBottom: '#0d1119',
    /** Console bar strip. */
    consoleBar: '#0e131c',
    /** Approve panel background. */
    approveBg: '#1a1509',
    /** Approve panel dashed border. */
    approveBorder: '#ffba6655',
    /** Approve panel text. */
    approveText: '#d8c9a8',
    /** Text color used on accent-filled surfaces (CTA label). */
    ctaText: '#15110c',
} as const;

/** Reference motion easing. */
export const CAPSULE_EASING = 'cubic-bezier(.22, .61, .36, 1)';

/** Reference motion bundle: shared easing + transition duration (ms). */
export const CAPSULE_MOTION = {
    easing: CAPSULE_EASING,
    duration: 600,
} as const;

/** Reference monospace font stack (feed, chips, statuses, terminal). */
export const CAPSULE_MONO_STACK =
    'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/** Reference body radial highlight layered over the flat background. */
export const CAPSULE_BODY_BACKGROUND =
    'radial-gradient(ellipse 70% 50% at 50% -10%, #1a2130, transparent), #0a0c10';

// ---------------------------------------------------------------------------
// Discriminated string sets → TS enums (workspace rule: no string unions).
// ---------------------------------------------------------------------------

/**
 * Extended `MuiButton` variant names declared by the Capsule theme.
 * Used through `ButtonPropsVariantOverrides` module augmentation below.
 */
export enum CapsuleButtonVariant {
    /** Primary accent-filled call to action (reference `.cta`). */
    Cta = 'cta',
    /** Transparent outlined secondary action (reference `.cta.ghost`). */
    Ghost = 'ghost',
}

/** Extended `MuiChip` variant names declared by the Capsule theme. */
export enum CapsuleChipVariant {
    /** Neutral context chip. */
    Standard = 'capsule-standard',
    /** Attention chip for requested materials (reference `.chip.hot`). */
    Hot = 'hot',
}

/** Extended `MuiPaper` class names declared by the Capsule theme. */
export enum CapsulePaperClass {
    /** Terminal-style console surface (reference `.console`). */
    Console = 'capsule-console',
}

// ---------------------------------------------------------------------------
// Module augmentation: teach MUI's prop types the custom variants.
// ---------------------------------------------------------------------------

declare module '@mui/material/Button' {
    interface ButtonPropsVariantOverrides {
        'cta': true;
        'ghost': true;
    }
}

declare module '@mui/material/Chip' {
    interface ChipPropsVariantOverrides {
        'capsule-standard': true;
        'hot': true;
    }
}

/** Custom `mono` typography variant shape (feed / chips / statuses). */
interface CapsuleMonoVariant {
    fontFamily: string;
    fontSize: string;
    lineHeight: number;
}

// Custom typography variants must be registered in BOTH modules: the
// variants/options interfaces live in `@mui/material/styles` (consumed by
// `createTheme`), the component prop override lives in `@mui/material/Typography`.
declare module '@mui/material/styles' {
    interface TypographyVariants {
        mono: CapsuleMonoVariant;
    }
    interface TypographyVariantsOptions {
        mono?: CapsuleMonoVariant;
    }
}

declare module '@mui/material/Typography' {
    interface TypographyPropsVariantOverrides {
        'mono': true;
    }
}

// ---------------------------------------------------------------------------
// Component defaults (all values are direct ports from the reference rules).
// ---------------------------------------------------------------------------

const buttonVariants = [
    {
        props: { variant: CapsuleButtonVariant.Cta },
        style: {
            backgroundColor: CAPSULE_PALETTE.accent,
            color: CAPSULE_PALETTE.ctaText,
            fontWeight: 700,
            fontSize: '.92rem',
            borderRadius: 10,
            border: `1px solid ${CAPSULE_PALETTE.accent}`,
            transition: `transform .3s ${CAPSULE_EASING}, box-shadow .3s ${CAPSULE_EASING}`,
            '&:hover': {
                backgroundColor: CAPSULE_PALETTE.accent,
                transform: 'translateY(-2px)',
                boxShadow: '0 10px 34px #ffba6633',
            },
        },
    },
    {
        props: { variant: CapsuleButtonVariant.Ghost },
        style: {
            backgroundColor: 'transparent',
            color: CAPSULE_PALETTE.ink,
            fontWeight: 700,
            fontSize: '.92rem',
            borderRadius: 10,
            border: `1px solid ${CAPSULE_PALETTE.line}`,
            transition: `border-color .3s ${CAPSULE_EASING}`,
            '&:hover': {
                backgroundColor: 'transparent',
                borderColor: CAPSULE_PALETTE.accent,
                boxShadow: 'none',
            },
        },
    },
];

const chipVariants = [
    {
        props: { variant: CapsuleChipVariant.Standard },
        style: {
            border: `1px solid ${CAPSULE_PALETTE.chipBorder}`,
            backgroundColor: CAPSULE_PALETTE.chipBg,
            color: CAPSULE_PALETTE.chipColor,
            fontSize: '.72rem',
            borderRadius: 6,
            fontFamily: CAPSULE_MONO_STACK,
            height: 22,
        },
    },
    {
        props: { variant: CapsuleChipVariant.Hot },
        style: {
            border: `1px solid ${CAPSULE_PALETTE.chipHotBorder}`,
            backgroundColor: CAPSULE_PALETTE.chipHotBg,
            color: CAPSULE_PALETTE.accent,
            fontSize: '.72rem',
            borderRadius: 6,
            fontFamily: CAPSULE_MONO_STACK,
            height: 22,
        },
    },
];

/**
 * The single Capsule theme instance. Dark mode; every palette, typography,
 * shape, transition and component value is ported from the reference page.
 */
export const capsuleTheme: Theme = createTheme({
    palette: {
        mode: 'dark',
        background: {
            default: CAPSULE_PALETTE.bg,
            paper: CAPSULE_PALETTE.panel,
        },
        primary: {
            main: CAPSULE_PALETTE.accent,
            contrastText: CAPSULE_PALETTE.ctaText,
        },
        text: {
            primary: CAPSULE_PALETTE.ink,
            secondary: CAPSULE_PALETTE.dim,
        },
        success: { main: CAPSULE_PALETTE.ok },
        warning: { main: CAPSULE_PALETTE.warn },
        error: { main: CAPSULE_PALETTE.denied },
        divider: CAPSULE_PALETTE.line,
    },
    typography: {
        fontFamily: 'system-ui, sans-serif',
        body1: { fontSize: 16, lineHeight: 1.55 },
        h1: {
            fontSize: 'clamp(2.4rem, 5.4vw, 4.3rem)',
            lineHeight: 1,
            letterSpacing: '-.03em',
        },
        // Dedicated variant for feed lines, chips, statuses and terminal copy.
        mono: {
            fontFamily: CAPSULE_MONO_STACK,
            fontSize: '.84rem',
            lineHeight: 1.75,
        },
    },
    shape: { borderRadius: 10 },
    transitions: {
        // MUI's `Easing` map is a closed set (easeIn/easeOut/easeInOut/sharp),
        // so the reference ease-out curve is mapped onto `easeOut` — the
        // semantic slot every default enter/leave transition uses.
        easing: {
            easeOut: CAPSULE_EASING,
        },
        duration: { enteringScreen: CAPSULE_MOTION.duration },
    },
    components: {
        MuiButton: {
            defaultProps: { disableElevation: true },
            variants: buttonVariants,
        },
        MuiChip: {
            defaultProps: {
                variant: CapsuleChipVariant.Standard,
            },
            variants: chipVariants,
        },
        MuiPaper: {
            styleOverrides: {
                root: {
                    [`&.${CapsulePaperClass.Console}`]: {
                        background: `linear-gradient(180deg, ${CAPSULE_PALETTE.consoleTop}, ${CAPSULE_PALETTE.consoleBottom})`,
                        border: `1px solid ${CAPSULE_PALETTE.line}`,
                        borderRadius: 16,
                        boxShadow: '0 30px 80px #000000aa',
                    },
                },
            },
        },
        MuiTextField: {
            defaultProps: {
                variant: 'outlined',
            },
            styleOverrides: {
                root: {
                    '& .MuiOutlinedInput-root': {
                        fontFamily: CAPSULE_MONO_STACK,
                        fontSize: '.84rem',
                        '& fieldset': {
                            borderColor: CAPSULE_PALETTE.line,
                        },
                        '&:hover fieldset': {
                            borderColor: CAPSULE_PALETTE.chipBorder,
                        },
                        '&.Mui-focused fieldset': {
                            borderColor: CAPSULE_PALETTE.accent,
                        },
                    },
                },
            },
        },
        MuiCheckbox: {
            defaultProps: { color: 'primary' },
            styleOverrides: {
                root: {
                    borderRadius: 3,
                    '&.Mui-checked': { color: CAPSULE_PALETTE.accent },
                },
            },
        },
        MuiLinearProgress: {
            styleOverrides: {
                root: {
                    height: 2,
                    borderRadius: 6,
                    backgroundColor: CAPSULE_PALETTE.chipBg,
                },
                bar: {
                    borderRadius: 6,
                    backgroundColor: CAPSULE_PALETTE.accent,
                },
            },
        },
        MuiAlert: {
            styleOverrides: {
                root: {
                    fontFamily: CAPSULE_MONO_STACK,
                    fontSize: '.8rem',
                },
                standardWarning: {
                    // Approve-tone: dashed amber border on a warm dark panel
                    // (reference approve panel).
                    backgroundColor: CAPSULE_PALETTE.approveBg,
                    color: CAPSULE_PALETTE.approveText,
                    border: `1px dashed ${CAPSULE_PALETTE.approveBorder}`,
                    borderRadius: 12,
                },
            },
        },
    },
});

export default capsuleTheme;
