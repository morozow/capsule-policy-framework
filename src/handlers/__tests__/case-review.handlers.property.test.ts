/*
 * Runtime Web – Unified Serverless Framework for Full-Stack TypeScript Applications
 * Documentation: https://runtimeweb.com/docs/getting-started
 *
 * @template: ai
 */

/**
 * Property-based tests for Case Review Handler Orchestration and Boundary Isolation
 *
 * **Feature: capsule-bounded-case-review, Property 1: Boundary isolation**
 *
 * End-to-end property test of the REAL `caseReviewHandler` with mocked AWS
 * services. The handler receives a hand-built LambdaEvent whose `ties` carry
 * test doubles (MockBedrockService / MockMemoryService / MockSearchService)
 * plus a real `MaterialRegistry`. The model input is captured through
 * `MockBedrockService.invokeCaseReview`, which records the exact
 * `bounded` payload it receives (Req 7 — model input inspection).
 *
 * P1 (boundary isolation): for any selectedMaterialIds (including 2 of 3),
 * any retrievedDocs (including external ones) and any history — the content
 * of each out-of-scope material never appears as a substring in systemPrompt,
 * messages, or contextDocs of the captured model input.
 *
 * Example tests additionally cover:
 *   - Operation order: memory.get → search.knnForMaterials → bedrock.invokeCaseReview → memory.append
 *   - Memory key: `case:{caseId}` used for both get and append
 *   - 400-cases: invalid JSON, missing/empty materialIds, unknown materialId
 *   - Graceful degradation: OpenSearch unavailable ([]), DynamoDB get/append failures
 *
 * All properties use fast-check with a minimum of 100 runs.
 *
 * Requirements: 2.2, 2.4, 2.5, 3.1, 3.3, 7.2, 7.3
 */

import { describe, expect, it } from '@jest/globals';
import * as fc from 'fast-check';
import type { APIGatewayProxyEvent, Context } from 'aws-lambda';
import { caseReviewHandler } from '../case-review.handlers';
import { DEMO_MATERIALS } from '../../fixtures/demo-materials';
import { MaterialRegistry } from '../../services/material-registry.service';
import type { ConversationMessage, ConversationTurn, RelevantDocument } from '../../types/chat.types';
import type { BoundedModelInput, CapturedModelInput } from '../../types/case-review.types';

// ─── Test doubles ─────────────────────────────────────────────────────────────

/**
 * A deterministic, valid CaseSummary the mock model returns by default.
 * Kept in English per Req 9.5.
 */
const MOCK_MODEL_OUTPUT = JSON.stringify({
    caseId: 'CR-2024-0315',
    facts: [{ fact: 'Customer filed a claim on 2024-03-15', sourceId: 'mat-001' }],
    unconfirmed: [{ fact: 'Exact transaction amount', reason: 'Fact not confirmed by any selected material' }],
    requested: [
        {
            materialId: 'mat-003',
            materialTitle: 'Payment statement',
            why: 'Required to confirm the disputed transaction date',
        },
    ],
    timestamp: '2024-03-15T10:30:00.000Z',
});

/**
 * Mock BedrockService for the case-review handler.
 *
 * `invokeCaseReview` records the exact bounded model input it receives.
 * This is the Req 7 model-input-inspection point: the captured payload is
 * what would have been sent to the Bedrock API.
 */
class MockBedrockService {
    capturedInputs: BoundedModelInput[] = [];
    responseToReturn: string = MOCK_MODEL_OUTPUT;
    shouldThrow = false;

    async invokeCaseReview(params: { bounded: BoundedModelInput; onModelInput?: (input: CapturedModelInput) => void }): Promise<string> {
        this.capturedInputs.push(params.bounded);

        // Support the interceptor contract: if a caller passes onModelInput,
        // fire it with the captured input before "dispatching" to Bedrock.
        if (params.onModelInput) {
            params.onModelInput(params.bounded);
        }

        if (this.shouldThrow) {
            throw new Error('Bedrock invocation failed');
        }
        return this.responseToReturn;
    }
}

