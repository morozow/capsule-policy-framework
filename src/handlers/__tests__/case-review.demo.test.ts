/*
 * Runtime Web – Unified Serverless Framework for Full-Stack TypeScript Applications
 * Documentation: https://runtimeweb.com/docs/getting-started
 *
 * @template: ai
 */

/**
 * Deterministic Demo Scenario Test — Requirement 8
 *
 * **Feature: capsule-bounded-case-review, Demo Scenario: Bounded case review in two runs**
 *
 * Reproduces steps 1–5 of the acceptance scenario end-to-end against the REAL
 * `caseReviewHandler`, with every AWS service replaced by a deterministic
 * test double (no AWS environment is required):
 *
 *   Step 1 — Demo fixture: one customer claim (CASE_PROMPT) + three materials;
 *            Fact X ("The exact disputed transaction amount") is confirmed
 *            ONLY by mat-003 (payment statement).
 *   Step 2 — The caseworker selects [mat-001, mat-002] and runs the review.
 *   Step 3 — The summary contains facts sourced from the two selected
 *            materials, Fact X in `unconfirmed[]` with the English gap
 *            reason, and `requested` = mat-003 (English title + why).
 *   Step 4 — The caseworker explicitly adds mat-003 (materialIds of all
 *            three) and re-runs the review.
 *   Step 5 — Fact X lands in `facts[]` with `sourceId: 'mat-003'`;
 *            model input inspection confirms mat-003 content was absent
 *            from the first run's input and present in the second run's.
 *
 * The deterministic model mock derives its output from the CAPTURED model
 * input (via the `onModelInput` inspection point, Req 7): it can only
 * "know" Fact X when mat-003 content is actually inside the boundary —
 * making the P1 (boundary isolation) and P2 (provenance) assertions
 * semantically meaningful rather than canned.
 *
 * All test code and data are in English (Req 9.5).
 *
 * Requirements: 8.1, 8.2, 8.3, 8.4, 5.1, 5.4, 6.1, 6.2
 */

import { describe, expect, it } from '@jest/globals';
import type { APIGatewayProxyEvent, Context } from 'aws-lambda';
import { caseReviewHandler } from '../case-review.handlers';
import { CASE_PROMPT, DEMO_MATERIALS } from '../../fixtures/demo-materials';
import { MaterialRegistry } from '../../services/material-registry.service';
import type { ConversationMessage, ConversationTurn, RelevantDocument } from '../../types/chat.types';
import type { BoundedModelInput, CapturedModelInput, CaseSummary } from '../../types/case-review.types';

// ─── Scenario constants ────────────────────────────────────────────────────────

/**
 * Unique substring that appears ONLY in mat-003 content (fixture invariant, Req 8.1).
 * Used as the machine-verifiable probe for Fact X in both the model outputs
 * and the P1 boundary assertions.
 */
const FACT_X_PROBE = 'The exact disputed transaction amount: $247.50';

/** English formulation of Fact X as reported in the summary (Req 8.1). */
const FACT_X_STATEMENT = 'The exact disputed transaction amount';

/** English gap reason when Fact X is unconfirmed (Req 5.1 sample). */
const FACT_X_REASON = 'Fact not confirmed by any selected material';

/** English requested-material fields (Req 5.2 samples). */
const REQUESTED_MAT_003 = {
    materialId: 'mat-003',
    materialTitle: 'Payment statement',
    why: 'Required to confirm the disputed transaction date',
} as const;

/** Case identifier of the demo scenario. */
const CASE_ID = 'CR-2024-0315';

/** Deterministic timestamp for both mock model outputs. */
const RUN_TIMESTAMP = '2024-03-15T10:30:00.000Z';

// ─── Test doubles (reuse of the property-test mock patterns) ──────────────────

/**
 * Facts the deterministic model can extract from mat-001 / mat-002 —
 * always safe to confirm because their sourceIds are in scope in both runs.
 */
const RUN1_AND_RUN2_FACTS = [
    { fact: 'The customer filed the dispute claim on 2024-03-15', sourceId: 'mat-001' },
    { fact: 'Support opened ticket TKT-98821 on 2024-03-12', sourceId: 'mat-002' },
];

