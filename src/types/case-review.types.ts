/**
 * Case Review Types
 *
 * Type contracts for the Capsule policy-bounded case review feature.
 * Implements the Explicit Data Boundary pattern: all data flowing into
 * BedrockService.invokeCaseReview is typed and captured before invocation.
 *
 * Requirements: 1.1, 4.1, 7.1
 */

import type { RelevantDocument } from './chat.types';

// ─── Domain Records ───────────────────────────────────────────────────────────

/**
 * A single document from the demo material registry.
 * Identified by materialId; content is the boundary-enforced source of truth.
 */
export interface MaterialRecord {
    /** Unique identifier (e.g. 'mat-001') */
    materialId: string;
    /** Human-readable document title */
    title: string;
    /** Full document content accessible to the boundary module */
    content: string;
    /** Metadata used for OpenSearch term-filter and provenance tracking */
    metadata: {
        materialId: string;
        source: string;
        indexedAt?: string;
    };
}

// ─── Request / Response Contracts ────────────────────────────────────────────

/**
 * Inbound request payload for POST /cases/review.
 * materialIds is the explicit allowlist provided by the operator;
 * the boundary module uses it as the sole source of truth for context assembly.
 *
 * Invariants:
 * - materialIds must be non-empty (≥1 element)
 * - every materialId must exist in the material registry
 */
export interface CaseReviewRequest {
    /** Unique identifier for the case being reviewed */
    caseId: string;
    /** Text of the case / parsing instructions from the operator */
    message: string;
    /** Explicit material allowlist — all ids must exist in the registry */
    materialIds: string[];
}

/**
 * A confirmed fact extracted from the case, with provenance.
 * sourceId MUST belong to the selected material set (enforced by sanitizeCaseSummary, P2).
 */
export interface Fact {
    /** Human-readable statement of the confirmed fact */
    fact: string;
    /** materialId of the selected document that confirms this fact */
    sourceId: string;
}

/**
 * A fact that could not be confirmed within the selected material boundary.
 * Signals a gap the operator must resolve by adding materials or escalating.
 */
export interface Unconfirmed {
    /** Human-readable statement of the unconfirmed fact or gap */
    fact: string;
    /** Explanation of why this fact could not be confirmed */
    reason: string;
}

/**
 * A specific material the model determined is needed to confirm an unconfirmed fact.
 * materialId must belong to registry \ selected (not already selected, must exist).
 */
export interface Requested {
    /** materialId of the needed document from the registry */
    materialId: string;
    /** Human-readable title of the requested material */
    materialTitle: string;
    /** Explanation of why this material is needed */
    why: string;
}

/**
 * Structured output of a completed case review.
 *
 * Invariants (enforced by sanitizeCaseSummary):
 * - facts[].sourceId ∈ selectedMaterialIds (P2: provenance)
 * - requested[].materialId ∈ registry \ selected (P3: requested validity)
 */
export interface CaseSummary {
    /** Case identifier this summary belongs to */
    caseId: string;
    /** Confirmed facts with provenance; sourceId ∈ selected (P2) */
    facts: Fact[];
    /** Facts that could not be confirmed within the selected boundary */
    unconfirmed: Unconfirmed[];
    /** Materials from the registry (not yet selected) needed to resolve gaps */
    requested: Requested[];
    /** ISO timestamp of when the summary was generated */
    timestamp: string;
}

/** HTTP response envelope — structurally identical to CaseSummary. */
export interface CaseReviewResponse extends CaseSummary { }

// ─── Service Invocation Contracts ─────────────────────────────────────────────

/**
 * Parameters for BedrockService.invokeCaseReview.
 *
 * The service receives a pre-assembled boundary and does not look up or
 * fetch any materials itself. The optional interceptor fires BEFORE the
 * Bedrock API call, enabling model input inspection (Req 7).
 *
 * Invariants:
 * - bounded contains a fully assembled model input (systemPrompt + messages + contextDocs)
 * - onModelInput, if provided, is called with the exact input sent to the model
 *
 * Requirements: 2.1, 7.1, 7.3
 */
export interface CaseReviewInvokeParams {
    /** Pre-assembled boundary — built by buildBoundedContext before this call */
    bounded: BoundedModelInput;
    /**
     * Optional interceptor called with the exact model input immediately before
     * the Bedrock invoke command is dispatched. Used for P1 inspection in tests.
     */
    onModelInput?: (input: CapturedModelInput) => void;
}

// ─── Boundary Module Contracts ────────────────────────────────────────────────

/**
 * Exact model input captured BEFORE the call to BedrockService.invokeCaseReview.
 * Used for model input inspection (Req 7) and P1 boundary isolation testing.
 *
 * All three fields are searched for out-of-scope content in property tests.
 */
export interface CapturedModelInput {
    systemPrompt: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    contextDocs: Array<{ materialId: string; content: string }>;
}

/**
 * The assembled boundary passed to BedrockService.invokeCaseReview.
 * Structurally identical to CapturedModelInput; the semantic separation
 * preserves the invariant that inspection (CapturedModelInput) is distinct
 * from assembly (BoundedModelInput) — Req 7.3.
 */
export interface BoundedModelInput {
    systemPrompt: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    contextDocs: Array<{ materialId: string; content: string }>;
}

/**
 * Input to buildBoundedContext (pure function, no AWS imports).
 *
 * selectedMaterials: pre-resolved MaterialRecord list (registry.get per id).
 * retrievedDocs: output of SearchService.knnForMaterials; may be [] when
 *   OpenSearch is unavailable — boundary falls back to registry content directly.
 * history: conversation turns for this caseId only (Req 3.1, 3.3).
 */
export interface BoundedContextInput {
    /** Case identifier used to namespace the memory key */
    caseId: string;
    /** Operator message / parsing instruction */
    message: string;
    /** Explicit allowlist: ids of materials selected by the operator */
    selectedMaterialIds: string[];
    /** Pre-resolved MaterialRecord entries for selectedMaterialIds */
    selectedMaterials: MaterialRecord[];
    /** Retrieved docs from OpenSearch (empty array when endpoint unavailable) */
    retrievedDocs: RelevantDocument[];
    /** History of this case's conversation turns only — no other cases */
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
}
