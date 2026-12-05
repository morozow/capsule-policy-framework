import { test, expect } from '@playwright/test';

test.describe('console page renders correctly', () => {
  test('no uncaught JS errors on load', async ({ page }) => {
    const errors: Error[] = [];
    page.on('pageerror', (err) => errors.push(err));

    await page.goto('/console');
    await page.waitForLoadState('networkidle');

    expect(errors).toHaveLength(0);
  });

  test('brand element "Capsule" is visible', async ({ page }) => {
    await page.goto('/console');
    await expect(page.getByText('Capsule').first()).toBeVisible();
  });

  test('all three Demo Material Set chips are visible', async ({ page }) => {
    await page.goto('/console');
    await expect(page.getByText(/mat-001/)).toBeVisible();
    await expect(page.getByText(/mat-002/)).toBeVisible();
    await expect(page.getByText(/mat-003/)).toBeVisible();
  });

  test('"Run review" button is present and disabled before selection', async ({ page }) => {
    await page.goto('/console');
    const button = page.getByRole('button', { name: 'Run review' });
    await expect(button).toBeVisible();
    await expect(button).toBeDisabled();
  });
});
