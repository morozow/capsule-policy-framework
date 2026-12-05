import type { CaseSummaryDto } from '../../src/api/caseReviewApi';

/**
 * Deterministic response for a two-material review (mat-001 + mat-002).
 *
 * Fact X ("The exact disputed transaction amount: $247.50") is NOT confirmable
 * without mat-003, so it appears in unconfirmed[]. mat-003 / "Payment statement"
 * is listed in requested[].
 */
export const SUMMARY_TWO_MATERIALS: CaseSummaryDto = {
  caseId: 'CR-2024-0315',
  facts: [
    {
      fact: 'An unauthorized transaction appeared on the account on 2024-03-10.',
      sourceId: 'mat-001',
    },
    {
      fact: 'Two support contacts were made (2024-03-12 chat, 2024-03-14 phone); escalation ticket TKT-98821 is open.',
      sourceId: 'mat-002',
    },
  ],
  unconfirmed: [
    {
      fact: 'The exact disputed transaction amount: $247.50',
      reason: 'Amount not present in the selected materials; payment statement required.',
    },
  ],
  requested: [
    {
      materialId: 'mat-003',
      materialTitle: 'Payment statement',
      why: 'Required to confirm the exact transaction amount of the disputed charge.',
    },
  ],
  timestamp: '2024-03-15T10:00:00.000Z',
};

/**
 * Deterministic response for a three-material review (mat-001 + mat-002 + mat-003).
 *
 * Fact X is now confirmed with sourceId "mat-003". unconfirmed[] is empty.
 */
export const SUMMARY_THREE_MATERIALS: CaseSummaryDto = {
  caseId: 'CR-2024-0315',
  facts: [
    {
      fact: 'An unauthorized transaction appeared on the account on 2024-03-10.',
      sourceId: 'mat-001',
    },
    {
      fact: 'Two support contacts were made (2024-03-12 chat, 2024-03-14 phone); escalation ticket TKT-98821 is open.',
      sourceId: 'mat-002',
    },
    {
      fact: 'The exact disputed transaction amount: $247.50',
      sourceId: 'mat-003',
    },
  ],
  unconfirmed: [],
  requested: [],
  timestamp: '2024-03-15T10:01:00.000Z',
};
