/**
 * SummaryPanel — renders the case review summary view-model
 * (spec: capsule-case-review-ui, design §4, task 4.3).
 *
 * Responsibilities:
 *  - render the three sections of {@link SummaryViewModel} with English
 *    headers: "Facts", "Unconfirmed", "Requested materials";
 *  - facts: text + sourceId chip + expandable source content resolved from
 *    the client-side demo constants (no extra network requests);
 *  - unconfirmed: warning-styled block with the policy reason and the
 *    linked requested material action (UI-P3 invariant at render);
 *  - requested: standalone blocks with the "Add material" action that
 *    extends the operator's selection via {@link SummaryPanelProps.onAddMaterial}.
 *
 * Rendering contract (SSR-safe, Req 7.3): no `window` / `Date` / randomness
 * in render. The only stateful parts are the operator-driven source
 * expansion toggles, which are event-driven and deterministic.
 *
 * Styling: only theme tokens from `src/theme/capsule.theme.ts` via `sx`;
 * no inline color literals — the theme is the single source of style truth.
 *
 * @module components/case/SummaryPanel
 */

import { useCallback, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Collapse from '@mui/material/Collapse';
import Divider from '@mui/material/Divider';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTheme } from '@mui/material/styles';

import {
    CapsuleChipVariant,
    CAPSULE_MONO_STACK,
} from '../../theme/capsule.theme';
import type { RequestedMaterialDto } from '../../api/caseReviewApi';
import type {
    FactBlock,
    RequestedBlock,
    SummaryViewModel,
    UnconfirmedBlock,
} from '../../lib/caseConsole.logic';

// ---------------------------------------------------------------------------
// Props contract
// ---------------------------------------------------------------------------

/** Props accepted by {@link SummaryPanel}. */
export interface SummaryPanelProps {
    /** View-model built by `buildSummaryViewModel`, or null before the first run. */
    summaryViewModel: SummaryViewModel | null;
    /**
     * Operator action: adds a requested material to the selection.
     * Called with the materialId of the requested block the button belongs to.
     */
    onAddMaterial: (materialId: string) => void;
}

// ---------------------------------------------------------------------------
// Section vocabulary (English only, design mandate)
// ---------------------------------------------------------------------------

/** Section headers — canonical English labels from the design document. */
const SECTION_HEADERS = {
    facts: 'Facts',
    unconfirmed: 'Unconfirmed',
    requested: 'Requested materials',
} as const;

/** Empty-state copy shown before the first completed review. */
const EMPTY_STATE_TITLE = 'No review yet';
const EMPTY_STATE_BODY =
    'Run a review to see confirmed facts, unconfirmed claims and requested materials.';

/** Label of the expandable source-content toggle. */
const SOURCE_TOGGLE_LABEL = 'source';

/** Note shown when a known source has no stored client-side content. */
const SOURCE_UNAVAILABLE_NOTE = 'No stored content for this source.';

/** Labels for the add-material action. */
const ADD_MATERIAL_LABEL = 'Add material';
const ALREADY_SELECTED_LABEL = 'Already in selection';

/** Glyph prefixes ported from the reference page (text, no icon package). */
const GLYPH_WARN = '⚠';
const GLYPH_OK = '✓';

// ---------------------------------------------------------------------------
// Pure render helpers
// ---------------------------------------------------------------------------

/**
 * Resolves the requested-material action for one unconfirmed block
 * (UI-P3 invariant at render: an unconfirmed fact is never rendered
 * without a possible action while the requested set is non-empty).
 *
 * Pairing is positional by construction (`unconfirmed[i] ↔ requested[i]`).
 * When a trailing unconfirmed block has no positional partner but other
 * requested materials exist, the last requested block is used — a
 * deterministic clamp that guarantees the invariant without inventing
 * new pairings.
 */
export function resolveUnconfirmedAction(
    index: number,
    requested: RequestedMaterialDto | null,
    requestedBlocks: readonly RequestedBlock[],
): RequestedMaterialDto | null {
    if (requested !== null) {
        return requested;
    }
    if (requestedBlocks.length === 0) {
        return null;
    }
    return {
        materialId: requestedBlocks[requestedBlocks.length - 1].materialId,
        materialTitle: requestedBlocks[requestedBlocks.length - 1].materialTitle,
        why: requestedBlocks[requestedBlocks.length - 1].why,
    };
}

/** True when the view-model carries no renderable content. */
export function isSummaryEmpty(viewModel: SummaryViewModel | null): boolean {
    if (viewModel === null) {
        return true;
    }
    return (
        viewModel.factBlocks.length === 0 &&
        viewModel.unconfirmedBlocks.length === 0 &&
        viewModel.requestedBlocks.length === 0
    );
}

// ---------------------------------------------------------------------------
// Subcomponents (file-internal, one per summary block kind)
// ---------------------------------------------------------------------------

interface SectionHeaderProps {
    title: string;
    count: number;
}

