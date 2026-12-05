/**
 * Property-based tests for Case Console pure UI logic.
 *
 * **Feature: capsule-case-review-ui, Property 1: Selection ↔ request**
 *
 * File layout: shared imports and generators live at the top; each property
 * gets its own describe block so later properties (2-4) can be appended
 * below without touching anything above.
 *
 * Requirements: 2.1, 2.2, 2.4, 2.5, 5.1
 */

import * as fc from 'fast-check';
import {
    applyRequestedMaterial,
    buildReviewRequest,
    DEMO_MATERIALS,
    updateSelection,
} from '../caseConsole.logic';

// ─── Shared generators ───────────────────────────────────────────────────────

/** All valid demo material ids ('mat-001', 'mat-002', 'mat-003'). */
const DEMO_MATERIAL_IDS: readonly string[] = DEMO_MATERIALS.map(
    (material) => material.materialId,
);

/** Arbitrary id that is NOT one of the demo ids. */
const extraIdArb = fc
    .string({ minLength: 1, maxLength: 12 })
    .filter((id) => !DEMO_MATERIAL_IDS.includes(id));

/**
 * Generator: arbitrary subset of DEMO_MATERIAL ids plus arbitrary extra
 * (non-demo) ids. Modelled as an array then deduped into a Set, so the
 * selection is exactly what the console could hold: any mix of known demo
 * chips and stray ids.
 */
const selectionArb: fc.Arbitrary<Set<string>> = fc
    .array(fc.constantFrom(...DEMO_MATERIAL_IDS), { maxLength: 3 })
    .chain((demoPicks) =>
        fc.array(extraIdArb, { maxLength: 3 }).map((extras) => {
            const selection = new Set<string>(demoPicks);
            for (const extra of extras) {
                selection.add(extra);
            }
            return selection;
        }),
    );

// ─── Property 1 ───────────────────────────────────────────────────────────────

describe('Feature: capsule-case-review-ui, Property 1 — Selection ↔ request (UI-P1)', () => {
    /**
     * (a) buildReviewRequest maps the exact UI selection into the request
     * body: materialIds set-equals the selection (no lost, no extra ids),
     * sorted, deterministic order.
     * Validates: Requirements 2.1, 2.2, 2.4, 2.5
     */
    it('builds a request whose materialIds set-equal the UI selection, sorted deterministically', async () => {
        await fc.assert(
            fc.asyncProperty(
                fc.string({ minLength: 0, maxLength: 40 }),
                selectionArb,
                (message, selection) => {
                    const request = buildReviewRequest(message, selection);

                    // Set equality: no lost ids, no extra ids (Req 2.4).
                    const bodyIds = new Set(request.materialIds);
                    expect(bodyIds.size).toBe(request.materialIds.length); // no duplicates
                    for (const id of selection) {
                        expect(bodyIds.has(id)).toBe(true);
                    }
                    expect(bodyIds.size).toBe(selection.size);

                    // Deterministic sorted order (Req 2.5: stable wire order).
                    expect([...request.materialIds]).toEqual(
                        [...request.materialIds].sort(),
                    );

                    // caseId is the fixed demo case; message is trimmed.
                    expect(request.caseId).toBe('CR-2024-0315');
                    expect(request.message).toBe(message.trim());
                },
            ),
            { numRuns: 100 },
        );
    });

    /**
     * (b) updateSelection is an involution per material: toggling the same id
     * twice returns the original selection (as a fresh, equal Set).
     * Validates: Requirements 2.1, 5.1
     */
    it('updateSelection applied twice returns the original set', async () => {
        await fc.assert(
            fc.asyncProperty(
                selectionArb,
                fc.constantFrom(...DEMO_MATERIAL_IDS, 'unknown-mat'),
                (selection, materialId) => {
                    const once = updateSelection(selection, materialId);
                    const twice = updateSelection(once, materialId);

                    expect([...twice].sort()).toEqual([...selection].sort());
                },
            ),
            { numRuns: 100 },
        );
    });

    /**
     * (c) applyRequestedMaterial monotonically extends the selection: the
     * new set contains the old one and the added id.
     * Validates: Requirements 2.2, 5.1
     */
    it('applyRequestedMaterial extends the selection monotonically', async () => {
        await fc.assert(
            fc.asyncProperty(
                selectionArb,
                fc.constantFrom(...DEMO_MATERIAL_IDS, 'unknown-mat'),
                (selection, materialId) => {
                    const extended = applyRequestedMaterial(selection, materialId);

                    // Monotonic: new ⊇ old.
                    for (const id of selection) {
                        expect(extended.has(id)).toBe(true);
                    }
                    // The requested id is present.
                    expect(extended.has(materialId)).toBe(true);
                    // Size grows by at most one.
                    expect(extended.size).toBeLessThanOrEqual(selection.size + 1);
                    expect(extended.size).toBe(
                        selection.has(materialId) ? selection.size : selection.size + 1,
                    );
                },
            ),
            { numRuns: 100 },
        );
    });
});

