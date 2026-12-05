/**
 * Case Console — Pure UI Logic
 *
 * Deterministic, React- and DOM-free logic for the Capsule case review console
 * (spec: capsule-case-review-ui, design §5). Every function here is pure:
 * no side effects, no clocks, no network, no DOM. Components own rendering
 * and effects; this module owns decisions.
 *
 * Wire contracts (CaseSummaryDto / CaseReviewRequestDto and member DTOs) are
 * owned by the API boundary module (src/api/caseReviewApi.ts) and re-exported
 * here for downstream consumers, so the browser bundle never imports
 * server-side handler code.
 *
 * Backend alignment:
 * - DTO shapes mirror src/types/case-review.types.ts (facts/unconfirmed/requested).
 * - DEMO_CASE_ID and material titles mirror src/fixtures/demo-materials.ts
 *   (fact X — "The exact disputed transaction amount: $247.50" — appears only
 *   in mat-003, so it is confirmable only when mat-003 is selected).
 *
 * @module lib/caseConsole.logic
 */

import type {
    CaseSummaryDto,
    CaseReviewRequestDto,
    RequestedMaterialDto,
} from '../api/caseReviewApi';
import { DEMO_MATERIALS as FIXTURE_MATERIALS } from '../fixtures/demo-materials';

// Re-export the wire DTOs from the API boundary so existing downstream
// imports (pages, components, tests) keep their stable names.
export type {
    CaseSummaryDto,
    CaseReviewRequestDto,
    CaseFactDto,
    UnconfirmedClaimDto,
    RequestedMaterialDto,
    CaseReviewBadRequestDto,
    CaseReviewResult,
} from '../api/caseReviewApi';
export { CaseReviewResultKind } from '../api/caseReviewApi';

// ─── Demo constants ───────────────────────────────────────────────────────────

/**
 * UI-facing shape of a demo material: exactly the fields the console renders.
 * Derived from the server fixture to guarantee content parity (single source
 * of truth for "fact X lives only in mat-003").
 */
export interface DemoMaterial {
    materialId: string;
    title: string;
    content: string;
}

/**
 * The three demo materials offered in the selector.
 * Titles match the server registry so chips and `requested[].materialTitle`
 * render identically on both sides of the wire.
 */
export const DEMO_MATERIALS: readonly DemoMaterial[] = FIXTURE_MATERIALS.map(
    (record) => ({
        materialId: record.materialId,
        title: record.title,
        content: record.content,
    }),
);

/**
 * Case identifier of the demo scenario.
 * Matches the backend fixture / handler examples ('CR-2024-0315').
 */
export const DEMO_CASE_ID = 'CR-2024-0315';

// ─── Enums (workspace rule: no string-literal unions) ─────────────────────────

/**
 * Lifecycle of a single review run, as owned by ConsolePage.
 * Transitions are handled exclusively by {@link reduceWorkspaceState}.
 */
export enum WorkspaceState {
    Idle = 'idle',
    Running = 'running',
    Success = 'success',
    Error = 'error',
}

/**
 * Console phase — what the right-hand console is narrating.
 * Derived in the page from WorkspaceState + summary content.
 */
export enum ConsolePhase {
    AwaitingLaunch = 'awaiting',
    Reviewing = 'reviewing',
    AwaitingApproval = 'awaiting-approval',
}

/**
 * Kind of a feed line, one per pipeline stage of the reference console.
 */
export enum FeedEventKind {
    Request = 'request',
    Context = 'context',
    Policy = 'policy',
    Agent = 'agent',
    Summary = 'summary',
    Error = 'error',
}

/**
 * Rendering role of a single feed token (coloring/emphasis hint for the view).
 */
export enum FeedTokenKind {
    Key = 'key',
    Value = 'value',
    Ok = 'ok',
    Warn = 'warn',
    Denied = 'denied',
    Chip = 'chip',
    ChipHot = 'chip-hot',
}

