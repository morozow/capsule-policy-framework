/*
 * Runtime Web – Unified Serverless Framework for Full-Stack TypeScript Applications
 * Documentation: https://runtimeweb.com/docs/getting-started
 *
 * @template: ai
 */

/**
 * Case Boundary Service
 *
 * Pure boundary module for the Capsule policy-bounded case review feature.
 * Implements the Explicit Data Boundary pattern: all context assembly and
 * provenance enforcement happens here, BEFORE any AWS service call.
 *
 * CRITICAL: This module must remain free of AWS imports. Every function is a
 * pure, deterministic transformation of its inputs — no side effects, no
 * network calls, no external state. This keeps property-based tests cheap
 * (fast-check iterates on pure functions without mocks) and makes P1/P4
 * verifiable without an AWS environment.
 *
 * Functions implemented here (in dependency order):
 *   1. caseMemoryKey         — deterministic DynamoDB key derivation
 *   2. validateCaseReviewRequest — request validation with registry allowlist
 *   3. filterRetrievedContext    — allowlist post-filter on OpenSearch results
 *   4. buildBoundedContext       — model input assembly before invoke
 *   5. sanitizeCaseSummary       — P2 provenance enforcement on model output
 *
 * Requirements: 1.1, 1.2, 1.3, 2.2, 2.3, 2.4, 3.3, 4.3, 4.4, 5.2, 5.3
 *
 * @module services/case-boundary.service
 */

import type { RelevantDocument } from '../types/chat.types';
import type {
    BoundedContextInput,
    BoundedModelInput,
    CaseReviewRequest,
    CaseSummary,
    Fact,
    Requested,
    Unconfirmed,
} from '../types/case-review.types';
import type { MaterialRegistry } from './material-registry.service';

// ─── 1. Memory Key ────────────────────────────────────────────────────────────

/**
 * Derives the DynamoDB memory key for a given case identifier.
 *
 * The `case:` prefix namespaces case history away from chat session history
 * (chat sessions use a bare sessionId). This ensures messages from one case
 * are never accessible via another case's key (Req 3.3).
 *
 * @param caseId - Unique case identifier supplied by the caller.
 * @returns DynamoDB key string in the form `case:{caseId}`.
 *
 * @example
 * ```typescript
 * caseMemoryKey('CR-2024-0315'); // → 'case:CR-2024-0315'
 * ```
 *
 * Requirements: 3.3
 */
export function caseMemoryKey(caseId: string): string {
    return `case:${caseId}`;
}

// ─── 2. Request Validation ───────────────────────────────────────────────────

/**
 * Validates an inbound POST /cases/review request body against the material registry.
 *
 * Returns a discriminated union:
 * - `{ ok: true, request }` when the body is structurally valid and all
 *   materialIds exist in the registry.
 * - `{ ok: false, status: 400, error }` with a specific error message otherwise.
 *
 * Validation order (first failure wins):
 *   1. `caseId`     — must be a non-empty string.
 *   2. `message`    — must be a non-empty string.
 *   3. `materialIds` — must be a non-empty array; every element must exist in the registry.
 *
 * Error messages:
 *   - `"caseId is required"`          when caseId is absent or blank.
 *   - `"message is required"`         when message is absent or blank.
 *   - `"materialIds is required"`     when materialIds is absent, not an array, or empty.
 *   - `"Unknown materialId: {id}"`    for the first id that is not in the registry.
 *
 * @param body     - Raw parsed request body (typed as `unknown` to cover all inputs).
 * @param registry - Material registry used to verify each materialId.
 * @returns Validation result.
 *
 * Requirements: 1.1, 1.2, 1.3
 */