// ─── Property 2 ───────────────────────────────────────────────────────────────

/**
 * Property-based tests for `buildSummaryViewModel` — display provenance.
 *
 * **Feature: capsule-case-review-ui, Property 2: Display Provenance (UI-P2)**
 *
 * Requirements: 1.3, 2.3, 5.2
 */

import {
    buildSummaryViewModel,
    DEMO_MATERIALS as LOGIC_DEMO_MATERIALS,
} from '../caseConsole.logic';
import type { CaseSummaryDto, DemoMaterial } from '../caseConsole.logic';

describe('Feature: capsule-case-review-ui, Property 2 — Display Provenance (UI-P2)', () => {
    // ── Shared generators ───────────────────────────────────────────────────

    /**
     * Generator: a non-empty source id string — either a known demo id or an
     * arbitrary short string, excluding the empty string (the view requires
     * every sourceId chip to be non-empty; this mirrors the backend contract).
     */
    const sourceIdArb = fc.oneof(
        fc.constantFrom(...DEMO_MATERIAL_IDS),
        fc.string({ minLength: 1, maxLength: 12 }).filter((s) => s.length > 0),
    );

    /**
     * Generator: one `CaseFactDto` with a guaranteed non-empty sourceId.
     */
    const caseFactArb = fc.record({
        fact: fc.string({ minLength: 1, maxLength: 80 }),
        sourceId: sourceIdArb,
    });

    /**
     * Generator: a `CaseSummaryDto` with an arbitrary number of facts (0–6)
     * and no unconfirmed / requested entries (provenance invariants live
     * entirely in the facts array; unconfirmed/requested linkage is Property 3).
     */
    const caseSummaryArb: fc.Arbitrary<CaseSummaryDto> = fc.record({
        caseId: fc.string({ minLength: 1, maxLength: 20 }),
        facts: fc.array(caseFactArb, { minLength: 0, maxLength: 6 }),
        unconfirmed: fc.constant([] as Array<{ fact: string; reason: string }>),
        requested: fc.constant([] as Array<{ materialId: string; materialTitle: string; why: string }>),
        timestamp: fc.string({ minLength: 0, maxLength: 30 }),
    });

    /**
     * Generator: a subset of sourceIds drawn from those that appear in the
     * summary facts. Modelled as: take the full set of sourceIds from the
     * summary and randomly include each one — this ensures the lastRequest
     * set covers some facts (sourceKnown=true), misses others
     * (sourceKnown=false), and all three scenarios (all in, all out, mixed)
     * are reachable across runs.
     */
    function lastRequestIdsArbFor(summary: CaseSummaryDto): fc.Arbitrary<Set<string>> {
        const allSourceIds = summary.facts.map((f) => f.sourceId);
        if (allSourceIds.length === 0) {
            // No facts → empty set is the only sensible choice; also allow
            // a few arbitrary extras to keep the generator non-trivial.
            return fc
                .array(sourceIdArb, { maxLength: 3 })
                .map((extras) => new Set(extras));
        }
        // For each sourceId that appears in facts, independently flip whether
        // it is included in the lastRequest set.
        return fc
            .array(fc.boolean(), { minLength: allSourceIds.length, maxLength: allSourceIds.length })
            .chain((flags) => {
                const included = allSourceIds.filter((_, i) => flags[i]);
                // Optionally add extra ids not in this summary to test that
                // the view-model is not broken by irrelevant entries in the set.
                return fc
                    .array(sourceIdArb, { maxLength: 2 })
                    .map((extras) => new Set([...included, ...extras]));
            });
    }

    // ── Properties ──────────────────────────────────────────────────────────

    /**
     * (a) Every factBlock carries a non-empty sourceId chip.
     *     Validates: Requirement 1.3 — provenance is always rendered.
     */
    it('every factBlock has a non-empty sourceId chip', async () => {
        await fc.assert(
            fc.asyncProperty(
                caseSummaryArb,
                selectionArb,
                (summary, lastRequestIds) => {
                    const vm = buildSummaryViewModel(
                        summary,
                        lastRequestIds,
                        LOGIC_DEMO_MATERIALS as DemoMaterial[],
                    );

                    for (const block of vm.factBlocks) {
                        expect(block.sourceId.length).toBeGreaterThan(0);
                    }
                },
            ),
            { numRuns: 100 },
        );
    });

    /**
     * (b) sourceKnown is true if and only if sourceId ∈ lastRequestMaterialIds.
     *     Validates: Requirements 2.3, 5.2 — confirmed provenance is determined
     *     strictly by what was sent in the request.
     */
    it('sourceKnown is true iff sourceId ∈ lastRequestMaterialIds', async () => {
        await fc.assert(
            fc.asyncProperty(
                caseSummaryArb.chain((summary) =>
                    lastRequestIdsArbFor(summary).map((ids) => ({
                        summary,
                        lastRequestIds: ids,
                    })),
                ),
                ({ summary, lastRequestIds }) => {
                    const vm = buildSummaryViewModel(
                        summary,
                        lastRequestIds,
                        LOGIC_DEMO_MATERIALS as DemoMaterial[],
                    );

                    expect(vm.factBlocks.length).toBe(summary.facts.length);

                    for (let i = 0; i < vm.factBlocks.length; i++) {
                        const block = vm.factBlocks[i];
                        const expectedKnown = lastRequestIds.has(block.sourceId);
                        // The core provenance invariant (UI-P2):
                        expect(block.sourceKnown).toBe(expectedKnown);
                    }
                },
            ),
            { numRuns: 100 },
        );
    });

    /**
     * (c) A fact whose sourceId is NOT in lastRequestMaterialIds must have
     *     sourceKnown === false (it must never appear as confirmed).
     *     This is the negation direction of (b), stated explicitly as a
     *     requirement boundary (Req 5.2).
     *     Validates: Requirements 2.3, 5.2
     */
    it('a fact with sourceId outside the request is never confirmed (sourceKnown=false)', async () => {
        // Build summaries where at least one fact has a sourceId guaranteed
        // to be absent from the lastRequest set.
        const outsideSourceIdArb = fc
            .string({ minLength: 1, maxLength: 12 })
            .filter((id) => !DEMO_MATERIAL_IDS.includes(id));

        const summaryWithOutsideFact = fc.record({
            caseId: fc.string({ minLength: 1, maxLength: 20 }),
            // Guarantee the first fact always has an id outside the selection.
            facts: fc
                .array(caseFactArb, { minLength: 0, maxLength: 5 })
                .chain((rest) =>
                    outsideSourceIdArb.map((outsideId) => [
                        {
                            fact: 'A fact that cannot be confirmed without its source material',
                            sourceId: outsideId,
                        },
                        ...rest,
                    ]),
                ),
            unconfirmed: fc.constant([] as Array<{ fact: string; reason: string }>),
            requested: fc.constant([] as Array<{ materialId: string; materialTitle: string; why: string }>),
            timestamp: fc.constant(''),
        });

        await fc.assert(
            fc.asyncProperty(
                summaryWithOutsideFact.chain((summary) =>
                    // Build a lastRequest set that never contains the outsideId
                    // (the first fact's sourceId is always an extra unknown id).
                    fc
                        .array(fc.constantFrom(...DEMO_MATERIAL_IDS), { maxLength: 3 })
                        .map((knownIds) => ({
                            summary,
                            lastRequestIds: new Set(knownIds),
                        })),
                ),
                ({ summary, lastRequestIds }) => {
                    const vm = buildSummaryViewModel(
                        summary,
                        lastRequestIds,
                        LOGIC_DEMO_MATERIALS as DemoMaterial[],
                    );

                    // The first factBlock always has a sourceId absent from
                    // lastRequestIds (guaranteed by the generator above).
                    const firstBlock = vm.factBlocks[0];
                    expect(lastRequestIds.has(firstBlock.sourceId)).toBe(false);
                    expect(firstBlock.sourceKnown).toBe(false);
                },
            ),
            { numRuns: 100 },
        );
    });

    /**
     * (d) The number of factBlocks exactly equals the number of facts in the
     *     summary — no facts are dropped or duplicated by the view-model builder.
     *     Validates: Requirement 1.3 — all provenance data is surfaced.
     */
    it('factBlocks length equals the number of facts in the summary (no drop, no duplicate)', async () => {
        await fc.assert(
            fc.asyncProperty(
                caseSummaryArb,
                selectionArb,
                (summary, lastRequestIds) => {
                    const vm = buildSummaryViewModel(
                        summary,
                        lastRequestIds,
                        LOGIC_DEMO_MATERIALS as DemoMaterial[],
                    );

                    expect(vm.factBlocks.length).toBe(summary.facts.length);
                },
            ),
            { numRuns: 100 },
        );
    });
});

