/*
 * Runtime Web – Unified Serverless Framework for Full-Stack TypeScript Applications
 * Documentation: https://runtimeweb.com/docs/getting-started
 *
 * @template: ai
 */

/**
 * Property-based tests for Case Review Boundary Module — Pure Functions
 *
 * **Feature: capsule-bounded-case-review, Property 5: Request Validation**
 * **Feature: capsule-bounded-case-review, Property 7: Allowlist Filter**
 * **Feature: capsule-bounded-case-review, Property 4: Composition Change / Determinism**
 * **Feature: capsule-bounded-case-review, Property 6: Case-Keyed History**
 * **Feature: capsule-bounded-case-review, Property 2: Provenance (P2)**
 *
 * This file is the single home for all boundary property tests (Properties 1–7).
 * It grows incrementally as tasks 2.5–2.10 are executed. Currently implemented:
 *
 *   Property 5 — Request Validation (task 2.5)
 *     validateCaseReviewRequest(body, registry)
 *       · Accepted iff materialIds is a non-empty array and every id ∈ registry
 *       · Unknown id → error message contains the unknown id
 *       · Empty/missing/non-array materialIds → "materialIds is required"
 *       · Missing/blank caseId → "caseId is required"
 *       · Missing/blank message → "message is required"
 *
 *   Property 7 — Allowlist Filter (task 2.6)
 *     filterRetrievedContext(retrievedDocs, selectedMaterialIds)
 *       · Output contains ONLY docs whose metadata.materialId ∈ selectedMaterialIds
 *       · Relative order of valid documents is preserved
 *       · No valid document (materialId ∈ selected) is lost from the output
 *
 *   Property 4 — Composition Change / Determinism (task 2.7)
 *     buildBoundedContext(input)
 *       · Determinism: same input → structurally equal output on every call
 *       · Subset monotonicity: selected1 ⊆ selected2 → contextDocs(selected1) ⊆ contextDocs(selected2)
 *
 *   Property 6 — Case-Keyed History (task 2.8)
 *     buildBoundedContext(input) + caseMemoryKey(caseId)
 *       · messages = history turns + current user message as the final entry
 *       · Empty history → messages contains exactly one entry (the current message)
 *       · Only explicitly provided history appears — no cross-case contamination
 *
 *   Property 2 — Provenance Enforcement (task 2.9)
 *     sanitizeCaseSummary(raw, selectedMaterialIds, registry)
 *       · After sanitization, every facts[].sourceId ∈ selectedMaterialIds
 *       · Any fact with sourceId ∉ selected is absent from facts[] (demoted to unconfirmed[])
 *       · Broken / non-parseable JSON → facts is empty, unconfirmed contains the parse-error sentinel
 *       · Missing or null sourceId → fact demoted to unconfirmed[]
 *
 * All properties use fast-check with a minimum of 100 runs.
 *
 * Requirements: 1.1, 1.2, 1.3, 2.2, 3.1, 3.2, 3.3, 4.2, 4.3, 4.4, 6.1, 6.3, 6.4
 */

import { describe, expect, it } from '@jest/globals';
import * as fc from 'fast-check';
import {
    buildBoundedContext,
    caseMemoryKey,
    filterRetrievedContext,
    sanitizeCaseSummary,
    validateCaseReviewRequest,
} from '../../services/case-boundary.service';
import { DEMO_MATERIALS } from '../../fixtures/demo-materials';
import { MaterialRegistry } from '../../services/material-registry.service';
import type { RelevantDocument } from '../../types/chat.types';
import type { BoundedContextInput } from '../../types/case-review.types';

// ─── Registry fixture ─────────────────────────────────────────────────────────

/**
 * Default registry used throughout Property 5 tests.
 * Contains exactly the three demo materials: mat-001, mat-002, mat-003.
 */
const REGISTRY = new MaterialRegistry();

/** The complete set of valid materialIds in the demo registry. */
const VALID_IDS = ['mat-001', 'mat-002', 'mat-003'] as const;

// ─── Shared generators ────────────────────────────────────────────────────────

/**
 * Non-empty subsets of the three registry ids.
 * Produces arrays of length 1–3 containing distinct ids from VALID_IDS.
 */
const validIdsArb: fc.Arbitrary<string[]> = fc
    .subarray(VALID_IDS as unknown as string[], { minLength: 1 })
    .filter((ids) => ids.length > 0);

/**
 * Strings that are guaranteed to be outside the registry allowlist.
 * We exclude the three known ids so the generated value is always unknown.
 */
const unknownIdArb: fc.Arbitrary<string> = fc
    .string({ minLength: 1, maxLength: 50 })
    .filter((s) => !VALID_IDS.includes(s as (typeof VALID_IDS)[number]) && s.trim().length > 0);

/**
 * Invalid materialIds values: empty array, null, undefined, number, plain string.
 * These all represent the "materialIds is required" error branch.
 */
const invalidListArb: fc.Arbitrary<unknown> = fc.oneof(
    fc.constant([]),
    fc.constant(null),
    fc.constant(undefined),
    fc.integer(),
    fc.string({ minLength: 1 }),
);

/**
 * Non-empty, non-blank strings for use as caseId / message values.
 */
const nonEmptyStringArb: fc.Arbitrary<string> = fc
    .string({ minLength: 1, maxLength: 200 })
    .filter((s) => s.trim().length > 0);

/**
 * Blank or empty strings — covers both "" and strings of only whitespace.
 */
const blankStringArb: fc.Arbitrary<string> = fc.oneof(
    fc.constant(''),
    fc.string({ unit: fc.constant(' '), minLength: 1, maxLength: 10 }),
);

// ─── Shared helpers for buildBoundedContext tests ─────────────────────────────

/** All three registry ids — the universe for subset generation. */
const ALL_IDS = ['mat-001', 'mat-002', 'mat-003'] as const;

/**
 * Resolves a list of materialIds to their MaterialRecord entries from DEMO_MATERIALS.
 * Equivalent to what the handler does via MaterialRegistry.get.
 */
function resolveMaterials(ids: string[]) {
    return DEMO_MATERIALS.filter((m) => ids.includes(m.materialId));
}

/**
 * Builds a minimal but structurally complete BoundedContextInput for the given
 * selected ids. retrievedDocs is intentionally empty so the boundary falls back
 * to the registry-direct path, keeping the test self-contained and deterministic.
 */
function buildInput(
    caseId: string,
    selectedMaterialIds: string[],
    message: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }>,
): BoundedContextInput {
    return {
        caseId,
        message,
        selectedMaterialIds,
        selectedMaterials: resolveMaterials(selectedMaterialIds),
        retrievedDocs: [],
        history,
    };
}

/** Non-empty subsets of the three demo ids (used by P4 and P6). */
const selectedIdsArb: fc.Arbitrary<string[]> = fc
    .subarray(ALL_IDS as unknown as string[], { minLength: 1 })
    .filter((ids) => ids.length > 0);

/** Non-empty, non-blank user message string (used by P4 and P6). */
const messageArb: fc.Arbitrary<string> = fc
    .string({ minLength: 1, maxLength: 200 })
    .filter((s) => s.trim().length > 0);

/**
 * Conversation history: 0–4 turns with alternating or any roles (used by P4 and P6).
 */
const historyArb: fc.Arbitrary<Array<{ role: 'user' | 'assistant'; content: string }>> =
    fc.array(
        fc.record({
            role: fc.constantFrom('user' as const, 'assistant' as const),
            content: fc
                .string({ minLength: 1, maxLength: 80 })
                .filter((s) => s.trim().length > 0),
        }),
        { minLength: 0, maxLength: 4 },
    );

/**
 * Non-empty conversation history (at least 1 turn).
 * Used when emptiness would trivially satisfy a property.
 */
const nonEmptyHistoryArb: fc.Arbitrary<Array<{ role: 'user' | 'assistant'; content: string }>> =
    fc.array(
        fc.record({
            role: fc.constantFrom('user' as const, 'assistant' as const),
            content: fc
                .string({ minLength: 1, maxLength: 80 })
                .filter((s) => s.trim().length > 0),
        }),
        { minLength: 1, maxLength: 4 },
    );

