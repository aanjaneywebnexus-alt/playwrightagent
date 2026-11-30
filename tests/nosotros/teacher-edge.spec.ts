import { expect, type Page } from '@playwright/test';
import { BASE, nosotrosTest, settle } from './helpers.js';

// Independent read-only teacher edge-state checks.

const { test } = nosotrosTest('teacher', 'teacher-edge');
test.describe.configure({ timeout: 180_000 });
test.use({ trace: 'off', video: 'off' });

const CLASS = process.env.NOSOTROS_TEST_CLASS || 'Spanish Art - 3';

async function openHome(page: Page) {
  await page.goto(`${BASE}/teacher/home`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Welcome to ONE WAY EDUCATION', level: 1 })).toBeVisible({
    timeout: 30_000
  });
}

async function openClass(page: Page) {
  await openHome(page);
  const card = page
    .getByRole('region', { name: 'Your classes' })
    .getByRole('article')
    .filter({ hasText: CLASS });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await card.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page).toHaveURL(/\/teacher\/class-view-home/, { timeout: 30_000 });
}

test('Active and archived class tabs never display the configured class in the wrong bucket', async ({ page }) => {
  await openHome(page);
  for (const name of ['Active Classes', 'Upcoming Classes', 'Archived Classes'] as const) {
    const tab = page.getByRole('tab', { name });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await settle(page, 900);
    const region = page.getByRole('region', { name: 'Your classes' });
    const matches = region.getByRole('article').filter({ hasText: CLASS });
    if (name === 'Active Classes')
      await expect(matches.first()).toBeVisible({ timeout: 30_000 });
    else
      await expect(matches).toHaveCount(0);
  }
});

test('User menu closes by Escape and remains usable after reopening', async ({ page }) => {
  await openHome(page);
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'User menu' }).click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
  }
});

test('Notifications dialog opens, closes, and opens again without stale state', async ({ page }) => {
  await openClass(page);
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Notifications' }).click();
    const dialog = page.getByRole('dialog', { name: 'Notifications' });
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Close notifications' }).click();
    await expect(dialog).toBeHidden();
  }
});

test('Gradebook search accepts a nonsense name and recovery restores the student table', async ({ page }) => {
  await openClass(page);
  await page.getByRole('button', { name: 'Gradebook', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Gradebook', level: 1 })).toBeVisible({ timeout: 30_000 });
  const search = page.getByRole('textbox', { name: 'Search students' });
  await expect(search).toBeVisible();
  await search.fill('ZZQA-NO-STUDENT-194');
  await settle(page, 1200);
  await search.fill('');
  await settle(page, 1200);
  await expect(page.getByRole('table')).toBeVisible({ timeout: 30_000 });
});

test('Messages, notifications, and search controls remain visible together in the class header', async ({ page }) => {
  await openClass(page);
  await expect(page.getByRole('button', { name: 'Notifications' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Messages', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Search' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Student activity' })).toBeVisible();
});
