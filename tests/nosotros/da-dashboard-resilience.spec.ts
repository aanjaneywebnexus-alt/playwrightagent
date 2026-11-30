import { expect, type Page } from '@playwright/test';
import { BASE, nosotrosTest, settle } from './helpers.js';

// Additional read-only District Admin dashboard recovery checks.
const { test } = nosotrosTest('districtadmin', 'da-dashboard-resilience');
test.describe.configure({ retries: 1 });

async function openDashboard(page: Page) {
  await page.goto(`${BASE}/home`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible({ timeout: 30_000 });
  await settle(page, 1500);
}

test('dashboard reload restores the KPI tiles and usage section', async ({ page }) => {
  await openDashboard(page);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible({ timeout: 30_000 });
  for (const label of ['Total Schools', 'Total Teachers', 'Total Students', 'Total Submitted', 'Active Classes'])
    await expect(page.getByText(label, { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('tab', { name: 'Textbooks' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Supplements' })).toBeVisible();
});

test('Program Usage tabs switch to Supplements and back to Textbooks', async ({ page }) => {
  await openDashboard(page);
  const textbooks = page.getByRole('tab', { name: 'Textbooks' });
  const supplements = page.getByRole('tab', { name: 'Supplements' });
  await expect(textbooks).toHaveAttribute('aria-selected', 'true');

  await supplements.click();
  await expect(supplements).toHaveAttribute('aria-selected', 'true');
  await settle(page, 1000);

  await textbooks.click();
  await expect(textbooks).toHaveAttribute('aria-selected', 'true');
});

test('Notifications can be closed and opened again', async ({ page }) => {
  await openDashboard(page);
  const notificationsButton = page.getByRole('button', { name: 'Notifications' }).first();
  const dialog = page.getByRole('dialog', { name: 'Notifications' });
  await notificationsButton.click();
  await expect(dialog).toBeVisible({ timeout: 15_000 });

  await page.getByRole('button', { name: 'Close notifications' }).click();
  await expect(dialog).toBeHidden();
  await notificationsButton.click();
  await expect(dialog).toBeVisible({ timeout: 15_000 });
});

test('Data Browser teacher search recovers after clearing a no-result query', async ({ page }) => {
  await page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('tab', { name: 'Teachers', exact: true }).click();
  const firstTeacherRow = page.locator('tbody tr').first();
  await expect(firstTeacherRow).toBeVisible({ timeout: 30_000 });
  const search = page.getByPlaceholder('Search teacher by name...');
  await search.fill('zzqqxx-no-such-teacher-999');
  await expect(page.getByText(/No teachers match|no results/i).first()).toBeVisible({ timeout: 15_000 });

  await page.getByRole('button', { name: 'Clear Filters' }).click();
  await expect(search).toHaveValue('');
  await expect(firstTeacherRow).toBeVisible({ timeout: 30_000 });
});

test('browser Back and Forward return between the dashboard and Data Browser', async ({ page }) => {
  await openDashboard(page);
  await page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({ timeout: 30_000 });

  await page.goBack();
  await expect(page).toHaveURL(/\/home(?:$|[?#])/);
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible({ timeout: 20_000 });

  await page.goForward();
  await expect(page).toHaveURL(/\/data-browser(?:$|[?#])/);
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({ timeout: 20_000 });
});

test('dashboard remains within a narrow mobile viewport', async ({ page }) => {
  await openDashboard(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await settle(page, 1000);

  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  const viewportWidth = await page.evaluate(() => document.documentElement.clientWidth);
  expect(documentWidth, 'the dashboard has no horizontal page overflow on mobile').toBeLessThanOrEqual(viewportWidth);
});
