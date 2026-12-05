/**
 * ConsoleFeed — the right-hand live console surface of the Boundary Console
 * (spec: capsule-case-review-ui, design §4, task 4.4).
 *
 * Responsibilities:
 *  - render the sequentially-revealed feed lines produced by
 *    {@link buildFeedLines} with the `capsule-ln` reveal animation;
 *  - render the blinking terminal cursor on the last visible line while
 *    running;
 *  - render the approve panel ("⚠ action requires human approval") when
 *    `summary.unconfirmed.length > 0` and expose the `onApprove` action;
 *  - render the error state (error message + Retry button);
 *  - render the bottom status bar with the agent-context label.
 *
 * Animation discipline (SSR invariants, Req 7.3):
 *  - all `setTimeout`-based feed-line reveal timers live exclusively in
 *    `useEffect` on the parent (`ConsolePage`), which passes already-sliced
 *    `visibleFeedLines` down;
 *  - this component is a pure projection of its props — no ambient globals,
 *    no `window`, no `Date`, no random in render.
 *
 * All UI copy follows the canonical English vocabulary of the reference page
 * (`public/website/index.html`): "context in", "policy", "agent", "guard",
 * "human", "● agent executing inside selected context", "Approve", etc.
 *
 * @module components/case/ConsoleFeed
 */

import { type JSX } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

import {
    CAPSULE_MONO_STACK,
    CAPSULE_PALETTE,
    CapsuleButtonVariant,
} from '../../theme/capsule.theme';
import {
    CapsuleEffectClass,
    CapsuleEffectModifier,
} from '../../theme/capsule.effects';
import {
    ConsolePhase,
    FeedTokenKind,
    WorkspaceState,
    type FeedLine,
    type SummaryViewModel,
} from '../../lib/caseConsole.logic';

// ---------------------------------------------------------------------------
// Copy constants (English only, design mandate)
// ---------------------------------------------------------------------------

/** Status bar copy (reference page canonical vocabulary). */
const CONSOLE_STATUS_LABEL = '● agent executing inside selected context';

/** Approve panel copy (reference page canonical vocabulary). */
const APPROVE_NOTICE = '⚠ action requires human approval';

/** Approve action button label (reference page canonical vocabulary). */
const APPROVE_BUTTON_LABEL = 'Approve';

/** Awaiting-launch placeholder copy. */
const AWAITING_LAUNCH_COPY = 'Awaiting review launch…';

/** Retry button label. */
const RETRY_LABEL = 'Retry';

// ---------------------------------------------------------------------------
// Token color map
// ---------------------------------------------------------------------------

/**
 * Maps a {@link FeedTokenKind} to a palette color.
 * Explicit exhaustive mapping — no fallthrough or implicit defaults.
 */
const TOKEN_COLOR: Record<FeedTokenKind, string> = {
    [FeedTokenKind.Key]: CAPSULE_PALETTE.dim,
    [FeedTokenKind.Value]: CAPSULE_PALETTE.ink,
    [FeedTokenKind.Ok]: CAPSULE_PALETTE.ok,
    [FeedTokenKind.Warn]: CAPSULE_PALETTE.warn,
    [FeedTokenKind.Denied]: CAPSULE_PALETTE.denied,
    [FeedTokenKind.Chip]: CAPSULE_PALETTE.accent,
    [FeedTokenKind.ChipHot]: CAPSULE_PALETTE.accent,
};

// ---------------------------------------------------------------------------
// Props contract
// ---------------------------------------------------------------------------

/**
 * Props accepted by {@link ConsoleFeed}.
 *
 * The parent (`ConsolePage`) owns every piece of state; this component is a
 * pure render of those values plus two operator gestures (retry, approve).
 */
export interface ConsoleFeedProps {
    /**
     * Already-sliced visible feed lines (parent controls the reveal count
     * via the `visibleFeedCount` state and passes `feedLines.slice(0, n)`).
     */
    visibleFeedLines: readonly FeedLine[];
    /** Current workspace lifecycle state. */
    workspaceState: WorkspaceState;
    /** Current console phase (used for status-bar color). */
    phase: ConsolePhase;
    /** Error message to display in the error state (empty string when none). */
    errorMessage: string;
    /**
     * Summary view-model — present after a successful review; `null` before
     * or during a run.
     */
    summaryViewModel: SummaryViewModel | null;
    /** Retry the last request from an error state. */
    onRetry: () => void;
    /**
     * Approve action: adds the first requested material to the selection
     * and re-runs the review. Called with the materialId of the first
     * requested block.
     */
    onApprove: (materialId: string) => void;
}

// ---------------------------------------------------------------------------
// ConsoleFeed
// ---------------------------------------------------------------------------

/**
 * Live-feed terminal view for the agent console. Renders already-revealed
 * feed lines, approve panel, error state, and the status bar.
 */
