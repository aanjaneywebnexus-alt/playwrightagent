import { expect, test } from '@playwright/test';
import { BASE } from './helpers.js';

test('login form fits the 1366x768 desktop viewport without horizontal clipping', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium', 'Runs once in desktop Chromium.');
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });

  const username = page
    .locator('input[type="text"], input[type="email"], input[autocomplete="username"], input[name*="user" i]')
    .first();
  const password = page.locator('input[type="password"]').first();
  const submit = page.getByRole('button', { name: 'Sign In', exact: true });
  await expect(username).toBeVisible({ timeout: 30_000 });
  await expect(password).toBeVisible({ timeout: 30_000 });
  await expect(submit).toBeVisible({ timeout: 30_000 });

  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();
  expect(viewport).toEqual({ width: 1366, height: 768 });
  for (const [label, control] of [
    ['username', username],
    ['password', password],
    ['Sign In', submit]
  ] as const) {
    const box = await control.boundingBox();
    expect(box, `${label} control has a visible bounding box`).not.toBeNull();
    expect(box!.x, `${label} control starts inside the viewport`).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width, `${label} control is not clipped at the right edge`).toBeLessThanOrEqual(
      viewport!.width
    );
  }

  const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(pageWidth, 'the login page has no horizontal overflow').toBeLessThanOrEqual(viewport!.width);
});
