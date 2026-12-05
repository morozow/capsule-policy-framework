/**
 * Typed fetch client for the case review endpoint (`POST /cases/review`).
 *
 * This module owns the wire-level DTO contract shared between the browser
 * bundle and `src/lib/caseConsole.logic.ts`. It must not import server-side
 * code (handlers/services) or the AWS SDK — the browser bundle stays
 * isolated from the runtime backend.
 */

// ---------------------------------------------------------------------------
// Wire contract (single source of truth for the DTOs)
// ---------------------------------------------------------------------------

/** Request payload sent to the case review endpoint. */
export interface CaseReviewRequestDto {
    caseId: string;
    message: string;
    materialIds: string[];
}

/** One confirmed fact, traced back to a source material. */
export interface CaseFactDto {
    fact: string;
    sourceId: string;
}

/** One unconfirmed claim with the policy reason it was rejected. */
export interface UnconfirmedClaimDto {
    fact: string;
    reason: string;
}

/** One requested material the agent needs to confirm remaining claims. */
export interface RequestedMaterialDto {
    materialId: string;
    materialTitle: string;
    why: string;
}

/** Review result payload returned by the endpoint on success. */
export interface CaseSummaryDto {
    caseId: string;
    facts: CaseFactDto[];
    unconfirmed: UnconfirmedClaimDto[];
    requested: RequestedMaterialDto[];
    timestamp: string;
}

/** Discriminant for {@link CaseReviewResult}. Workspace rule: enum, not a string union. */
export enum CaseReviewResultKind {
    Ok = 'ok',
    BadRequest = 'bad-request',
    Failure = 'failure',
}

/** BadRequest detail shape returned by the endpoint with HTTP 400. */
export interface CaseReviewBadRequestDto {
    error: string;
}

/** Discriminated outcome of a review request. */
export type CaseReviewResult =
    | { kind: CaseReviewResultKind.Ok; summary: CaseSummaryDto }
    | { kind: CaseReviewResultKind.BadRequest; error: string }
    | { kind: CaseReviewResultKind.Failure };

// ---------------------------------------------------------------------------
// Client configuration
// ---------------------------------------------------------------------------

const REVIEW_ENDPOINT = '/cases/review';

/** Request timeout. The endpoint performs LLM-backed analysis, so this is generous. */
const REQUEST_TIMEOUT_MS = 15_000;

const JSON_HEADERS: Readonly<Record<string, string>> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
};

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

/**
 * Composes the caller-provided signal with a timeout signal.
 *
 * The timeout is always cleared on settle, so no dangling timer keeps the
 * Node/Browser event loop alive after a completed request.
 */
function composeTimeoutSignal(
    timeoutMs: number,
    callerSignal: AbortSignal | undefined,
): { signal: AbortSignal; dispose: () => void } {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const onCallerAbort = () => controller.abort();
    if (callerSignal) {
        if (callerSignal.aborted) {
            clearTimeout(timer);
            controller.abort();
        } else {
            callerSignal.addEventListener('abort', onCallerAbort, { once: true });
        }
    }

    const dispose = () => {
        clearTimeout(timer);
        callerSignal?.removeEventListener('abort', onCallerAbort);
    };

    return { signal: controller.signal, dispose };
}

/** Parses the JSON body; returns `null` for invalid payloads instead of throwing. */
async function parseJsonBody(response: Response): Promise<unknown | null> {
    try {
        return await response.json();
    } catch {
        return null;
    }
}

/** Narrows an unknown parsed value to `CaseSummaryDto` defensively. */
function asSummaryDto(value: unknown): CaseSummaryDto | null {
    if (typeof value !== 'object' || value === null) {
        return null;
    }
    const candidate = value as Partial<CaseSummaryDto>;
    if (typeof candidate.caseId !== 'string' || typeof candidate.timestamp !== 'string') {
        return null;
    }
    for (const key of ['facts', 'unconfirmed', 'requested'] as const) {
        if (!Array.isArray(candidate[key])) {
            return null;
        }
    }
    return candidate as CaseSummaryDto;
}

/** Extracts the `error` message from a 400 body, with a stable fallback. */
function extractBadRequestError(value: unknown): string {
    if (typeof value === 'object' && value !== null) {
        const error = (value as Partial<CaseReviewBadRequestDto>).error;
        if (typeof error === 'string' && error.length > 0) {
            return error;
        }
    }
    return 'The request was rejected by the review endpoint.';
}

/**
 * Sends a case review request to `POST /cases/review`.
 *
 * Status mapping:
 * - 200 → `{ kind: ok, summary }` (invalid JSON degrades to `failure`);
 * - 400 → `{ kind: bad-request, error }`;
 * - any other status, network `TypeError`, or timeout → `{ kind: failure }`.
 *
 * The promise never rejects: all failure modes are expressed through the
 * `CaseReviewResult` union so callers (the console state machine) can render
 * them uniformly.
 */
export async function postCaseReview(
    request: CaseReviewRequestDto,
    signal?: AbortSignal,
): Promise<CaseReviewResult> {
    const { signal: composedSignal, dispose } = composeTimeoutSignal(
        REQUEST_TIMEOUT_MS,
        signal,
    );

    try {
        const response = await fetch(REVIEW_ENDPOINT, {
            method: 'POST',
            headers: JSON_HEADERS,
            credentials: 'same-origin',
            body: JSON.stringify(request),
            signal: composedSignal,
        });

        if (response.status === 200) {
            const parsed = await parseJsonBody(response);
            const summary = asSummaryDto(parsed);
            return summary
                ? { kind: CaseReviewResultKind.Ok, summary }
                : { kind: CaseReviewResultKind.Failure };
        }

        if (response.status === 400) {
            const parsed = await parseJsonBody(response);
            return {
                kind: CaseReviewResultKind.BadRequest,
                error: extractBadRequestError(parsed),
            };
        }

        return { kind: CaseReviewResultKind.Failure };
    } catch {
        // fetch rejects on network failure (TypeError) or abort (timeout / caller
        // cancellation). Both map to the retryable `failure` outcome; the caller
        // may inspect its own signal to distinguish a deliberate cancel.
        return { kind: CaseReviewResultKind.Failure };
    } finally {
        dispose();
    }
}
