/**
 * Capsule Console global effects — CSS primitives that have no MUI theme
 * mechanism (keyframes, engineering-grid background, perspective tilt, feed
 * line reveal, terminal cursor, approve panel reveal) injected once via
 * `GlobalStyles` from `@mui/material`.
 *
 * Module responsibilities:
 *  - own the `capsule-*` global class names (single enum, workspace rule:
 *    no string unions);
 *  - port the reference CSS rules (`public/website/index.html`) verbatim,
 *    reusing the constants exported by `capsule.theme.ts` and
 *    `themeParity.constants.ts` (no duplicated literals);
 *  - expose `useCapsuleReducedMotion`, an SSR-safe wrapper around the native
 *    `window.matchMedia` API that only reads the preference inside React
 *    effects (never during the first render). Initial value is always `false`
 *    to match server-rendered markup and avoid hydration mismatches.
 *
 * SSR invariant (design doc §Architecture): nothing at module top level or
 * in the first render path accesses `window`/`document`.
 */
import { createElement, useEffect, useState } from 'react';
import GlobalStyles from '@mui/material/GlobalStyles';
import type { CSSObject } from '@mui/material/styles';

import {
    CAPSULE_EASING,
    CAPSULE_MOTION,
    CAPSULE_MONO_STACK,
    CAPSULE_PALETTE,
} from './capsule.theme';
import {
    PARITY_APPROVE,
    PARITY_CONSOLE,
    PARITY_GRID,
    PARITY_MOTION,
    PARITY_RADII,
} from './themeParity.constants';

// ---------------------------------------------------------------------------
// Class-name contract (enum — workspace rule: no string-literal unions).
// ---------------------------------------------------------------------------

/** Global CSS classes injected by `CapsuleGlobalEffects`. */
export enum CapsuleEffectClass {
    /** Fixed faint engineering grid overlay (reference `body::before`). */
    EngineeringGrid = 'capsule-engineering-grid',
    /** Perspective tilt for the console paper (reference `.console`). */
    ConsoleTilt = 'capsule-console-tilt',
    /** Feed line with the reveal animation (reference `.feed .ln`). */
    FeedLine = 'capsule-ln',
    /** Blinking terminal caret (reference `.cursor`). */
    Cursor = 'capsule-cursor',
    /** Human-approval panel (reference `.approve`). */
    Approve = 'capsule-approve',
}

/** Modifier class: approve panel visible (reference `.approve.show`). */
export enum CapsuleEffectModifier {
    /** Reveals the approve panel (opacity 1). */
    Show = 'show',
}

/** Keyframe names injected by `CapsuleGlobalEffects`. */
export enum CapsuleAnimationName {
    /** Feed line reveal (reference `@keyframes ln`). */
    Ln = 'capsule-ln',
    /** Cursor blink (reference `@keyframes blink`). */
    Blink = 'capsule-blink',
}

// ---------------------------------------------------------------------------
// Motion constants not covered by the theme/parity modules.
// ---------------------------------------------------------------------------

/**
 * Approve panel fade duration — reference `.approve { transition: opacity .4s }`.
 * Visible intentional default (no existing theme constant covers it).
 */
const APPROVE_FADE_DURATION_MS = 400;

/**
 * `prefers-reduced-motion` media query used by the effect subscription.
 * Declared as a plain string; never evaluated at module scope.
 */
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

// ---------------------------------------------------------------------------
// Reduced motion — SSR-safe (matchMedia only inside effects).
// ---------------------------------------------------------------------------

/**
 * SSR-safe reduced-motion hook.
 *
 * Initial state is `false` — this is what the server produces, and it is
 * also what the client produces before any `useEffect` runs, ensuring
 * hydration markup matches. The `matchMedia` subscription runs exclusively
 * inside `useEffect`, so the first (server) render never touches `window`.
 *
 * The hook stays reactive: when the user changes the system preference at
 * runtime the component re-renders with the new value.
 */
export function useCapsuleReducedMotion(): boolean {
    // Start with false: safe on the server, matches the initial client render.
    const [reduced, setReduced] = useState(false);

    useEffect(() => {
        // Effects never run during SSR — window access is safe here only.
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
            return;
        }
        const queryList = window.matchMedia(REDUCED_MOTION_QUERY);
        setReduced(queryList.matches);

        const handleChange = (event: MediaQueryListEvent): void => {
            setReduced(event.matches);
        };

        // Modern browsers: addEventListener; older Safari: addListener.
        if (typeof queryList.addEventListener === 'function') {
            queryList.addEventListener('change', handleChange);
            return () => {
                queryList.removeEventListener('change', handleChange);
            };
        }
        queryList.addListener(handleChange);
        return () => {
            queryList.removeListener(handleChange);
        };
    }, []);

    return reduced;
}

// ---------------------------------------------------------------------------
// Global styles — direct ports of the reference CSS.
// ---------------------------------------------------------------------------

/**
 * Feed line reveal keyframes: reference `@keyframes ln { to { opacity: 1;
 * transform: none } }`.
 */
const feedLineKeyframes: CSSObject = {
    [`@keyframes ${CapsuleAnimationName.Ln}`]: {
        to: { opacity: 1, transform: 'none' },
    },
};

/**
 * Cursor blink keyframes: reference `@keyframes blink { 50% { opacity: 0 } }`.
 */
const cursorKeyframes: CSSObject = {
    [`@keyframes ${CapsuleAnimationName.Blink}`]: {
        '50%': { opacity: 0 },
    },
};

