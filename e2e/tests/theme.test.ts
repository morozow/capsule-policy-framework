import { test, expect } from '@playwright/test';

test.describe('theme visual parity', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/console');
    await page.waitForLoadState('networkidle');
  });

  test('page background color is #0a0c10 (ink-dark)', async ({ page }) => {
    const bg = await page.evaluate(() =>
      window.getComputedStyle(document.body).backgroundColor,
    );
    expect(bg, `Actual background: ${bg}`).toBe('rgb(10, 12, 16)');
  });

  test('primary accent element color is #ffba66 (amber)', async ({ page }) => {
    // The brand dot in the top-bar carries backgroundColor: CAPSULE_PALETTE.accent.
    // It is aria-hidden; query by its parent Stack then the Box sibling.
    const accentColor = await page.evaluate(() => {
      // Brand dot: first div in the top-bar Stack with backgroundColor set to amber.
      const dots = Array.from(document.querySelectorAll<HTMLElement>('[aria-hidden="true"]'));
      const accentDot = dots.find(
        (el) => window.getComputedStyle(el).backgroundColor === 'rgb(255, 186, 102)',
      );
      return accentDot ? window.getComputedStyle(accentDot).backgroundColor : null;
    });
    expect(accentColor, `Actual accent color: ${accentColor}`).toBe('rgb(255, 186, 102)');
  });

  test('console feed area uses a monospace font-family', async ({ page }) => {
    const fontFamily = await page.evaluate(() => {
      const console = document.querySelector('[aria-label="Agent console"]');
      if (!console) return null;
      // Walk text-bearing children to find any element with a monospace font
      const elements = console.querySelectorAll<HTMLElement>('*');
      for (const el of elements) {
        const ff = window.getComputedStyle(el).fontFamily;
        if (
          ff.includes('ui-monospace') ||
          ff.includes('SF Mono') ||
          ff.includes('Menlo') ||
          ff.includes('monospace')
        ) {
          return ff;
        }
      }
      return null;
    });
    expect(fontFamily, `No monospace font found in Agent console`).not.toBeNull();
  });

  test('console panel has perspective transform active', async ({ page }) => {
    const transform = await page.evaluate(() => {
      const el = document.querySelector('.capsule-console-tilt');
      return el ? window.getComputedStyle(el).transform : '';
    });
    expect(
      transform,
      `Actual transform: ${transform}`,
    ).toMatch(/matrix3d/);
  });
});
