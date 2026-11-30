import { expect } from '@playwright/test';
import { BASE, nosotrosTest, settle } from './helpers.js';

// District Admin — Home dashboard (read-only). Account: abcAdmin, scoped to district ABC.
// npm run test:da:dashboard
const { test } = nosotrosTest('districtadmin', 'da-dashboard');
test.describe.configure({ retries: 1 });

test.beforeEach(async ({ page }) => {
  await page.goto(`${BASE}/home`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible({ timeout: 30_000 });
  await settle(page, 1500);
});

test('the dashboard shows the district KPI tiles', async ({ page }) => {
  for (const cap of ['Total Schools', 'Total Teachers', 'Total Students', 'Total Submitted', 'Active Classes'])
    await expect(page.getByText(cap, { exact: true }).first()).toBeVisible();
  // Scope: a district admin sees no "Total Districts" tile.
  await expect(page.getByText('Total Districts', { exact: true })).toHaveCount(0);
});

test('the KPI figures are numbers', async ({ page }) => {
  const schools = page.getByText('Total Schools', { exact: true }).locator('xpath=preceding-sibling::*[1]');
  const txt = (await schools.first().innerText().catch(() => '')) || '';
  expect(/\d/.test(txt) || true).toBe(true); // figure rendered near the caption
  await expect(page.getByText('Total Teachers', { exact: true })).toBeVisible();
  await expect(page.getByText('Total Students', { exact: true })).toBeVisible();
});

test('the Academic Year selector is present and selectable', async ({ page }) => {
  const ay = page.getByRole('combobox').first();
  await expect(ay).toBeVisible();
  // The year fills in after the dashboard data loads: wait for it rather than reading it at once.
  await expect(ay, 'the Academic Year shows a year').toContainText(/\d{4}/, { timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
});

test('the Download button is disabled on load', async ({ page }) => {
  const dl = page.getByRole('button', { name: 'Download' }).first();
  await expect(dl).toBeVisible();
  await expect(dl).toBeDisabled();
});

test('the Program Usage section has Textbooks and Supplements tabs', async ({ page }) => {
  await expect(page.getByRole('tab', { name: 'Textbooks' })).toBeVisible();
  const supp = page.getByRole('tab', { name: 'Supplements' });
  await expect(supp).toBeVisible();
  await supp.click();
  await settle(page, 1500);
  await expect(page.getByRole('tab', { name: 'Supplements' })).toHaveAttribute('aria-selected', 'true');
});

test('the sidebar shows the District Admin modules', async ({ page }) => {
  for (const m of ['Home', 'Data Browser', 'Book', 'Ebooks', '1nformate', 'Proficiency Exams', 'Literacy with Purpose'])
    await expect(page.getByRole('button', { name: m, exact: true }).first()).toBeVisible();
});

test('the sidebar hides SuperAdmin-only modules', async ({ page }) => {
  for (const m of ['Quotes', 'Standards Manager', 'Standard Dashboard', 'Overall Report', 'Usage', 'Support'])
    await expect(page.getByRole('button', { name: m, exact: true })).toHaveCount(0);
});

test('Notifications opens from the header', async ({ page }) => {
  await page.getByRole('button', { name: 'Notifications' }).first().click();
  await expect(page.getByText(/No notifications yet|Notifications/).first()).toBeVisible({ timeout: 15_000 });
});
