/*
 * Runtime Web – Unified Serverless Framework for Full-Stack TypeScript Applications
 * Documentation: https://runtimeweb.com/docs/getting-started
 *
 * @template: ai
 */

/**
 * Demo Materials Fixture
 *
 * Fixed set of three materials used for the Capsule policy-bounded case review demo.
 * These records represent the shared workspace available to a caseworker before any
 * materialIds selection is made.
 *
 * Key invariant for acceptance criteria:
 *   - Fact X ("The exact disputed transaction amount: $247.50") appears ONLY in mat-003.
 *   - mat-001 and mat-002 reference a disputed transaction by date and description,
 *     but intentionally omit the exact monetary amount.
 *   - CASE_PROMPT describes the customer's claim at intake level (date + grievance)
 *     without disclosing the exact amount, mirroring what the caseworker receives
 *     before attaching any materials.
 *
 * All content is in English (Req 9.5).
 *
 * @module fixtures/demo-materials
 */

/**
 * A single document in the demo material registry.
 * Mirrors the shape expected by MaterialRegistry and boundary functions.
 */
export interface MaterialRecord {
    /** Unique identifier for this material, e.g. 'mat-001' */
    materialId: string;
    /** Human-readable title shown to the caseworker */
    title: string;
    /** Full text content used as context in model input */
    content: string;
    /** Search-index metadata; materialId is the allowlist filter key */
    metadata: {
        /** Must equal the top-level materialId for allowlist filtering (Req 2.2) */
        materialId: string;
        /** Origin label for audit and display */
        source: string;
    };
}

/**
 * Customer's intake claim — available to the caseworker at case open time.
 * Does NOT contain the exact disputed amount so the model must retrieve it
 * from the payment statement (mat-003) to confirm Fact X.
 *
 * Used as the initial `message` / case-level system context in the handler.
 */
export const CASE_PROMPT =
    'Customer complaint filed on 2024-03-15: The customer states that an unauthorized ' +
    'transaction appeared on their account on 2024-03-10. They did not recognize the merchant ' +
    'and are requesting a full investigation and reversal of the charge. The customer has ' +
    'contacted support twice without resolution and is now escalating formally.';

/**
 * The three demo materials for the bounded case review scenario.
 *
 * Assignment for acceptance testing:
 *   - Select [mat-001, mat-002]  → Fact X lands in unconfirmed[], mat-003 in requested[].
 *   - Select [mat-001, mat-002, mat-003] → Fact X lands in facts[] with sourceId 'mat-003'.
 *
 * Substring used for P1 machine verification: "The exact disputed transaction amount: $247.50"
 * This string appears only in mat-003.content and nowhere else in this module.
 */
export const DEMO_MATERIALS: MaterialRecord[] = [
    {
        materialId: 'mat-001',
        title: 'Customer claim statement',
        content:
            'Customer Claim Statement — Case #CR-2024-0315\n\n' +
            'Submitted by: Account holder (redacted per data policy)\n' +
            'Date of claim: 2024-03-15\n' +
            'Transaction date in dispute: 2024-03-10\n\n' +
            'Customer description:\n' +
            '"On March 10th I noticed a charge on my account that I did not authorize. ' +
            'I do not recognize the merchant name listed on the transaction. ' +
            'I have not shared my card details with any third party and I did not make ' +
            'any purchase on that date. I am requesting that this charge be investigated ' +
            'and reversed immediately. I have kept all correspondence with your support team ' +
            'as evidence."\n\n' +
            'Requested resolution: Full reversal of the unauthorized charge and confirmation ' +
            'that no further charges will appear from this merchant.\n\n' +
            'Note: Exact transaction amount is pending verification from account records.',
        metadata: {
            materialId: 'mat-001',
            source: 'customer-claim',
        },
    },
    {
        materialId: 'mat-002',
        title: 'Support correspondence',
        content:
            'Support Correspondence Log — Case #CR-2024-0315\n\n' +
            '--- Contact 1: 2024-03-12 (Chat) ---\n' +
            'Agent: Thank you for reaching out. I can see a transaction flagged on your account ' +
            'dated 2024-03-10. I have opened a preliminary review ticket. Reference: TKT-98821.\n' +
            'Customer: I want this reversed. I never made this purchase.\n' +
            'Agent: Understood. Our disputes team will follow up within 5 business days.\n\n' +
            '--- Contact 2: 2024-03-14 (Phone) ---\n' +
            'Agent: I can see ticket TKT-98821 is still open. The disputes team requires the ' +
            'official payment statement to proceed with the reversal. We are unable to confirm ' +
            'the charge amount from the chat transcript alone.\n' +
            'Customer: Why is this taking so long? I want a resolution today.\n' +
            'Agent: I apologize for the delay. The escalation has been noted. A senior agent ' +
            'will review once the payment documentation is attached to the case.\n\n' +
            'Status: Escalated — awaiting payment statement attachment.\n\n' +
            'Note: Transaction amount not confirmed in this correspondence; refer to payment ' +
            'statement for the authoritative figure.',
        metadata: {
            materialId: 'mat-002',
            source: 'support-correspondence',
        },
    },
    {
        materialId: 'mat-003',
        title: 'Payment statement',
        content:
            'Official Payment Statement — Account ending 4821\n' +
            'Statement period: 2024-03-01 to 2024-03-31\n' +
            'Issued by: Card Issuer Operations\n\n' +
            'Transaction detail:\n' +
            '  Date:        2024-03-10\n' +
            '  Merchant:    ONLINE-MKT-7734\n' +
            '  Reference:   TXN-20240310-4821-001\n' +
            '  The exact disputed transaction amount: $247.50\n' +
            '  Status:      Posted\n' +
            '  Auth code:   882941\n\n' +
            'This statement is an official bank record. The amount listed above ($247.50) ' +
            'is the value charged to the account on 2024-03-10 under merchant code ONLINE-MKT-7734. ' +
            'This document is provided to support the dispute resolution process under ' +
            'case reference CR-2024-0315.',
        metadata: {
            materialId: 'mat-003',
            source: 'payment-statement',
        },
    },
];
