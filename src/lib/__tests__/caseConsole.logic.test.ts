/**
 * Unit round-trip tests for Case Console pure UI logic.
 *
 * Covers the demo scenario defined in AC 5.4:
 *   - First request with [mat-001, mat-002]: Fact X lands in unconfirmedBlocks,
 *     mat-003 is surfaced in requestedBlocks.
 *   - After applyRequestedMaterial, mat-003 joins the selection.
 *   - Second request with [mat-001, mat-002, mat-003]: Fact X lands in factBlocks
 *     with sourceId = 'mat-003' and sourceKnown = true.
 *
 * Also verifies buildFeedLines phase ordering and buildReviewRequest body shape.
 *
 * Requirements: 5.4, 3.7
 *
 * @module lib/__tests__/caseConsole.logic.test
 */

import {
    DEMO_CASE_ID,
    DEMO_MATERIALS,
    WorkspaceState,
    ConsolePhase,
    FeedEventKind,
    applyRequestedMaterial,
    buildFeedLines,
    buildReviewRequest,
    buildSummaryViewModel,
} from '../caseConsole.logic';
import type { CaseSummaryDto } from '../caseConsole.logic';

// ─── Shared fixture constants ─────────────────────────────────────────────────

const MAT_001 = 'mat-001';
const MAT_002 = 'mat-002';
const MAT_003 = 'mat-003';

/**
 * The exact disputed amount claim. This fact is confirmable ONLY when mat-003
 * is included in the request (fixture invariant from demo-materials.ts).
 */
const FACT_X = 'Payment of $247.50 was initiated on 2024-03-10';

/**
 * Simulated backend response for the first request (mat-001 + mat-002).
 * Fact X cannot be confirmed without the payment statement — it lands in
 * unconfirmed[] and mat-003 is listed in requested[].
 */
const SUMMARY_FIRST_REQUEST: CaseSummaryDto = {
    caseId: DEMO_CASE_ID,
    facts: [
        {
            fact: 'Customer reported an unauthorized charge on 2024-03-10',
            sourceId: MAT_001,
        },
        {
            fact: 'Support team escalated the case after two contacts without resolution',
            sourceId: MAT_002,
        },
    ],
    unconfirmed: [
        {
            fact: FACT_X,
            reason: 'No payment record in provided materials',
        },
    ],
    requested: [
        {
            materialId: MAT_003,
            materialTitle: 'Payment statement',
            why: 'Contains payment confirmation and the exact transaction amount',
        },
    ],
    timestamp: '2024-03-15T10:00:00Z',
};

/**
 * Simulated backend response for the second request (mat-001 + mat-002 + mat-003).
 * Fact X is now confirmed with sourceId mat-003; unconfirmed and requested are empty.
 */
const SUMMARY_SECOND_REQUEST: CaseSummaryDto = {
    caseId: DEMO_CASE_ID,
    facts: [
        {
            fact: 'Customer reported an unauthorized charge on 2024-03-10',
            sourceId: MAT_001,
        },
        {
            fact: 'Support team escalated the case after two contacts without resolution',
            sourceId: MAT_002,
        },
        {
            fact: FACT_X,
            sourceId: MAT_003,
        },
    ],
    unconfirmed: [],
    requested: [],
    timestamp: '2024-03-15T10:05:00Z',
};

// ─── 1. buildReviewRequest ─────────────────────────────────────────────────────

describe('buildReviewRequest — wire body construction', () => {
    it('produces materialIds equal to the selection, sorted, with no duplicates', () => {
        const selection = new Set([MAT_001, MAT_002]);
        const request = buildReviewRequest('Investigate the disputed charge', selection);

        expect(request.materialIds).toEqual([MAT_001, MAT_002]);
        expect(request.caseId).toBe(DEMO_CASE_ID);
    });

    it('sorts materialIds in stable lexicographic order regardless of insertion order', () => {
        // Insert in reverse order to verify sorting is applied.
        const selectionReversed = new Set([MAT_002, MAT_001]);
        const request = buildReviewRequest('Any message', selectionReversed);

        expect(request.materialIds).toEqual([MAT_001, MAT_002]);
    });

    it('trims the message before placing it in the request body', () => {
        const selection = new Set([MAT_001]);
        const request = buildReviewRequest('  spaced message  ', selection);

        expect(request.message).toBe('spaced message');
    });
});