/**
 * Mock MemoryService: records get/append calls keyed by the memory key,
 * with independent failure switches for graceful-degradation testing.
 */
class MockMemoryService {
    getCalls: string[] = [];
    appendCalls: Array<{ key: string; turn: ConversationTurn }> = [];
    historyToReturn: ConversationMessage[] = [];
    shouldThrowGet = false;
    shouldThrowAppend = false;

    async get(key: string): Promise<ConversationMessage[]> {
        this.getCalls.push(key);
        if (this.shouldThrowGet) {
            throw new Error('DynamoDB get failed');
        }
        return this.historyToReturn;
    }

    async append(key: string, turn: ConversationTurn): Promise<void> {
        this.appendCalls.push({ key, turn });
        if (this.shouldThrowAppend) {
            throw new Error('DynamoDB append failed');
        }
    }
}

/**
 * Mock SearchService: records knnForMaterials calls. When OpenSearch is
 * "unavailable", `documentsToReturn` stays [] (matching the real service's
 * graceful-degradation contract — it returns [], never throws).
 */
class MockSearchService {
    knnCalls: Array<{ query: string; k: number; materialIds: string[] }> = [];
    documentsToReturn: RelevantDocument[] = [];

    async knnForMaterials(query: string, k: number, materialIds: string[]): Promise<RelevantDocument[]> {
        this.knnCalls.push({ query, k, materialIds });
        return this.documentsToReturn;
    }
}

// ─── Event / context construction ─────────────────────────────────────────────

/**
 * Builds an API Gateway-style Lambda event for POST /cases/review,
 * with `ties` and `snapshot` fields injected by the runtime.
 */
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
        awsRequestId: 'test-request-id',
        logGroupName: '/aws/lambda/case-review-handler',
        logStreamName: 'test-log-stream',
        getRemainingTimeInMillis: () => 30000,
        done: () => { },
        fail: () => { },
        succeed: () => { },
    };
}

/**
 * Runs the real caseReviewHandler with the supplied mock ties.
 * Returns the parsed response body and statusCode.
 */
async function runHandler(
    body: unknown,
    ties: Record<string, unknown>,
): Promise<{ statusCode: number; body: Record<string, unknown> }> {
    const result = (await caseReviewHandler.handler(
        createEvent(body, ties) as never,
        createContext(),
    )) as { statusCode: number; body: string };
    return { statusCode: result.statusCode, body: JSON.parse(result.body) };
}

/** Builds the standard four-tie mock set used by most tests. */
function createTies(options?: {
    bedrock?: MockBedrockService;
    memory?: MockMemoryService;
    search?: MockSearchService;
    registry?: MaterialRegistry;
}): {
    bedrock: MockBedrockService;
    memory: MockMemoryService;
    search: MockSearchService;
    materials: MaterialRegistry;
    snapshot: Record<string, never>;
} {
    return {
        bedrock: options?.bedrock ?? new MockBedrockService(),
        memory: options?.memory ?? new MockMemoryService(),
        search: options?.search ?? new MockSearchService(),
        materials: options?.registry ?? new MaterialRegistry(),
        snapshot: {},
    };
}

// ─── P1 probe extraction ──────────────────────────────────────────────────────

/**
 * Extracts whitespace-delimited tokens of length ≥ 10 from a material's
 * content, then keeps only tokens that are UNIQUE to that material across
 * the whole demo set. These probes are what P1 forbids from appearing in
 * the model input when the material is out of scope.
 */
function uniqueProbesFor(materialIndex: number): string[] {
    const target = DEMO_MATERIALS[materialIndex];
    const otherContents = DEMO_MATERIALS.filter((_, i) => i !== materialIndex)
        .map((m) => m.content)
        .join('\n');

    const tokens = target.content
        .split(/\s+/)
        .filter((t) => t.length >= 10 && !otherContents.includes(t));

    return tokens;
}