// ─── Property 5: Request Validation ──────────────────────────────────────────

/**
 * **Feature: capsule-bounded-case-review, Property 5: Request Validation**
 *
 * Validates: Requirements 1.1, 1.2, 1.3
 */
describe('Property 5: Request Validation — validateCaseReviewRequest', () => {
    /**
     * P5-A: Acceptance property.
     *
     * For any non-empty materialIds list where EVERY id is in the registry,
     * the validator MUST return { ok: true } with a correctly typed request.
     */
    describe('P5-A: Valid requests are accepted', () => {
        it('accepts any non-empty subset of valid registry ids with valid caseId and message', async () => {
            await fc.assert(
                fc.asyncProperty(
                    nonEmptyStringArb,
                    nonEmptyStringArb,
                    validIdsArb,
                    async (caseId, message, materialIds) => {
                        const result = validateCaseReviewRequest(
                            { caseId, message, materialIds },
                            REGISTRY,
                        );

                        expect(result.ok).toBe(true);
                        if (result.ok) {
                            expect(result.request.caseId).toBe(caseId.trim());
                            expect(result.request.message).toBe(message.trim());
                            expect(result.request.materialIds).toEqual(materialIds);
                        }
                    },
                ),
                { numRuns: 100 },
            );
        });
    });

    /**
     * P5-B: Unknown materialId property.
     *
     * For any list that contains at least one id NOT in the registry, the
     * validator MUST return { ok: false } with an error message that contains
     * the unknown id.
     */
    describe('P5-B: Unknown materialId causes rejection with identifying message', () => {
        it('rejects when materialIds contains a single unknown id, error contains that id', async () => {
            await fc.assert(
                fc.asyncProperty(
                    nonEmptyStringArb,
                    nonEmptyStringArb,
                    unknownIdArb,
                    async (caseId, message, unknownId) => {
                        const result = validateCaseReviewRequest(
                            { caseId, message, materialIds: [unknownId] },
                            REGISTRY,
                        );

                        expect(result.ok).toBe(false);
                        if (!result.ok) {
                            expect(result.status).toBe(400);
                            expect(result.error).toContain(unknownId);
                        }
                    },
                ),
                { numRuns: 100 },
            );
        });

        it('rejects when a valid id is mixed with an unknown id, error contains the unknown id', async () => {
            await fc.assert(
                fc.asyncProperty(
                    nonEmptyStringArb,
                    nonEmptyStringArb,
                    validIdsArb,
                    unknownIdArb,
                    async (caseId, message, validIds, unknownId) => {
                        const mixed = [...validIds, unknownId];

                        const result = validateCaseReviewRequest(
                            { caseId, message, materialIds: mixed },
                            REGISTRY,
                        );

                        expect(result.ok).toBe(false);
                        if (!result.ok) {
                            expect(result.status).toBe(400);
                            expect(result.error).toContain(unknownId);
                        }
                    },
                ),
                { numRuns: 100 },
            );
        });
    });

    /**
     * P5-C: materialIds format requirement.
     *
     * For empty array, null, undefined, number, and plain string values of
     * materialIds the validator MUST return the exact message
     * "materialIds is required".
     */
    describe('P5-C: Empty / missing / non-array materialIds → "materialIds is required"', () => {
        it('returns exactly "materialIds is required" for every invalid list form', async () => {
            await fc.assert(
                fc.asyncProperty(
                    nonEmptyStringArb,
                    nonEmptyStringArb,
                    invalidListArb,
                    async (caseId, message, badMaterialIds) => {
                        const result = validateCaseReviewRequest(
                            { caseId, message, materialIds: badMaterialIds },
                            REGISTRY,
                        );

                        expect(result.ok).toBe(false);
                        if (!result.ok) {
                            expect(result.status).toBe(400);
                            expect(result.error).toBe('materialIds is required');
                        }
                    },
                ),
                { numRuns: 100 },
            );
        });

        it('returns "materialIds is required" when materialIds key is entirely absent', async () => {
            await fc.assert(
                fc.asyncProperty(
                    nonEmptyStringArb,
                    nonEmptyStringArb,
                    async (caseId, message) => {
                        const result = validateCaseReviewRequest(
                            { caseId, message },
                            REGISTRY,
                        );

                        expect(result.ok).toBe(false);
                        if (!result.ok) {
                            expect(result.status).toBe(400);
                            expect(result.error).toBe('materialIds is required');
                        }
                    },
                ),
                { numRuns: 100 },
            );
        });
    });

    /**
     * P5-D: caseId requirement.
     *
     * For any absent or blank caseId the validator MUST return
     * { ok: false, error: "caseId is required" }.
     */
    describe('P5-D: Missing or blank caseId → "caseId is required"', () => {
        it('returns "caseId is required" for blank caseId strings', async () => {
            await fc.assert(
                fc.asyncProperty(
                    blankStringArb,
                    nonEmptyStringArb,
                    validIdsArb,
                    async (caseId, message, materialIds) => {
                        const result = validateCaseReviewRequest(
                            { caseId, message, materialIds },
                            REGISTRY,
                        );

                        expect(result.ok).toBe(false);
                        if (!result.ok) {
                            expect(result.status).toBe(400);
                            expect(result.error).toBe('caseId is required');
                        }
                    },
                ),
                { numRuns: 100 },
            );
        });

        it('returns "caseId is required" when caseId key is absent', async () => {
            await fc.assert(
                fc.asyncProperty(
                    nonEmptyStringArb,
                    validIdsArb,
                    async (message, materialIds) => {
                        const result = validateCaseReviewRequest(
                            { message, materialIds },
                            REGISTRY,
                        );

                        expect(result.ok).toBe(false);
                        if (!result.ok) {
                            expect(result.status).toBe(400);
                            expect(result.error).toBe('caseId is required');
                        }
                    },
                ),
                { numRuns: 100 },
            );
        });
    });

    /**
     * P5-E: message requirement.
     *
     * For any absent or blank message the validator MUST return
     * { ok: false, error: "message is required" }.
     */
    describe('P5-E: Missing or blank message → "message is required"', () => {
        it('returns "message is required" for blank message strings', async () => {
            await fc.assert(
                fc.asyncProperty(
                    nonEmptyStringArb,
                    blankStringArb,
                    validIdsArb,
                    async (caseId, message, materialIds) => {
                        const result = validateCaseReviewRequest(
                            { caseId, message, materialIds },
                            REGISTRY,
                        );

                        expect(result.ok).toBe(false);
                        if (!result.ok) {
                            expect(result.status).toBe(400);
                            expect(result.error).toBe('message is required');
                        }
                    },
                ),
                { numRuns: 100 },
            );
        });

        it('returns "message is required" when message key is absent', async () => {
            await fc.assert(
                fc.asyncProperty(
                    nonEmptyStringArb,
                    validIdsArb,
                    async (caseId, materialIds) => {
                        const result = validateCaseReviewRequest(
                            { caseId, materialIds },
                            REGISTRY,
                        );

                        expect(result.ok).toBe(false);
                        if (!result.ok) {
                            expect(result.status).toBe(400);
                            expect(result.error).toBe('message is required');
                        }
                    },
                ),
                { numRuns: 100 },
            );
        });
    });

    /**
     * P5-F: Non-object body.
     *
     * When the body is null, an array, a number, or a string the validator MUST
     * reject with a 400 error. We do not prescribe which exact field message is
     * returned — only that the call does not throw and always returns ok: false.
     */
    describe('P5-F: Non-object body always fails gracefully', () => {
        it('rejects null, arrays, numbers, and strings without throwing', async () => {
            const nonObjectArb = fc.oneof(
                fc.constant(null),
                fc.constant(undefined),
                fc.array(fc.string()),
                fc.integer(),
                fc.string(),
            );

            await fc.assert(
                fc.asyncProperty(nonObjectArb, async (body) => {
                    const result = validateCaseReviewRequest(body, REGISTRY);

                    expect(result.ok).toBe(false);
                    if (!result.ok) {
                        expect(result.status).toBe(400);
                        expect(typeof result.error).toBe('string');
                        expect(result.error.length).toBeGreaterThan(0);
                    }
                }),
                { numRuns: 100 },
            );
        });
    });
});

