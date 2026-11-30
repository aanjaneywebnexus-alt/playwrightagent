import { expect } from '@playwright/test';
import { BASE, nosotrosTest, settle } from './helpers.js';

// Verify role boundaries in the browser, separately from the API authorization matrix.
const { test } = nosotrosTest('student', 'student-route-guards');
test.describe.configure({ timeout: 90_000 });
test.use({ trace: 'off', video: 'off' });

test('a student cannot open the teacher dashboard by direct URL', async ({ page }) => {
  await page.goto(`${BASE}/teacher/home`, { waitUntil: 'domcontentloaded' });
  await settle(page, 1200);

  await expect(page.getByRole('heading', { name: 'Welcome to ONE WAY EDUCATION', level: 1 })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Teacher main navigation' })).toHaveCount(0);
  await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/);
});

test('a student cannot open SuperAdmin User Management by direct URL', async ({ page }) => {
  await page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
  await settle(page, 1200);

  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Students', exact: true })).toHaveCount(0);
  await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/);
});