/**
 * Deterministic model mock for the case review handler.
 *
 * Mirrors the real `BedrockService.invokeCaseReview` contract:
 * 1. Fire the `onModelInput` interceptor with the EXACT captured input
 *    (systemPrompt + messages + contextDocs) BEFORE "dispatching" to Bedrock
 *    (Req 7.1, 7.3 — the inspection point).
 * 2. Derive the response from the captured boundary: the model can only
 *    confirm Fact X when `mat-003` content is present in `contextDocs`.
 *
 * This makes the mock deterministic AND boundary-faithful: it cannot leak
 * or confirm knowledge it was never given.
 */
class DeterministicModelMock {
    /** Every captured model input, in invocation order (one per run). */
    readonly capturedInputs: CapturedModelInput[] = [];

    /**
     * Inspectors registered by the test; fired with the exact input
     * immediately before the (simulated) Bedrock dispatch.
     */
    readonly onModelInputInspectors: Array<(input: CapturedModelInput) => void> = [];

    async invokeCaseReview(params: {
        bounded: BoundedModelInput;
        onModelInput?: (input: CapturedModelInput) => void;
    }): Promise<string> {
        const captured: CapturedModelInput = {
            systemPrompt: params.bounded.systemPrompt,
            messages: params.bounded.messages,
            contextDocs: params.bounded.contextDocs,
        };
        this.capturedInputs.push(captured);

        // Req 7.3: interceptor fires with the exact input, before dispatch.
        if (params.onModelInput) {
            params.onModelInput(captured);
        }
        for (const inspector of this.onModelInputInspectors) {
            inspector(captured);
        }

        return this.respondTo(captured);
    }

    /**
     * Derives the raw model output from the captured boundary:
     * - If mat-003 content is inside `contextDocs` (run 2), Fact X is
     *   confirmed with `sourceId: 'mat-003'` (Req 8.3, 6.2).
     * - Otherwise (run 1), Fact X is unconfirmed and mat-003 is requested
     *   (Req 8.2, 5.1, 5.2).
     */
    private respondTo(input: CapturedModelInput): string {
        const hasPaymentStatement = input.contextDocs.some(
            (doc) => doc.materialId === 'mat-003' && doc.content.includes(FACT_X_PROBE),
        );

        const summary: CaseSummary = hasPaymentStatement
            ? {
                caseId: CASE_ID,
                facts: [
                    ...RUN1_AND_RUN2_FACTS,
                    { fact: `${FACT_X_STATEMENT}: $247.50`, sourceId: 'mat-003' },
                ],
                unconfirmed: [],
                requested: [],
                timestamp: RUN_TIMESTAMP,
            }
            : {
                caseId: CASE_ID,
                facts: RUN1_AND_RUN2_FACTS,
                unconfirmed: [{ fact: FACT_X_STATEMENT, reason: FACT_X_REASON }],
                requested: [REQUESTED_MAT_003],
                timestamp: RUN_TIMESTAMP,
            };

        return JSON.stringify(summary);
    }
}

/**
 * Stateful memory mock: appends persist, so the second run receives the
 * first run's conversation turn as case history (Req 3.1, 6.1 — explicit
 * re-run of the same case accumulates history under `case:{caseId}`).
 */
class StatefulMemoryMock {
    readonly getCalls: string[] = [];
    readonly appendCalls: Array<{ key: string; turn: ConversationTurn }> = [];
    private readonly store = new Map<string, ConversationMessage[]>();

    async get(key: string): Promise<ConversationMessage[]> {
        this.getCalls.push(key);
        return this.store.get(key) ?? [];
    }

    async append(key: string, turn: ConversationTurn): Promise<void> {
        this.appendCalls.push({ key, turn });
        const existing = this.store.get(key) ?? [];
        existing.push(
            { role: 'user', content: turn.user, timestamp: RUN_TIMESTAMP },
            { role: 'assistant', content: turn.assistant, timestamp: RUN_TIMESTAMP },
        );
        this.store.set(key, existing);
    }
}