// ─── Property 7: Allowlist Filter ─────────────────────────────────────────────

/**
 * **Feature: capsule-bounded-case-review, Property 7: Allowlist Filter**
 *
 * Validates: Requirements 2.2
 *
 * Tests `filterRetrievedContext(retrievedDocs, selectedMaterialIds)`:
 *
 *   P7-A: Output contains ONLY docs whose metadata.materialId ∈ selectedMaterialIds.
 *   P7-B: Relative order of valid documents is preserved.
 *   P7-C: No valid document (materialId ∈ selected) is lost from the output.
 */
describe('Property 7: Allowlist Filter — filterRetrievedContext', () => {
    const KNOWN_IDS = ['mat-001', 'mat-002', 'mat-003'] as const;

    const p7SelectedIdsArb: fc.Arbitrary<string[]> = fc
        .subarray(KNOWN_IDS as unknown as string[], { minLength: 1 })
        .filter((ids) => ids.length > 0);

    const p7UnknownMaterialIdArb: fc.Arbitrary<string> = fc
        .string({ minLength: 1, maxLength: 30 })
        .filter(
            (s) =>
                !KNOWN_IDS.includes(s as (typeof KNOWN_IDS)[number]) &&
                s.trim().length > 0,
        );

    const anyMaterialIdArb: fc.Arbitrary<string> = fc.oneof(
        fc.constantFrom(...(KNOWN_IDS as unknown as string[])),
        p7UnknownMaterialIdArb,
    );

    const docWithIdArb = (
        materialIdArb: fc.Arbitrary<string>,
    ): fc.Arbitrary<RelevantDocument> =>
        materialIdArb.map((materialId) => ({
            id: `doc-${materialId}`,
            content: `Content for ${materialId}`,
            score: 1.0,
            metadata: { materialId },
        }));

    const retrievedDocsArb: fc.Arbitrary<RelevantDocument[]> = fc.array(
        docWithIdArb(anyMaterialIdArb),
        { minLength: 0, maxLength: 10 },
    );

    // ── P7-A: Containment ────────────────────────────────────────────────────

    describe('P7-A: Output contains only docs with materialId ∈ selected', () => {
        it('every returned document has metadata.materialId ∈ selectedMaterialIds', async () => {
            await fc.assert(
                fc.asyncProperty(
                    retrievedDocsArb,
                    p7SelectedIdsArb,
                    async (docs, selected) => {
                        const result = filterRetrievedContext(docs, selected);
                        const selectedSet = new Set(selected);

                        for (const doc of result) {
                            const materialId = doc.metadata?.['materialId'];
                            expect(typeof materialId).toBe('string');
                            expect(selectedSet.has(materialId as string)).toBe(true);
                        }
                    },
                ),
                { numRuns: 100 },
            );
        });

        it('docs with unknown materialId never appear in the output', async () => {
            await fc.assert(
                fc.asyncProperty(
                    fc.array(docWithIdArb(p7UnknownMaterialIdArb), {
                        minLength: 1,
                        maxLength: 5,
                    }),
                    p7SelectedIdsArb,
                    async (unknownDocs, selected) => {
                        const result = filterRetrievedContext(unknownDocs, selected);
                        expect(result).toHaveLength(0);
                    },
                ),
                { numRuns: 100 },
            );
        });
    });

    // ── P7-B: Order ──────────────────────────────────────────────────────────

    describe('P7-B: Relative order of valid documents is preserved', () => {
        it('returns valid docs in the same relative order as they appear in input', async () => {
            await fc.assert(
                fc.asyncProperty(
                    retrievedDocsArb,
                    p7SelectedIdsArb,
                    async (docs, selected) => {
                        const selectedSet = new Set(selected);
                        const result = filterRetrievedContext(docs, selected);

                        const expectedOrder = docs.filter((doc) => {
                            const materialId = doc.metadata?.['materialId'];
                            return (
                                typeof materialId === 'string' && selectedSet.has(materialId)
                            );
                        });

                        expect(result).toHaveLength(expectedOrder.length);
                        for (let i = 0; i < result.length; i++) {
                            expect(result[i]!.id).toBe(expectedOrder[i]!.id);
                        }
                    },
                ),
                { numRuns: 100 },
            );
        });
    });

    // ── P7-C: Completeness ───────────────────────────────────────────────────

    describe('P7-C: No valid document is lost from the output', () => {
        it('every doc with materialId ∈ selected appears in the result', async () => {
            await fc.assert(
                fc.asyncProperty(
                    retrievedDocsArb,
                    p7SelectedIdsArb,
                    async (docs, selected) => {
                        const selectedSet = new Set(selected);
                        const result = filterRetrievedContext(docs, selected);
                        const resultIds = new Set(result.map((d) => d.id));

                        for (const doc of docs) {
                            const materialId = doc.metadata?.['materialId'];
                            if (typeof materialId === 'string' && selectedSet.has(materialId)) {
                                expect(resultIds.has(doc.id)).toBe(true);
                            }
                        }
                    },
                ),
                { numRuns: 100 },
            );
        });

        it('returns empty array when no docs match the selected allowlist', async () => {
            await fc.assert(
                fc.asyncProperty(
                    fc.array(docWithIdArb(p7UnknownMaterialIdArb), {
                        minLength: 0,
                        maxLength: 8,
                    }),
                    p7SelectedIdsArb,
                    async (unknownDocs, selected) => {
                        const result = filterRetrievedContext(unknownDocs, selected);
                        expect(result).toHaveLength(0);
                    },
                ),
                { numRuns: 100 },
            );
        });

        it('returns all docs when every doc materialId is in selected', async () => {
            await fc.assert(
                fc.asyncProperty(
                    p7SelectedIdsArb,
                    async (selected) => {
                        const selectedArb = fc.constantFrom(...selected);
                        const inScopeDocsArb = fc.array(
                            docWithIdArb(selectedArb),
                            { minLength: 1, maxLength: 6 },
                        );

                        await fc.assert(
                            fc.asyncProperty(inScopeDocsArb, async (inScopeDocs) => {
                                const result = filterRetrievedContext(inScopeDocs, selected);
                                expect(result).toHaveLength(inScopeDocs.length);
                            }),
                            { numRuns: 20 },
                        );
                    },
                ),
                { numRuns: 20 },
            );
        });
    });
});

// ─── Property 4: Composition Change / Determinism ────────────────────────────

/**
 * **Feature: capsule-bounded-case-review, Property 4: Composition Change / Determinism**
 *
 * Validates: Requirements 6.1, 6.3, 6.4
 *
 * Tests `buildBoundedContext(input: BoundedContextInput): BoundedModelInput`:
 *
 *   P4-A: Determinism — two calls with identical input return structurally equal output
 *         (same systemPrompt, same messages, same contextDocs materialIds and content).
 *
 *   P4-B: Subset monotonicity — for any selected1 ⊆ selected2, every materialId
 *         present in contextDocs(selected1) also appears in contextDocs(selected2).
 *         Adding materials never shrinks the context.
 */
