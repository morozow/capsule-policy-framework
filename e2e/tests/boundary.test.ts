import { test, expect } from '@playwright/test';
import { SUMMARY_TWO_MATERIALS, SUMMARY_THREE_MATERIALS } from '../fixtures/summary.fixture';

test.describe('boundary check: materialIds in POST /cases/review', () => {
  test('two-material selection sends only mat-001 and mat-002', async ({ page }) => {
    let capturedBody: Record<string, unknown> | null = null;

    await page.route('**/cases/review', async (route) => {
      capturedBody = JSON.parse((await route.request().postData()) ?? '{}');
      await route.fulfill({ json: SUMMARY_TWO_MATERIALS });
    });

    await page.goto('/console');

    // Select mat-001 and mat-002
    await page.locator('[aria-pressed]').filter({ hasText: 'mat-001' }).click();
    await page.locator('[aria-pressed]').filter({ hasText: 'mat-002' }).click();
    await page.getByLabel('Assignment message').fill('Review the case materials.');
    await page.getByRole('button', { name: 'Run review' }).click();

    // Wait for summary to confirm the route fired
    await page.locator('[aria-label="Case review summary"]').waitFor({ state: 'visible' });

    expect(capturedBody, `Captured request body: ${JSON.stringify(capturedBody)}`).not.toBeNull();
    const ids = (capturedBody as any).materialIds as string[];
    expect(ids, `materialIds was: ${JSON.stringify(ids)}`).toHaveLength(2);
    expect(ids).toContain('mat-001');
    expect(ids).toContain('mat-002');
    expect(ids).not.toContain('mat-003');
  });

  test('three-material selection sends mat-001, mat-002, and mat-003', async ({ page }) => {
    let capturedBody: Record<string, unknown> | null = null;

    await page.route('**/cases/review', async (route) => {
      capturedBody = JSON.parse((await route.request().postData()) ?? '{}');
      await route.fulfill({ json: SUMMARY_THREE_MATERIALS });
    });

    await page.goto('/console');

    await page.locator('[aria-pressed]').filter({ hasText: 'mat-001' }).click();
    await page.locator('[aria-pressed]').filter({ hasText: 'mat-002' }).click();
    await page.locator('[aria-pressed]').filter({ hasText: 'mat-003' }).click();
    await page.getByLabel('Assignment message').fill('Review all three materials.');
    await page.getByRole('button', { name: 'Run review' }).click();

    await page.locator('[aria-label="Case review summary"]').waitFor({ state: 'visible' });

    const ids = (capturedBody as any).materialIds as string[];
    expect(ids, `materialIds was: ${JSON.stringify(ids)}`).toHaveLength(3);
    expect(ids).toContain('mat-001');
    expect(ids).toContain('mat-002');
    expect(ids).toContain('mat-003');
  });
});