// ─── Property 3 ───────────────────────────────────────────────────────────────

/**
 * Property-based tests for `buildSummaryViewModel` — unconfirmed ⇒ requested.
 *
 * **Feature: capsule-case-review-ui, Property 3: Unconfirmed ⇒ Requested (UI-P3)**
 *
 * Requirements: 1.3, 3.6, 5.3
 */

describe('Feature: capsule-case-review-ui, Property 3 — Unconfirmed ⇒ Requested (UI-P3)', () => {
    // ── Shared generators ────────────────────────────────────────────────────

    /**
     * Generator: a single unconfirmed claim — fact and reason both non-empty,
     * matching the backend contract (the reason must always name why the fact
     * is unresolvable without additional material).
     */
    const unconfirmedEntryArb = fc.record({
        fact: fc.string({ minLength: 1, maxLength: 80 }),
        reason: fc.string({ minLength: 1, maxLength: 80 }),
    });

    /**
     * Generator: a single requested-material entry — all fields non-empty.
     */
    const requestedEntryArb = fc.record({
        materialId: fc.string({ minLength: 1, maxLength: 20 }),
        materialTitle: fc.string({ minLength: 1, maxLength: 60 }),
        why: fc.string({ minLength: 1, maxLength: 80 }),
    });

    /**
     * Generator: a `CaseSummaryDto` with arbitrary unconfirmed and requested
     * arrays. The relative sizes vary freely so we exercise:
     *   - requested.length === unconfirmed.length  (1-to-1 pairing)
     *   - requested.length < unconfirmed.length    (trailing entries get null)
     *   - requested.length > unconfirmed.length    (extra entries are unused)
     *   - both empty                               (approval panel hidden)
     */
    const caseSummaryWithGapsArb: fc.Arbitrary<CaseSummaryDto> = fc.record({
        caseId: fc.string({ minLength: 1, maxLength: 20 }),
        facts: fc.constant([] as Array<{ fact: string; sourceId: string }>),
        unconfirmed: fc.array(unconfirmedEntryArb, { minLength: 0, maxLength: 5 }),
        requested: fc.array(requestedEntryArb, { minLength: 0, maxLength: 5 }),
        timestamp: fc.string({ minLength: 0, maxLength: 30 }),
    });

    // ── Properties ───────────────────────────────────────────────────────────

    /**
     * (a) Every unconfirmedBlock carries a non-empty reason string.
     *     Validates: Requirement 1.3 — the UI always shows the operator WHY
     *     a claim could not be confirmed.
     */
    it('every unconfirmedBlock has a non-empty reason', async () => {
        await fc.assert(
            fc.asyncProperty(
                caseSummaryWithGapsArb,
                selectionArb,
                (summary, lastRequestIds) => {
                    const vm = buildSummaryViewModel(
                        summary,
                        lastRequestIds,
                        LOGIC_DEMO_MATERIALS as DemoMaterial[],
                    );

                    for (const block of vm.unconfirmedBlocks) {
                        expect(block.reason.length).toBeGreaterThan(0);
                    }
                },
            ),
            { numRuns: 100 },
        );
    });

    /**
     * (b) Count invariant: unconfirmedBlocks.length === summary.unconfirmed.length.
     *     No unconfirmed entries are dropped or duplicated.
     *     Validates: Requirement 1.3 — all gap data is surfaced.
     */
    it('unconfirmedBlocks length equals summary.unconfirmed length (no drop, no duplicate)', async () => {
        await fc.assert(
            fc.asyncProperty(
                caseSummaryWithGapsArb,
                selectionArb,
                (summary, lastRequestIds) => {
                    const vm = buildSummaryViewModel(
                        summary,
                        lastRequestIds,
                        LOGIC_DEMO_MATERIALS as DemoMaterial[],
                    );

                    expect(vm.unconfirmedBlocks.length).toBe(summary.unconfirmed.length);
                },
            ),
            { numRuns: 100 },
        );
    });

    /**
     * (c) When a corresponding requested entry exists (index < requested.length),
     *     the unconfirmedBlock is linked to that exact entry — never null.
     *     This is the UI-P3 core: the operator always has an "Add material"
     *     action available whenever the backend signalled a resolvable gap.
     *     Validates: Requirements 3.6, 5.3
     */
    it('unconfirmedBlock at index i is linked to requested[i] when that entry exists', async () => {
        await fc.assert(
            fc.asyncProperty(
                caseSummaryWithGapsArb,
                selectionArb,
                (summary, lastRequestIds) => {
                    const vm = buildSummaryViewModel(
                        summary,
                        lastRequestIds,
                        LOGIC_DEMO_MATERIALS as DemoMaterial[],
                    );

                    for (let i = 0; i < vm.unconfirmedBlocks.length; i++) {
                        const block = vm.unconfirmedBlocks[i];
                        if (i < summary.requested.length) {
                            // A corresponding requested entry exists — it must be attached.
                            expect(block.requested).not.toBeNull();
                            expect(block.requested?.materialId).toBe(
                                summary.requested[i].materialId,
                            );
                            expect(block.requested?.materialTitle).toBe(
                                summary.requested[i].materialTitle,
                            );
                        }
                    }
                },
            ),
            { numRuns: 100 },
        );
    });

    /**
     * (d) When no corresponding requested entry exists for a given index
     *     (index >= requested.length), the unconfirmedBlock's requested is null.
     *     The view gracefully degrades: the gap is shown without an add-action
     *     (the operator sees why but cannot resolve it immediately).
     *     Validates: Requirements 1.3, 5.3
     */
    it('unconfirmedBlock at index i has requested=null when no corresponding requested entry exists', async () => {
        // Restrict to cases where unconfirmed.length > requested.length to
        // guarantee at least one block with no paired requested entry.
        const summaryWithExtraUnconfirmedArb: fc.Arbitrary<CaseSummaryDto> = fc
            .integer({ min: 1, max: 4 })
            .chain((requestedCount) =>
                fc.integer({ min: requestedCount + 1, max: 5 }).chain((unconfirmedCount) =>
                    fc.record({
                        caseId: fc.string({ minLength: 1, maxLength: 20 }),
                        facts: fc.constant([] as Array<{ fact: string; sourceId: string }>),
                        unconfirmed: fc.array(unconfirmedEntryArb, {
                            minLength: unconfirmedCount,
                            maxLength: unconfirmedCount,
                        }),
                        requested: fc.array(requestedEntryArb, {
                            minLength: requestedCount,
                            maxLength: requestedCount,
                        }),
                        timestamp: fc.constant(''),
                    }),
                ),
            );

        await fc.assert(
            fc.asyncProperty(
                summaryWithExtraUnconfirmedArb,
                selectionArb,
                (summary, lastRequestIds) => {
                    const vm = buildSummaryViewModel(
                        summary,
                        lastRequestIds,
                        LOGIC_DEMO_MATERIALS as DemoMaterial[],
                    );

                    for (let i = summary.requested.length; i < vm.unconfirmedBlocks.length; i++) {
                        expect(vm.unconfirmedBlocks[i].requested).toBeNull();
                    }
                },
            ),
            { numRuns: 100 },
        );
    });

    /**
     * (e) requiresApproval is true iff at least one unconfirmed entry exists.
     *     Validates: Requirement 3.6 — the approve panel appears exactly
     *     when the model flagged unresolvable gaps.
     */
    it('requiresApproval is true iff summary.unconfirmed is non-empty', async () => {
        await fc.assert(
            fc.asyncProperty(
                caseSummaryWithGapsArb,
                selectionArb,
                (summary, lastRequestIds) => {
                    const vm = buildSummaryViewModel(
                        summary,
                        lastRequestIds,
                        LOGIC_DEMO_MATERIALS as DemoMaterial[],
                    );

                    expect(vm.requiresApproval).toBe(summary.unconfirmed.length > 0);
                },
            ),
            { numRuns: 100 },
        );
    });
});

