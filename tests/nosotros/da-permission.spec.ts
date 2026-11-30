import { expect } from '@playwright/test';
import { BASE, nosotrosTest, settle } from './helpers.js';

// District Admin — permission boundaries in the UI (read-only / negative). Account: abcAdmin.
// npm run test:da:permission
const { test } = nosotrosTest('districtadmin', 'da-permission');
test.describe.configure({ retries: 1 });

test('the DA cannot reach the Add District page', async ({ page }) => {
  await page.goto(`${BASE}/data-browser/add-district`, { waitUntil: 'domcontentloaded' });
  await settle(page, 4000);
  // Either redirected away from the add-district route, or the create form is not shown.
  const onAddDistrict = /add-district/.test(page.url());
  const form = page.getByRole('heading', { name: /Add District/i });
  if (onAddDistrict) await expect(form, 'no Add District form for a DA').toHaveCount(0);
  else expect(onAddDistrict, 'redirected away from add-district').toBe(false);
});

test('SuperAdmin-only modules are absent from the DA sidebar', async ({ page }) => {
  await page.goto(`${BASE}/home`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible({ timeout: 30_000 });
  for (const m of ['Quotes', 'Standards Manager', 'Standard Dashboard', 'Overall Report', 'Usage', 'Support', 'Add Books', 'Book Grouping'])
    await expect(page.getByRole('button', { name: m, exact: true })).toHaveCount(0);
});

test('the DA cannot switch districts in the Data Browser', async ({ page }) => {
  await page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({ timeout: 30_000 });
  const box = page.getByRole('combobox', { name: 'Select district' });
  await expect(box).toBeDisabled();
  await expect(box).toHaveValue('ABC');
});

test('no tab in the Data Browser offers a create/Add control', async ({ page }) => {
  await page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({ timeout: 30_000 });
  for (const t of ['Schools', 'Teachers', 'Students', 'Parents', 'District Admins', 'Classes']) {
    await page.getByRole('tab', { name: t, exact: true }).click();
    await settle(page, 2000);
    await expect(page.getByRole('button', { name: /^(Add|Create)\b/ }), `${t}: no Add control`).toHaveCount(0);
  }
});

test('Change Password validation blocks a mismatch / weak value (no save)', async ({ page }) => {
  await page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('tab', { name: 'Teachers', exact: true }).click();
  await settle(page, 2500);
  await page.getByRole('button', { name: /actions$/i }).first().click();
  await page.getByRole('menuitem', { name: 'Change Password', exact: true }).click();
  const dlg = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Change Password' }) });
  await expect(dlg).toBeVisible();
  // Two DIFFERENT values: a mismatch can't set a coherent password, so this never changes it.
  const boxes = dlg.getByRole('textbox');
  await boxes.nth(0).fill('QaMismatchAAA1@');
  await boxes.nth(1).fill('QaMismatchBBB2@');
  await dlg.getByRole('button', { name: 'Change Password', exact: true }).click();
  await settle(page, 2000);
  // The change must be rejected: the dialog stays open (no success), so no password was set.
  await expect(dlg, 'a mismatch is rejected and the dialog stays open').toBeVisible();
  await dlg.getByRole('button', { name: /Cancel|Close/ }).first().click();
});

test('the DA home is /home (Dashboard), not the SuperAdmin console', async ({ page }) => {
  await page.goto(`${BASE}/home`, { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/home/);
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Data Browser', exact: true }).first()).toBeVisible();
});