describe('Property 4: Composition Change / Determinism — buildBoundedContext', () => {
    // ── P4-A: Determinism ─────────────────────────────────────────────────────

    describe('P4-A: Determinism — same input produces structurally equal output', () => {
        it(
            'two calls with identical BoundedContextInput return equal systemPrompt, messages, and contextDocs',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        selectedIdsArb,
                        messageArb,
                        historyArb,
                        async (selectedMaterialIds, message, history) => {
                            const input = buildInput('test-case', selectedMaterialIds, message, history);

                            const first = buildBoundedContext(input);
                            const second = buildBoundedContext(input);

                            expect(first.systemPrompt).toBe(second.systemPrompt);

                            expect(first.messages).toHaveLength(second.messages.length);
                            for (let i = 0; i < first.messages.length; i++) {
                                expect(first.messages[i]!.role).toBe(second.messages[i]!.role);
                                expect(first.messages[i]!.content).toBe(second.messages[i]!.content);
                            }

                            expect(first.contextDocs).toHaveLength(second.contextDocs.length);
                            for (let i = 0; i < first.contextDocs.length; i++) {
                                expect(first.contextDocs[i]!.materialId).toBe(
                                    second.contextDocs[i]!.materialId,
                                );
                                expect(first.contextDocs[i]!.content).toBe(
                                    second.contextDocs[i]!.content,
                                );
                            }
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'contextDocs materialId order follows selectedMaterialIds order on every call',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        selectedIdsArb,
                        messageArb,
                        async (selectedMaterialIds, message) => {
                            const input = buildInput('test-case', selectedMaterialIds, message, []);
                            const result = buildBoundedContext(input);

                            const resultIds = result.contextDocs.map((d) => d.materialId);
                            const expectedIds = selectedMaterialIds.filter((id) =>
                                resultIds.includes(id),
                            );

                            expect(resultIds).toEqual(expectedIds);
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );
    });

    // ── P4-B: Subset monotonicity ─────────────────────────────────────────────

    describe('P4-B: Subset monotonicity — contextDocs(selected1) ⊆ contextDocs(selected2)', () => {
        /**
         * Generator for a (selected1, selected2) pair where selected1 ⊆ selected2.
         *
         * Strategy:
         *   1. Pick selected1 as a non-empty subarray (may be all three ids).
         *   2. Compute the complement of selected1 within ALL_IDS.
         *   3. Pick extra as any subarray of the complement (possibly empty).
         *   4. selected2 = selected1 ∪ extra.
         */
        const subsetPairArb: fc.Arbitrary<{ selected1: string[]; selected2: string[] }> =
            selectedIdsArb.chain((selected1) => {
                const complement = (ALL_IDS as unknown as string[]).filter(
                    (id) => !selected1.includes(id),
                );

                if (complement.length === 0) {
                    return fc.constant({ selected1, selected2: selected1 });
                }

                return fc
                    .subarray(complement, { minLength: 0, maxLength: complement.length })
                    .map((extra) => ({
                        selected1,
                        selected2: [...selected1, ...extra],
                    }));
            });

        it(
            'every materialId in contextDocs(selected1) also appears in contextDocs(selected2)',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        subsetPairArb,
                        messageArb,
                        historyArb,
                        async ({ selected1, selected2 }, message, history) => {
                            const result1 = buildBoundedContext(buildInput('test-case', selected1, message, history));
                            const result2 = buildBoundedContext(buildInput('test-case', selected2, message, history));

                            const ids1 = new Set(result1.contextDocs.map((d) => d.materialId));
                            const ids2 = new Set(result2.contextDocs.map((d) => d.materialId));

                            for (const id of ids1) {
                                expect(ids2.has(id)).toBe(true);
                            }
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'extending the selected set never removes a previously included materialId',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        subsetPairArb,
                        messageArb,
                        async ({ selected1, selected2 }, message) => {
                            const result1 = buildBoundedContext(buildInput('test-case', selected1, message, []));
                            const result2 = buildBoundedContext(buildInput('test-case', selected2, message, []));

                            const ids2 = new Set(result2.contextDocs.map((d) => d.materialId));

                            for (const doc of result1.contextDocs) {
                                expect(ids2.has(doc.materialId)).toBe(true);
                            }

                            expect(result2.contextDocs.length).toBeGreaterThanOrEqual(
                                result1.contextDocs.length,
                            );
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'content of selected1 materials is unchanged when selected2 extends the set',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        subsetPairArb,
                        messageArb,
                        async ({ selected1, selected2 }, message) => {
                            const result1 = buildBoundedContext(buildInput('test-case', selected1, message, []));
                            const result2 = buildBoundedContext(buildInput('test-case', selected2, message, []));

                            const contentByIdInResult2 = new Map(
                                result2.contextDocs.map((d) => [d.materialId, d.content]),
                            );

                            for (const doc of result1.contextDocs) {
                                const contentInResult2 = contentByIdInResult2.get(doc.materialId);
                                expect(contentInResult2).toBeDefined();
                                expect(contentInResult2).toBe(doc.content);
                            }
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );
    });
});

// ─── Property 6: Case-Keyed History ──────────────────────────────────────────

/**
 * **Feature: capsule-bounded-case-review, Property 6: Case-Keyed History**
 *
 * Validates: Requirements 3.1, 3.2, 3.3
 *
 * Tests `buildBoundedContext(input)` and `caseMemoryKey(caseId)`:
 *
 *   P6-A: Message assembly — messages in the returned BoundedModelInput equal
 *         exactly `[...history, { role: 'user', content: message }]`.
 *         The current user message is always the last entry and no extra turns appear.
 *
 *   P6-B: Empty history — when history is [], messages contains exactly one entry:
 *         the current user message with role 'user'.
 *
 *   P6-C: Cross-case isolation — when different histories are prepared for two
 *         separate caseIds and buildBoundedContext is called for caseId1's history,
 *         none of caseId2's messages appear in the resulting messages array.
 *
 *   P6-D: Memory key — caseMemoryKey(caseId) returns exactly `case:${caseId}`,
 *         guaranteeing namespace separation from chat session keys.
 */
describe('Property 6: Case-Keyed History — buildBoundedContext + caseMemoryKey', () => {
    // ── P6-A: Message assembly ────────────────────────────────────────────────

    describe('P6-A: messages = history turns + current user message as final entry', () => {
        it(
            'messages length equals history.length + 1 for any history size',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        nonEmptyStringArb,
                        selectedIdsArb,
                        messageArb,
                        historyArb,
                        async (caseId, selectedMaterialIds, message, history) => {
                            const result = buildBoundedContext(
                                buildInput(caseId, selectedMaterialIds, message, history),
                            );

                            expect(result.messages).toHaveLength(history.length + 1);
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'each history turn appears at the corresponding index in messages, role and content preserved',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        nonEmptyStringArb,
                        selectedIdsArb,
                        messageArb,
                        nonEmptyHistoryArb,
                        async (caseId, selectedMaterialIds, message, history) => {
                            const result = buildBoundedContext(
                                buildInput(caseId, selectedMaterialIds, message, history),
                            );

                            for (let i = 0; i < history.length; i++) {
                                expect(result.messages[i]!.role).toBe(history[i]!.role);
                                expect(result.messages[i]!.content).toBe(history[i]!.content);
                            }
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'the final message is always the current user message with role "user"',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        nonEmptyStringArb,
                        selectedIdsArb,
                        messageArb,
                        historyArb,
                        async (caseId, selectedMaterialIds, message, history) => {
                            const result = buildBoundedContext(
                                buildInput(caseId, selectedMaterialIds, message, history),
                            );

                            const last = result.messages[result.messages.length - 1]!;
                            expect(last.role).toBe('user');
                            expect(last.content).toBe(message);
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );
    });

    // ── P6-B: Empty history ───────────────────────────────────────────────────

    describe('P6-B: Empty history → single user message in messages', () => {
        it(
            'when history is empty, messages has exactly one entry containing the current message',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        nonEmptyStringArb,
                        selectedIdsArb,
                        messageArb,
                        async (caseId, selectedMaterialIds, message) => {
                            const result = buildBoundedContext(
                                buildInput(caseId, selectedMaterialIds, message, []),
                            );

                            expect(result.messages).toHaveLength(1);
                            expect(result.messages[0]!.role).toBe('user');
                            expect(result.messages[0]!.content).toBe(message);
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );
    });

    // ── P6-C: Cross-case isolation ────────────────────────────────────────────

    describe('P6-C: Cross-case isolation — messages from other caseIds do not appear', () => {
        /**
         * Generator for two distinct case IDs.
         * We filter to ensure they never collide so the test is meaningful.
         */
        const distinctCaseIdPairArb: fc.Arbitrary<{ caseId1: string; caseId2: string }> = fc
            .tuple(nonEmptyStringArb, nonEmptyStringArb)
            .filter(([a, b]) => a !== b)
            .map(([caseId1, caseId2]) => ({ caseId1, caseId2 }));

        it(
            'none of caseId2 history messages appear in the model input assembled for caseId1',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        distinctCaseIdPairArb,
                        selectedIdsArb,
                        messageArb,
                        nonEmptyHistoryArb, // caseId1 history
                        nonEmptyHistoryArb, // caseId2 history (different object)
                        async (
                            { caseId1, caseId2 },
                            selectedMaterialIds,
                            message,
                            history1,
                            history2,
                        ) => {
                            // Give each history and the current message disjoint content
                            // namespaces, so a coincidental content match between the two
                            // independently generated histories can never masquerade as
                            // cross-case leakage.
                            const history1Scoped = history1.map((t) => ({
                                role: t.role,
                                content: `c1::${t.content}`,
                            }));
                            const history2Scoped = history2.map((t) => ({
                                role: t.role,
                                content: `c2::${t.content}`,
                            }));
                            const scopedMessage = `m::${message}`;

                            // Build the model input for caseId1 with ONLY caseId1's history.
                            // The handler (and MemoryService) are responsible for passing the
                            // correct history keyed by caseMemoryKey(caseId). Here we model
                            // the boundary contract directly: boundary only sees what is passed.
                            const result = buildBoundedContext(
                                buildInput(caseId1, selectedMaterialIds, scopedMessage, history1Scoped),
                            );

                            // Collect the contents of all caseId2 history turns.
                            const caseId2Contents = new Set(history2Scoped.map((t) => t.content));

                            // None of caseId2's messages should appear in the assembled messages.
                            for (const msg of result.messages) {
                                expect(caseId2Contents.has(msg.content)).toBe(false);
                            }
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'messages from caseId1 are not present when only caseId2 history is passed',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        distinctCaseIdPairArb,
                        selectedIdsArb,
                        messageArb,
                        nonEmptyHistoryArb, // caseId1 history (simulating "other" case)
                        nonEmptyHistoryArb, // caseId2 history (passed to buildBoundedContext)
                        async (
                            { caseId1, caseId2 },
                            selectedMaterialIds,
                            message,
                            history1,
                            history2,
                        ) => {
                            // Disjoint content namespaces (see test above) so coincidental
                            // content matches cannot masquerade as cross-case leakage.
                            const history1Scoped = history1.map((t) => ({
                                role: t.role,
                                content: `c1::${t.content}`,
                            }));
                            const history2Scoped = history2.map((t) => ({
                                role: t.role,
                                content: `c2::${t.content}`,
                            }));
                            const scopedMessage = `m::${message}`;

                            // Call for caseId2 with caseId2's history only.
                            const result = buildBoundedContext(
                                buildInput(caseId2, selectedMaterialIds, scopedMessage, history2Scoped),
                            );

                            const caseId1Contents = new Set(history1Scoped.map((t) => t.content));

                            for (const msg of result.messages) {
                                expect(caseId1Contents.has(msg.content)).toBe(false);
                            }
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );
    });

    // ── P6-D: Memory key ─────────────────────────────────────────────────────

    describe('P6-D: caseMemoryKey — deterministic namespace prefix', () => {
        it(
            'caseMemoryKey(caseId) returns exactly `case:${caseId}` for any caseId',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        nonEmptyStringArb,
                        async (caseId) => {
                            expect(caseMemoryKey(caseId)).toBe(`case:${caseId}`);
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'caseMemoryKey never produces a key equal to the bare caseId (always has the prefix)',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        nonEmptyStringArb,
                        async (caseId) => {
                            const key = caseMemoryKey(caseId);
                            expect(key).not.toBe(caseId);
                            expect(key.startsWith('case:')).toBe(true);
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'two different caseIds produce two different memory keys',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        fc
                            .tuple(nonEmptyStringArb, nonEmptyStringArb)
                            .filter(([a, b]) => a !== b),
                        async ([caseId1, caseId2]) => {
                            expect(caseMemoryKey(caseId1)).not.toBe(caseMemoryKey(caseId2));
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );
    });
});

// ─── Property 2: Provenance Enforcement (P2) ─────────────────────────────────

/**
 * **Feature: capsule-bounded-case-review, Property 2: Provenance (P2)**
 *
 * Validates: Requirements 4.2, 4.3, 4.4
 *
 * Tests `sanitizeCaseSummary(raw, selectedMaterialIds, registry)`:
 *
 *   P2-A: sourceId containment — after sanitization, every element of `facts[]`
 *         has a `sourceId` that is a member of `selectedMaterialIds`.
 *         No out-of-scope sourceId survives in `facts[]`.
 *
 *   P2-B: demotion completeness — any fact from the raw response whose `sourceId`
 *         is NOT in `selectedMaterialIds` appears in `unconfirmed[]` with reason
 *         `'sourceId not in selected materials'`, and is absent from `facts[]`.
 *
 *   P2-C: broken JSON → empty facts + parse-error sentinel in unconfirmed[].
 *         Non-parseable strings produce `facts: []` and at least one unconfirmed
 *         entry with `reason: 'model returned unparseable output'`.
 *
 *   P2-D: missing or null sourceId → fact is demoted to unconfirmed[].
 *         Facts that omit the `sourceId` key or set it to null/non-string are
 *         never placed in `facts[]`.
 */
describe('Property 2: Provenance Enforcement — sanitizeCaseSummary', () => {
    // ── Registry (default constructor — 3 demo materials) ────────────────────
    const P2_REGISTRY = new MaterialRegistry();

    const SELECTED_IDS = ['mat-001', 'mat-002', 'mat-003'] as const;

    // ── Shared generators ─────────────────────────────────────────────────────

    /**
     * Any non-empty subset of the three registry ids used as the
     * `selectedMaterialIds` argument to sanitizeCaseSummary.
     */
    const p2SelectedIdsArb: fc.Arbitrary<string[]> = fc
        .subarray(SELECTED_IDS as unknown as string[], { minLength: 1 })
        .filter((ids) => ids.length > 0);

    /**
     * A string guaranteed NOT to be one of the three known ids.
     * Used to generate out-of-scope sourceIds that must be demoted.
     */
    const outOfScopeSourceIdArb: fc.Arbitrary<string> = fc
        .string({ minLength: 1, maxLength: 40 })
        .filter(
            (s) =>
                !SELECTED_IDS.includes(s as (typeof SELECTED_IDS)[number]) &&
                s.trim().length > 0,
        );

    /**
     * A single raw fact entry with a sourceId that is known to be in-scope
     * (drawn from `selected`). After sanitization these survive in `facts[]`.
     */
    const inScopeFactArb = (selected: string[]): fc.Arbitrary<{ fact: string; sourceId: string }> =>
        fc.record({
            fact: fc.string({ minLength: 1, maxLength: 80 }).filter((s) => s.trim().length > 0),
            sourceId: fc.constantFrom(...(selected as [string, ...string[]])),
        });

    /**
     * A single raw fact entry with a sourceId that is explicitly out-of-scope.
     * After sanitization these must NOT appear in `facts[]`.
     */
    const outOfScopeFactArb: fc.Arbitrary<{ fact: string; sourceId: string }> = fc.record({
        fact: fc.string({ minLength: 1, maxLength: 80 }).filter((s) => s.trim().length > 0),
        sourceId: outOfScopeSourceIdArb,
    });

    /**
     * A raw response object with an arbitrary mix of in-scope and out-of-scope
     * facts. The `selected` parameter controls which sourceIds are "valid".
     */
    const rawResponseArb = (
        selected: string[],
    ): fc.Arbitrary<{ facts: Array<{ fact: string; sourceId: string }>; caseId: string }> =>
        fc.record({
            caseId: fc.string({ minLength: 1, maxLength: 20 }),
            facts: fc.array(
                fc.oneof(inScopeFactArb(selected), outOfScopeFactArb),
                { minLength: 0, maxLength: 10 },
            ),
        });

    /**
     * Broken JSON strings: syntactically invalid inputs the parser cannot recover.
     */
    const brokenJsonArb: fc.Arbitrary<string> = fc.oneof(
        fc.constant('{'),
        fc.constant('{"unclosed":'),
        fc.constant('not json'),
        fc.constant(''),
        fc.constant('undefined'),
        fc.constant('[{]'),
        fc.constant('{ "facts": [{ "fact": "x" '),
    );

    /**
     * Raw fact entries that are missing the `sourceId` key entirely or carry
     * a null / non-string value for it. These must be demoted to `unconfirmed[]`.
     */
    const noSourceIdFactArb: fc.Arbitrary<Record<string, unknown>> = fc.oneof(
        // No sourceId key at all
        fc.record({ fact: fc.string({ minLength: 1, maxLength: 60 }) }),
        // sourceId explicitly null
        fc.record({
            fact: fc.string({ minLength: 1, maxLength: 60 }),
            sourceId: fc.constant(null),
        }),
        // sourceId is a number
        fc.record({
            fact: fc.string({ minLength: 1, maxLength: 60 }),
            sourceId: fc.integer(),
        }),
        // sourceId is an empty string (not a valid id — passes the string check
        // but fails the selectedSet lookup, so it must be demoted)
        fc.record({
            fact: fc.string({ minLength: 1, maxLength: 60 }),
            sourceId: fc.constant(''),
        }),
    );

    // ── P2-A: sourceId containment ────────────────────────────────────────────

    describe('P2-A: Every facts[].sourceId ∈ selectedMaterialIds after sanitization', () => {
        it(
            'facts[] never contains a sourceId outside the selected set, for any raw response',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        p2SelectedIdsArb,
                        async (selected) => {
                            await fc.assert(
                                fc.asyncProperty(
                                    rawResponseArb(selected),
                                    async (rawObj) => {
                                        const result = sanitizeCaseSummary(
                                            rawObj,
                                            selected,
                                            P2_REGISTRY,
                                        );
                                        const selectedSet = new Set(selected);

                                        for (const fact of result.facts) {
                                            expect(typeof fact.sourceId).toBe('string');
                                            expect(selectedSet.has(fact.sourceId)).toBe(true);
                                        }
                                    },
                                ),
                                { numRuns: 20 },
                            );
                        },
                    ),
                    { numRuns: 10 },
                );
            },
        );

        it(
            'in-scope facts (sourceId ∈ selected) are preserved in facts[] after sanitization',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        p2SelectedIdsArb,
                        async (selected) => {
                            await fc.assert(
                                fc.asyncProperty(
                                    fc.array(inScopeFactArb(selected), { minLength: 1, maxLength: 6 }),
                                    async (inScopeFacts) => {
                                        const rawObj = { caseId: 'test', facts: inScopeFacts };
                                        const result = sanitizeCaseSummary(
                                            rawObj,
                                            selected,
                                            P2_REGISTRY,
                                        );

                                        expect(result.facts).toHaveLength(inScopeFacts.length);
                                        const selectedSet = new Set(selected);
                                        for (const fact of result.facts) {
                                            expect(selectedSet.has(fact.sourceId)).toBe(true);
                                        }
                                    },
                                ),
                                { numRuns: 20 },
                            );
                        },
                    ),
                    { numRuns: 10 },
                );
            },
        );

        it(
            'when ALL facts carry out-of-scope sourceIds, facts[] is empty',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        p2SelectedIdsArb,
                        fc.array(outOfScopeFactArb, { minLength: 1, maxLength: 8 }),
                        async (selected, outOfScopeFacts) => {
                            const rawObj = { caseId: 'test', facts: outOfScopeFacts };
                            const result = sanitizeCaseSummary(rawObj, selected, P2_REGISTRY);

                            expect(result.facts).toHaveLength(0);
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );
    });

    // ── P2-B: Demotion completeness ───────────────────────────────────────────

    describe('P2-B: Out-of-scope facts are absent from facts[] and present in unconfirmed[]', () => {
        it(
            'every out-of-scope fact is absent from facts[] and appears in unconfirmed[] with correct reason',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        p2SelectedIdsArb,
                        fc.array(outOfScopeFactArb, { minLength: 1, maxLength: 6 }),
                        async (selected, outOfScopeFacts) => {
                            const rawObj = { caseId: 'test', facts: outOfScopeFacts };
                            const result = sanitizeCaseSummary(rawObj, selected, P2_REGISTRY);

                            // None of the out-of-scope fact text should appear in facts[].
                            const factsText = new Set(result.facts.map((f) => f.fact));
                            for (const rawFact of outOfScopeFacts) {
                                expect(factsText.has(rawFact.fact)).toBe(false);
                            }

                            // All demoted facts must appear in unconfirmed[] with the demotion reason.
                            const demotedReasons = result.unconfirmed.filter(
                                (u) => u.reason === 'sourceId not in selected materials',
                            );
                            expect(demotedReasons.length).toBeGreaterThanOrEqual(
                                outOfScopeFacts.length,
                            );
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'in a mixed array, only in-scope facts survive in facts[]; out-of-scope ones are demoted',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        p2SelectedIdsArb,
                        async (selected) => {
                            await fc.assert(
                                fc.asyncProperty(
                                    fc.array(inScopeFactArb(selected), { minLength: 1, maxLength: 4 }),
                                    fc.array(outOfScopeFactArb, { minLength: 1, maxLength: 4 }),
                                    async (inScope, outOfScope) => {
                                        // Interleave so the sanitizer sees a mixed array.
                                        const mixed = [...inScope, ...outOfScope].sort(
                                            () => 0.5 - Math.random(),
                                        );
                                        const rawObj = { caseId: 'test', facts: mixed };
                                        const result = sanitizeCaseSummary(
                                            rawObj,
                                            selected,
                                            P2_REGISTRY,
                                        );

                                        const selectedSet = new Set(selected);

                                        // Every surviving fact must be in-scope.
                                        for (const fact of result.facts) {
                                            expect(selectedSet.has(fact.sourceId)).toBe(true);
                                        }

                                        // Every in-scope input fact must appear in facts[].
                                        const survivingFacts = new Set(result.facts.map((f) => f.fact));
                                        for (const rawFact of inScope) {
                                            expect(survivingFacts.has(rawFact.fact)).toBe(true);
                                        }

                                        // Every out-of-scope input fact must NOT appear in facts[].
                                        for (const rawFact of outOfScope) {
                                            expect(survivingFacts.has(rawFact.fact)).toBe(false);
                                        }
                                    },
                                ),
                                { numRuns: 20 },
                            );
                        },
                    ),
                    { numRuns: 10 },
                );
            },
        );

        it(
            'the demotion reason is exactly "sourceId not in selected materials" for every demoted fact',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        p2SelectedIdsArb,
                        fc.array(outOfScopeFactArb, { minLength: 1, maxLength: 5 }),
                        async (selected, outOfScopeFacts) => {
                            const rawObj = { caseId: 'test', facts: outOfScopeFacts };
                            const result = sanitizeCaseSummary(rawObj, selected, P2_REGISTRY);

                            const demoted = result.unconfirmed.filter(
                                (u) => u.reason === 'sourceId not in selected materials',
                            );

                            // The number of demoted entries must equal the number of out-of-scope
                            // input facts (each one becomes exactly one unconfirmed entry).
                            expect(demoted).toHaveLength(outOfScopeFacts.length);
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );
    });

    // ── P2-C: Broken JSON ─────────────────────────────────────────────────────

    describe('P2-C: Broken JSON → empty facts, parse-error sentinel in unconfirmed[]', () => {
        it(
            'non-parseable strings produce facts: [] and at least one unconfirmed with parse-error reason',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        p2SelectedIdsArb,
                        brokenJsonArb,
                        async (selected, brokenJson) => {
                            const result = sanitizeCaseSummary(brokenJson, selected, P2_REGISTRY);

                            expect(result.facts).toHaveLength(0);

                            const parseErrors = result.unconfirmed.filter(
                                (u) => u.reason === 'model returned unparseable output',
                            );
                            expect(parseErrors.length).toBeGreaterThanOrEqual(1);
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'broken JSON never causes sanitizeCaseSummary to throw — always returns a valid CaseSummary',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        p2SelectedIdsArb,
                        brokenJsonArb,
                        async (selected, brokenJson) => {
                            let result: ReturnType<typeof sanitizeCaseSummary> | undefined;
                            expect(() => {
                                result = sanitizeCaseSummary(brokenJson, selected, P2_REGISTRY);
                            }).not.toThrow();

                            expect(result).toBeDefined();
                            expect(Array.isArray(result!.facts)).toBe(true);
                            expect(Array.isArray(result!.unconfirmed)).toBe(true);
                            expect(Array.isArray(result!.requested)).toBe(true);
                            expect(typeof result!.timestamp).toBe('string');
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'non-object parsed values (arrays, numbers, null) also trigger the fallback path',
            async () => {
                const nonObjectParseable: fc.Arbitrary<string> = fc.oneof(
                    fc.constant('null'),
                    fc.constant('42'),
                    fc.constant('"just a string"'),
                    fc.constant('[]'),
                    fc.constant('[1,2,3]'),
                );

                await fc.assert(
                    fc.asyncProperty(
                        p2SelectedIdsArb,
                        nonObjectParseable,
                        async (selected, raw) => {
                            const result = sanitizeCaseSummary(raw, selected, P2_REGISTRY);

                            expect(result.facts).toHaveLength(0);
                            const parseErrors = result.unconfirmed.filter(
                                (u) => u.reason === 'model returned unparseable output',
                            );
                            expect(parseErrors.length).toBeGreaterThanOrEqual(1);
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );
    });

    // ── P2-D: Missing / null sourceId → demotion ──────────────────────────────

    describe('P2-D: Missing or null sourceId → fact is demoted to unconfirmed[]', () => {
        it(
            'facts with no sourceId key, null sourceId, or non-string sourceId never appear in facts[]',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        p2SelectedIdsArb,
                        fc.array(noSourceIdFactArb, { minLength: 1, maxLength: 6 }),
                        async (selected, badFacts) => {
                            const rawObj = { caseId: 'test', facts: badFacts };
                            const result = sanitizeCaseSummary(rawObj, selected, P2_REGISTRY);

                            // None of these fact texts should survive in facts[].
                            const factsText = new Set(result.facts.map((f) => f.fact));
                            for (const badFact of badFacts) {
                                const factText = typeof badFact['fact'] === 'string' ? badFact['fact'] : '';
                                if (factText.length > 0) {
                                    expect(factsText.has(factText)).toBe(false);
                                }
                            }
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'a fact with an empty-string sourceId is demoted (empty string is not a valid materialId)',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        p2SelectedIdsArb,
                        fc.string({ minLength: 1, maxLength: 60 }).filter((s) => s.trim().length > 0),
                        async (selected, factText) => {
                            const rawObj = {
                                caseId: 'test',
                                facts: [{ fact: factText, sourceId: '' }],
                            };
                            const result = sanitizeCaseSummary(rawObj, selected, P2_REGISTRY);

                            const factsText = new Set(result.facts.map((f) => f.fact));
                            expect(factsText.has(factText)).toBe(false);
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'when all facts have missing/null/empty sourceId, facts[] is empty',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        p2SelectedIdsArb,
                        fc.array(noSourceIdFactArb, { minLength: 1, maxLength: 8 }),
                        async (selected, badFacts) => {
                            const rawObj = { caseId: 'test', facts: badFacts };
                            const result = sanitizeCaseSummary(rawObj, selected, P2_REGISTRY);

                            expect(result.facts).toHaveLength(0);
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'sanitizeCaseSummary never throws for facts with malformed or absent sourceId',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        p2SelectedIdsArb,
                        fc.array(noSourceIdFactArb, { minLength: 0, maxLength: 6 }),
                        async (selected, badFacts) => {
                            const rawObj = { caseId: 'test', facts: badFacts };

                            expect(() => {
                                sanitizeCaseSummary(rawObj, selected, P2_REGISTRY);
                            }).not.toThrow();
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );
    });
});

// ─── Property 3: Requested Validity ──────────────────────────────────────────

/**
 * **Feature: capsule-bounded-case-review, Property 3: Requested Validity**
 *
 * Validates: Requirements 5.2, 5.3
 *
 * Tests `sanitizeCaseSummary(raw, selectedMaterialIds, registry)`:
 *
 *   P3-A: Registry membership — every element of `requested[]` has a `materialId`
 *         that exists in the registry (one of mat-001, mat-002, mat-003).
 *         Non-existent materialIds are silently removed.
 *
 *   P3-B: Non-overlap with selected — every element of `requested[]` has a
 *         `materialId` that is NOT in `selectedMaterialIds`.
 *         Already-selected materialIds are silently removed.
 *
 *   P3-C: Dual-guard composition — when the raw response mixes valid-unselected,
 *         valid-selected, and non-existent materialIds in `requested[]`, only the
 *         valid-unselected entries survive; both guards apply simultaneously.
 *
 *   P3-D: Valid unselected entries are preserved — a `requested[]` entry whose
 *         `materialId` is in the registry AND not in `selectedMaterialIds` survives
 *         unchanged in the sanitized output.
 *
 *   P3-E: Empty requested[] input — when the raw response carries an empty (or
 *         absent) `requested[]`, the sanitized output also has an empty array.
 *         sanitizeCaseSummary never throws for these inputs.
 */
describe('Property 3: Requested Validity — sanitizeCaseSummary requested[] filtering', () => {
    const P3_REGISTRY = new MaterialRegistry();
    const ALL_REGISTRY_IDS = ['mat-001', 'mat-002', 'mat-003'] as const;

    // ── Generators ────────────────────────────────────────────────────────────

    /**
     * Any non-empty subset of the three registry ids used as `selectedMaterialIds`.
     */
    const p3SelectedIdsArb: fc.Arbitrary<string[]> = fc
        .subarray(ALL_REGISTRY_IDS as unknown as string[], { minLength: 1 })
        .filter((ids) => ids.length > 0);

    /**
     * A string guaranteed to be absent from the registry.
     * Covers the "non-existent materialId" guard (P3-A).
     */
    const nonExistentMaterialIdArb: fc.Arbitrary<string> = fc
        .string({ minLength: 1, maxLength: 40 })
        .filter(
            (s) =>
                !(ALL_REGISTRY_IDS as readonly string[]).includes(s) &&
                s.trim().length > 0,
        );

    /**
     * Builds a single `requested` entry with the given materialId.
     * materialTitle and why are non-empty strings — the sanitizer preserves them
     * verbatim for valid entries, so their content does not affect the property.
     */
    const requestedEntryWith = (
        materialIdArb: fc.Arbitrary<string>,
    ): fc.Arbitrary<{ materialId: string; materialTitle: string; why: string }> =>
        fc.record({
            materialId: materialIdArb,
            materialTitle: fc
                .string({ minLength: 1, maxLength: 60 })
                .filter((s) => s.trim().length > 0),
            why: fc
                .string({ minLength: 1, maxLength: 100 })
                .filter((s) => s.trim().length > 0),
        });

    // ── P3-A: Registry membership ─────────────────────────────────────────────

    describe('P3-A: Every requested[].materialId is in the registry', () => {
        it(
            'requested[] contains only materialIds that exist in the registry, for any raw input',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        p3SelectedIdsArb,
                        // Mix of non-existent ids in the raw requested array.
                        fc.array(requestedEntryWith(nonExistentMaterialIdArb), {
                            minLength: 1,
                            maxLength: 6,
                        }),
                        async (selected, nonExistentRequested) => {
                            const rawObj = { caseId: 'test', facts: [], requested: nonExistentRequested };
                            const result = sanitizeCaseSummary(rawObj, selected, P3_REGISTRY);

                            // No entry with a non-existent materialId should survive.
                            expect(result.requested).toHaveLength(0);
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'every materialId in the sanitized requested[] is a known registry id',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        p3SelectedIdsArb,
                        fc.array(
                            requestedEntryWith(
                                fc.oneof(
                                    fc.constantFrom(...(ALL_REGISTRY_IDS as unknown as string[])),
                                    nonExistentMaterialIdArb,
                                ),
                            ),
                            { minLength: 0, maxLength: 8 },
                        ),
                        async (selected, mixed) => {
                            const rawObj = { caseId: 'test', facts: [], requested: mixed };
                            const result = sanitizeCaseSummary(rawObj, selected, P3_REGISTRY);

                            const registryIds = new Set<string>(ALL_REGISTRY_IDS);
                            for (const entry of result.requested) {
                                expect(registryIds.has(entry.materialId)).toBe(true);
                            }
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );
    });

    // ── P3-B: Non-overlap with selected ───────────────────────────────────────

    describe('P3-B: Every requested[].materialId is NOT in selectedMaterialIds', () => {
        it(
            'requested[] entries whose materialId is already selected are removed',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        p3SelectedIdsArb,
                        async (selected) => {
                            // Build requested entries using only the selected ids
                            // — every one of these must be dropped by the sanitizer.
                            const selectedRequested = selected.map((id) => ({
                                materialId: id,
                                materialTitle: `Title for ${id}`,
                                why: `Why we need ${id}`,
                            }));

                            const rawObj = {
                                caseId: 'test',
                                facts: [],
                                requested: selectedRequested,
                            };
                            const result = sanitizeCaseSummary(rawObj, selected, P3_REGISTRY);

                            expect(result.requested).toHaveLength(0);
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'no element of requested[].materialId ∈ selectedMaterialIds in the sanitized output',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        p3SelectedIdsArb,
                        fc.array(
                            requestedEntryWith(
                                fc.constantFrom(...(ALL_REGISTRY_IDS as unknown as string[])),
                            ),
                            { minLength: 1, maxLength: 6 },
                        ),
                        async (selected, registryRequested) => {
                            const rawObj = { caseId: 'test', facts: [], requested: registryRequested };
                            const result = sanitizeCaseSummary(rawObj, selected, P3_REGISTRY);

                            const selectedSet = new Set(selected);
                            for (const entry of result.requested) {
                                expect(selectedSet.has(entry.materialId)).toBe(false);
                            }
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );
    });

    // ── P3-C: Dual-guard composition ──────────────────────────────────────────

    describe('P3-C: Both guards apply simultaneously — only valid-unselected entries survive', () => {
        /**
         * Generates a (selected, unselected) partition of the registry ids
         * where both partitions are non-empty. This ensures the test always has
         * valid-unselected ids available, making the property non-trivially meaningful.
         *
         * Strategy: pick selected as a strict subset (1 or 2 ids), leaving at
         * least one id for the unselected partition.
         */
        const strictSubsetArb: fc.Arbitrary<{ selected: string[]; unselected: string[] }> = fc
            .subarray(ALL_REGISTRY_IDS as unknown as string[], {
                minLength: 1,
                maxLength: ALL_REGISTRY_IDS.length - 1,
            })
            .filter((s) => s.length > 0 && s.length < ALL_REGISTRY_IDS.length)
            .map((selected) => ({
                selected,
                unselected: (ALL_REGISTRY_IDS as unknown as string[]).filter(
                    (id) => !selected.includes(id),
                ),
            }));

        it(
            'in a mixed array, only unselected registry ids survive in requested[]',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        strictSubsetArb,
                        fc.array(nonExistentMaterialIdArb, { minLength: 0, maxLength: 3 }),
                        async ({ selected, unselected }, nonExistent) => {
                            // Build an entry for each category.
                            const selectedEntries = selected.map((id) => ({
                                materialId: id,
                                materialTitle: `Selected ${id}`,
                                why: 'Already provided',
                            }));
                            const unselectedEntries = unselected.map((id) => ({
                                materialId: id,
                                materialTitle: `Unselected ${id}`,
                                why: 'Needed to confirm facts',
                            }));
                            const nonExistentEntries = nonExistent.map((id) => ({
                                materialId: id,
                                materialTitle: `Ghost ${id}`,
                                why: 'Unknown source',
                            }));

                            const mixed = [
                                ...selectedEntries,
                                ...unselectedEntries,
                                ...nonExistentEntries,
                            ];

                            const rawObj = { caseId: 'test', facts: [], requested: mixed };
                            const result = sanitizeCaseSummary(rawObj, selected, P3_REGISTRY);

                            const selectedSet = new Set(selected);
                            const registrySet = new Set<string>(ALL_REGISTRY_IDS);

                            for (const entry of result.requested) {
                                // Both guards must hold on every surviving entry.
                                expect(registrySet.has(entry.materialId)).toBe(true);
                                expect(selectedSet.has(entry.materialId)).toBe(false);
                            }

                            // Every unselected registry id present in the input should survive.
                            const survivingIds = new Set(result.requested.map((e) => e.materialId));
                            for (const entry of unselectedEntries) {
                                expect(survivingIds.has(entry.materialId)).toBe(true);
                            }
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'when selected covers all three registry ids, requested[] is always empty regardless of raw content',
            async () => {
                // All three ids selected → no unselected registry id can survive.
                const allSelected = [...ALL_REGISTRY_IDS] as string[];

                await fc.assert(
                    fc.asyncProperty(
                        fc.array(
                            requestedEntryWith(
                                fc.oneof(
                                    fc.constantFrom(...(ALL_REGISTRY_IDS as unknown as string[])),
                                    nonExistentMaterialIdArb,
                                ),
                            ),
                            { minLength: 0, maxLength: 8 },
                        ),
                        async (anyRequested) => {
                            const rawObj = { caseId: 'test', facts: [], requested: anyRequested };
                            const result = sanitizeCaseSummary(rawObj, allSelected, P3_REGISTRY);

                            expect(result.requested).toHaveLength(0);
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );
    });

    // ── P3-D: Valid unselected entries are preserved ──────────────────────────

    describe('P3-D: Valid unselected requested[] entries survive sanitization intact', () => {
        it(
            'an entry with a registry id not in selected is preserved with original materialTitle and why',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        // Use a strict subset so there is always at least one unselected id.
                        fc
                            .subarray(ALL_REGISTRY_IDS as unknown as string[], {
                                minLength: 1,
                                maxLength: ALL_REGISTRY_IDS.length - 1,
                            })
                            .filter((s) => s.length < ALL_REGISTRY_IDS.length),
                        async (selected) => {
                            const unselected = (ALL_REGISTRY_IDS as unknown as string[]).filter(
                                (id) => !selected.includes(id),
                            );
                            // Pick the first unselected id to construct a deterministic entry.
                            const targetId = unselected[0]!;

                            const entry = {
                                materialId: targetId,
                                materialTitle: `Title for ${targetId}`,
                                why: `Required to confirm disputed facts`,
                            };

                            const rawObj = { caseId: 'test', facts: [], requested: [entry] };
                            const result = sanitizeCaseSummary(rawObj, selected, P3_REGISTRY);

                            expect(result.requested).toHaveLength(1);
                            expect(result.requested[0]!.materialId).toBe(targetId);
                            expect(result.requested[0]!.materialTitle).toBe(entry.materialTitle);
                            expect(result.requested[0]!.why).toBe(entry.why);
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );
    });

    // ── P3-E: Empty / absent requested[] ─────────────────────────────────────

    describe('P3-E: Empty or absent requested[] input → empty requested[] output, never throws', () => {
        it(
            'empty requested[] array in raw input produces empty requested[] in output',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        p3SelectedIdsArb,
                        async (selected) => {
                            const rawObj = { caseId: 'test', facts: [], requested: [] };
                            const result = sanitizeCaseSummary(rawObj, selected, P3_REGISTRY);

                            expect(result.requested).toHaveLength(0);
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'absent requested[] key in raw input produces empty requested[] in output',
            async () => {
                await fc.assert(
                    fc.asyncProperty(
                        p3SelectedIdsArb,
                        async (selected) => {
                            const rawObj = { caseId: 'test', facts: [] };
                            const result = sanitizeCaseSummary(rawObj, selected, P3_REGISTRY);

                            expect(result.requested).toHaveLength(0);
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );

        it(
            'sanitizeCaseSummary never throws for any combination of requested[] inputs',
            async () => {
                const anyRequestedEntryArb = requestedEntryWith(
                    fc.oneof(
                        fc.constantFrom(...(ALL_REGISTRY_IDS as unknown as string[])),
                        nonExistentMaterialIdArb,
                    ),
                );

                await fc.assert(
                    fc.asyncProperty(
                        p3SelectedIdsArb,
                        fc.array(anyRequestedEntryArb, { minLength: 0, maxLength: 8 }),
                        async (selected, anyRequested) => {
                            const rawObj = { caseId: 'test', facts: [], requested: anyRequested };

                            expect(() => {
                                sanitizeCaseSummary(rawObj, selected, P3_REGISTRY);
                            }).not.toThrow();
                        },
                    ),
                    { numRuns: 100 },
                );
            },
        );
    });
});