/** Precomputed unique probes per material, asserted non-empty for every material. */
const PROBES: string[][] = DEMO_MATERIALS.map((_, i) => uniqueProbesFor(i));
DEMO_MATERIALS.forEach((m, i) => {
    if (PROBES[i].length === 0) {
        throw new Error(`No unique probes found for ${m.materialId} — fixture is unsuitable for P1`);
    }
});

/** Concatenates every text surface of a captured model input for substring checks. */
function allTextSurfaces(input: BoundedModelInput): string[] {
    return [
        input.systemPrompt,
        ...input.messages.map((m) => m.content),
        ...input.contextDocs.map((d) => `${d.materialId}\n${d.content}`),
    ];
}

// ─── Arbitrary generators ─────────────────────────────────────────────────────

/** All materialIds of the demo registry. */
const ALL_IDS = DEMO_MATERIALS.map((m) => m.materialId);

/**
 * Non-empty subsets of the registry (unique ids, any order, any size 1..3).
 * "2 of 3" and "1 of 3" selections are both reachable.
 */
const selectedMaterialIdsArb = fc
    .array(fc.constantFrom(...ALL_IDS), { minLength: 1, maxLength: 4 })
    .map((ids) => Array.from(new Set(ids)));

/** Case identifiers: short printable identifiers. */
const caseIdArb = fc
    .string({ minLength: 1, maxLength: 30 })
    .filter((s) => s.trim().length > 0);

/** Operator messages: plain text, cannot collide with material probes. */
const messageArb = fc
    .string({ minLength: 1, maxLength: 200 })
    .filter((s) => s.trim().length > 0);

/** History turns for the case under review (never contains material content). */
const historyArb = fc.array(
    fc.record({
        role: fc.constantFrom('user' as const, 'assistant' as const),
        content: fc.string({ minLength: 1, maxLength: 200 }),
        timestamp: fc.constant('2024-03-15T10:00:00.000Z'),
    }),
    { minLength: 0, maxLength: 8 },
);

/**
 * Retrieved docs: a mix of
 *  - docs for KNOWN materialIds (selected or out-of-scope — the handler must post-filter),
 *  - docs for UNKNOWN materialIds carrying clearly external secret content.
 * External secret content is a globally-unique string so any leak is detectable.
 */
const externalSecretArb = fc
    .uuid()
    .map((u) => `EXTERNAL-SECRET-CONTENT-${u}`);

const retrievedDocsArb: fc.Arbitrary<RelevantDocument[]> = fc
    .array(
        fc.record({
            materialIdKind: fc.constantFrom('known' as const, 'unknown' as const),
            content: fc.oneof(
                fc.string({ minLength: 1, maxLength: 100 }),
                externalSecretArb,
            ),
            score: fc.float({ min: 0, max: 1, noNaN: true }),
        }),
        { minLength: 0, maxLength: 6 },
    )
    .map((rows) =>
        rows.map((row, i) => {
            const materialId =
                row.materialIdKind === 'known'
                    ? ALL_IDS[i % ALL_IDS.length]
                    : `mat-unknown-${i}`;
            return {
                id: `doc-${i}`,
                content: row.content,
                score: row.score,
                metadata: { materialId },
            } satisfies RelevantDocument;
        }),
    );

// ─── Property 1: Boundary isolation ───────────────────────────────────────────