/**
 * Reason a launch is blocked, surfaced as an inline English hint (Req 2.6:
 * the request is never sent while blocked).
 */
export enum LaunchBlockReason {
    NoMessage = 'no-message',
    NoMaterials = 'no-materials',
}

/**
 * State-machine events accepted by {@link reduceWorkspaceState}.
 */
export enum WorkspaceEventKind {
    Launch = 'launch',
    Resolved = 'resolved',
    Rejected = 'rejected',
    Failed = 'failed',
    Reset = 'reset',
}

// ─── Event payload contracts ─────────────────────────────────────────────────

/**
 * Discriminated event union for the workspace state machine.
 * `Resolved` carries the summary that ended the run.
 */
export type WorkspaceEvent =
    | { kind: WorkspaceEventKind.Launch; request: CaseReviewRequestDto }
    | { kind: WorkspaceEventKind.Resolved; summary: CaseSummaryDto }
    | { kind: WorkspaceEventKind.Rejected; reason: string }
    | { kind: WorkspaceEventKind.Failed }
    | { kind: WorkspaceEventKind.Reset };

// ─── View-model contracts ────────────────────────────────────────────────────

/** One styled token inside a feed line. */
export interface FeedToken {
    text: string;
    kind: FeedTokenKind;
}

/** One line of the console feed, in canonical reference vocabulary. */
export interface FeedLine {
    kind: FeedEventKind;
    /** Timestamp of the run (from the summary) or '' before completion. */
    time: string;
    tokens: FeedToken[];
}

/** A confirmed fact block with source provenance and expandable source content. */
export interface FactBlock {
    fact: string;
    sourceId: string;
    /** True iff sourceId was part of the materialIds actually sent. */
    sourceKnown: boolean;
    /** Content of the known material (empty string when unknown). */
    sourceContent: string;
}

/** An unconfirmed fact linked to the material requested to resolve it. */
export interface UnconfirmedBlock {
    fact: string;
    reason: string;
    /** Requested material paired by position, or null when none is left. */
    requested: RequestedMaterialDto | null;
}

/** A material the model needs to close a gap. */
export interface RequestedBlock {
    materialId: string;
    materialTitle: string;
    why: string;
    /** True iff the material is already in the current selection. */
    alreadySelected: boolean;
}

/** Full view-model consumed by SummaryPanel. */
export interface SummaryViewModel {
    factBlocks: FactBlock[];
    unconfirmedBlocks: UnconfirmedBlock[];
    requestedBlocks: RequestedBlock[];
    /** True when the approve panel must be shown (unconfirmed gap present). */
    requiresApproval: boolean;
}

// ─── Pure functions ──────────────────────────────────────────────────────────

/**
 * Toggles one material in the selection.
 *
 * Invariant (UI-P1): the material selection changes ONLY through this
 * function (and {@link applyRequestedMaterial}); the result is a fresh Set —
 * the input is never mutated.
 *
 * @param current    - Current immutable selection
 * @param materialId - Material to toggle
 * @returns A new selection with the material added or removed
 */
export function updateSelection(
    current: ReadonlySet<string>,
    materialId: string,
): ReadonlySet<string> {
    const next = new Set(current);
    if (next.has(materialId)) {
        next.delete(materialId);
    } else {
        next.add(materialId);
    }
    return next;
}

/**
 * Validates a launch attempt (Req 2.6 — a blocked launch never sends a request).
 *
 * Priority: an empty/whitespace message is reported before an empty selection.
 *
 * @param message   - Operator's assignment message
 * @param selection - Current material selection
 * @returns canLaunch plus the blocking reason (null when launchable)
 */
export function validateLaunch(
    message: string,
    selection: ReadonlySet<string>,
): { canLaunch: boolean; reason: LaunchBlockReason | null } {
    if (message.trim().length === 0) {
        return { canLaunch: false, reason: LaunchBlockReason.NoMessage };
    }
    if (selection.size === 0) {
        return { canLaunch: false, reason: LaunchBlockReason.NoMaterials };
    }
    return { canLaunch: true, reason: null };
}

