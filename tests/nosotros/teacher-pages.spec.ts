import { expect, type Page } from '@playwright/test';
import { BASE, nosotrosTest, settle } from './helpers.js';

// Nosotros teacher (test plan #24): every page in the class's top menu opens and shows content.
// Read-only: pages are opened, nothing is assigned or saved.
//
// Run:   npx playwright test tests/nosotros/teacher-pages.spec.ts --project=desktop-chromium

const { test } = nosotrosTest('teacher', 'teacher-pages');
// Some menu pages load slowly when the site is busy.
test.describe.configure({ timeout: 150_000 });

const CLASS = process.env.NOSOTROS_TEST_CLASS || 'Spanish Art - 3';
const topNav = (page: Page) => page.getByRole('navigation', { name: 'Teacher main navigation' });

async function openClass(page: Page) {
  await page.goto(`${BASE}/teacher/home`);
  const card = page.getByRole('region', { name: 'Your classes' }).getByRole('article').filter({ hasText: CLASS });
  await card.getByRole('button', { name: 'Home', exact: true }).click({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/teacher\/class-view-home/, { timeout: 20_000 });
  await expect(topNav(page)).toBeVisible();
}

// [top menu, item in its drop-down (or null when the button opens a page itself)]
const PAGES: [string, string | null][] = [
  ['1WAYRESOURCES', null],
  ['1WAYLESSONS', null],
  ['AP', 'AP Spanish Language and Culture'],
  ['1NFÓRMATE', '1nfórmate lessons'],
  ['1NFÓRMATE', '1nfórmate blog'],
  ['1WAYSTORY', 'Story'],
  ['1WAYTEACHER', 'Graphic Organizers'],
  ['1WAYTEACHER', '1WayTeacher'],
  ['EXAMS', 'Heritage Exams (Entry, Midterm, Final)'],
  ['EXAMS', 'Unit Exam and Quizzes (book)']
];

for (const [menu, item] of PAGES)
  test(`${menu}${item ? ` > ${item}` : ''} opens and shows content`, async ({ page }) => {
    await openClass(page);
    const start = page.url();
    await topNav(page).getByRole('button', { name: menu, exact: true }).click();
    if (item) await page.getByRole('menuitem', { name: item, exact: true }).click();
    // A new page (or a new tab of the class view) with something on it, and no error.
    await expect.poll(() => page.url(), { message: 'the page changes', timeout: 20_000 }).not.toBe(start);
    await settle(page, 3000);
    await expect(page.getByRole('heading').or(page.getByRole('img')).first(), 'the page shows content').toBeVisible();
    await expect(page.locator('body')).not.toContainText(/something went wrong|page not found|404/i);
  });