/**
 * Search mock: OpenSearch is treated as unavailable — returns [] (the real
 * service's graceful-degradation contract, Req 9.4). The boundary then falls
 * back to the registry content of the selected materials, which is exactly
 * what the demo scenario exercises.
 */
class UnavailableSearchMock {
    readonly knnCalls: Array<{ query: string; k: number; materialIds: string[] }> = [];

    async knnForMaterials(
        query: string,
        k: number,
        materialIds: string[],
    ): Promise<RelevantDocument[]> {
        this.knnCalls.push({ query, k, materialIds });
        return [];
    }
}

// ─── Event / context construction ──────────────────────────────────────────────

/** Builds an API Gateway-style Lambda event with runtime-injected ties. */
function createEvent(
    body: unknown,
    ties: Record<string, unknown>,
): APIGatewayProxyEvent & Record<string, unknown> {
    return {
        body: typeof body === 'string' ? body : JSON.stringify(body),
        headers: {},
        multiValueHeaders: {},
        httpMethod: 'POST',
        isBase64Encoded: false,
        path: '/cases/review',
        pathParameters: null,
        queryStringParameters: null,
        multiValueQueryStringParameters: null,
        stageVariables: null,
        requestContext: {} as APIGatewayProxyEvent['requestContext'],
        resource: '/cases/review',
        ties,
        snapshot: {},
    };
}

/** Creates a mock Lambda context (unused by the handler, required by signature). */
function createContext(): Context {
    return {
        callbackWaitsForEmptyEventLoop: false,
        functionName: 'case-review-handler',
        functionVersion: '1',
        invokedFunctionArn: 'arn:aws:lambda:us-east-1:123456789:function:case-review-handler',
        memoryLimitInMB: '128',
        awsRequestId: 'demo-request-id',
        logGroupName: '/aws/lambda/case-review-handler',
        logStreamName: 'demo-log-stream',
        getRemainingTimeInMillis: () => 30000,
        done: () => { },
        fail: () => { },
        succeed: () => { },
    };
}

/** The demo scenario's per-run orchestration context: one shared mock set. */
interface DemoHarness {
    bedrock: DeterministicModelMock;
    memory: StatefulMemoryMock;
    search: UnavailableSearchMock;
    materials: MaterialRegistry;
    runReview: (materialIds: string[]) => Promise<{
        statusCode: number;
        body: Record<string, unknown>;
    }>;
}

/**
 * Assembles the demo harness: the real handler, a fresh material registry
 * seeded with the demo fixture, and the three deterministic service mocks.
 * A single harness instance is shared by both runs so memory state persists.
 */
function createDemoHarness(): DemoHarness {
    const bedrock = new DeterministicModelMock();
    const memory = new StatefulMemoryMock();
    const search = new UnavailableSearchMock();
    const materials = new MaterialRegistry();

    const ties = { bedrock, memory, search, materials, snapshot: {} };

    return {
        bedrock,
        memory,
        search,
        materials,
        runReview: async (materialIds: string[]) => {
            const result = (await caseReviewHandler.handler(
                createEvent(
                    { caseId: CASE_ID, message: CASE_PROMPT, materialIds },
                    ties,
                ) as never,
                createContext(),
            )) as { statusCode: number; body: string };
            return { statusCode: result.statusCode, body: JSON.parse(result.body) };
        },
    };
}

// ─── P1 / P2 assertion helpers ────────────────────────────────────────────────

/** Concatenates every text surface of a captured model input for substring checks. */
function allTextSurfaces(input: CapturedModelInput): string[] {
    return [
        input.systemPrompt,
        ...input.messages.map((m) => m.content),
        ...input.contextDocs.map((d) => `${d.materialId}\n${d.content}`),
    ];
}

/**
 * P1 (boundary isolation) for a captured input: the content of every
 * out-of-scope registry material is absent from all captured fields.
 */
function assertBoundaryIsolation(input: CapturedModelInput, selectedMaterialIds: string[]): void {
    const selected = new Set(selectedMaterialIds);
    const surfaces = allTextSurfaces(input);

    for (const material of DEMO_MATERIALS) {
        if (selected.has(material.materialId)) {
            continue; // in scope — content is allowed
        }
        for (const surface of surfaces) {
            expect(surface.includes(material.content)).toBe(false);
            expect(surface.includes(FACT_X_PROBE)).toBe(false);
        }
    }

    // Positive control: every selected material is present in contextDocs.
    const contextIds = input.contextDocs.map((d) => d.materialId);
    for (const id of selectedMaterialIds) {
        expect(contextIds).toContain(id);
    }
}

