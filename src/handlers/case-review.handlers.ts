/*
 * Runtime Web – Unified Serverless Framework for Full-Stack TypeScript Applications
 * Documentation: https://runtimeweb.com/docs/getting-started
 *
 * @template: ai
 */

/**
 * Case Review Handler
 *
 * Lambda handler for the policy-bounded case review endpoint.
 * Implements the Explicit Data Boundary pattern: the full model input is
 * assembled by `buildBoundedContext` BEFORE any AWS service call is made
 * (Req 2.1). The handler owns orchestration only — boundary logic, provenance
 * enforcement, and validation live in `case-boundary.service.ts`.
 *
 * Operation order (Req 2.1 — boundary before invoke):
 *   1. Parse body JSON → 400 on invalid JSON
 *   2. validateCaseReviewRequest → 400 on failure
 *   3. memory.get(case:{caseId}) → history=[] on error (graceful, Req 9.4)
 *   4. search.knnForMaterials → [] on unavailability (graceful, Req 9.4)
 *   5. Resolve selectedMaterials from registry
 *   6. buildBoundedContext → deterministic, boundary-enforced model input (P1)
 *   7. bedrock.invokeCaseReview → 500 on error
 *   8. sanitizeCaseSummary → P2 provenance enforcement on model output
 *   9. memory.append(case:{caseId}) → log on error, return 200 (non-critical)
 *  10. Return 200 CaseSummary
 *
 * @module handlers/case-review.handlers
 */

import type { LambdaDefinition, LambdaEvent } from '@worktif/runtime';
import type { APIGatewayProxyResult } from 'aws-lambda';
import {
    buildBoundedContext,
    caseMemoryKey,
    filterRetrievedContext,
    sanitizeCaseSummary,
    validateCaseReviewRequest,
} from '../services/case-boundary.service';
import { BedrockService } from '../services/bedrock.service';
import { MaterialRegistry } from '../services/material-registry.service';
import { MemoryService } from '../services/memory.service';
import { SearchService } from '../services/search.service';
import type { CaseReviewResponse } from '../types/case-review.types';

// ─── Ties ─────────────────────────────────────────────────────────────────────

/**
 * Dependency injection contract for the case review handler.
 * Four services, each with a clear and distinct responsibility:
 * - bedrock: model invocation (invokeCaseReview only — does not assemble boundary)
 * - memory: case-keyed DynamoDB history (get + append with `case:{caseId}` key)
 * - search: material-allowlisted KNN retrieval (optional, graceful on unavailability)
 * - materials: in-memory registry used for validation and selectedMaterials resolution
 */
type CaseReviewTies = {
    /** AWS Bedrock service — invokes the model with a pre-assembled boundary */
    bedrock: BedrockService;
    /** DynamoDB-based service — stores and retrieves case-keyed conversation history */
    memory: MemoryService;
    /** OpenSearch-based service — retrieves documents within the material allowlist */
    search: SearchService;
    /** In-memory material registry — validates materialIds and resolves MaterialRecord entries */
    materials: MaterialRegistry;
};

// ─── Shared response helpers ───────────────────────────────────────────────────

/**
 * Standard response headers, identical to chat.handlers.ts, applied to all responses.
 */
const RESPONSE_HEADERS = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
};

/**
 * Creates a JSON APIGateway response with standard headers.
 *
 * @param statusCode - HTTP status code
 * @param body       - Response body serialised to JSON
 */
const createResponse = (statusCode: number, body: Record<string, unknown>): APIGatewayProxyResult => ({
    statusCode,
    headers: RESPONSE_HEADERS,
    body: JSON.stringify(body),
});

// ─── Handler ──────────────────────────────────────────────────────────────────

/**
 * Case review handler Lambda definition.
 *
 * Handles POST /cases/review requests.  The operator supplies a case message
 * and an explicit allowlist of materialIds; the handler enforces that only
 * content from those materials ever reaches the model (Req 2.1 — P1 boundary
 * isolation).
 *
 * @example Request
 * ```json
 * POST /cases/review
 * {
 *   "caseId": "CR-2024-0315",
 *   "message": "Review the disputed transaction",
 *   "materialIds": ["mat-001", "mat-003"]
 * }
 * ```
 *
 * @example Response
 * ```json
 * {
 *   "caseId": "CR-2024-0315",
 *   "facts": [{ "fact": "...", "sourceId": "mat-003" }],
 *   "unconfirmed": [],
 *   "requested": [],
 *   "timestamp": "2024-01-15T10:30:00.000Z"
 * }
 * ```
 */
