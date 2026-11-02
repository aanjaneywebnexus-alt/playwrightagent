import { test, expect } from '@playwright/test';
import { loginPath } from '../src/config.js';
// Non-submitting checks: safe even when the target is live.
test.beforeEach(async ({ page }) => {
  await page.goto(loginPath, { waitUntil: 'domcontentloaded' });
});
test('login controls are visible', async ({ page }) => {
  await expect(page.locator('input[type=password]').first()).toBeVisible();
  await expect(
    page.locator('input[type=email], input[autocomplete=username], input[name*=email i]').first()
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /log\s*in|sign\s*in/i }).first()).toBeVisible();
});
test('typing password does not submit', async ({ page }) => {
  const pwd = page.locator('input[type=password]').first();
  await expect(pwd).toBeVisible();
  await pwd.fill('SYNTHETIC_NO_REAL_PASSWORD');
  await expect(pwd).toHaveValue('SYNTHETIC_NO_REAL_PASSWORD');
  await expect(page).toHaveURL(/\/login(?:[/?#]|$)/);
});
test('fields fit mobile and desktop viewport', async ({ page }) => {
  for (const element of [
    page.locator('input[type=password]').first(),
    page.locator('input[type=email], input[autocomplete=username], input[name*=email i]').first()
  ]) {
    await expect(element).toBeVisible();
    const b = await element.boundingBox();
    const vp = page.viewportSize();
    expect(b).not.toBeNull();
    expect(vp).not.toBeNull();
    expect(b!.x).toBeGreaterThanOrEqual(-1);
    expect(b!.x + b!.width).toBeLessThanOrEqual(vp!.width + 1);
  }
});
test('forgot-password entry point is shown', async ({ page }) => {
  await expect(page.getByText(/forgot\s+password/i).first()).toBeVisible();
});
