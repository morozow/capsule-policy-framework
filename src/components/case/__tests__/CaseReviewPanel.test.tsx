/**
 * Unit tests for CaseReviewPanel (spec: capsule-case-review-ui).
 *
 * Covers the panel's side of the launch contract:
 *  - chip click forwards the materialId to `onToggleMaterial` (Req 2.1);
 *  - selected materials render in the hot chip state with a ✓ glyph;
 *  - a blocked launch never reaches `onLaunch` and shows the English
 *    inline hint for the current LaunchBlockReason (Req 2.6);
 *  - the hint is not preemptive — it appears only after an attempt;
 *  - a valid launch forwards exactly once;
 *  - the run button is disabled while `launchDisabled` is true.
 *
 * **Feature: capsule-case-review-ui, task 4.2 — panel launch contract**
 */

/// <reference types="@testing-library/jest-dom/vitest" />

import { describe, expect, it, vi, type Mock } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CaseReviewPanel, {
    LAUNCH_BLOCK_HINTS,
    launchBlockHintText,
} from '../CaseReviewPanel';
import { LaunchBlockReason } from '../../../lib/caseConsole.logic';

interface PanelHarness {
    /** Default props for a valid, launchable panel state. */
    baseProps: {
        selectedMaterialIds: ReadonlySet<string>;
        onToggleMaterial: Mock<(materialId: string) => void>;
        message: string;
        onMessageChange: Mock<(message: string) => void>;
        canLaunch: boolean;
        blockReason: LaunchBlockReason | null;
        onLaunch: Mock<() => void>;
        launchDisabled: boolean;
    };
}

describe('CaseReviewPanel', () => {
    const harness: PanelHarness = {
        baseProps: {
            selectedMaterialIds: new Set(['mat-001']),
            onToggleMaterial: vi.fn<(materialId: string) => void>(),
            message: 'Establish the disputed amount.',
            onMessageChange: vi.fn<(message: string) => void>(),
            canLaunch: true,
            blockReason: null,
            onLaunch: vi.fn<() => void>(),
            launchDisabled: false,
        },
    };

    const renderPanel = (
        overrides: Partial<PanelHarness['baseProps']> = {},
    ) => {
        const props = { ...harness.baseProps, ...overrides };
        return { props, view: render(<CaseReviewPanel {...props} />) };
    };

    it('renders one chip per demo material', () => {
        renderPanel();
        for (const id of ['mat-001', 'mat-002', 'mat-003']) {
            expect(screen.getByText(new RegExp(id))).toBeDefined();
        }
    });

    it('forwards chip clicks to onToggleMaterial (Req 2.1)', async () => {
        const { props } = renderPanel();
        const chip = screen.getByText(/mat-002/);
        await userEvent.click(chip);
        expect(props.onToggleMaterial).toHaveBeenCalledWith('mat-002');
        expect(props.onToggleMaterial).toHaveBeenCalledTimes(1);
    });

    it('marks selected materials with the ✓ glyph', () => {
        renderPanel();
        const selected = screen.getByText(/✓ mat-001/);
        expect(selected).toBeDefined();
        const unselected = screen.getByText(/mat-002 ·/);
        expect(unselected.textContent).not.toContain('✓');
    });

    it('shows no hint before any launch attempt (not preemptive)', () => {
        renderPanel({ canLaunch: false, blockReason: LaunchBlockReason.NoMessage });
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('blocked launch: no onLaunch call, NoMessage hint shown (Req 2.6)', async () => {
        const { props } = renderPanel({
            canLaunch: false,
            blockReason: LaunchBlockReason.NoMessage,
        });
        await userEvent.click(screen.getByRole('button', { name: 'Run review' }));
        expect(props.onLaunch).not.toHaveBeenCalled();
        expect(screen.getByRole('alert').textContent).toBe(
            LAUNCH_BLOCK_HINTS[LaunchBlockReason.NoMessage],
        );
    });

    it('blocked launch with empty selection: NoMaterials hint (Req 2.6)', async () => {
        const { props } = renderPanel({
            selectedMaterialIds: new Set<string>(),
            canLaunch: false,
            blockReason: LaunchBlockReason.NoMaterials,
        });
        await userEvent.click(screen.getByRole('button', { name: 'Run review' }));
        expect(props.onLaunch).not.toHaveBeenCalled();
        expect(screen.getByRole('alert').textContent).toBe(
            LAUNCH_BLOCK_HINTS[LaunchBlockReason.NoMaterials],
        );
    });

    it('valid launch: forwards onLaunch exactly once', async () => {
        const { props } = renderPanel();
        await userEvent.click(screen.getByRole('button', { name: 'Run review' }));
        expect(props.onLaunch).toHaveBeenCalledTimes(1);
    });

    it('disables the run button while launchDisabled', () => {
        renderPanel({ launchDisabled: true });
        expect(screen.getByRole('button', { name: 'Run review' })).toBeDisabled();
    });

    it('hint clears once the blocking condition is resolved', async () => {
        const { props, view } = renderPanel({
            canLaunch: false,
            blockReason: LaunchBlockReason.NoMessage,
        });
        await userEvent.click(screen.getByRole('button', { name: 'Run review' }));
        expect(screen.getByRole('alert')).toBeDefined();

        view.rerender(
            <CaseReviewPanel
                {...props}
                message="now filled"
                canLaunch={true}
                blockReason={null}
            />,
        );
        expect(screen.queryByRole('alert')).toBeNull();
    });
});

describe('launchBlockHintText', () => {
    it('maps every reason to its English hint and null to empty', () => {
        expect(launchBlockHintText(LaunchBlockReason.NoMessage)).toBe(
            'Enter the assignment message',
        );
        expect(launchBlockHintText(LaunchBlockReason.NoMaterials)).toBe(
            'Select at least one material',
        );
        expect(launchBlockHintText(null)).toBe('');
    });
});