// ─── Property 4 ───────────────────────────────────────────────────────────────

/**
 * Property-based tests for `reduceWorkspaceState` and `validateLaunch`.
 *
 * **Feature: capsule-case-review-ui, Property 4: State Machine and Launch Validation**
 *
 * Requirements: 2.6, 3.1, 3.2, 3.3, 3.4, 3.5
 */

import {
    reduceWorkspaceState,
    validateLaunch,
    WorkspaceState,
    WorkspaceEventKind,
    LaunchBlockReason,
} from '../caseConsole.logic';
import type { WorkspaceEvent } from '../caseConsole.logic';

describe('Feature: capsule-case-review-ui, Property 4 — State Machine and Launch Validation', () => {
    // ── Shared event generators ───────────────────────────────────────────────

    /**
     * Generator: a WorkspaceEvent with kind Launch and a minimal request payload.
     */
    const launchEventArb: fc.Arbitrary<WorkspaceEvent> = fc.record({
        kind: fc.constant(WorkspaceEventKind.Launch),
        request: fc.record({
            caseId: fc.string({ minLength: 1, maxLength: 20 }),
            message: fc.string({ minLength: 1, maxLength: 80 }),
            materialIds: fc.array(
                fc.string({ minLength: 1, maxLength: 12 }),
                { minLength: 1, maxLength: 4 },
            ),
        }),
    });

    const resolvedEventArb: fc.Arbitrary<WorkspaceEvent> = fc.record({
        kind: fc.constant(WorkspaceEventKind.Resolved),
        summary: fc.record({
            caseId: fc.string({ minLength: 1, maxLength: 20 }),
            facts: fc.constant([] as Array<{ fact: string; sourceId: string }>),
            unconfirmed: fc.constant([] as Array<{ fact: string; reason: string }>),
            requested: fc.constant(
                [] as Array<{ materialId: string; materialTitle: string; why: string }>,
            ),
            timestamp: fc.string({ minLength: 0, maxLength: 30 }),
        }),
    });

    const rejectedEventArb: fc.Arbitrary<WorkspaceEvent> = fc.record({
        kind: fc.constant(WorkspaceEventKind.Rejected),
        reason: fc.string({ minLength: 1, maxLength: 80 }),
    });

    const failedEventArb: fc.Arbitrary<WorkspaceEvent> = fc.constant({
        kind: WorkspaceEventKind.Failed,
    });

    const resetEventArb: fc.Arbitrary<WorkspaceEvent> = fc.constant({
        kind: WorkspaceEventKind.Reset,
    });

    // ── State-machine transition properties ──────────────────────────────────

    /**
     * (a) Launch from Idle or Running always produces Running.
     *     No other pre-state produces Running on a Launch event.
     *     Validates: Requirements 3.1, 3.2 — a review run always starts from
     *     a stable state and the machine enters running exactly on launch.
     */
    it('Launch from Idle or Running → Running; from Success or Error → no change', async () => {
        await fc.assert(
            fc.asyncProperty(
                fc.constantFrom(
                    WorkspaceState.Idle,
                    WorkspaceState.Running,
                    WorkspaceState.Success,
                    WorkspaceState.Error,
                ),
                launchEventArb,
                (state, event) => {
                    const next = reduceWorkspaceState(state, event);

                    if (
                        state === WorkspaceState.Idle ||
                        state === WorkspaceState.Running
                    ) {
                        expect(next).toBe(WorkspaceState.Running);
                    } else {
                        // Success and Error are not allowed to launch — no transition.
                        expect(next).toBe(state);
                    }
                },
            ),
            { numRuns: 100 },
        );
    });

    /**
     * (b) Resolved from Running → Success; from any other state → no change.
     *     Validates: Requirement 3.3 — a successful review lands in Success.
     */
    it('Resolved from Running → Success; from any other state → no change', async () => {
        await fc.assert(
            fc.asyncProperty(
                fc.constantFrom(
                    WorkspaceState.Idle,
                    WorkspaceState.Running,
                    WorkspaceState.Success,
                    WorkspaceState.Error,
                ),
                resolvedEventArb,
                (state, event) => {
                    const next = reduceWorkspaceState(state, event);

                    if (state === WorkspaceState.Running) {
                        expect(next).toBe(WorkspaceState.Success);
                    } else {
                        expect(next).toBe(state);
                    }
                },
            ),
            { numRuns: 100 },
        );
    });

    /**
     * (c) Rejected from Running → Error; from any other state → no change.
     *     Validates: Requirement 3.4 — a 400 / backend-error run lands in Error.
     */
    it('Rejected from Running → Error; from any other state → no change', async () => {
        await fc.assert(
            fc.asyncProperty(
                fc.constantFrom(
                    WorkspaceState.Idle,
                    WorkspaceState.Running,
                    WorkspaceState.Success,
                    WorkspaceState.Error,
                ),
                rejectedEventArb,
                (state, event) => {
                    const next = reduceWorkspaceState(state, event);

                    if (state === WorkspaceState.Running) {
                        expect(next).toBe(WorkspaceState.Error);
                    } else {
                        expect(next).toBe(state);
                    }
                },
            ),
            { numRuns: 100 },
        );
    });

    /**
     * (d) Failed from Running → Error; from any other state → no change.
     *     Validates: Requirement 3.5 — a network / 500 failure also lands in Error.
     */
    it('Failed from Running → Error; from any other state → no change', async () => {
        await fc.assert(
            fc.asyncProperty(
                fc.constantFrom(
                    WorkspaceState.Idle,
                    WorkspaceState.Running,
                    WorkspaceState.Success,
                    WorkspaceState.Error,
                ),
                failedEventArb,
                (state, event) => {
                    const next = reduceWorkspaceState(state, event);

                    if (state === WorkspaceState.Running) {
                        expect(next).toBe(WorkspaceState.Error);
                    } else {
                        expect(next).toBe(state);
                    }
                },
            ),
            { numRuns: 100 },
        );
    });

    /**
     * (e) Reset from Success or Error → Idle; from Idle or Running → no change.
     *     Validates: Requirement 3.1 — the operator can return the console to
     *     Idle only from a terminal state; running work is not interruptible.
     */
    it('Reset from Success or Error → Idle; from Idle or Running → no change', async () => {
        await fc.assert(
            fc.asyncProperty(
                fc.constantFrom(
                    WorkspaceState.Idle,
                    WorkspaceState.Running,
                    WorkspaceState.Success,
                    WorkspaceState.Error,
                ),
                resetEventArb,
                (state, event) => {
                    const next = reduceWorkspaceState(state, event);

                    if (
                        state === WorkspaceState.Success ||
                        state === WorkspaceState.Error
                    ) {
                        expect(next).toBe(WorkspaceState.Idle);
                    } else {
                        expect(next).toBe(state);
                    }
                },
            ),
            { numRuns: 100 },
        );
    });

    /**
     * (f) The machine is total: every (state, event) combination produces a
     *     valid WorkspaceState (never undefined, never an unlisted value).
     *     Validates: Requirements 3.1–3.5 — the state machine has no holes.
     */
    it('state machine is total — every event produces a valid WorkspaceState', async () => {
        const anyEventArb: fc.Arbitrary<WorkspaceEvent> = fc.oneof(
            launchEventArb,
            resolvedEventArb,
            rejectedEventArb,
            failedEventArb,
            resetEventArb,
        );

        const allStates = Object.values(WorkspaceState);

        await fc.assert(
            fc.asyncProperty(
                fc.constantFrom(...(allStates as WorkspaceState[])),
                anyEventArb,
                (state, event) => {
                    const next = reduceWorkspaceState(state, event);
                    expect(allStates).toContain(next);
                },
            ),
            { numRuns: 100 },
        );
    });

    /**
     * (g) Sequential event chains respect the legal transition graph.
     *     A chain idle → launch → resolved → reset must land back in Idle.
     *     Validates: Requirements 3.1–3.3 — the happy-path round-trip is correct.
     */
    it('happy-path chain idle → launch → resolved → reset returns to Idle', async () => {
        await fc.assert(
            fc.asyncProperty(launchEventArb, resolvedEventArb, (launch, resolved) => {
                let state = WorkspaceState.Idle;
                state = reduceWorkspaceState(state, launch);
                expect(state).toBe(WorkspaceState.Running);
                state = reduceWorkspaceState(state, resolved);
                expect(state).toBe(WorkspaceState.Success);
                state = reduceWorkspaceState(state, { kind: WorkspaceEventKind.Reset });
                expect(state).toBe(WorkspaceState.Idle);
            }),
            { numRuns: 100 },
        );
    });

    /**
     * (h) Error-path chain idle → launch → rejected → reset returns to Idle.
     *     Validates: Requirements 3.1, 3.4 — error recovery completes cleanly.
     */
    it('error-path chain idle → launch → rejected → reset returns to Idle', async () => {
        await fc.assert(
            fc.asyncProperty(launchEventArb, rejectedEventArb, (launch, rejected) => {
                let state = WorkspaceState.Idle;
                state = reduceWorkspaceState(state, launch);
                expect(state).toBe(WorkspaceState.Running);
                state = reduceWorkspaceState(state, rejected);
                expect(state).toBe(WorkspaceState.Error);
                state = reduceWorkspaceState(state, { kind: WorkspaceEventKind.Reset });
                expect(state).toBe(WorkspaceState.Idle);
            }),
            { numRuns: 100 },
        );
    });

    // ── Launch-validation properties ─────────────────────────────────────────

    /**
     * (i) Whitespace-only or empty message always blocks launch with NoMessage.
     *     Validates: Requirement 2.6 — the request is never sent for blank input.
     */
    it('whitespace-only or empty message blocks launch with LaunchBlockReason.NoMessage', async () => {
        /** Generator: strings that are entirely whitespace (including empty). */
        const whitespaceMessageArb: fc.Arbitrary<string> = fc.stringMatching(/^[ \t\n\r]*$/);

        await fc.assert(
            fc.asyncProperty(
                whitespaceMessageArb,
                selectionArb,
                (message, selection) => {
                    const result = validateLaunch(message, selection);
                    expect(result.canLaunch).toBe(false);
                    expect(result.reason).toBe(LaunchBlockReason.NoMessage);
                },
            ),
            { numRuns: 100 },
        );
    });

    /**
     * (j) Non-whitespace message with an empty selection blocks launch with NoMaterials.
     *     Validates: Requirement 2.6 — empty selection is independently blocked.
     */
    it('non-whitespace message with empty selection blocks launch with LaunchBlockReason.NoMaterials', async () => {
        /** Generator: strings with at least one non-whitespace character. */
        const substantiveMessageArb = fc
            .string({ minLength: 1, maxLength: 80 })
            .filter((s) => s.trim().length > 0);

        await fc.assert(
            fc.asyncProperty(substantiveMessageArb, (message) => {
                const result = validateLaunch(message, new Set());
                expect(result.canLaunch).toBe(false);
                expect(result.reason).toBe(LaunchBlockReason.NoMaterials);
            }),
            { numRuns: 100 },
        );
    });

    /**
     * (k) Non-whitespace message with a non-empty selection allows launch.
     *     Validates: Requirements 2.6, 3.1 — the happy path is always reachable.
     */
    it('valid message + non-empty selection allows launch (canLaunch true, reason null)', async () => {
        const substantiveMessageArb = fc
            .string({ minLength: 1, maxLength: 80 })
            .filter((s) => s.trim().length > 0);

        const nonEmptySelectionArb: fc.Arbitrary<Set<string>> = fc
            .array(fc.constantFrom(...DEMO_MATERIAL_IDS), { minLength: 1, maxLength: 3 })
            .map((ids) => new Set(ids));

        await fc.assert(
            fc.asyncProperty(
                substantiveMessageArb,
                nonEmptySelectionArb,
                (message, selection) => {
                    const result = validateLaunch(message, selection);
                    expect(result.canLaunch).toBe(true);
                    expect(result.reason).toBeNull();
                },
            ),
            { numRuns: 100 },
        );
    });

    /**
     * (l) NoMessage takes priority over NoMaterials: a whitespace message with
     *     an empty selection is blocked with NoMessage (not NoMaterials).
     *     Validates: Requirement 2.6 — the message check runs first; the operator
     *     sees the most actionable error.
     */
    it('whitespace message + empty selection is blocked with NoMessage (not NoMaterials)', async () => {
        const whitespaceMessageArb: fc.Arbitrary<string> = fc.stringMatching(/^[ \t\n\r]*$/);

        await fc.assert(
            fc.asyncProperty(whitespaceMessageArb, (message) => {
                const result = validateLaunch(message, new Set());
                expect(result.canLaunch).toBe(false);
                expect(result.reason).toBe(LaunchBlockReason.NoMessage);
            }),
            { numRuns: 100 },
        );
    });
});
