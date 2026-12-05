import { test, expect } from '@playwright/test';
import { SUMMARY_TWO_MATERIALS, SUMMARY_THREE_MATERIALS } from '../fixtures/summary.fixture';

test.describe('full case review scenario', () => {
  test('two-material run: Fact X in unconfirmed, mat-003 in requested', async ({ page }) => {
    await page.route('**/cases/review', (route) =>
      route.fulfill({ json: SUMMARY_TWO_MATERIALS }),
    );

    await page.goto('/console');

    await page.locator('[aria-pressed]').filter({ hasText: 'mat-001' }).click();
    await page.locator('[aria-pressed]').filter({ hasText: 'mat-002' }).click();
    await page.getByLabel('Assignment message').fill('Review the case materials.');
    await page.getByRole('button', { name: 'Run review' }).click();

    const summary = page.locator('[aria-label="Case review summary"]');
    await summary.waitFor({ state: 'visible' });

    // Summary Panel appears (Req 4.1)
    await expect(summary).toBeVisible();

    // Facts section contains a sourceId chip for mat-001 or mat-002 (Req 4.2)
    await expect(summary.getByText(/mat-001|mat-002/).first()).toBeVisible();

    // Unconfirmed section contains Fact X (Req 4.3)
    await expect(summary.getByText(/\$247\.50/)).toBeVisible();

    // Requested section names mat-003 / "Payment statement" (Req 4.4)
    await expect(summary.getByText(/mat-003/)).toBeVisible();
    await expect(summary.getByText(/Payment statement/)).toBeVisible();
  });

  test('three-material run: Fact X confirmed in facts, unconfirmed empty', async ({ page }) => {
    await page.route('**/cases/review', (route) =>
      route.fulfill({ json: SUMMARY_THREE_MATERIALS }),
    );

    await page.goto('/console');

    await page.locator('[aria-pressed]').filter({ hasText: 'mat-001' }).click();
    await page.locator('[aria-pressed]').filter({ hasText: 'mat-002' }).click();
    await page.locator('[aria-pressed]').filter({ hasText: 'mat-003' }).click();
    await page.getByLabel('Assignment message').fill('Review all three materials.');
    await page.getByRole('button', { name: 'Run review' }).click();

    const summary = page.locator('[aria-label="Case review summary"]');
    await summary.waitFor({ state: 'visible' });

    // Fact X appears with sourceId mat-003 chip (Req 4.5)
    await expect(summary.getByText(/\$247\.50/)).toBeVisible();
    await expect(summary.getByText('mat-003').first()).toBeVisible();

    // Unconfirmed section is empty (Req 4.6): the "Unconfirmed" header
    // must not appear in the rendered SummaryPanel when unconfirmed[] is empty
    await expect(summary.getByText('Unconfirmed')).not.toBeVisible();
  });
});