export function validateCaseReviewRequest(
    body: unknown,
    registry: MaterialRegistry,
): { ok: true; request: CaseReviewRequest } | { ok: false; status: 400; error: string } {
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        return { ok: false, status: 400, error: 'caseId is required' };
    }

    const record = body as Record<string, unknown>;

    // ── caseId ──────────────────────────────────────────────────────────────
    if (
        !Object.prototype.hasOwnProperty.call(record, 'caseId') ||
        typeof record['caseId'] !== 'string' ||
        record['caseId'].trim().length === 0
    ) {
        return { ok: false, status: 400, error: 'caseId is required' };
    }

    // ── message ─────────────────────────────────────────────────────────────
    if (
        !Object.prototype.hasOwnProperty.call(record, 'message') ||
        typeof record['message'] !== 'string' ||
        record['message'].trim().length === 0
    ) {
        return { ok: false, status: 400, error: 'message is required' };
    }

    // ── materialIds ─────────────────────────────────────────────────────────
    if (
        !Object.prototype.hasOwnProperty.call(record, 'materialIds') ||
        !Array.isArray(record['materialIds']) ||
        (record['materialIds'] as unknown[]).length === 0
    ) {
        return { ok: false, status: 400, error: 'materialIds is required' };
    }

    const materialIds = record['materialIds'] as unknown[];

    // Every element must be a string that exists in the registry.
    for (const id of materialIds) {
        if (typeof id !== 'string' || !registry.has(id)) {
            const displayId = typeof id === 'string' ? id : String(id);
            return { ok: false, status: 400, error: `Unknown materialId: ${displayId}` };
        }
    }

    // All checks passed — build the validated request value.
    const request: CaseReviewRequest = {
        caseId: (record['caseId'] as string).trim(),
        message: (record['message'] as string).trim(),
        materialIds: materialIds as string[],
    };

    return { ok: true, request };
}

// ─── 3. Allowlist Filter ─────────────────────────────────────────────────────

/**
 * Filters a list of retrieved documents to only those whose
 * `metadata.materialId` belongs to the selected material allowlist.
 *
 * This is the post-retrieval allowlist filter (second line of boundary defence
 * after the OpenSearch query-level term filter). It guarantees P1 regardless
 * of what the index returns.
 *
 * Order of valid documents is preserved; no duplicates are introduced.
 *
 * @param retrievedDocs       - Raw results from SearchService.knnForMaterials.
 * @param selectedMaterialIds - The operator-provided allowlist for this request.
 * @returns Filtered list containing only in-scope documents.
 *
 * Requirements: 2.2, 2.4
 */
export function filterRetrievedContext(
    retrievedDocs: RelevantDocument[],
    selectedMaterialIds: string[],
): RelevantDocument[] {
    const allowlist = new Set(selectedMaterialIds);

    return retrievedDocs.filter((doc) => {
        const materialId = doc.metadata?.['materialId'];
        return typeof materialId === 'string' && allowlist.has(materialId);
    });
}

// ─── 4. Bounded Context Assembly ─────────────────────────────────────────────

/**
 * Assembles the exact model input that will be passed to BedrockService.invokeCaseReview.
 *
 * This function is the core of the Explicit Data Boundary pattern. It runs
 * BEFORE any AWS call; the returned `BoundedModelInput` is the complete,
 * immutable specification of what the model will see.
 *
 * ### contextDocs assembly (P1 guarantee)
 *
 * Step 1 — Start from the registry baseline:
 *   Each materialId in `selectedMaterialIds` contributes its content from
 *   `selectedMaterials` (pre-resolved by the handler). This covers the
 *   OpenSearch-unavailable case (retrievedDocs = []) automatically.
 *
 * Step 2 — Overlay filtered retrieved docs:
 *   For any materialId already in the baseline whose retrieved doc carries
 *   a richer chunk (e.g. vector-search excerpt), the retrieved content
 *   replaces the registry content. Only docs already in the selected set
 *   can overwrite — out-of-scope ids are ignored (enforced upstream by
 *   `filterRetrievedContext`, but guarded here as well for defence-in-depth).
 *
 * Result: exactly one entry per selectedMaterialId; order follows
 * `selectedMaterialIds` for determinism. Only materialIds in
 * `selectedMaterialIds` ever appear in the output (P1).
 *
 * ### systemPrompt
 *
 * Contains three sections (in order):
 *   1. Role and task instruction.
 *   2. JSON output schema for CaseSummary.
 *   3. sourceId constraint (bounded to selectedMaterialIds) and material list.
 *
 * ### messages
 *
 * Exactly the history turns passed in (case-keyed — the caller is responsible
 * for passing only the history for `caseId`), followed by the current user
 * message. No other cases' messages are introduced here.
 *
 * @param input - Assembled inputs: selected materials, retrieved docs, history.
 * @returns Deterministic, boundary-enforced model input.
 *
 * Requirements: 2.1, 2.3, 2.5, 4.2, 6.3
 */
