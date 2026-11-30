import { expect, test } from '@playwright/test';
import { BASE, closeQuietly, loginAs } from './helpers.js';

test('logout clears the browser session and protected routes require a fresh login', async ({ browser }) => {
  test.setTimeout(120_000);
  const { page, context, result } = await loginAs(browser, 'teacher');
  try {
    expect(result.ok, `teacher login: ${result.message}`).toBe(true);
    await expect(page.getByRole('heading', { name: 'Welcome to ONE WAY EDUCATION', level: 1 })).toBeVisible({
      timeout: 30_000
    });
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('OweAuth.accessToken'))).not.toBeNull();

    await page.getByRole('button', { name: 'User menu' }).click();
    await page.getByRole('menuitem', { name: 'Logout' }).click();
    await expect(page).toHaveURL(/\/login(?:[/?#]|$)/, { timeout: 20_000 });
    await expect(page.locator('input[type=password]')).toBeVisible();
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('OweAuth.accessToken'))).toBeNull();

    await page.goto(`${BASE}/teacher/home`, { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/login(?:[/?#]|$)/, { timeout: 20_000 });
    await expect(page.locator('input[type=password]')).toBeVisible();
  } finally {
    await closeQuietly(context);
  }
});