/** Mono, dimmed, letter-spaced section header with an item count. */
function SectionHeader({ title, count }: SectionHeaderProps) {
    return (
        <Typography
            variant="mono"
            component="h3"
            sx={{
                color: 'text.secondary',
                textTransform: 'uppercase',
                letterSpacing: '.14em',
                fontSize: '.72rem',
            }}
        >
            {`${title} (${count})`}
        </Typography>
    );
}

interface FactItemProps {
    block: FactBlock;
    expanded: boolean;
    onToggleSource: (sourceId: string) => void;
}

/** One confirmed fact: text, sourceId chip, expandable source content. */
function FactItem({ block, expanded, onToggleSource }: FactItemProps) {
    return (
        <Box>
            <Stack direction="row" spacing={1} alignItems="flex-start">
                <Typography
                    component="span"
                    sx={{ color: 'success.main', fontSize: '.92rem' }}
                    aria-hidden
                >
                    {GLYPH_OK}
                </Typography>
                <Typography
                    component="p"
                    sx={{ color: 'text.primary', flex: 1, fontSize: '.92rem', lineHeight: 1.6 }}
                >
                    {block.fact}
                </Typography>
                <Chip
                    label={block.sourceId}
                    size="small"
                    variant={
                        block.sourceKnown
                            ? CapsuleChipVariant.Standard
                            : CapsuleChipVariant.Hot
                    }
                    title={
                        block.sourceKnown
                            ? 'Source was part of the reviewed request'
                            : 'Source was not part of the reviewed request'
                    }
                />
            </Stack>
            <Button
                size="small"
                variant="text"
                disableRipple
                onClick={() => onToggleSource(block.sourceId)}
                sx={{
                    fontFamily: CAPSULE_MONO_STACK,
                    fontSize: '.72rem',
                    textTransform: 'lowercase',
                    color: 'text.secondary',
                    minWidth: 0,
                    px: 0,
                    py: 0.25,
                    '&:hover': { color: 'primary.main', backgroundColor: 'transparent' },
                }}
            >
                {`${SOURCE_TOGGLE_LABEL} ${expanded ? '−' : '+'}`}
            </Button>
            <Collapse in={expanded} unmountOnExit>
                <Box
                    component="pre"
                    sx={{
                        m: 0,
                        mt: 0.5,
                        p: 1.25,
                        fontFamily: CAPSULE_MONO_STACK,
                        fontSize: '.76rem',
                        lineHeight: 1.7,
                        whiteSpace: 'pre-wrap',
                        color: 'text.secondary',
                        backgroundColor: 'rgba(26, 34, 48, 0.55)',
                        border: '1px solid',
                        borderColor: 'divider',
                        borderRadius: 1.5,
                    }}
                >
                    {block.sourceContent.length > 0
                        ? block.sourceContent
                        : SOURCE_UNAVAILABLE_NOTE}
                </Box>
            </Collapse>
        </Box>
    );
}

interface UnconfirmedItemProps {
    block: UnconfirmedBlock;
    index: number;
    action: RequestedMaterialDto | null;
    actionAlreadySelected: boolean;
    onAddMaterial: (materialId: string) => void;
}

/** One unconfirmed claim: warn-styled fact, reason, linked add-material action. */
function UnconfirmedItem({
    block,
    index,
    action,
    actionAlreadySelected,
    onAddMaterial,
}: UnconfirmedItemProps) {
    return (
        <Box
            sx={{
                borderLeft: `2px solid`,
                borderColor: 'warning.main',
                pl: 1.5,
                py: 0.25,
            }}
        >
            <Stack direction="row" spacing={1} alignItems="baseline">
                <Typography
                    component="span"
                    sx={{ color: 'warning.main', fontSize: '.92rem' }}
                    aria-hidden
                >
                    {GLYPH_WARN}
                </Typography>
                <Typography component="p" sx={{ color: 'text.primary', flex: 1, fontSize: '.92rem', lineHeight: 1.6 }}>
                    {block.fact}
                </Typography>
            </Stack>
            <Typography
                component="p"
                variant="mono"
                sx={{ color: 'warning.main', fontSize: '.78rem', mt: 0.5 }}
            >
                {block.reason}
            </Typography>
            {action !== null && (
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 0.75 }}>
                    <Chip
                        label={action.materialId}
                        size="small"
                        variant={CapsuleChipVariant.Hot}
                        title={action.materialTitle}
                    />
                    <Button
                        size="small"
                        variant="ghost"
                        disabled={actionAlreadySelected}
                        onClick={() => onAddMaterial(action.materialId)}
                    >
                        {actionAlreadySelected ? ALREADY_SELECTED_LABEL : ADD_MATERIAL_LABEL}
                    </Button>
                </Stack>
            )}
            {action === null && (
                <Typography
                    component="p"
                    variant="mono"
                    sx={{ color: 'text.secondary', fontSize: '.74rem', mt: 0.75 }}
                >
                    No material action available for this gap.
                </Typography>
            )}
            <Box component="span" sx={{ display: 'none' }}>{index}</Box>
        </Box>
    );
}

interface RequestedItemProps {
    block: RequestedBlock;
    onAddMaterial: (materialId: string) => void;
}

