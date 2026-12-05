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
