/**
 * ConsolePage — the Boundary Console screen at route `/console`.
 *
 * Responsibilities (spec: capsule-case-review-ui, design §4, task 4.1):
 *  - own the page layout that mirrors the visual reference
 *    `public/website/index.html`: sticky top-bar, two-column main grid,
 *    footer;
 *  - own the complete mutable UI state: material selection, message, review
 *    lifecycle, summary, feed lines, and run history;
 *  - drive every state transition through {@link reduceWorkspaceState}
 *    (the state machine is the single authority — no ad-hoc setState calls
 *    that bypass it);
 *  - expose stable handler props that child components will receive in
 *    task 4.5 (wiring); in this task the slots are rendered as placeholder
 *    Box elements so the component compiles cleanly before ConsoleFeed is
 *    created.
 *
 * SSR invariants (Req 7.3):
 *  - nothing at module top-level or in the render path accesses
 *    `window`, `document`, or `localStorage`;
 *  - no `Date.now()`, `Math.random()`, or any non-deterministic value in JSX;
 *  - feed-line timer (sequential reveal) lives exclusively in a `useEffect`,
 *    guarded by the reduced-motion flag from {@link useCapsuleReducedMotion};
 *  - `postCaseReview` is called only inside `useCallback` handlers, never
 *    during render.
 *
 * @module pages/ConsolePage
 */