export default function ConsoleFeed({
    visibleFeedLines,
    workspaceState,
    phase,
    errorMessage,
    summaryViewModel,
    onRetry,
    onApprove,
}: ConsoleFeedProps): JSX.Element {
    const isRunning = workspaceState === WorkspaceState.Running;
    const isError = workspaceState === WorkspaceState.Error;
    const requiresApproval = (summaryViewModel?.requiresApproval ?? false);
    const firstRequestedMaterialId =
        summaryViewModel?.requestedBlocks[0]?.materialId ?? null;

    return (
        <Stack sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            {/* Loading bar — absolute so it doesn't shift layout */}
            {isRunning && (
                <LinearProgress
                    sx={{ flexShrink: 0 }}
                    aria-label="Review in progress"
                />
            )}

            {/* Feed area */}
            <Box
                sx={{
                    flex: 1,
                    p: 2,
                    overflow: 'hidden',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'flex-start',
                }}
                aria-label="Agent console feed"
                aria-live="polite"
            >
                {visibleFeedLines.length > 0 ? (
                    visibleFeedLines.map((line, lineIndex) => (
                        <Box
                            key={lineIndex}
                            className={CapsuleEffectClass.FeedLine}
                            sx={{
                                fontFamily: CAPSULE_MONO_STACK,
                                fontSize: '.82rem',
                                lineHeight: 1.75,
                                display: 'flex',
                                flexWrap: 'wrap',
                                alignItems: 'baseline',
                                gap: 0.75,
                            }}
                        >
                            {line.tokens.map((token, tokenIndex) => (
                                <Box
                                    key={tokenIndex}
                                    component="span"
                                    sx={{ color: TOKEN_COLOR[token.kind] }}
                                >
                                    {token.text}
                                </Box>
                            ))}
                            {/* Blinking cursor on the last visible line while running */}
                            {isRunning &&
                                lineIndex === visibleFeedLines.length - 1 && (
                                    <Box
                                        component="span"
                                        className={CapsuleEffectClass.Cursor}
                                        aria-hidden
                                    />
                                )}
                        </Box>
                    ))
                ) : (
                    <Typography
                        component="p"
                        sx={{
                            fontFamily: CAPSULE_MONO_STACK,
                            fontSize: '.82rem',
                            color: CAPSULE_PALETTE.dim,
                            opacity: 0.5,
                        }}
                    >
                        {AWAITING_LAUNCH_COPY}
                    </Typography>
                )}
            </Box>

            {/* Approve panel — shown when unconfirmed gaps exist */}
            {requiresApproval && (
                <Box
                    className={`${CapsuleEffectClass.Approve} ${CapsuleEffectModifier.Show}`}
                    sx={{ mx: 2, mb: 1.5 }}
                    role="status"
                    aria-live="polite"
                >
                    <Stack
                        direction="row"
                        alignItems="center"
                        justifyContent="space-between"
                        sx={{ p: 1.5 }}
                    >
                        <Typography
                            component="p"
                            sx={{
                                fontFamily: CAPSULE_MONO_STACK,
                                fontSize: '.8rem',
                                color: CAPSULE_PALETTE.approveText,
                            }}
                        >
                            {APPROVE_NOTICE}
                        </Typography>
                        {firstRequestedMaterialId !== null && (
                            <Button
                                variant={CapsuleButtonVariant.Ghost}
                                size="small"
                                onClick={() => onApprove(firstRequestedMaterialId)}
                                sx={{ ml: 1.5, flexShrink: 0 }}
                            >
                                {APPROVE_BUTTON_LABEL}
                            </Button>
                        )}
                    </Stack>
                </Box>
            )}

            {/* Error panel */}
            {isError && errorMessage.length > 0 && (
                <Box
                    sx={{
                        mx: 2,
                        mb: 1.5,
                        p: 1.5,
                        border: `1px dashed ${CAPSULE_PALETTE.approveBorder}`,
                        borderRadius: '12px',
                        backgroundColor: CAPSULE_PALETTE.approveBg,
                    }}
                    role="alert"
                >
                    <Typography
                        component="p"
                        sx={{
                            fontFamily: CAPSULE_MONO_STACK,
                            fontSize: '.8rem',
                            color: CAPSULE_PALETTE.denied,
                            mb: 1,
                        }}
                    >
                        {errorMessage}
                    </Typography>
                    <Button
                        variant={CapsuleButtonVariant.Ghost}
                        size="small"
                        onClick={onRetry}
                    >
                        {RETRY_LABEL}
                    </Button>
                </Box>
            )}

            {/* Status bar */}
            <Box
                sx={{
                    borderTop: `1px solid ${CAPSULE_PALETTE.line}`,
                    backgroundColor: CAPSULE_PALETTE.consoleBar,
                    px: 2,
                    py: 1,
                    flexShrink: 0,
                }}
            >
                <Typography
                    component="span"
                    sx={{
                        fontFamily: CAPSULE_MONO_STACK,
                        fontSize: '.74rem',
                        color:
                            phase === ConsolePhase.Reviewing
                                ? CAPSULE_PALETTE.ok
                                : CAPSULE_PALETTE.dim,
                    }}
                >
                    {CONSOLE_STATUS_LABEL}
                </Typography>
            </Box>
        </Stack>
    );
}