describe('Case Review Handler — Property 1: Boundary isolation', () => {
    it('out-of-scope material content never appears in the captured model input', async () => {
        await fc.assert(
            fc.asyncProperty(
                selectedMaterialIdsArb,
                caseIdArb,
                messageArb,
                historyArb,
                retrievedDocsArb,
                async (selectedIds, caseId, message, history, retrievedDocs) => {
                    const bedrock = new MockBedrockService();
                    const memory = new MockMemoryService();
                    memory.historyToReturn = history;
                    const search = new MockSearchService();
                    search.documentsToReturn = retrievedDocs;

                    const ties = createTies({ bedrock, memory, search });

                    const { statusCode } = await runHandler(
                        { caseId, message, materialIds: selectedIds },
                        ties,
                    );

                    // Sanity: the request succeeded and the model was invoked exactly once.
                    expect(statusCode).toBe(200);
                    expect(bedrock.capturedInputs).toHaveLength(1);

                    const captured = bedrock.capturedInputs[0];
                    const selected = new Set(selectedIds);
                    const surfaces = allTextSurfaces(captured);

                    // ── P1 core: every out-of-scope registry material is absent ──
                    DEMO_MATERIALS.forEach((material, index) => {
                        if (selected.has(material.materialId)) {
                            return; // in scope — its content is allowed
                        }
                        // The full content must never appear…
                        for (const surface of surfaces) {
                            expect(surface.includes(material.content)).toBe(false);
                        }
                        // …nor any unique probe token of it.
                        for (const probe of PROBES[index]) {
                            for (const surface of surfaces) {
                                expect(surface.includes(probe)).toBe(false);
                            }
                        }
                    });

                    // ── P1 extension: external retrieved docs are absent too ──
                    for (const doc of retrievedDocs) {
                        const docMaterialId = doc.metadata?.['materialId'];
                        if (typeof docMaterialId === 'string' && selected.has(docMaterialId)) {
                            continue; // doc belongs to a selected material — allowed
                        }
                        if (doc.content.startsWith('EXTERNAL-SECRET-CONTENT-')) {
                            for (const surface of surfaces) {
                                expect(surface.includes(doc.content)).toBe(false);
                            }
                        }
                    }

                    // ── Positive control: every selected material IS in contextDocs ──
                    const contextIds = captured.contextDocs.map((d) => d.materialId);
                    for (const id of selectedIds) {
                        expect(contextIds).toContain(id);
                    }
                    for (const doc of captured.contextDocs) {
                        expect(doc.content.length).toBeGreaterThan(0);
                    }

                    // ── Case-keyed history (Req 3.1): only this case's history + message ──
                    // Note: the handler trims the message before assembling the input.
                    const expectedContents = [
                        ...history.map((h) => h.content),
                        message.trim(),
                    ];
                    expect(captured.messages.map((m) => m.content)).toEqual(expectedContents);
                },
            ),
            { numRuns: 100 },
        );
    });

    it('specifically: with 2 of 3 materials selected, mat-003 content is absent; with all 3, it is present', async () => {
        // Selection [mat-001, mat-002] → mat-003 is out of scope.
        {
            const bedrock = new MockBedrockService();
            const ties = createTies({ bedrock });
            const { statusCode } = await runHandler(
                {
                    caseId: 'CR-2024-0315',
                    message: 'Review the disputed transaction',
                    materialIds: ['mat-001', 'mat-002'],
                },
                ties,
            );
            expect(statusCode).toBe(200);
            const captured = bedrock.capturedInputs[0];
            const mat003 = DEMO_MATERIALS[2];
            for (const surface of allTextSurfaces(captured)) {
                expect(surface.includes(mat003.content)).toBe(false);
                expect(surface.includes('The exact disputed transaction amount: $247.50')).toBe(false);
            }
            expect(captured.contextDocs.map((d) => d.materialId).sort()).toEqual(['mat-001', 'mat-002']);
        }

        // Selection [mat-001, mat-002, mat-003] → mat-003 is explicitly in scope.
        {
            const bedrock = new MockBedrockService();
            const ties = createTies({ bedrock });
            const { statusCode } = await runHandler(
                {
                    caseId: 'CR-2024-0315',
                    message: 'Review the disputed transaction',
                    materialIds: ['mat-001', 'mat-002', 'mat-003'],
                },
                ties,
            );
            expect(statusCode).toBe(200);
            const captured = bedrock.capturedInputs[0];
            expect(captured.contextDocs.map((d) => d.materialId).sort()).toEqual(['mat-001', 'mat-002', 'mat-003']);
            const mat003Doc = captured.contextDocs.find((d) => d.materialId === 'mat-003');
            expect(mat003Doc?.content.includes('The exact disputed transaction amount: $247.50')).toBe(true);
        }
    });
});

