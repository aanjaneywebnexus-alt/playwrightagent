import { expect } from '@playwright/test';
import { gotoPage, nosotrosTest, settle } from './helpers.js';

// Read-only repetition and recovery tests. These increase route and reload confidence without
// creating or changing site records.

const { test } = nosotrosTest('superadmin', 'stress-readonly');
test.describe.configure({ timeout: 180_000 });
test.use({ trace: 'off', video: 'off' });

test('Primary admin routes withstand three navigation cycles', async ({ page }) => {
  const routes = ['/home', '/data-browser', '/usage', '/overall-report', '/standard'];
  for (let cycle = 0; cycle < 3; cycle++) {
    for (const route of routes) {
      await page.goto(`https://dev.nosotrosonline.com${route}`, { waitUntil: 'domcontentloaded' });
      await settle(page, 400);
      await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/);
      await expect(page.locator('body')).not.toContainText(/page not found|something went wrong|404/i);
    }
  }
});

test('Audio and image gallery routes recover after reload', async ({ page }) => {
  await gotoPage(page, '/audio', /Audio/i);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 30_000 });

  await gotoPage(page, '/image-gallery', /Image/i);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 30_000 });
});

test('Welcome, student, and demo video routes expose playable controls', async ({ page }) => {
  for (const [path, heading] of [
    ['/platform-videos/welcome-video', /Welcome Video/i],
    ['/platform-videos/student-videos', /Fun Student Videos/i],
    ['/platform-videos/demo-videos', /Demo Videos/i]
  ] as const) {
    await gotoPage(page, path, heading);
    await expect(page.getByRole('button', { name: /^Play / }).first()).toBeVisible({ timeout: 30_000 });
  }
});

test('Standard dashboard accepts a book and Open control', async ({ page }) => {
  await gotoPage(page, '/standard-dashboard', 'Standards Dashboard');
  const combobox = page.getByRole('combobox').first();
  await expect(combobox).toBeVisible({ timeout: 30_000 });
  await combobox.click();
  const option = page.getByRole('option').first();
  await expect(option).toBeVisible();
  await option.click();
  await expect(page.getByRole('button', { name: 'Open', exact: true }).first()).toBeVisible();
});

test('Maya and grammar routes remain navigable after browser back', async ({ page }) => {
  await gotoPage(page, '/maya-activity', /Maya/i);
  await gotoPage(page, '/grammar-drills', 'Grammar Drill');
  await page.goBack({ waitUntil: 'domcontentloaded' });
  await settle(page, 1200);
  await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/);
  await page.goForward({ waitUntil: 'domcontentloaded' });
  await settle(page, 1200);
  await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/);
});

test('Usage and report route reloads keep Export and Download controls attached', async ({ page }) => {
  await gotoPage(page, '/usage', 'Activity Analytics');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeAttached();

  await gotoPage(page, '/overall-report', 'Overall Report');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: 'Download', exact: true })).toBeAttached();
});