// ─── 2. First-request view-model: Fact X → unconfirmed + requested mat-003 ────

describe('buildSummaryViewModel — first request (mat-001 + mat-002)', () => {
    const lastRequestIds = new Set([MAT_001, MAT_002]);
    const vm = buildSummaryViewModel(SUMMARY_FIRST_REQUEST, lastRequestIds, DEMO_MATERIALS);

    it('Fact X appears in unconfirmedBlocks with the backend reason', () => {
        expect(vm.unconfirmedBlocks).toHaveLength(1);

        const block = vm.unconfirmedBlocks[0];
        expect(block.fact).toBe(FACT_X);
        expect(block.reason).toBe('No payment record in provided materials');
    });

    it('the unconfirmed block for Fact X is linked to the mat-003 requested entry', () => {
        const block = vm.unconfirmedBlocks[0];

        expect(block.requested).not.toBeNull();
        expect(block.requested?.materialId).toBe(MAT_003);
        expect(block.requested?.materialTitle).toBe('Payment statement');
    });

    it('requestedBlocks contains exactly mat-003', () => {
        expect(vm.requestedBlocks).toHaveLength(1);

        const reqBlock = vm.requestedBlocks[0];
        expect(reqBlock.materialId).toBe(MAT_003);
        expect(reqBlock.alreadySelected).toBe(false);
    });

    it('confirmed facts from mat-001 and mat-002 are sourceKnown=true', () => {
        expect(vm.factBlocks).toHaveLength(2);

        for (const block of vm.factBlocks) {
            expect([MAT_001, MAT_002]).toContain(block.sourceId);
            expect(block.sourceKnown).toBe(true);
        }
    });

    it('requiresApproval is true because unconfirmed is non-empty', () => {
        expect(vm.requiresApproval).toBe(true);
    });
});

// ─── 3. applyRequestedMaterial: mat-003 joins the selection ───────────────────

describe('applyRequestedMaterial — adding a requested material', () => {
    it('adds mat-003 to the selection containing mat-001 and mat-002', () => {
        const initial = new Set([MAT_001, MAT_002]);
        const extended = applyRequestedMaterial(initial, MAT_003);

        expect(extended.has(MAT_003)).toBe(true);
        expect(extended.has(MAT_001)).toBe(true);
        expect(extended.has(MAT_002)).toBe(true);
        expect(extended.size).toBe(3);
    });

    it('does not mutate the original selection', () => {
        const initial = new Set([MAT_001, MAT_002]);
        applyRequestedMaterial(initial, MAT_003);

        expect(initial.has(MAT_003)).toBe(false);
        expect(initial.size).toBe(2);
    });

    it('adding an already-selected material is idempotent', () => {
        const initial = new Set([MAT_001, MAT_002]);
        const result = applyRequestedMaterial(initial, MAT_001);

        expect(result.size).toBe(2);
        expect(result.has(MAT_001)).toBe(true);
    });
});

// ─── 4. Second-request view-model: Fact X → factBlocks, sourceKnown=true ──────

describe('buildSummaryViewModel — second request (mat-001 + mat-002 + mat-003) — AC 5.4 round-trip', () => {
    const lastRequestIds = new Set([MAT_001, MAT_002, MAT_003]);
    const vm = buildSummaryViewModel(SUMMARY_SECOND_REQUEST, lastRequestIds, DEMO_MATERIALS);

    it('Fact X appears in factBlocks with sourceId mat-003', () => {
        const factXBlock = vm.factBlocks.find((b) => b.fact === FACT_X);

        expect(factXBlock).toBeDefined();
        expect(factXBlock!.sourceId).toBe(MAT_003);
    });

    it('Fact X sourceKnown is true because mat-003 was in the request', () => {
        const factXBlock = vm.factBlocks.find((b) => b.fact === FACT_X);

        expect(factXBlock!.sourceKnown).toBe(true);
    });

    it('sourceContent for mat-003 fact is populated from DEMO_MATERIALS', () => {
        const factXBlock = vm.factBlocks.find((b) => b.fact === FACT_X);
        const mat003Content = DEMO_MATERIALS.find((m) => m.materialId === MAT_003)?.content ?? '';

        expect(factXBlock!.sourceContent).toBe(mat003Content);
        expect(factXBlock!.sourceContent.length).toBeGreaterThan(0);
    });

    it('unconfirmedBlocks is empty — no gaps remain', () => {
        expect(vm.unconfirmedBlocks).toHaveLength(0);
    });

    it('requestedBlocks is empty — all materials are present', () => {
        expect(vm.requestedBlocks).toHaveLength(0);
    });

    it('requiresApproval is false because all claims are confirmed', () => {
        expect(vm.requiresApproval).toBe(false);
    });

    it('all three factBlocks have sourceKnown=true', () => {
        expect(vm.factBlocks).toHaveLength(3);

        for (const block of vm.factBlocks) {
            expect(block.sourceKnown).toBe(true);
        }
    });
});