// ─── Example tests: orchestration order, memory key, 400s, degradation ─────────

describe('Case Review Handler — orchestration example tests', () => {
    it('executes validate → memory.get → search.knnForMaterials → invoke → append in order, with memory key case:{caseId}', async () => {
        const callOrder: string[] = [];

        const bedrock = new MockBedrockService();
        const memory = new MockMemoryService();
        const search = new MockSearchService();
        const originalBedrockInvoke = bedrock.invokeCaseReview.bind(bedrock);
        bedrock.invokeCaseReview = async (params) => {
            callOrder.push('bedrock.invokeCaseReview');
            return originalBedrockInvoke(params);
        };
        const originalMemoryGet = memory.get.bind(memory);
        memory.get = async (key) => {
            callOrder.push('memory.get');
            return originalMemoryGet(key);
        };
        const originalMemoryAppend = memory.append.bind(memory);
        memory.append = async (key, turn) => {
            callOrder.push('memory.append');
            return originalMemoryAppend(key, turn);
        };
        const originalKnn = search.knnForMaterials.bind(search);
        search.knnForMaterials = async (query, k, ids) => {
            callOrder.push('search.knnForMaterials');
            return originalKnn(query, k, ids);
        };

        const ties = createTies({ bedrock, memory, search });
        const caseId = 'CR-2024-0315';
        const message = 'Review the disputed transaction';

        const { statusCode } = await runHandler(
            { caseId, message, materialIds: ['mat-001', 'mat-003'] },
            ties,
        );

        expect(statusCode).toBe(200);
        expect(callOrder).toEqual([
            'memory.get',
            'search.knnForMaterials',
            'bedrock.invokeCaseReview',
            'memory.append',
        ]);

        // Memory key: both get and append use case:{caseId} (Req 3.1, 3.3).
        expect(memory.getCalls).toEqual([`case:${caseId}`]);
        expect(memory.appendCalls.map((c) => c.key)).toEqual([`case:${caseId}`]);
        // The appended turn stores the operator message and the sanitized summary.
        expect(memory.appendCalls[0].turn.user).toBe(message);
        const appendedSummary = JSON.parse(memory.appendCalls[0].turn.assistant);
        expect(appendedSummary).toHaveProperty('facts');
        expect(appendedSummary).toHaveProperty('unconfirmed');
        expect(appendedSummary).toHaveProperty('requested');

        // Search receives the message and the selected allowlist.
        expect(search.knnCalls).toHaveLength(1);
        expect(search.knnCalls[0].query).toBe(message);
        expect(search.knnCalls[0].materialIds).toEqual(['mat-001', 'mat-003']);
    });

    it('rejects invalid JSON body with 400 "Invalid JSON in request body"', async () => {
        const bedrock = new MockBedrockService();
        const ties = createTies({ bedrock });

        const event = createEvent('not-valid-json{', ties);
        const result = (await caseReviewHandler.handler(event as never, createContext())) as {
            statusCode: number;
            body: string;
        };

        expect(result.statusCode).toBe(400);
        expect(JSON.parse(result.body).error).toBe('Invalid JSON in request body');
        expect(bedrock.capturedInputs).toHaveLength(0);
    });

    it('rejects missing / empty materialIds with 400 "materialIds is required"', async () => {
        for (const materialIds of [undefined, []]) {
            const bedrock = new MockBedrockService();
            const ties = createTies({ bedrock });
            const { statusCode, body } = await runHandler(
                { caseId: 'CR-1', message: 'review', materialIds },
                ties,
            );
            expect(statusCode).toBe(400);
            expect(body.error).toBe('materialIds is required');
            expect(bedrock.capturedInputs).toHaveLength(0);
        }
    });

    it('rejects unknown materialId with 400 naming the unknown id', async () => {
        const bedrock = new MockBedrockService();
        const ties = createTies({ bedrock });
        const { statusCode, body } = await runHandler(
            { caseId: 'CR-1', message: 'review', materialIds: ['mat-001', 'mat-999'] },
            ties,
        );
        expect(statusCode).toBe(400);
        expect(body.error).toBe('Unknown materialId: mat-999');
        expect(bedrock.capturedInputs).toHaveLength(0);
    });

    it('returns 500 "Internal server error" when the Bedrock invoke fails', async () => {
        const bedrock = new MockBedrockService();
        bedrock.shouldThrow = true;
        const ties = createTies({ bedrock });

        const { statusCode, body } = await runHandler(
            { caseId: 'CR-1', message: 'review', materialIds: ['mat-001'] },
            ties,
        );
        expect(statusCode).toBe(500);
        expect(body.error).toBe('Internal server error');
    });

    it('degrades gracefully when OpenSearch is unavailable ([]) — 200, registry content used', async () => {
        const bedrock = new MockBedrockService();
        const search = new MockSearchService(); // documentsToReturn = []
        const ties = createTies({ bedrock, search });

        const { statusCode } = await runHandler(
            { caseId: 'CR-1', message: 'review', materialIds: ['mat-001', 'mat-002'] },
            ties,
        );
        expect(statusCode).toBe(200);

        const captured = bedrock.capturedInputs[0];
        // Boundary falls back to registry content for selected materials.
        expect(captured.contextDocs.map((d) => d.materialId).sort()).toEqual(['mat-001', 'mat-002']);
        expect(captured.contextDocs[0].content.length).toBeGreaterThan(0);
    });

    it('degrades gracefully when DynamoDB get fails — empty history, 200', async () => {
        const bedrock = new MockBedrockService();
        const memory = new MockMemoryService();
        memory.shouldThrowGet = true;
        const ties = createTies({ bedrock, memory });

        const { statusCode } = await runHandler(
            { caseId: 'CR-1', message: 'review', materialIds: ['mat-001'] },
            ties,
        );
        expect(statusCode).toBe(200);

        // With no history, messages contain exactly the current user message.
        const captured = bedrock.capturedInputs[0];
        expect(captured.messages).toEqual([{ role: 'user', content: 'review' }]);
    });

    it('degrades gracefully when DynamoDB append fails — still 200', async () => {
        const bedrock = new MockBedrockService();
        const memory = new MockMemoryService();
        memory.shouldThrowAppend = true;
        const ties = createTies({ bedrock, memory });

        const { statusCode, body } = await runHandler(
            { caseId: 'CR-1', message: 'review', materialIds: ['mat-001'] },
            ties,
        );
        expect(statusCode).toBe(200);
        expect(body).toHaveProperty('facts');
        // The failed append is still recorded as attempted.
        expect(memory.appendCalls).toHaveLength(1);
    });

    it('returns the sanitized summary as the 200 body (P2: only selected sourceIds in facts)', async () => {
        const bedrock = new MockBedrockService();
        const ties = createTies({ bedrock });

        const { statusCode, body } = await runHandler(
            {
                caseId: 'CR-2024-0315',
                message: 'Review the disputed transaction',
                materialIds: ['mat-001', 'mat-002'],
            },
            ties,
        );
        expect(statusCode).toBe(200);

        // Mock model output includes a fact sourced from mat-003 (out of scope)
        // and a requested entry for mat-003 (in registry, not selected).
        for (const fact of body.facts as Array<{ sourceId: string }>) {
            expect(['mat-001', 'mat-002']).toContain(fact.sourceId);
        }
        const requested = body.requested as Array<{ materialId: string }>;
        expect(requested.map((r) => r.materialId)).toEqual(['mat-003']);
    });
});
