/**
 * CaseReviewPanel — the operator-facing launch surface of the Boundary
 * Console (spec: capsule-case-review-ui, design §4).
 *
 * Responsibilities (single, thin view; all decisions live in
 * `src/lib/caseConsole.logic.ts`, owned by ConsolePage):
 *  - render the demo material selector as chips (selected → `hot` variant
 *    with a ✓ glyph) and forward toggles to the parent via
 *    {@link CaseReviewPanelProps.onToggleMaterial};
 *  - render the multiline assignment message field (mono styling comes from
 *    the theme's `MuiTextField` defaults);
 *  - render the "Run review" call to action. A blocked launch never reaches
 *    the parent (Req 2.6 — the request is not sent): an invalid attempt
 *    flips an internal submitted flag and surfaces the English inline hint
 *    for the current {@link LaunchBlockReason}. The hint is reactive, not
 *    preemptive — it appears only after an attempt and disappears as soon
 *    as the blocking condition is resolved.
 *
 * Render purity (design SSR invariant): no `window`, no `Date`, no random,
 * no side effects during render. All state changes happen in event handlers.
 *
 * @module components/case/CaseReviewPanel
 */

import { useState, type JSX } from 'react';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import {
    CapsuleButtonVariant,
    CapsuleChipVariant,
    CAPSULE_PALETTE,
} from '../../theme/capsule.theme';
import {
    DEMO_MATERIALS,
    LaunchBlockReason,
    type DemoMaterial,
} from '../../lib/caseConsole.logic';

// ─── Hint copy (English, per the language mandate) ───────────────────────────

/**
 * Canonical English inline hints per launch block reason.
 * Exported for the ConsolePage wiring tests (task 4.5) so the hint text has
 * a single source of truth.
 */
export const LAUNCH_BLOCK_HINTS: Readonly<
    Record<LaunchBlockReason, string>
> = {
    [LaunchBlockReason.NoMaterials]: 'Select at least one material',
    [LaunchBlockReason.NoMessage]: 'Enter the assignment message',
};

/**
 * Resolves the inline hint for a block reason, or an empty string when the
 * launch is valid (`reason === null`).
 */
export function launchBlockHintText(
    reason: LaunchBlockReason | null,
): string {
    return reason === null ? '' : LAUNCH_BLOCK_HINTS[reason];
}

// ─── Props contract ─────────────────────────────────────────────────────────

/**
 * Explicit contract between ConsolePage and the launch panel.
 *
 * The parent owns every piece of state and every decision (selection,
 * message, validation via `validateLaunch`); the panel is a pure projection
 * of that state plus the two operator gestures (toggle material, launch).
 */
export interface CaseReviewPanelProps {
    /** Materials currently selected (chip hot state, launch eligibility). */
    selectedMaterialIds: ReadonlySet<string>;
    /** Toggle one demo material in the selection (applies `updateSelection`). */
    onToggleMaterial: (materialId: string) => void;
    /** Current assignment message text. */
    message: string;
    /** Assignment message change (controlled input). */
    onMessageChange: (message: string) => void;
    /** Result of `validateLaunch(message, selection)`. */
    canLaunch: boolean;
    /** Blocking reason when `canLaunch === false`, else null. */
    blockReason: LaunchBlockReason | null;
    /** Launch callback — invoked ONLY for a valid attempt (Req 2.6). */
    onLaunch: () => void;
    /** True while a review is running (or otherwise not launchable). */
    launchDisabled: boolean;
}

// ─── Component ───────────────────────────────────────────────────────────────

/**
 * The left-column launch panel: material selector, assignment message,
 * run button and the post-attempt inline hint.
 */
export default function CaseReviewPanel({
    selectedMaterialIds,
    onToggleMaterial,
    message,
    onMessageChange,
    canLaunch,
    blockReason,
    onLaunch,
    launchDisabled,
}: CaseReviewPanelProps): JSX.Element {
    // Set only by an invalid launch attempt; cleared by the next valid state.
    // This is what keeps the hint reactive-but-late (never preemptive).
    const [attemptedInvalidLaunch, setAttemptedInvalidLaunch] = useState(false);

    const showHint = attemptedInvalidLaunch && !canLaunch;
    const hintText = launchBlockHintText(blockReason);

    /** Launch gesture: valid attempts proceed; invalid ones stay local. */
    const handleLaunch = (): void => {
        if (canLaunch) {
            setAttemptedInvalidLaunch(false);
            onLaunch();
            return;
        }
        setAttemptedInvalidLaunch(true);
    };

    return (
        <Stack component="section" spacing={2.5} aria-label="Case review launcher">
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                {DEMO_MATERIALS.map((material: DemoMaterial) => {
                    const selected = selectedMaterialIds.has(material.materialId);
                    return (
                        <Chip
                            key={material.materialId}
                            label={
                                selected
                                    ? `✓ ${material.materialId} · ${material.title}`
                                    : `${material.materialId} · ${material.title}`
                            }
                            variant={
                                selected
                                    ? CapsuleChipVariant.Hot
                                    : CapsuleChipVariant.Standard
                            }
                            onClick={() => onToggleMaterial(material.materialId)}
                            aria-pressed={selected}
                        />
                    );
                })}
            </Stack>

            <TextField
                label="Assignment message"
                placeholder="Describe what the reviewer must establish…"
                multiline
                minRows={4}
                value={message}
                onChange={(event) => onMessageChange(event.target.value)}
                slotProps={{
                    htmlInput: { 'data-testid': 'assignment-message' },
                }}
            />

            {showHint ? (
                <Typography
                    variant="mono"
                    role="alert"
                    sx={{ color: CAPSULE_PALETTE.warn, fontSize: '.8rem' }}
                >
                    {hintText}
                </Typography>
            ) : null}

            <Button
                variant={CapsuleButtonVariant.Cta}
                disabled={launchDisabled}
                onClick={handleLaunch}
                sx={{ alignSelf: 'flex-start' }}
            >
                Run review
            </Button>
        </Stack>
    );
}