export function buildBoundedContext(input: BoundedContextInput): BoundedModelInput {
    const {
        message,
        selectedMaterialIds,
        selectedMaterials,
        retrievedDocs,
        history,
    } = input;

    // ── 1. Build contextDocs ─────────────────────────────────────────────────
    //
    // Start with a map keyed by materialId, seeded from the registry baseline.
    // The insertion order follows `selectedMaterialIds` so the output is
    // deterministic regardless of the order of `selectedMaterials` or
    // `retrievedDocs`.

    const selectedSet = new Set(selectedMaterialIds);

    // Seed from registry: one entry per selected id, in selectedMaterialIds order.
    const contextMap = new Map<string, { materialId: string; content: string }>();
    for (const id of selectedMaterialIds) {
        const record = selectedMaterials.find((m) => m.materialId === id);
        if (record !== undefined) {
            contextMap.set(id, { materialId: id, content: record.content });
        }
    }

    // Overlay from retrieved docs: only for ids already in the selected set.
    // This replaces the registry-sourced content with the vector-search chunk
    // when OpenSearch is available and returns a hit for that material.
    for (const doc of retrievedDocs) {
        const materialId = doc.metadata?.['materialId'];
        if (typeof materialId === 'string' && selectedSet.has(materialId)) {
            contextMap.set(materialId, { materialId, content: doc.content });
        }
    }

    // Preserve selectedMaterialIds order (Map iteration is insertion-order;
    // overlay does not change insertion order — it only updates the value).
    const contextDocs = Array.from(contextMap.values());

    // ── 2. Build systemPrompt ────────────────────────────────────────────────
    //
    // Three sections:
    //   (a) Role + task instruction
    //   (b) JSON output schema
    //   (c) sourceId constraint + material catalogue

    const materialListLines = contextDocs
        .map((doc) => `  - ${doc.materialId}`)
        .join('\n');

    const selectedIdsInline = selectedMaterialIds.join(', ');

    const systemPrompt = [
        'You are a case review assistant. Your task is to analyze the provided case',
        'and the supporting materials, then produce a structured case summary.',
        '',
        'You MUST respond with a single JSON object that conforms exactly to this schema:',
        '{',
        '  "caseId": "<string>",',
        '  "facts": [{ "fact": "<string>", "sourceId": "<materialId>" }],',
        '  "unconfirmed": [{ "fact": "<string>", "reason": "<string>" }],',
        '  "requested": [{ "materialId": "<string>", "materialTitle": "<string>", "why": "<string>" }],',
        '  "timestamp": "<ISO 8601 string>"',
        '}',
        '',
        'CRITICAL RULE — sourceId constraint:',
        `  Every "sourceId" value in "facts" MUST be one of the following materialIds: ${selectedIdsInline}`,
        '  Do NOT reference any materialId outside this list.',
        '  If a fact cannot be confirmed by any of the listed materials, place it in "unconfirmed".',
        '',
        'Available materials for this review:',
        materialListLines,
        '',
        'If a fact requires a material not in the list above, include that material in "requested"',
        'with the materialId, its title, and the reason it is needed.',
        'Only request materials you have not already been given.',
    ].join('\n');

    // ── 3. Build messages ────────────────────────────────────────────────────
    //
    // History turns are already scoped to this caseId by the caller (Req 3.3).
    // Append the current user message as the final turn.

    const messages: Array<{ role: 'user' | 'assistant'; content: string }> = [
        ...history,
        { role: 'user' as const, content: message },
    ];

    return { systemPrompt, messages, contextDocs };
}

// ─── 5. Response Sanitizer (P2 Enforcement) ──────────────────────────────────

/**
 * Parses the raw model response and enforces provenance (P2):
 *
 * - Facts whose `sourceId` is NOT in `selectedMaterialIds` are moved to
 *   `unconfirmed[]` with reason `'sourceId not in selected materials'`.
 * - `requested[]` items are validated: each materialId must exist in the
 *   registry and must NOT already be in `selectedMaterialIds`.
 * - If the raw output is not valid JSON (or not a parseable object), the
 *   function returns a fallback CaseSummary with an empty facts array and
 *   a single unconfirmed entry: `{ reason: 'model returned unparseable output' }`.
 *
 * The model is never trusted as a point of provenance authority.
 *
 * @param raw                - Raw string output from the model.
 * @param selectedMaterialIds - Operator allowlist for this request.
 * @param registry            - Full material registry for requested[] validation.
 * @returns Sanitized, P2-compliant CaseSummary.
 *
 * Requirements: 4.3, 4.4, 5.2, 5.3
 */