/**
 * Builds the wire request from exact UI state (UI-P1).
 *
 * Invariants:
 * - materialIds is a sorted copy of the current selection (stable order);
 * - message is trimmed;
 * - the request contains nothing outside the UI selection.
 *
 * @param message   - Operator's assignment message (trimmed here)
 * @param selection - Current material selection
 * @returns The CaseReviewRequestDto body for POST /cases/review
 */
export function buildReviewRequest(
    message: string,
    selection: ReadonlySet<string>,
): CaseReviewRequestDto {
    return {
        caseId: DEMO_CASE_ID,
        message: message.trim(),
        materialIds: Array.from(selection).sort(),
    };
}

/**
 * Adds a requested material to the selection (monotonic extension).
 *
 * Invariant: the result always contains every element of `current`; adding an
 * already-selected material is an identity (a fresh equal Set).
 *
 * @param current    - Current selection
 * @param materialId - Requested material to add
 * @returns The extended selection
 */
export function applyRequestedMaterial(
    current: ReadonlySet<string>,
    materialId: string,
): ReadonlySet<string> {
    const next = new Set(current);
    next.add(materialId);
    return next;
}

/**
 * Builds the SummaryPanel view-model (UI-P2 / UI-P3).
 *
 * - sourceKnown ⇔ the fact's sourceId was inside the materialIds of the last
 *   request (defense-in-depth: the backend already enforces this, P2).
 * - sourceContent is resolved from `knownMaterials`; unknown ids render ''.
 * - unconfirmed[i] is paired with requested[i] by position (the reference
 *   scenario emits exactly one requested material per unconfirmed gap);
 *   extra unconfirmed entries get `requested: null`.
 * - requiresApproval is true iff any gap is unconfirmed.
 *
 * @param summary                - Summary DTO from the backend
 * @param lastRequestMaterialIds - MaterialIds of the request that produced it
 * @param knownMaterials         - Materials available for content expansion
 * @returns The immutable view-model for SummaryPanel
 */
export function buildSummaryViewModel(
    summary: CaseSummaryDto,
    lastRequestMaterialIds: ReadonlySet<string>,
    knownMaterials: readonly DemoMaterial[],
): SummaryViewModel {
    const contentById = new Map(knownMaterials.map((m) => [m.materialId, m.content]));

    const factBlocks: FactBlock[] = summary.facts.map((entry) => ({
        fact: entry.fact,
        sourceId: entry.sourceId,
        sourceKnown: lastRequestMaterialIds.has(entry.sourceId),
        sourceContent: contentById.get(entry.sourceId) ?? '',
    }));

    const unconfirmedBlocks: UnconfirmedBlock[] = summary.unconfirmed.map(
        (entry, index) => ({
            fact: entry.fact,
            reason: entry.reason,
            requested:
                index < summary.requested.length
                    ? summary.requested[index]
                    : null,
        }),
    );

    const requestedBlocks: RequestedBlock[] = summary.requested.map((entry) => ({
        materialId: entry.materialId,
        materialTitle: entry.materialTitle,
        why: entry.why,
        alreadySelected: lastRequestMaterialIds.has(entry.materialId),
    }));

    return {
        factBlocks,
        unconfirmedBlocks,
        requestedBlocks,
        requiresApproval: summary.unconfirmed.length > 0,
    };
}

/**
 * Builds the console feed lines in the canonical reference vocabulary.
 *
 * Deterministic stage order (exactly one line per stage, when applicable):
 *   request → context in [chips] → policy: strict → agent: executing →
 *   guard: active → human: required (iff gaps) → summary ready | request failed
 *
 * Lines exist only after a launch (request !== null). The terminal line is
 * 'summary ready' on success, an 'error' line on failure, and neither while
 * running. `time` is the run's summary timestamp once available, else ''.
 *
 * @param state   - Current workspace state
 * @param phase   - Current console phase (reserved for phase-specific lines)
 * @param request - The launched request, or null before launch
 * @param summary - The completed summary, or null
 * @returns Ordered feed lines for ConsoleFeed
 */