import { type JSX, useCallback, useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

import {
    CAPSULE_BODY_BACKGROUND,
    CAPSULE_MONO_STACK,
    CAPSULE_PALETTE,
    CapsulePaperClass,
} from '../theme/capsule.theme';
import { CapsuleEffectClass, useCapsuleReducedMotion } from '../theme/capsule.effects';
import CaseReviewPanel from '../components/case/CaseReviewPanel';
import ConsoleFeed from '../components/case/ConsoleFeed';
import SummaryPanel from '../components/case/SummaryPanel';
import {
    ConsolePhase,
    DEMO_CASE_ID,
    DEMO_MATERIALS,
    WorkspaceEventKind,
    WorkspaceState,
    applyRequestedMaterial,
    buildFeedLines,
    buildReviewRequest,
    buildSummaryViewModel,
    reduceWorkspaceState,
    updateSelection,
    validateLaunch,
    type CaseSummaryDto,
    type CaseReviewRequestDto,
    type FeedLine,
    type SummaryViewModel,
} from '../lib/caseConsole.logic';
import {
    CaseReviewResultKind,
    postCaseReview,
} from '../api/caseReviewApi';

// ---------------------------------------------------------------------------
// Constants — English only (language mandate)
// ---------------------------------------------------------------------------

/** Brand name in the top-bar. */
const BRAND_NAME = 'Capsule';

/** Top-bar navigation items (label + href). */
const NAV_ITEMS: ReadonlyArray<{ label: string; href: string }> = [
    { label: 'Boundary', href: '/console' },
    { label: 'Approvals', href: '/' },
    { label: 'Compliance', href: '/' },
    { label: 'Spec', href: '/' },
];

/** Runtime health indicator label (reference page canonical vocabulary). */
const RUNTIME_HEALTHY_LABEL = '● runtime: healthy';

/** Footer copy (Req 1.5; bold via nested em). */
const FOOTER_LEDE = 'The capsule is small.';
const FOOTER_EMPHASIS = 'The system it enables is not.';
const FOOTER_BYLINE = '— Kiroween · Raman Marozau';

/** Feed reveal delay per line in ms (Req 4.4). Reduced-motion path: 0. */
const FEED_LINE_REVEAL_DELAY_MS = 90;

// ---------------------------------------------------------------------------
// History record
// ---------------------------------------------------------------------------

/**
 * One completed run kept in the in-memory UI history (design §4,
 * ConsolePage ownership). Stored as an ordered list; the latest run is last.
 */
export interface ReviewHistoryEntry {
    request: CaseReviewRequestDto;
    summary: CaseSummaryDto;
}

// ---------------------------------------------------------------------------
// Local state shape
// ---------------------------------------------------------------------------

/**
 * Complete page state. All fields are updated only through the handlers
 * below; the render path is a pure projection.
 */
interface ConsolePageState {
    workspaceState: WorkspaceState;
    selectedMaterialIds: ReadonlySet<string>;
    message: string;
    lastRequest: CaseReviewRequestDto | null;
    lastRequestMaterialIds: ReadonlySet<string>;
    summary: CaseSummaryDto | null;
    summaryViewModel: SummaryViewModel | null;
    feedLines: FeedLine[];
    visibleFeedCount: number;
    errorMessage: string;
    history: ReviewHistoryEntry[];
}

const INITIAL_STATE: ConsolePageState = {
    workspaceState: WorkspaceState.Idle,
    selectedMaterialIds: new Set<string>(),
    message: '',
    lastRequest: null,
    lastRequestMaterialIds: new Set<string>(),
    summary: null,
    summaryViewModel: null,
    feedLines: [],
    visibleFeedCount: 0,
    errorMessage: '',
    history: [],
};

// ---------------------------------------------------------------------------
// Derived values (pure, called in render, no ambient globals)
// ---------------------------------------------------------------------------

function derivePhase(state: ConsolePageState): ConsolePhase {
    switch (state.workspaceState) {
        case WorkspaceState.Running:
            return ConsolePhase.Reviewing;
        case WorkspaceState.Success:
            return state.summary !== null && state.summary.unconfirmed.length > 0
                ? ConsolePhase.AwaitingApproval
                : ConsolePhase.AwaitingLaunch;
        default:
            return ConsolePhase.AwaitingLaunch;
    }
}

// ---------------------------------------------------------------------------
// ConsolePage
// ---------------------------------------------------------------------------

/**
 * The full Boundary Console screen. Layout mirrors the reference page;
 * state machine is owned here and driven exclusively through
 * `reduceWorkspaceState`.
 */
export default function ConsolePage(): JSX.Element {
    const [state, setState] = useState<ConsolePageState>(INITIAL_STATE);
    const reduced = useCapsuleReducedMotion();

    // Ref used to abort the in-flight review request when a retry fires
    // before the previous request resolves.
    const abortRef = useRef<AbortController | null>(null);

    // ── Feed reveal timer ───────────────────────────────────────────────────
    // Runs only in effects (SSR-safe). When reduced-motion is on, all lines
    // are made visible immediately without setTimeout.
    useEffect(() => {
        const { feedLines, visibleFeedCount } = state;
        if (feedLines.length === 0 || visibleFeedCount >= feedLines.length) {
            return;
        }
        if (reduced) {
            setState((prev) => ({
                ...prev,
                visibleFeedCount: feedLines.length,
            }));
            return;
        }
        const timer = setTimeout(() => {
            setState((prev) => ({
                ...prev,
                visibleFeedCount: Math.min(
                    prev.visibleFeedCount + 1,
                    prev.feedLines.length,
                ),
            }));
        }, FEED_LINE_REVEAL_DELAY_MS);
        return () => clearTimeout(timer);
    }, [state.feedLines.length, state.visibleFeedCount, reduced]);

    // ── Core review runner ──────────────────────────────────────────────────

    /**
     * Executes a review request. Can be called from the initial launch or
     * from the retry / add-material flow. `selection` and `msg` are
     * provided explicitly so this function never reads state directly
     * (pure handler with no closure over stale state).
     */
    const runReview = useCallback(
        async (msg: string, selection: ReadonlySet<string>): Promise<void> => {
            // Abort any in-flight request.
            abortRef.current?.abort();
            const controller = new AbortController();
            abortRef.current = controller;

            const request = buildReviewRequest(msg, selection);

            setState((prev) => {
                const nextWorkspace = reduceWorkspaceState(prev.workspaceState, {
                    kind: WorkspaceEventKind.Launch,
                    request,
                });
                const feedLines = buildFeedLines(
                    nextWorkspace,
                    ConsolePhase.Reviewing,
                    request,
                    null,
                );
                return {
                    ...prev,
                    workspaceState: nextWorkspace,
                    lastRequest: request,
                    lastRequestMaterialIds: new Set(selection),
                    summary: null,
                    summaryViewModel: null,
                    feedLines,
                    visibleFeedCount: 0,
                    errorMessage: '',
                };
            });

            const result = await postCaseReview(request, controller.signal);

            if (controller.signal.aborted) {
                // A subsequent call already took over; discard this response.
                return;
            }

            if (result.kind === CaseReviewResultKind.Ok) {
                const { summary } = result;
                setState((prev) => {
                    const nextWorkspace = reduceWorkspaceState(prev.workspaceState, {
                        kind: WorkspaceEventKind.Resolved,
                        summary,
                    });
                    const nextRequestMaterialIds = new Set(selection);
                    const feedLines = buildFeedLines(
                        nextWorkspace,
                        ConsolePhase.AwaitingLaunch,
                        request,
                        summary,
                    );
                    const summaryViewModel = buildSummaryViewModel(
                        summary,
                        nextRequestMaterialIds,
                        DEMO_MATERIALS,
                    );
                    const historyEntry: ReviewHistoryEntry = { request, summary };
                    return {
                        ...prev,
                        workspaceState: nextWorkspace,
                        summary,
                        summaryViewModel,
                        lastRequestMaterialIds: nextRequestMaterialIds,
                        feedLines,
                        visibleFeedCount: 0,
                        history: [...prev.history, historyEntry],
                    };
                });
                return;
            }

            if (result.kind === CaseReviewResultKind.BadRequest) {
                setState((prev) => {
                    const nextWorkspace = reduceWorkspaceState(prev.workspaceState, {
                        kind: WorkspaceEventKind.Rejected,
                        reason: result.error,
                    });
                    const feedLines = buildFeedLines(
                        nextWorkspace,
                        ConsolePhase.AwaitingLaunch,
                        request,
                        null,
                    );
                    return {
                        ...prev,
                        workspaceState: nextWorkspace,
                        feedLines,
                        visibleFeedCount: feedLines.length,
                        errorMessage: result.error,
                    };
                });
                return;
            }

            // Failure (500 / network / timeout)
            setState((prev) => {
                const nextWorkspace = reduceWorkspaceState(prev.workspaceState, {
                    kind: WorkspaceEventKind.Failed,
                });
                const feedLines = buildFeedLines(
                    nextWorkspace,
                    ConsolePhase.AwaitingLaunch,
                    request,
                    null,
                );
                return {
                    ...prev,
                    workspaceState: nextWorkspace,
                    feedLines,
                    visibleFeedCount: feedLines.length,
                    errorMessage: 'Request failed: service unavailable',
                };
            });
        },
        [],
    );

    // ── Public handlers (passed as props to child components in task 4.5) ──

    /** Toggles a demo material in the selection. */
    const handleToggleMaterial = useCallback((materialId: string): void => {
        setState((prev) => ({
            ...prev,
            selectedMaterialIds: updateSelection(prev.selectedMaterialIds, materialId),
        }));
    }, []);

    /** Updates the assignment message (controlled input). */
    const handleMessageChange = useCallback((message: string): void => {
        setState((prev) => ({ ...prev, message }));
    }, []);

    /** Launches a review when `validateLaunch` passes (Req 2.6). */
    const handleLaunch = useCallback((): void => {
        const { message, selectedMaterialIds, workspaceState } = state;
        if (workspaceState === WorkspaceState.Running) {
            return; // guard: state machine already running
        }
        const { canLaunch } = validateLaunch(message, selectedMaterialIds);
        if (!canLaunch) {
            return; // guard: invalid state, do not send request
        }
        void runReview(message, selectedMaterialIds);
    }, [state, runReview]);

    /** Retries the last request from an error state (Req 3.5). */
    const handleRetry = useCallback((): void => {
        const { lastRequest, workspaceState } = state;
        if (workspaceState !== WorkspaceState.Error || lastRequest === null) {
            return;
        }
        setState((prev) => ({
            ...prev,
            workspaceState: reduceWorkspaceState(prev.workspaceState, {
                kind: WorkspaceEventKind.Reset,
            }),
        }));
        void runReview(lastRequest.message, new Set(lastRequest.materialIds));
    }, [state, runReview]);

    /**
     * Adds a requested material to the selection and re-runs the review
     * (Req 2.5 — Add Material action).
     */
    const handleAddMaterial = useCallback(
        (materialId: string): void => {
            const { message, selectedMaterialIds, workspaceState } = state;
            if (workspaceState === WorkspaceState.Running) {
                return;
            }
            const extended = applyRequestedMaterial(selectedMaterialIds, materialId);
            setState((prev) => ({
                ...prev,
                selectedMaterialIds: extended,
                workspaceState: reduceWorkspaceState(prev.workspaceState, {
                    kind: WorkspaceEventKind.Reset,
                }),
            }));
            void runReview(message, extended);
        },
        [state, runReview],
    );

    // ── Derived values for render (pure — no globals) ──────────────────────
    const phase = derivePhase(state);
    const { canLaunch, reason: blockReason } = validateLaunch(
        state.message,
        state.selectedMaterialIds,
    );
    const isRunning = state.workspaceState === WorkspaceState.Running;
    const isError = state.workspaceState === WorkspaceState.Error;
    const visibleFeedLines = state.feedLines.slice(0, state.visibleFeedCount);

    // ── Render ──────────────────────────────────────────────────────────────
    return (
        <Box
            sx={{
                minHeight: '100vh',
                background: CAPSULE_BODY_BACKGROUND,
                color: 'text.primary',
                display: 'flex',
                flexDirection: 'column',
            }}
        >
            {/* ── Engineering grid overlay (injected via CapsuleGlobalEffects) ── */}
            <Box
                className={CapsuleEffectClass.EngineeringGrid}
                aria-hidden
            />

            {/* ── Top-bar ───────────────────────────────────────────────────── */}
            <Box
                component="header"
                sx={{
                    position: 'sticky',
                    top: 0,
                    zIndex: 1100,
                    backdropFilter: 'blur(8px)',
                    backgroundColor: `${CAPSULE_PALETTE.bg}dd`,
                    borderBottom: `1px solid ${CAPSULE_PALETTE.line}`,
                    px: { xs: 2, md: 4 },
                    py: 1.5,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 3,
                }}
            >
                {/* Brand dot + name */}
                <Stack direction="row" alignItems="center" spacing={1} flexShrink={0}>
                    <Box
                        aria-hidden
                        sx={{
                            width: 10,
                            height: 10,
                            borderRadius: '3px',
                            backgroundColor: CAPSULE_PALETTE.accent,
                            boxShadow: `0 0 14px ${CAPSULE_PALETTE.accent}`,
                            flexShrink: 0,
                        }}
                    />
                    <Typography
                        component="span"
                        sx={{
                            fontWeight: 700,
                            fontSize: '.95rem',
                            color: CAPSULE_PALETTE.ink,
                            letterSpacing: '.01em',
                        }}
                    >
                        {BRAND_NAME}
                    </Typography>
                </Stack>

                {/* Nav */}
                <Stack
                    component="nav"
                    direction="row"
                    spacing={0.5}
                    sx={{ flex: 1 }}
                    aria-label="Primary navigation"
                >
                    {NAV_ITEMS.map((item) => (
                        <Box
                            key={item.label}
                            component="a"
                            href={item.href}
                            sx={{
                                fontFamily: CAPSULE_MONO_STACK,
                                fontSize: '.82rem',
                                color: CAPSULE_PALETTE.dim,
                                textDecoration: 'none',
                                px: 1.25,
                                py: 0.5,
                                borderRadius: 1,
                                transition: 'color .2s',
                                '&:hover': { color: CAPSULE_PALETTE.ink },
                                '&[aria-current="page"]': { color: CAPSULE_PALETTE.ink },
                            }}
                            aria-current={item.href === '/console' ? 'page' : undefined}
                        >
                            {item.label}
                        </Box>
                    ))}
                </Stack>

                {/* Runtime status */}
                <Typography
                    component="span"
                    sx={{
                        fontFamily: CAPSULE_MONO_STACK,
                        fontSize: '.74rem',
                        color: CAPSULE_PALETTE.ok,
                        flexShrink: 0,
                    }}
                >
                    {RUNTIME_HEALTHY_LABEL}
                </Typography>
            </Box>

            {/* ── Main content ──────────────────────────────────────────────── */}
            <Box
                component="main"
                sx={{
                    flex: 1,
                    display: 'flex',
                    justifyContent: 'center',
                    px: { xs: 2, md: 4 },
                    pt: { xs: 4, md: 7 },
                    pb: { xs: 6, md: 10 },
                }}
            >
                <Box
                    sx={{
                        width: 'min(1180px, 92vw)',
                        display: 'grid',
                        gridTemplateColumns: {
                            xs: '1fr',
                            md: '1.05fr 1fr',
                        },
                        gap: 'clamp(24px, 4vw, 64px)',
                        alignItems: 'start',
                    }}
                >
                    {/* ── Left column: hero + CaseReviewPanel ─────────────── */}
                    <Stack spacing={4}>
                        {/* Hero text (reference page h1 + lede) */}
                        <Box component="section" aria-label="Hero">
                            <Typography
                                variant="h1"
                                component="h1"
                                sx={{ color: CAPSULE_PALETTE.ink, mb: 2 }}
                            >
                                Context in.{' '}
                                <Box
                                    component="em"
                                    sx={{
                                        fontStyle: 'normal',
                                        color: CAPSULE_PALETTE.accent,
                                    }}
                                >
                                    Policy
                                </Box>{' '}
                                on.
                            </Typography>
                            <Typography
                                component="p"
                                sx={{
                                    color: CAPSULE_PALETTE.lede,
                                    fontSize: '1.08rem',
                                    lineHeight: 1.65,
                                    maxWidth: '42ch',
                                }}
                            >
                                Select the materials you authorise. The agent reasons only
                                within your chosen boundary — no data leaves the capsule.
                            </Typography>
                        </Box>

                        {/* CaseReviewPanel — wired (task 4.5) */}
                        <Box
                            sx={{
                                p: 2.5,
                                border: `1px solid ${CAPSULE_PALETTE.line}`,
                                borderRadius: '10px',
                                backgroundColor: CAPSULE_PALETTE.panel,
                            }}
                        >
                            <CaseReviewPanel
                                selectedMaterialIds={state.selectedMaterialIds}
                                onToggleMaterial={handleToggleMaterial}
                                message={state.message}
                                onMessageChange={handleMessageChange}
                                canLaunch={canLaunch}
                                blockReason={blockReason}
                                onLaunch={handleLaunch}
                                launchDisabled={isRunning || !canLaunch}
                            />
                        </Box>
                    </Stack>

                    {/* ── Right column: Paper-console ────────────────────── */}
                    <Paper
                        component="section"
                        className={`${CapsulePaperClass.Console} ${CapsuleEffectClass.ConsoleTilt}`}
                        aria-label="Agent console"
                        sx={{
                            position: 'relative',
                            overflow: 'hidden',
                            display: 'flex',
                            flexDirection: 'column',
                            minHeight: 420,
                        }}
                    >
                        {/* Console bar (reference `.console-bar`) */}
                        <Box
                            sx={{
                                backgroundColor: CAPSULE_PALETTE.consoleBar,
                                borderBottom: `1px solid ${CAPSULE_PALETTE.line}`,
                                px: 2,
                                py: 1,
                                display: 'flex',
                                alignItems: 'center',
                                gap: 0.75,
                            }}
                        >
                            {/* Traffic-light dots (decorative, reference page) */}
                            {[CAPSULE_PALETTE.denied, CAPSULE_PALETTE.warn, CAPSULE_PALETTE.ok].map(
                                (color, i) => (
                                    <Box
                                        key={i}
                                        aria-hidden
                                        sx={{
                                            width: 10,
                                            height: 10,
                                            borderRadius: '50%',
                                            backgroundColor: color,
                                            opacity: 0.75,
                                        }}
                                    />
                                ),
                            )}
                            <Typography
                                component="span"
                                sx={{
                                    fontFamily: CAPSULE_MONO_STACK,
                                    fontSize: '.72rem',
                                    color: CAPSULE_PALETTE.dim,
                                    ml: 1,
                                }}
                            >
                                {DEMO_CASE_ID}
                            </Typography>
                        </Box>

                        {/* ConsoleFeed — wired (task 4.5): feed, approve panel, error, status bar */}
                        <ConsoleFeed
                            visibleFeedLines={visibleFeedLines}
                            workspaceState={state.workspaceState}
                            phase={phase}
                            errorMessage={state.errorMessage}
                            summaryViewModel={state.summaryViewModel}
                            onRetry={handleRetry}
                            onApprove={handleAddMaterial}
                        />

                        {/* SummaryPanel — wired (task 4.5): facts / unconfirmed / requested */}
                        {state.summaryViewModel !== null && (
                            <Box
                                sx={{
                                    borderTop: `1px solid ${CAPSULE_PALETTE.line}`,
                                    p: 2,
                                    overflow: 'auto',
                                    maxHeight: 320,
                                }}
                                aria-label="Case review summary"
                            >
                                <SummaryPanel
                                    summaryViewModel={state.summaryViewModel}
                                    onAddMaterial={handleAddMaterial}
                                />
                            </Box>
                        )}
                    </Paper>
                </Box>
            </Box>

            {/* ── Footer ───────────────────────────────────────────────────── */}
            <Box
                component="footer"
                sx={{
                    borderTop: `1px solid ${CAPSULE_PALETTE.line}`,
                    px: { xs: 2, md: 4 },
                    py: 2.5,
                    textAlign: 'center',
                }}
            >
                <Typography
                    component="p"
                    sx={{
                        fontFamily: CAPSULE_MONO_STACK,
                        fontSize: '.8rem',
                        color: CAPSULE_PALETTE.dim,
                        lineHeight: 1.75,
                    }}
                >
                    {FOOTER_LEDE}{' '}
                    <Box component="strong" sx={{ color: CAPSULE_PALETTE.ink }}>
                        {FOOTER_EMPHASIS}
                    </Box>
                    {' '}
                    <Box component="span" sx={{ opacity: 0.65 }}>
                        {FOOTER_BYLINE}
                    </Box>
                </Typography>
            </Box>
        </Box>
    );
}
