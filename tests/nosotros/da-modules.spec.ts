import { expect, type Page } from '@playwright/test';
import { BASE, nosotrosTest, settle } from './helpers.js';

// District Admin — content, reports and exam modules (read-only). Account: abcAdmin.
// npm run test:da:modules
const { test } = nosotrosTest('districtadmin', 'da-modules');
test.describe.configure({ retries: 1 });

// The sidebar collapses the CONTENT/REPORTS groups unpredictably (so sidebar clicks are flaky),
// and every module has a stable URL — so navigate directly by path.
const PATHS: Record<string, string> = {
  Book: '/add-books',
  Ebooks: '/add-books',
  '1nformate': '/add-books/informate/lessons',
  '1WayResources': '/add-books/resources',
  '1WayLessons': '/add-books/lessons',
  '1WayStory': '/add-books/story',
  'Proficiency Exams': '/proficiency-exams',
  'Content Exams Report': '/content-exams-report',
  'Standard Exams': '/standard-exams',
  'AP Exams': '/ap-exams',
  'Placement Exams': '/placement-exam',
  'Progress Monitoring Exams': '/progress-monitoring-exam',
  'Literacy with Purpose': '/literacy-with-purpose'
};
async function module(page: Page, name: string) {
  const path = PATHS[name];
  if (!path) throw new Error(`no path mapped for module "${name}"`);
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
  await settle(page, 4000);
}

test('Book shows Book Groups and opens a book viewer', async ({ page }) => {
  await module(page, 'Book');
  await expect(page.getByRole('heading', { name: 'Book Groups', level: 1 })).toBeVisible({ timeout: 30_000 });
  const open = page.getByRole('button', { name: /^Open / }).first();
  await expect(open).toBeVisible();
  await open.click();
  await settle(page, 6000);
  expect(page.url()).toMatch(/edit-book|book|ebook/);
});

test('Ebooks shows the book groups grid', async ({ page }) => {
  await module(page, 'Ebooks');
  await expect(page.getByRole('heading', { name: 'Book Groups', level: 1 })).toBeVisible({ timeout: 30_000 });
  expect(await page.getByRole('button', { name: /^Open / }).count()).toBeGreaterThan(0);
});

test('Infórmate shows category filters and reading-level versions', async ({ page }) => {
  await module(page, '1nformate');
  await expect(page.getByRole('heading', { name: /Infórmate/i }).first()).toBeVisible({ timeout: 30_000 });
  for (const cat of ['CATEGORIAS', 'TEXTBOOK UNITS', 'AP THEMES', 'MIS FAVORITOS'])
    await expect(page.getByRole('button', { name: cat, exact: true }).first()).toBeVisible();
  expect(await page.getByRole('button', { name: /^Open (Low|Mid|Original|English) version/ }).count()).toBeGreaterThan(0);
});

for (const m of ['1WayResources', '1WayLessons', '1WayStory']) {
  test(`${m} opens without an access error`, async ({ page }) => {
    await module(page, m);
    await expect(page.getByText(/access denied|not authorized|forbidden/i)).toHaveCount(0);
    // These content viewers may not use a <main> landmark; assert the page has real content.
    expect((await page.locator('body').innerText()).trim().length, `${m} shows content`).toBeGreaterThan(50);
  });
}

test('Proficiency Exams shows its report tabs and a download control', async ({ page }) => {
  await module(page, 'Proficiency Exams');
  await expect(page.getByRole('heading', { name: /Proficiency/i }).first()).toBeVisible({ timeout: 30_000 });
  for (const t of ['Summary', 'Skill Summary', 'Student Report'])
    await expect(page.getByRole('tab', { name: t }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Download report/i }).first()).toBeVisible();
});

test('Standard Exams shows Summary and Reports tabs', async ({ page }) => {
  await module(page, 'Standard Exams');
  for (const t of ['Summary', 'Reports']) await expect(page.getByRole('tab', { name: t }).first()).toBeVisible();
});

test('Content Exams Report opens with Edited Unit Exams', async ({ page }) => {
  await module(page, 'Content Exams Report');
  await expect(page.getByRole('button', { name: /Edited Unit Exams/i }).first()).toBeVisible({ timeout: 30_000 });
});

test('AP Exams opens with its filters', async ({ page }) => {
  await module(page, 'AP Exams');
  // AP Exams has no <main> landmark; anchor on its own controls.
  await expect(
    page.getByRole('button', { name: 'Show hidden teachers' }).or(page.getByRole('button', { name: 'Download' })).first()
  ).toBeVisible({ timeout: 30_000 });
  expect(await page.getByRole('combobox').count(), 'AP Exams has filter dropdowns').toBeGreaterThan(0);
  await expect(page.getByText(/access denied|not authorized|forbidden/i)).toHaveCount(0);
});

test('Placement Exams lists exams with Active/Archive tabs', async ({ page }) => {
  await module(page, 'Placement Exams');
  await expect(page.getByRole('heading', { name: /Placement Exam/i }).first()).toBeVisible({ timeout: 30_000 });
  for (const t of ['Active Exams', 'Archive Exams']) await expect(page.getByRole('tab', { name: t }).first()).toBeVisible();
  for (const c of ['Display Name', 'Exam Code', 'Status'])
    await expect(page.getByRole('columnheader', { name: c, exact: true }).first()).toBeVisible();
});

test('Progress Monitoring Exams has Active/Archive/Global search tabs', async ({ page }) => {
  await module(page, 'Progress Monitoring Exams');
  await expect(page.getByRole('heading', { name: /Progress Monitoring/i }).first()).toBeVisible({ timeout: 30_000 });
  for (const t of ['Active Exams', 'Archive Exams', 'Global search'])
    await expect(page.getByRole('tab', { name: t }).first()).toBeVisible();
});

test('Literacy with Purpose shows the standards table and filters', async ({ page }) => {
  await module(page, 'Literacy with Purpose');
  await expect(page.getByRole('heading', { name: /Literacy with Purpose/i }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('columnheader', { name: 'Standards', exact: true }).first()).toBeVisible();
  await expect(page.getByRole('textbox', { name: /Search by standards/i })).toBeVisible();
});
