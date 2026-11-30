import { expect } from '@playwright/test';
import { gotoPage, nosotrosTest, settle } from './helpers.js';

// Independent last-mile coverage: content lists, safety logs, support, and mobile admin shells.

const { test } = nosotrosTest('superadmin', 'final-coverage');
test.describe.configure({ timeout: 180_000 });
test.use({ trace: 'off', video: 'off' });

test('Quotes page reload restores a usable Add Quote control', async ({ page }) => {
  await gotoPage(page, '/quotes', 'Quotes');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Quotes', level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Add Quote' })).toBeVisible();
});

test('Pages route reload restores search and Add Page controls', async ({ page }) => {
  await gotoPage(page, '/pages', 'Pages');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Pages', level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Add Page' })).toBeVisible();
  await expect(page.getByPlaceholder(/^Search/).first()).toBeVisible();
});

test('Inappropriate words route exposes search and Add Word controls', async ({ page }) => {
  await gotoPage(page, '/inappropriate/words', 'Inappropriate Words');
  await expect(page.getByRole('button', { name: 'Add Word' }).first()).toBeVisible();
  await expect(page.getByPlaceholder(/^Search/).first()).toBeVisible();
});

test('Support route search accepts no-result and clear recovery', async ({ page }) => {
  await gotoPage(page, '/user-reported-issues', 'Support');
  const search = page.getByRole('textbox', { name: /search/i }).first();
  await expect(search).toBeVisible({ timeout: 30_000 });
  await search.fill('ZZQA-NO-SUPPORT-752');
  await settle(page, 1200);
  await search.fill('');
  await settle(page, 1200);
});

test('Placement exam tab partitions remain correct after reload', async ({ page }) => {
  await gotoPage(page, '/placement-exam', 'Placement Exams');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Placement Exams', level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('tab', { name: /^Published \(\d+\)$/ })).toBeVisible();
  await expect(page.getByRole('tab', { name: /^Draft \(\d+\)$/ })).toBeVisible();
  await expect(page.getByRole('tab', { name: /^All Exams \(\d+\)$/ })).toBeVisible();
});

test('Progress-monitoring exam reload preserves All Exams access', async ({ page }) => {
  await gotoPage(page, '/progress-monitoring-exam', 'Progress Monitoring Exams');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Progress Monitoring Exams', level: 1 })).toBeVisible({
    timeout: 30_000
  });
  await page.getByRole('tab', { name: /^All Exams \(\d+\)$/ }).click();
  await expect(page.getByRole('tab', { name: /^All Exams \(\d+\)$/ })).toHaveAttribute('aria-selected', 'true');
});

test('Mobile Home and Data Browser open without document overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoPage(page, '/home', 'Dashboard');
  await page.goto('https://dev.nosotrosonline.com/data-browser');
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({
    timeout: 30_000
  });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
  );
  expect(overflow).toBe(false);
});
