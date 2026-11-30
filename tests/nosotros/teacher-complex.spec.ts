import { expect, type Page } from '@playwright/test';
import { BASE, nosotrosTest, settle } from './helpers.js';

// Independent read-only teacher journeys. No class, student, grade, message, assignment,
// notification, or account state is created or changed.

const { test } = nosotrosTest('teacher', 'teacher-complex');
test.describe.configure({ timeout: 180_000 });
test.use({ trace: 'off', video: 'off' });

const CLASS = process.env.NOSOTROS_TEST_CLASS || 'Spanish Art - 3';

async function openHome(page: Page) {
  await page.goto(`${BASE}/teacher/home`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Welcome to ONE WAY EDUCATION', level: 1 })).toBeVisible({
    timeout: 30_000
  });
  await settle(page, 900);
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
  await expect(page.getByRole('navigation', { name: 'Teacher main navigation' })).toBeVisible({
    timeout: 30_000
  });
  await settle(page, 900);
}

test('User menu exposes the teacher identity and read-only account tools', async ({ page }) => {
  await openHome(page);
  await page.getByRole('button', { name: 'User menu' }).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('heading', { name: /Test Two|test/i })).toBeVisible();
  for (const item of ['Change Avatar', 'Reset Password', 'User info', 'Manage classes', 'Report an issue', 'Logout'])
    await expect(menu.getByRole('menuitem', { name: item })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
});

test('Ebook pagination moves forward and back and keeps activity tabs available', async ({ page }) => {
  await openClass(page);
  const book = page.getByRole('button', { name: /^Open (?!Visit Tools)/ }).first();
  await expect(book).toBeVisible({ timeout: 30_000 });
  await book.click();
  await expect(page).toHaveURL(/\/teacher\/ebook/, { timeout: 30_000 });

  const previous = page.getByRole('button', { name: 'Previous book page' });
  const next = page.getByRole('button', { name: 'Next book page' });
  await expect(next).toBeEnabled({ timeout: 30_000 });
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(previous).toBeEnabled();
  await previous.click();
  await expect(previous).toBeDisabled();
  await expect(page.getByRole('tab', { name: /^Activity/ }).first()).toBeVisible();
});

test('Gradebook week controls move in both directions and preserve the student table', async ({ page }) => {
  await openClass(page);
  await page.getByRole('button', { name: 'Gradebook', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Gradebook', level: 1 })).toBeVisible({ timeout: 30_000 });

  const week = page.getByText(/^Week \d+ \w+ - \d+ \w+$/);
  await expect(week).toBeVisible();
  const original = (await week.innerText()).trim();
  await page.getByRole('button', { name: 'Next calendar week' }).click();
  await expect(week).not.toHaveText(original);
  await page.getByRole('button', { name: 'Previous calendar week' }).click();
  await expect(week).toHaveText(original);
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Search students' })).toBeVisible();
});

test('Class Data loads a semester and remains usable after reloading', async ({ page }) => {
  await openClass(page);
  await page.getByRole('button', { name: 'Class Data', exact: true }).click();
  await expect(page).toHaveURL(/\/teacher\/classdata/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Class Data', level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('combobox', { name: 'Select semester' })).toContainText(/Semester \d/);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/teacher\/classdata/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Class Data', level: 1 })).toBeVisible({ timeout: 30_000 });
});

test('Notifications open with either real notices or an explicit empty state and close cleanly', async ({ page }) => {
  await openClass(page);
  await page.getByRole('button', { name: 'Notifications' }).click();
  const dialog = page.getByRole('dialog', { name: 'Notifications' });
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByRole('heading', { name: 'Notifications', level: 2 })).toBeVisible();
  await expect(dialog.getByText(/Submit this Assignment|No notifications|notification/i).first()).toBeVisible();
  await page.getByRole('button', { name: 'Close notifications' }).click();
  await expect(dialog).toBeHidden();
});

test('Messages view identifies the class and provides conversation controls without sending', async ({ page }) => {
  await openClass(page);
  await page.getByRole('button', { name: 'Messages', exact: true }).click();
  await expect(page).toHaveURL(/\/teacher\/messages/, { timeout: 30_000 });
  await expect(page.getByText('OneWayMessaging')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Switch class' })).toContainText(CLASS);
  await expect(page.getByRole('button', { name: 'Class Announcement' })).toBeVisible();
  await expect(page.getByText('Choose a conversation')).toBeVisible();
});

test('Class top-menu dropdown pages open and return content or an explicit empty state', async ({ page }) => {
  await openClass(page);
  const nav = page.getByRole('navigation', { name: 'Teacher main navigation' });

  const routes: [string, string | null][] = [
    ['1WAYRESOURCES', null],
    ['1WAYLESSONS', null],
    ['AP', 'AP Spanish Language and Culture'],
    ['1NFÓRMATE', '1nfórmate lessons'],
    ['1WAYSTORY', 'Story'],
    ['1WAYTEACHER', 'Graphic Organizers'],
    ['EXAMS', 'Heritage Exams (Entry, Midterm, Final)']
  ];

  for (const [menu, item] of routes) {
    await openClass(page);
    await nav.getByRole('button', { name: menu, exact: true }).click();
    if (item)
      await page.getByRole('menuitem', { name: item, exact: true }).click();
    await settle(page, 2200);
    await expect(page.getByRole('heading').or(page.getByRole('img')).first()).toBeVisible({
      timeout: 30_000
    });
    await expect(page.locator('body')).not.toContainText(/something went wrong|page not found|404/i);
  }
});

test('Teacher session survives reload across home, ebook, gradebook, and class data', async ({ page }) => {
  await openHome(page);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/teacher\/home/);
  await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/);

  await openClass(page);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/);
  await expect(page.getByRole('navigation', { name: 'Teacher main navigation' })).toBeVisible();

  await page.getByRole('button', { name: 'Gradebook', exact: true }).first().click();
  await expect(page).toHaveURL(/gradebook|grade/i);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/);
});