/**
 * Engineering grid overlay: reference `body::before` — fixed, non-interactive,
 * 56px cell lines masked to an ellipse around the hero area.
 */
const engineeringGrid: CSSObject = {
    position: 'fixed',
    inset: 0,
    pointerEvents: 'none',
    background: `linear-gradient(${PARITY_GRID.lineColor} 1px, transparent 1px) 0 0/100% ${PARITY_GRID.stepPx}px, linear-gradient(90deg, ${PARITY_GRID.lineColor} 1px, transparent 1px) 0 0/${PARITY_GRID.stepPx}px 100%`,
    mask: 'radial-gradient(ellipse at 50% 30%, #000 30%, transparent 75%)',
    WebkitMask: 'radial-gradient(ellipse at 50% 30%, #000 30%, transparent 75%)',
};

/**
 * Console perspective tilt: reference `.console` transform + transition,
 * flattening on hover (and keyboard focus).
 */
const consoleTilt: CSSObject = {
    transform: `perspective(${PARITY_CONSOLE.perspectivePx}px) rotateY(${PARITY_CONSOLE.rotateYDeg}deg) rotateX(${PARITY_CONSOLE.rotateXDeg}deg)`,
    transition: `transform ${CAPSULE_MOTION.duration}ms ${CAPSULE_EASING}`,
    '&:hover, &:focus-visible': { transform: 'none' },
};

/**
 * Feed line: reference `.feed .ln` — hidden start state animated in with
 * the reveal keyframes.
 */
const feedLine: CSSObject = {
    opacity: 0,
    transform: 'translateY(6px)',
    animation: `${CapsuleAnimationName.Ln} ${PARITY_MOTION.ln.durationMs}ms ${PARITY_MOTION.ln.easing} ${PARITY_MOTION.ln.fill}`,
};

/**
 * Terminal caret: reference `.cursor`.
 */
const cursor: CSSObject = {
    display: 'inline-block',
    width: 8,
    height: 15,
    background: CAPSULE_PALETTE.accent,
    verticalAlign: '-2px',
    animation: `${CapsuleAnimationName.Blink} ${PARITY_MOTION.blink.durationMs}ms ${PARITY_MOTION.blink.timing} ${PARITY_MOTION.blink.iteration}`,
};

/**
 * Approve panel: reference `.approve` — dashed amber border on a warm dark
 * panel, revealed by the `show` modifier.
 */
const approve: CSSObject = {
    border: PARITY_APPROVE.border,
    borderRadius: PARITY_RADII.approve,
    background: PARITY_APPROVE.background,
    fontFamily: CAPSULE_MONO_STACK,
    fontSize: '.8rem',
    color: PARITY_APPROVE.text,
    opacity: 0,
    transition: `opacity ${APPROVE_FADE_DURATION_MS}ms`,
    [`&.${CapsuleEffectModifier.Show}`]: { opacity: 1 },
};

/**
 * Reduced-motion overrides: reference `@media (prefers-reduced-motion: reduce)`
 * — motion is disabled while the grid and layout stay intact.
 */
const reducedMotion: CSSObject = {
    '@media (prefers-reduced-motion: reduce)': {
        [`.${CapsuleEffectClass.FeedLine}, .${CapsuleEffectClass.Cursor}`]: {
            animation: 'none',
            opacity: 1,
            transform: 'none',
        },
        [`.${CapsuleEffectClass.ConsoleTilt}`]: {
            transform: 'none',
            transition: 'none',
        },
        [`.${CapsuleEffectClass.Approve}`]: {
            transition: 'none',
        },
    },
};

// ---------------------------------------------------------------------------
// Parity-test surface: exported CSS objects for unit verification.
// ---------------------------------------------------------------------------

/**
 * Snapshot of the constructed CSS style objects, exported so the
 * theme-parity test (`themeParity.test.ts`, Task 2.4) can assert the
 * derived CSS string values against the reference constants without a
 * DOM render.
 *
 * Values are built from `themeParity.constants.ts` and `capsule.theme.ts`
 * constants, so a constant drift surfaces here as a failed assertion.
 */
export const CAPSULE_EFFECT_STYLES = {
    /** Engineering grid `body::before` CSS properties. */
    engineeringGrid,
    /** Console perspective tilt CSS properties. */
    consoleTilt,
    /** Feed line reveal CSS properties. */
    feedLine,
    /** Terminal cursor CSS properties. */
    cursor,
    /** Approve panel CSS properties. */
    approve,
} as const;

/**
 * The single global style sheet for Capsule effects. Mount once inside the
 * `ThemeProvider` (see `App.tsx`). Rendering it is side-effect free on the
 * server — Emotion serializes the styles into markup.
 *
 * Implemented with `createElement` (no JSX) so this module stays a plain
 * `.ts` compilation unit.
 */
export function CapsuleGlobalEffects(): React.JSX.Element {
    return createElement(GlobalStyles, {
        styles: {
            ...feedLineKeyframes,
            ...cursorKeyframes,
            ...reducedMotion,
            [`.${CapsuleEffectClass.EngineeringGrid}`]: engineeringGrid,
            [`.${CapsuleEffectClass.ConsoleTilt}`]: consoleTilt,
            [`.${CapsuleEffectClass.FeedLine}`]: feedLine,
            [`.${CapsuleEffectClass.Cursor}`]: cursor,
            [`.${CapsuleEffectClass.Approve}`]: approve,
        },
    });
}

export default CapsuleGlobalEffects;