// ─── 5. buildFeedLines phase ordering ─────────────────────────────────────────

describe('buildFeedLines — deterministic phase order', () => {
    const request = buildReviewRequest('Investigate the disputed charge', new Set([MAT_001, MAT_002]));

    it('returns an empty array before any request is launched', () => {
        const lines = buildFeedLines(
            WorkspaceState.Idle,
            ConsolePhase.AwaitingLaunch,
            null,
            null,
        );

        expect(lines).toHaveLength(0);
    });

    it('emits Request → Context → Policy → Agent → (no terminal line) while running', () => {
        const lines = buildFeedLines(
            WorkspaceState.Running,
            ConsolePhase.Reviewing,
            request,
            null,
        );

        // The first five lines follow the fixed pipeline order.
        expect(lines[0].kind).toBe(FeedEventKind.Request);
        expect(lines[1].kind).toBe(FeedEventKind.Context);
        expect(lines[2].kind).toBe(FeedEventKind.Policy);
        expect(lines[3].kind).toBe(FeedEventKind.Agent);
        // No terminal success/error line while running.
        const hasTerminalLine = lines.some(
            (l) => l.kind === FeedEventKind.Summary || l.kind === FeedEventKind.Error,
        );
        expect(hasTerminalLine).toBe(false);
    });

    it('appends a Summary line on WorkspaceState.Success', () => {
        const lines = buildFeedLines(
            WorkspaceState.Success,
            ConsolePhase.AwaitingApproval,
            request,
            SUMMARY_FIRST_REQUEST,
        );

        const kinds = lines.map((l) => l.kind);
        expect(kinds[0]).toBe(FeedEventKind.Request);
        expect(kinds[1]).toBe(FeedEventKind.Context);
        expect(kinds[2]).toBe(FeedEventKind.Policy);
        expect(kinds[3]).toBe(FeedEventKind.Agent);
        expect(kinds[kinds.length - 1]).toBe(FeedEventKind.Summary);
    });

    it('appends an Error line on WorkspaceState.Error', () => {
        const lines = buildFeedLines(
            WorkspaceState.Error,
            ConsolePhase.AwaitingLaunch,
            request,
            null,
        );

        const lastLine = lines[lines.length - 1];
        expect(lastLine.kind).toBe(FeedEventKind.Error);
    });

    it('every line carries the summary timestamp once available', () => {
        const lines = buildFeedLines(
            WorkspaceState.Success,
            ConsolePhase.AwaitingApproval,
            request,
            SUMMARY_FIRST_REQUEST,
        );

        for (const line of lines) {
            expect(line.time).toBe(SUMMARY_FIRST_REQUEST.timestamp);
        }
    });

    it('Context line tokens include each materialId as a chip', () => {
        const lines = buildFeedLines(
            WorkspaceState.Running,
            ConsolePhase.Reviewing,
            request,
            null,
        );

        const contextLine = lines.find((l) => l.kind === FeedEventKind.Context)!;
        const chipTokens = contextLine.tokens.filter((t) => t.kind === 'chip');

        expect(chipTokens.map((t) => t.text)).toContain(MAT_001);
        expect(chipTokens.map((t) => t.text)).toContain(MAT_002);
    });
});