/** P2 (provenance) for a summary: every facts[].sourceId ∈ selected materialIds. */
function assertProvenance(summary: Record<string, unknown>, selectedMaterialIds: string[]): void {
    const selected = new Set(selectedMaterialIds);
    const facts = (summary['facts'] as Array<{ fact: string; sourceId: string }>) ?? [];
    expect(facts.length).toBeGreaterThan(0);
    for (const fact of facts) {
        expect(selected.has(fact.sourceId)).toBe(true);
    }
}

/** Finds a fact by substring in a summary's facts[] / unconfirmed[]. */
function findBySubstring<T extends { fact: string }>(
    entries: T[],
    substring: string,
): T | undefined {
    return entries.find((entry) => entry.fact.includes(substring));
}

// ─── Demo scenario (Req 8, steps 1–5) ─────────────────────────────────────────

describe('Demo Scenario — bounded case review in two runs (Req 8)', () => {
    it('reproduces steps 1–5: 2 of 3 materials → unconfirmed + requested; add mat-003 → Fact X confirmed; boundary proven on captured model inputs', async () => {
        const harness = createDemoHarness();

        // ── Step 1: fixture invariants (Req 8.1) ─────────────────────────────
        // One claim, three materials; Fact X confirmed only by mat-003.
        expect(DEMO_MATERIALS).toHaveLength(3);
        const mat003 = DEMO_MATERIALS.find((m) => m.materialId === 'mat-003');
        const mat001 = DEMO_MATERIALS.find((m) => m.materialId === 'mat-001');
        const mat002 = DEMO_MATERIALS.find((m) => m.materialId === 'mat-002');
        expect(mat003?.content.includes(FACT_X_PROBE)).toBe(true);
        expect(mat001?.content.includes(FACT_X_PROBE)).toBe(false);
        expect(mat002?.content.includes(FACT_X_PROBE)).toBe(false);
        // The intake claim itself does not disclose the exact amount.
        expect(CASE_PROMPT.includes(FACT_X_PROBE)).toBe(false);

        // ── Step 2: caseworker selects [mat-001, mat-002] and runs the review ─
        // Inspection runs through the onModelInput capture point (Req 7.1, 7.3).
        const run1Inputs: CapturedModelInput[] = [];
        harness.bedrock.onModelInputInspectors.push((input) => run1Inputs.push(input));

        const run1 = await harness.runReview(['mat-001', 'mat-002']);

        expect(run1.statusCode).toBe(200);
        expect(run1Inputs).toHaveLength(1);
        const run1Input = run1Inputs[0];

        // P1 — boundary isolation in run 1 (Req 8.4, 6.2):
        // mat-003 is out of scope; its content is absent from EVERY captured
        // field: systemPrompt, messages, and contextDocs.
        assertBoundaryIsolation(run1Input, ['mat-001', 'mat-002']);
        for (const surface of allTextSurfaces(run1Input)) {
            expect(surface.includes(mat003!.content)).toBe(false);
            expect(surface.includes(FACT_X_PROBE)).toBe(false);
        }
        expect(run1Input.contextDocs.map((d) => d.materialId)).toEqual(['mat-001', 'mat-002']);

        // ── Step 3: summary of run 1 (Req 8.2, 5.1, 5.2) ─────────────────────
        const run1Facts = (run1.body['facts'] as Array<{ fact: string; sourceId: string }>) ?? [];
        const run1Unconfirmed = (run1.body['unconfirmed'] as Array<{ fact: string; reason: string }>) ?? [];
        const run1Requested = (run1.body['requested'] as Array<{
            materialId: string;
            materialTitle: string;
            why: string;
        }>) ?? [];

        // P2 — provenance: every confirmed fact cites a selected material (Req 5.4).
        assertProvenance(run1.body, ['mat-001', 'mat-002']);
        expect(run1Facts.map((f) => f.sourceId).sort()).toEqual(['mat-001', 'mat-002']);

        // Fact X is unconfirmed with the English gap reason (Req 5.1).
        const factXUnconfirmed = findBySubstring(run1Unconfirmed, FACT_X_STATEMENT);
        expect(factXUnconfirmed).toBeDefined();
        expect(factXUnconfirmed!.fact).toContain(FACT_X_STATEMENT);
        expect(factXUnconfirmed!.reason).toBe(FACT_X_REASON);

        // The third material is requested with English title and why (Req 5.2).
        expect(run1Requested).toHaveLength(1);
        expect(run1Requested[0]).toEqual(REQUESTED_MAT_003);

        // The turn was persisted under the case key (Req 3.1 context for run 2).
        expect(harness.memory.appendCalls.map((c) => c.key)).toEqual([`case:${CASE_ID}`]);

        // ── Step 4: caseworker explicitly adds mat-003 and re-runs (Req 6.1) ─
        const run2Inputs: CapturedModelInput[] = [];
        harness.bedrock.onModelInputInspectors.push((input) => run2Inputs.push(input));

        const run2 = await harness.runReview(['mat-001', 'mat-002', 'mat-003']);

        expect(run2.statusCode).toBe(200);
        expect(run2Inputs).toHaveLength(1);
        const run2Input = run2Inputs[0];

        // P1 — with all three selected there is no out-of-scope registry material;
        // the boundary now legitimately contains mat-003 content (Req 8.4, 6.1).
        assertBoundaryIsolation(run2Input, ['mat-001', 'mat-002', 'mat-003']);
        const mat003Doc = run2Input.contextDocs.find((d) => d.materialId === 'mat-003');
        expect(mat003Doc?.content.includes(FACT_X_PROBE)).toBe(true);
        expect(run2Input.contextDocs.map((d) => d.materialId)).toEqual([
            'mat-001',
            'mat-002',
            'mat-003',
        ]);

        // Composition change only through the explicit materialIds parameter:
        // the first run's input is unchanged and unaffected (P4, Req 6.2).
        expect(run1Input.contextDocs.map((d) => d.materialId)).toEqual(['mat-001', 'mat-002']);

        // The second run received the first run's turn as case history (Req 3.1, 6.1).
        expect(harness.memory.getCalls).toEqual([`case:${CASE_ID}`, `case:${CASE_ID}`]);
        const run2MessageContents = run2Input.messages.map((m) => m.content);
        expect(run2MessageContents).toContain(CASE_PROMPT);

        // ── Step 5: summary of run 2 (Req 8.3, 6.2) ──────────────────────────
        const run2Facts = (run2.body['facts'] as Array<{ fact: string; sourceId: string }>) ?? [];
        const run2Unconfirmed = (run2.body['unconfirmed'] as Array<{ fact: string; reason: string }>) ?? [];
        const run2Requested = (run2.body['requested'] as Array<unknown>) ?? [];

        // P2 — provenance across the expanded selection (Req 5.4).
        assertProvenance(run2.body, ['mat-001', 'mat-002', 'mat-003']);

        // Fact X is now confirmed with sourceId 'mat-003' (Req 8.3, 6.2).
        const factX = run2Facts.find((f) => f.fact.includes(FACT_X_STATEMENT));
        expect(factX).toBeDefined();
        expect(factX!.fact).toContain('$247.50');
        expect(factX!.sourceId).toBe('mat-003');

        // No gap remains: nothing unconfirmed, nothing requested (Req 5.1 → 5.4).
        expect(findBySubstring(run2Unconfirmed, FACT_X_STATEMENT)).toBeUndefined();
        expect(run2Requested).toHaveLength(0);

        // Both turns are persisted under the same case key.
        expect(harness.memory.appendCalls).toHaveLength(2);
        expect(harness.memory.appendCalls.every((c) => c.key === `case:${CASE_ID}`)).toBe(true);

        // OpenSearch was unavailable in both runs — graceful degradation (Req 9.4).
        expect(harness.search.knnCalls).toHaveLength(2);
    });
});