export const caseReviewHandler: LambdaDefinition<CaseReviewTies> = {
    id: 'case-review',
    ties: {
        bedrock: BedrockService,
        memory: MemoryService,
        search: SearchService,
        materials: MaterialRegistry,
    },
    handler: async (event: LambdaEvent<CaseReviewTies>): Promise<APIGatewayProxyResult> => {
        // ── Step 1: Parse body JSON ──────────────────────────────────────────
        let rawBody: unknown;
        try {
            rawBody = JSON.parse(event.body || '{}');
        } catch {
            return createResponse(400, { error: 'Invalid JSON in request body' });
        }

        const { bedrock, memory, search, materials } = event.ties;

        // ── Step 2: Validate request against material registry ───────────────
        //
        // validateCaseReviewRequest performs structural validation (caseId,
        // message, materialIds) AND registry validation (all ids must exist).
        // Any failure returns a specific 400 error message per design §Error Handling.
        const validation = validateCaseReviewRequest(rawBody, materials);
        if (!validation.ok) {
            return createResponse(400, { error: validation.error });
        }

        const { caseId, message, materialIds } = validation.request;
        const memoryKey = caseMemoryKey(caseId);

        // ── Step 3: Retrieve case history from DynamoDB ──────────────────────
        //
        // Key is `case:{caseId}` — namespaced away from chat session keys (Req 3.3).
        // A DynamoDB error is non-fatal: the handler continues with an empty history
        // so the case review can still be completed (Req 9.4 graceful degradation).
        let history: Array<{ role: 'user' | 'assistant'; content: string }> = [];
        try {
            const rawHistory = await memory.get(memoryKey);
            history = rawHistory.map((msg) => ({
                role: msg.role,
                content: msg.content,
            }));
        } catch (error) {
            console.warn(
                '[CaseReviewHandler] DynamoDB get failed; proceeding with empty history.',
                error instanceof Error ? error.message : String(error),
            );
        }

        // ── Step 4: Retrieve relevant documents from OpenSearch ──────────────
        //
        // knnForMaterials applies a query-level terms filter on metadata.materialId,
        // acting as the first line of boundary defence. The method returns []
        // on unavailability or error — no throw (Req 9.4).
        const rawRetrievedDocs = await search.knnForMaterials(message, 5, materialIds);

        // Apply post-retrieval allowlist filter (second line of boundary defence, P1).
        // This guarantees boundary isolation regardless of what the index returns.
        const retrievedDocs = filterRetrievedContext(rawRetrievedDocs, materialIds);

        // ── Step 5: Resolve selectedMaterials from registry ──────────────────
        //
        // All materialIds are already validated in Step 2, so every id is
        // guaranteed to exist in the registry — the filter below is defensive only.
        const selectedMaterials = materialIds
            .map((id) => materials.get(id))
            .filter((record): record is NonNullable<typeof record> => record !== undefined);

        // ── Step 6: Assemble the bounded model input (Req 2.1 — BEFORE invoke) ─
        //
        // buildBoundedContext is a pure, deterministic function that constructs
        // the exact input the model will receive: systemPrompt + messages + contextDocs.
        // This is the P1 enforcement point — out-of-scope content is structurally
        // excluded here, before any network call is made.
        const bounded = buildBoundedContext({
            caseId,
            message,
            selectedMaterialIds: materialIds,
            selectedMaterials,
            retrievedDocs,
            history,
        });

        // ── Step 7: Invoke the model with the pre-assembled boundary ─────────
        //
        // The service does not assemble its own prompt; it receives the
        // already-fixed boundary and dispatches it to Bedrock.
        // A Bedrock error propagates as 500 — do not expose internal details.
        let rawModelOutput: string;
        try {
            rawModelOutput = await bedrock.invokeCaseReview({ bounded });
        } catch (error) {
            console.error('[CaseReviewHandler] Bedrock invocation failed:', error);
            return createResponse(500, { error: 'Internal server error' });
        }

        // ── Step 8: Sanitize and enforce provenance (P2) ─────────────────────
        //
        // sanitizeCaseSummary parses the raw model output and enforces that every
        // facts[].sourceId ∈ selectedMaterialIds. Facts with an out-of-scope
        // sourceId are moved to unconfirmed[]. Invalid requested[] entries
        // (not in registry, or already selected) are silently dropped.
        // A parse failure produces a safe fallback — the model is never trusted.
        const summary = sanitizeCaseSummary(rawModelOutput, materialIds, materials);

        // ── Step 9: Persist conversation turn to DynamoDB ────────────────────
        //
        // The turn is appended under the same `case:{caseId}` key so the next
        // request for this case receives the accumulated history (Req 3.1, 3.2).
        // A DynamoDB append error is non-critical: the response is already computed.
        // Log and return 200 regardless (Req 9.4).
        try {
            await memory.append(memoryKey, {
                user: message,
                assistant: JSON.stringify(summary),
            });
        } catch (error) {
            console.warn(
                '[CaseReviewHandler] DynamoDB append failed; response unaffected.',
                error instanceof Error ? error.message : String(error),
            );
        }

        // ── Step 10: Return 200 CaseSummary ──────────────────────────────────
        const response: CaseReviewResponse = summary;
        return createResponse(200, response as unknown as Record<string, unknown>);
    },
    http: {
        method: 'POST',
        path: '/cases/review',
        auth: 'none',
        cors: true,
    },
};