export function sanitizeCaseSummary(
    raw: unknown,
    selectedMaterialIds: string[],
    registry: MaterialRegistry,
): CaseSummary {
    // ── 1. Parse ─────────────────────────────────────────────────────────────
    //
    // Accept a pre-parsed object directly or attempt JSON.parse on a string.
    // Any parse failure (SyntaxError, non-object result) triggers the fallback.

    let parsed: unknown;

    if (typeof raw === 'string') {
        try {
            parsed = JSON.parse(raw);
        } catch {
            return {
                caseId: '',
                facts: [],
                unconfirmed: [{ fact: '', reason: 'model returned unparseable output' }],
                requested: [],
                timestamp: new Date().toISOString(),
            };
        }
    } else {
        parsed = raw;
    }

    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {
            caseId: '',
            facts: [],
            unconfirmed: [{ fact: '', reason: 'model returned unparseable output' }],
            requested: [],
            timestamp: new Date().toISOString(),
        };
    }

    const record = parsed as Record<string, unknown>;

    // ── 2. Extract base fields ───────────────────────────────────────────────

    const caseId = typeof record['caseId'] === 'string' ? record['caseId'] : '';
    const timestamp =
        typeof record['timestamp'] === 'string' && record['timestamp'].length > 0
            ? record['timestamp']
            : new Date().toISOString();

    // ── 3. P2: Fact provenance enforcement ───────────────────────────────────
    //
    // Iterate the model's facts array. Facts with a sourceId that belongs to
    // selectedMaterialIds are kept. Facts with any other sourceId (unknown,
    // out-of-scope, or missing) are moved to unconfirmed[] with a fixed reason
    // string so the operator can see exactly why they were demoted.

    const selectedSet = new Set(selectedMaterialIds);

    const confirmedFacts: Fact[] = [];
    const demotedFromFacts: Unconfirmed[] = [];

    const rawFacts = Array.isArray(record['facts']) ? (record['facts'] as unknown[]) : [];

    for (const item of rawFacts) {
        if (item === null || typeof item !== 'object' || Array.isArray(item)) {
            continue; // malformed entry — skip entirely
        }

        const factRecord = item as Record<string, unknown>;
        const fact = typeof factRecord['fact'] === 'string' ? factRecord['fact'] : '';
        const sourceId = typeof factRecord['sourceId'] === 'string' ? factRecord['sourceId'] : '';

        if (sourceId.length > 0 && selectedSet.has(sourceId)) {
            confirmedFacts.push({ fact, sourceId });
        } else {
            demotedFromFacts.push({ fact, reason: 'sourceId not in selected materials' });
        }
    }

    // ── 4. Pass-through unconfirmed from the model ───────────────────────────
    //
    // The model may already mark items as unconfirmed (e.g. facts it could not
    // source). These are preserved as-is. Demoted facts are appended after.

    const rawUnconfirmed = Array.isArray(record['unconfirmed'])
        ? (record['unconfirmed'] as unknown[])
        : [];

    const passedThroughUnconfirmed: Unconfirmed[] = [];

    for (const item of rawUnconfirmed) {
        if (item === null || typeof item !== 'object' || Array.isArray(item)) {
            continue;
        }

        const u = item as Record<string, unknown>;
        passedThroughUnconfirmed.push({
            fact: typeof u['fact'] === 'string' ? u['fact'] : '',
            reason: typeof u['reason'] === 'string' ? u['reason'] : '',
        });
    }

    const unconfirmed: Unconfirmed[] = [...passedThroughUnconfirmed, ...demotedFromFacts];

    // ── 5. P3: Requested[] validation ────────────────────────────────────────
    //
    // Keep only entries where:
    //   (a) materialId is a string that exists in the registry, AND
    //   (b) materialId is NOT already in selectedMaterialIds.
    //
    // This prevents the model from requesting materials the operator already
    // provided, or inventing materialIds that do not exist in the registry.

    const rawRequested = Array.isArray(record['requested'])
        ? (record['requested'] as unknown[])
        : [];

    const requested: Requested[] = [];

    for (const item of rawRequested) {
        if (item === null || typeof item !== 'object' || Array.isArray(item)) {
            continue;
        }

        const r = item as Record<string, unknown>;
        const materialId = typeof r['materialId'] === 'string' ? r['materialId'] : '';

        if (
            materialId.length > 0 &&
            registry.has(materialId) &&
            !selectedSet.has(materialId)
        ) {
            requested.push({
                materialId,
                materialTitle: typeof r['materialTitle'] === 'string' ? r['materialTitle'] : '',
                why: typeof r['why'] === 'string' ? r['why'] : '',
            });
        }
        // Entries failing either guard are silently dropped — the model is not trusted.
    }

    return { caseId, facts: confirmedFacts, unconfirmed, requested, timestamp };
}