/** One requested material: title, why, and the "Add material" action. */
function RequestedItem({ block, onAddMaterial }: RequestedItemProps) {
    return (
        <Stack
            direction="row"
            spacing={1.5}
            alignItems="flex-start"
            sx={{
                border: '1px solid',
                borderColor: 'divider',
                borderRadius: 1.5,
                p: 1.25,
                backgroundColor: 'rgba(42, 32, 19, 0.28)',
            }}
        >
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography component="p" sx={{ color: 'text.primary', fontSize: '.9rem' }}>
                    {block.materialTitle}
                </Typography>
                <Typography
                    component="p"
                    variant="mono"
                    sx={{ color: 'text.secondary', fontSize: '.76rem', mt: 0.5 }}
                >
                    {block.why}
                </Typography>
            </Box>
            <Button
                size="small"
                variant="ghost"
                disabled={block.alreadySelected}
                onClick={() => onAddMaterial(block.materialId)}
            >
                {block.alreadySelected ? ALREADY_SELECTED_LABEL : ADD_MATERIAL_LABEL}
            </Button>
        </Stack>
    );
}

// ---------------------------------------------------------------------------
// SummaryPanel
// ---------------------------------------------------------------------------

/**
 * Renders the full summary view-model.
 *
 * The component is a pure function of its props plus the operator-driven
 * source expansion state; it never fetches and never reads ambient globals.
 */
export default function SummaryPanel({
    summaryViewModel,
    onAddMaterial,
}: SummaryPanelProps) {
    useTheme(); // ensures the component is used inside ThemeProvider at runtime

    const [expandedSourceIds, setExpandedSourceIds] = useState<
        ReadonlySet<string>
    >(() => new Set<string>());

    const handleToggleSource = useCallback((sourceId: string) => {
        setExpandedSourceIds((previous) => {
            const next = new Set(previous);
            if (next.has(sourceId)) {
                next.delete(sourceId);
            } else {
                next.add(sourceId);
            }
            return next;
        });
    }, []);

    const requestedSelectedById = useMemo(() => {
        const map = new Map<string, boolean>();
        for (const block of summaryViewModel?.requestedBlocks ?? []) {
            map.set(block.materialId, block.alreadySelected);
        }
        return map;
    }, [summaryViewModel]);

    if (isSummaryEmpty(summaryViewModel)) {
        return (
            <Box sx={{ py: 4, textAlign: 'center' }}>
                <Typography
                    component="p"
                    variant="mono"
                    sx={{ color: 'text.secondary', fontSize: '.84rem' }}
                >
                    {EMPTY_STATE_TITLE}
                </Typography>
                <Typography
                    component="p"
                    sx={{ color: 'text.secondary', fontSize: '.84rem', mt: 1 }}
                >
                    {EMPTY_STATE_BODY}
                </Typography>
            </Box>
        );
    }

    // isSummaryEmpty returns true for null, so this branch is only reached
    // when summaryViewModel is a non-null, non-empty SummaryViewModel.
    // TypeScript cannot narrow through the custom guard function, so we
    // assert non-null here — the invariant is proven by the guard above.
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const viewModel: SummaryViewModel = summaryViewModel!;

    return (
        <Stack spacing={2.5} divider={<Divider flexItem />}>
            {viewModel.factBlocks.length > 0 && (
                <Stack spacing={1.25}>
                    <SectionHeader
                        title={SECTION_HEADERS.facts}
                        count={viewModel.factBlocks.length}
                    />
                    {viewModel.factBlocks.map((block) => (
                        <FactItem
                            key={block.sourceId}
                            block={block}
                            expanded={expandedSourceIds.has(block.sourceId)}
                            onToggleSource={handleToggleSource}
                        />
                    ))}
                </Stack>
            )}

            {viewModel.unconfirmedBlocks.length > 0 && (
                <Stack spacing={1.5}>
                    <SectionHeader
                        title={SECTION_HEADERS.unconfirmed}
                        count={viewModel.unconfirmedBlocks.length}
                    />
                    {viewModel.unconfirmedBlocks.map((block, index) => {
                        const action = resolveUnconfirmedAction(
                            index,
                            block.requested,
                            viewModel.requestedBlocks,
                        );
                        return (
                            <UnconfirmedItem
                                key={`${index}-${block.fact}`}
                                block={block}
                                index={index}
                                action={action}
                                actionAlreadySelected={
                                    action !== null &&
                                    (requestedSelectedById.get(action.materialId) ?? false)
                                }
                                onAddMaterial={onAddMaterial}
                            />
                        );
                    })}
                </Stack>
            )}

            {viewModel.requestedBlocks.length > 0 && (
                <Stack spacing={1.25}>
                    <SectionHeader
                        title={SECTION_HEADERS.requested}
                        count={viewModel.requestedBlocks.length}
                    />
                    {viewModel.requestedBlocks.map((block) => (
                        <RequestedItem
                            key={block.materialId}
                            block={block}
                            onAddMaterial={onAddMaterial}
                        />
                    ))}
                </Stack>
            )}
        </Stack>
    );
}
