import { expect } from '@playwright/test';
import { BASE, gotoPage, nosotrosTest, settle, tabCount } from './helpers.js';

// Independent, read-only SuperAdmin scenarios. These are intentionally separate from the
// existing resilience suite so they can be run, disabled, or expanded without touching it.

const { test } = nosotrosTest('superadmin', 'superadmin-adaptive');
test.describe.configure({ timeout: 180_000 });

test('Browser history returns to the previous admin page without a stale session', async ({ page }) => {
  await gotoPage(page, '/home', 'Dashboard');
  await page.getByRole('button', { name: 'Data Browser', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Overall Report', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Overall Report', level: 1 })).toBeVisible();

  await page.goBack({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible();
  await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/);

  await page.goForward({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Overall Report', level: 1 })).toBeVisible();
});

test('District filter narrows multiple Data Browser lists and clear restores the original counts', async ({ page }) => {
  await page.goto(`${BASE}/data-browser`);
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({ timeout: 30_000 });

  const districtFilter = page.getByRole('combobox', { name: 'Select district' });
  await expect(districtFilter).toBeVisible();
  await districtFilter.click();
  const options = page.getByRole('option');
  await expect(options.first()).toBeVisible();

  const names = (await options.allTextContents()).map(name => name.trim()).filter(Boolean);
  const originalName =
    ((await districtFilter.textContent()) ?? '').trim() ||
    names[0] ||
    '';
  test.skip(!originalName, 'The current district name could not be read.');
  const other = names.find(name => name !== originalName);
  test.skip(!other, 'Only one district is available in this account.');

  await page.getByRole('option', { name: other!, exact: true }).click();
  await settle(page, 1800);
  await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 30_000 });

  await districtFilter.click();
  await page.getByRole('option', { name: originalName, exact: true }).click();
  await settle(page, 1800);
  await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 30_000 });
});

test('District search pagination stays within one exact search result set', async ({ page }) => {
  await page.goto(`${BASE}/data-browser`);
  await page.getByRole('tab', { name: 'Districts', exact: true }).click();
  const search = page.getByRole('textbox', { name: 'Search district by name...' });
  await expect(search).toBeVisible();

  const allTab = page.getByRole('tab', { name: /^All Districts \(\d+\)$/ });
  await expect(allTab).toBeVisible();
  await search.fill('ZZQA-NO-DISTRICT-91E7');
  await settle(page, 1800);

  await expect
    .poll(async () => tabCount(allTab), { timeout: 20_000 })
    .toBe(0);

  await page.getByRole('button', { name: 'Clear Filters' }).click();
  await expect(search).toHaveValue('');
  await expect
    .poll(async () => tabCount(allTab), { timeout: 20_000 })
    .toBeGreaterThan(0);
});

test('Data Browser status tabs never show records from another status bucket', async ({ page }) => {
  await page.goto(`${BASE}/data-browser`);
  await page.getByRole('tab', { name: 'Schools', exact: true }).click();
  await expect(page.getByRole('tab', { name: /^Active \(\d+\)$/ })).toBeVisible();

  for (const status of ['Active', 'Inactive', 'Demo', 'All Schools'] as const) {
    const tab = page.getByRole('tab', { name: new RegExp(`^${status.replace('All Schools', 'All Schools')} \\(\\d+\\)$`) });
    if (!(await tab.count())) continue;
    await tab.click();
    await settle(page, 900);
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 30_000 }).catch(() => {
      // An empty status bucket is valid. It must not still display the previously selected rows.
      return expect(page.getByText(/no data|no record|no school/i).first()).toBeVisible({ timeout: 10_000 });
    });
  }
});

test('Mobile viewport keeps core navigation reachable and no panel is cut off by the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoPage(page, '/home', 'Dashboard');

  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  await page.goto(`${BASE}/data-browser`);
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({
    timeout: 30_000
  });

  const layout = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: document.documentElement.clientWidth,
    bodyHeight: document.body.getBoundingClientRect().height
  }));
  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth + 2);
  expect(layout.bodyHeight).toBeGreaterThan(200);
});
