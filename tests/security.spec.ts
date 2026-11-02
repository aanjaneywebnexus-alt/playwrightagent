import { test, expect } from '@playwright/test';
import { loginPath } from '../src/config.js';
// Safe UI checks only; these are not a substitute for server-side authorization tests.
test('login form uses masked password input', async ({ page }) => {
  await page.goto(loginPath);
  await expect(page.locator('input[type=password]').first()).toBeVisible();
});
