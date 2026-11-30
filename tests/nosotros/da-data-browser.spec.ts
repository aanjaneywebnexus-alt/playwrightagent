import { expect, type Page } from '@playwright/test';
import { BASE, nosotrosTest, settle, tabCount } from './helpers.js';

// District Admin — Data Browser / User Management (read-only). Account: abcAdmin, district ABC.
// npm run test:da:databrowser
const { test } = nosotrosTest('districtadmin', 'da-data-browser');
test.describe.configure({ retries: 1 });

async function openDB(page: Page, tab?: string) {
  await page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({ timeout: 30_000 });
  if (tab) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await settle(page, 2500);
  }
}

test('the district selector is locked to ABC', async ({ page }) => {
  await openDB(page);
  const box = page.getByRole('combobox', { name: 'Select district' });
  await expect(box).toBeDisabled();
  await expect(box).toHaveValue('ABC');
});

test('all seven management tabs are present', async ({ page }) => {
  await openDB(page);
  for (const t of ['Schools', 'Teachers', 'Students', 'Parents', 'District Admins', 'Classes', 'Recorded Trainings'])
    await expect(page.getByRole('tab', { name: t, exact: true })).toBeVisible();
});

const columnsByTab: Record<string, string[]> = {
  Schools: ['School Name', 'District', 'Licenses Used', 'Students', 'Teachers', 'Action'],
  Teachers: ['School Name', 'First Name', 'Last Name', 'Classes', 'Password', 'Status', 'Action'],
  Students: ['First Name', 'Last Name', 'Primary Class', 'Primary Teacher', 'Password', 'Status', 'Action'],
  Parents: ['First Name', 'Last Name', 'Parent of', 'Password', 'Status', 'Action'],
  'District Admins': ['First Name', 'Last Name', 'Role', 'School Access'],
  Classes: ['School Name', 'Class Name', 'Code', 'Primary Teacher', 'Students'],
  'Recorded Trainings': ['Title', 'Category', 'Duration', 'Watch', 'Teachers']
};
for (const [tab, cols] of Object.entries(columnsByTab)) {
  test(`the ${tab} tab shows its expected columns`, async ({ page }) => {
    await openDB(page, tab);
    for (const c of cols) await expect(page.getByRole('columnheader', { name: c, exact: true }).first()).toBeVisible();
  });
}

for (const tab of ['Schools', 'Teachers', 'Students', 'Parents']) {
  test(`the ${tab} tab has no create/Add control`, async ({ page }) => {
    await openDB(page, tab);
    await expect(page.getByRole('button', { name: /^(Add|Create)\b/ })).toHaveCount(0);
  });
}

for (const tab of ['Schools', 'Teachers', 'Students']) {
  test(`${tab} status counts add up (Active + Inactive + Demo = All)`, async ({ page }) => {
    await openDB(page, tab);
    const a = await tabCount(page.getByRole('tab', { name: /^Active \(\d+\)/ }));
    const i = await tabCount(page.getByRole('tab', { name: /^Inactive \(\d+\)/ }));
    const d = await tabCount(page.getByRole('tab', { name: /^Demo \(\d+\)/ }));
    const all = await tabCount(page.getByRole('tab', { name: new RegExp(`^All ${tab} \\(\\d+\\)`) }));
    expect(a + i + d, `${tab}: ${a}+${i}+${d} == ${all}`).toBe(all);
  });
}

test('the Teachers row actions menu offers the expected items', async ({ page }) => {
  await openDB(page, 'Teachers');
  await page.getByRole('button', { name: /actions$/i }).first().click();
  const items = await page.getByRole('menuitem').allTextContents();
  for (const want of ['Edit Profile', 'Change Password', 'Login as Teacher', 'Block Access'])
    expect(items.some(i => i.includes(want)), `Teacher actions includes "${want}"`).toBe(true);
  await page.keyboard.press('Escape');
});

test('the Students row actions include Time spent and Login as', async ({ page }) => {
  await openDB(page, 'Students');
  await page.getByRole('button', { name: /actions$/i }).first().click();
  const items = await page.getByRole('menuitem').allTextContents();
  for (const want of ['Edit Profile', 'Change Password', 'Time spent report', 'Block Access'])
    expect(items.some(i => i.includes(want)), `Student actions includes "${want}"`).toBe(true);
  expect(items.some(i => /Login as/.test(i)), 'has a Login as action').toBe(true);
  await page.keyboard.press('Escape');
});

test('the Parents row actions include View Students and Login as Parent', async ({ page }) => {
  await openDB(page, 'Parents');
  await page.getByRole('button', { name: /actions$/i }).first().click();
  const items = await page.getByRole('menuitem').allTextContents();
  for (const want of ['Edit Profile', 'Change Password', 'Login as Parent', 'View Students'])
    expect(items.some(i => i.includes(want)), `Parent actions includes "${want}"`).toBe(true);
  await page.keyboard.press('Escape');
});

test('the Schools row actions offer View Details, Edit Profile and Block Access', async ({ page }) => {
  await openDB(page, 'Schools');
  await page.getByRole('button', { name: /actions$/i }).first().click();
  const items = await page.getByRole('menuitem').allTextContents();
  for (const want of ['View Details', 'Edit Profile', 'Block Access'])
    expect(items.some(i => i.includes(want)), `School actions includes "${want}"`).toBe(true);
  await page.keyboard.press('Escape');
});

test('Teachers show a password reveal control', async ({ page }) => {
  await openDB(page, 'Teachers');
  await expect(page.getByRole('button', { name: 'Show password' }).first()).toBeVisible();
});

test('the District Admins tab is view-only (no row actions, no password)', async ({ page }) => {
  await openDB(page, 'District Admins');
  await expect(page.getByRole('button', { name: /actions$/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Show password' })).toHaveCount(0);
});

test('global search filters and a nonsense query returns nothing', async ({ page }) => {
  await openDB(page, 'Teachers');
  const box = page.getByPlaceholder('Search teacher by name...');
  await box.fill('Clark');
  await settle(page, 3500);
  const some = await page.getByRole('row').count();
  expect(some, 'a real name yields rows').toBeGreaterThan(1);
  await box.fill('zzqqxx-no-such-teacher-999');
  await settle(page, 3500);
  await expect(page.getByText(/No teachers match|no results/i).first()).toBeVisible();
});
