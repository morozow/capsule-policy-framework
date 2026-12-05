/**
 * Unit tests for the case review fetch client.
 *
 * Only the `fetch` global is stubbed (the network boundary); everything else —
 * timeout composition, status mapping, JSON parsing — runs as production code.
 */
import {
    postCaseReview,
    CaseReviewResultKind,
    CaseReviewRequestDto,
    CaseSummaryDto,
} from '../caseReviewApi';

const validSummary: CaseSummaryDto = {
    caseId: 'case-demo-001',
    facts: [{ fact: 'Payment received', sourceId: 'mat-003' }],
    unconfirmed: [],
    requested: [],
    timestamp: '2026-04-01T00:00:00Z',
};

const validRequest: CaseReviewRequestDto = {
    caseId: 'case-demo-001',
    message: 'Review the payment dispute',
    materialIds: ['mat-001'],
};

type FetchStub = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function stubFetch(stub: FetchStub): ReturnType<typeof vi.spyOn> {
    return vi.spyOn(globalThis, 'fetch').mockImplementation(stub as never);
}

function jsonResponse(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe('postCaseReview', () => {
    it('maps HTTP 200 with a valid summary to the ok kind', async () => {
        stubFetch(() => Promise.resolve(jsonResponse(200, validSummary)));

        const result = await postCaseReview(validRequest);

        expect(result).toEqual({
            kind: CaseReviewResultKind.Ok,
            summary: validSummary,
        });
    });

    it('maps HTTP 400 with {error} to the bad-request kind', async () => {
        stubFetch(() =>
            Promise.resolve(jsonResponse(400, { error: 'No materials selected' })),
        );

        const result = await postCaseReview(validRequest);

        expect(result).toEqual({
            kind: CaseReviewResultKind.BadRequest,
            error: 'No materials selected',
        });
    });

    it('maps any other status to the failure kind', async () => {
        stubFetch(() => Promise.resolve(jsonResponse(500, { error: 'boom' })));

        const result = await postCaseReview(validRequest);

        expect(result).toEqual({ kind: CaseReviewResultKind.Failure });
    });

    it('maps invalid 200 JSON to the failure kind', async () => {
        stubFetch(() =>
            Promise.resolve(
                new Response('not json', {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                }),
            ),
        );

        const result = await postCaseReview(validRequest);

        expect(result).toEqual({ kind: CaseReviewResultKind.Failure });
    });

    it('sends POST with same-origin credentials, JSON headers and serialized body', async () => {
        const spy = stubFetch(() => Promise.resolve(jsonResponse(200, validSummary)));

        await postCaseReview(validRequest);

        expect(spy).toHaveBeenCalledWith(
            '/cases/review',
            expect.objectContaining({
                method: 'POST',
                credentials: 'same-origin',
                body: JSON.stringify(validRequest),
            }),
        );
        const headers = (spy.mock.calls[0][1] as RequestInit).headers as Record<string, string>;
        expect(headers['Content-Type']).toBe('application/json');
    });

    it('maps network TypeError to the failure kind', async () => {
        stubFetch(() => Promise.reject(new TypeError('fetch failed')));

        const result = await postCaseReview(validRequest);

        expect(result).toEqual({ kind: CaseReviewResultKind.Failure });
    });

    it('maps caller abort to the failure kind', async () => {
        const controller = new AbortController();
        stubFetch(
            (_input, init) =>
                new Promise((_resolve, reject) => {
                    init?.signal?.addEventListener('abort', () =>
                        reject(new DOMException('Aborted', 'AbortError')),
                    );
                    controller.abort();
                }),
        );

        const result = await postCaseReview(validRequest, controller.signal);

        expect(result).toEqual({ kind: CaseReviewResultKind.Failure });
    });
});