export function buildFeedLines(
    state: WorkspaceState,
    _phase: ConsolePhase,
    request: CaseReviewRequestDto | null,
    summary: CaseSummaryDto | null,
): FeedLine[] {
    if (request === null) {
        return [];
    }

    const time = summary?.timestamp ?? '';
    const lines: FeedLine[] = [
        {
            kind: FeedEventKind.Request,
            time,
            tokens: [
                { text: 'request', kind: FeedTokenKind.Key },
                { text: `→ ${request.caseId} · ${request.message}`, kind: FeedTokenKind.Value },
            ],
        },
        {
            kind: FeedEventKind.Context,
            time,
            tokens: [
                { text: 'context in', kind: FeedTokenKind.Key },
                ...request.materialIds.map((id) => ({
                    text: id,
                    kind: FeedTokenKind.Chip,
                })),
            ],
        },
        {
            kind: FeedEventKind.Policy,
            time,
            tokens: [
                { text: 'policy', kind: FeedTokenKind.Key },
                { text: 'strict', kind: FeedTokenKind.Value },
            ],
        },
        {
            kind: FeedEventKind.Agent,
            time,
            tokens: [
                { text: 'agent', kind: FeedTokenKind.Key },
                { text: 'executing', kind: FeedTokenKind.Value },
            ],
        },
        {
            kind: FeedEventKind.Agent,
            time,
            tokens: [
                { text: 'guard', kind: FeedTokenKind.Key },
                { text: 'active', kind: FeedTokenKind.Ok },
            ],
        },
    ];

    if (summary !== null && summary.unconfirmed.length > 0) {
        lines.push({
            kind: FeedEventKind.Agent,
            time,
            tokens: [
                { text: 'human', kind: FeedTokenKind.Key },
                { text: 'required', kind: FeedTokenKind.Warn },
            ],
        });
    }

    if (state === WorkspaceState.Success) {
        lines.push({
            kind: FeedEventKind.Summary,
            time,
            tokens: [
                { text: 'summary', kind: FeedTokenKind.Key },
                { text: 'ready', kind: FeedTokenKind.Ok },
            ],
        });
    } else if (state === WorkspaceState.Error) {
        lines.push({
            kind: FeedEventKind.Error,
            time,
            tokens: [
                { text: 'request', kind: FeedTokenKind.Key },
                { text: 'failed', kind: FeedTokenKind.Denied },
            ],
        });
    }

    return lines;
}

/**
 * Reduces the workspace state machine.
 *
 * Legal transitions:
 *   Idle | Running --Launch--> Running
 *   Running        --Resolved--> Success
 *   Running        --Rejected | Failed--> Error
 *   Success | Error --Reset--> Idle
 * Any other event is a no-op (returns the current state unchanged) — the
 * machine is total and can never enter an undefined state.
 *
 * @param state - Current state
 * @param event - Dispatched event
 * @returns The next state
 */
export function reduceWorkspaceState(
    state: WorkspaceState,
    event: WorkspaceEvent,
): WorkspaceState {
    switch (event.kind) {
        case WorkspaceEventKind.Launch:
            if (state === WorkspaceState.Idle || state === WorkspaceState.Running) {
                return WorkspaceState.Running;
            }
            return state;

        case WorkspaceEventKind.Resolved:
            if (state === WorkspaceState.Running) {
                return WorkspaceState.Success;
            }
            return state;

        case WorkspaceEventKind.Rejected:
        case WorkspaceEventKind.Failed:
            if (state === WorkspaceState.Running) {
                return WorkspaceState.Error;
            }
            return state;

        case WorkspaceEventKind.Reset:
            if (state === WorkspaceState.Success || state === WorkspaceState.Error) {
                return WorkspaceState.Idle;
            }
            return state;

        default:
            return state;
    }
}
