import { expect, type Page } from '@playwright/test';
import { BASE, nosotrosTest, settle } from './helpers.js';

// Independent, read-only teacher scenarios. Nothing is created, edited, submitted, hidden,
// assigned, graded, or sent. This file does not modify the existing teacher suites.

const { test } = nosotrosTest('teacher', 'teacher-adaptive');
test.describe.configure({ timeout: 180_000 });
test.use({ trace: 'off', video: 'off' });

const CLASS = process.env.NOSOTROS_TEST_CLASS || 'Spanish Art - 3';

async function openTeacherHome(page: Page) {
  await page.goto(`${BASE}/teacher/home`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Welcome to ONE WAY EDUCATION', level: 1 })).toBeVisible({
    timeout: 30_000
  });
  await settle(page, 1200);
}

async function openClass(page: Page, requireNavigation = true) {
  await openTeacherHome(page);
  const card = page
    .getByRole('region', { name: 'Your classes' })
    .getByRole('article')
    .filter({ hasText: CLASS });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await card.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page).toHaveURL(/\/teacher\/class-view-home/, { timeout: 30_000 });
  if (requireNavigation) {
    await expect(page.getByRole('navigation', { name: 'Teacher main navigation' })).toBeVisible({
      timeout: 30_000
    });
  }
}

test('Teacher deep links reload correctly for home and class workspace', async ({ page }) => {
  await openTeacherHome(page);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/teacher\/home(?:[/?#]|$)/);
  await expect(page.getByRole('heading', { name: 'Welcome to ONE WAY EDUCATION', level: 1 })).toBeVisible();

  await openClass(page);
  const classUrl = page.url();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(classUrl);
  await expect(page.getByRole('navigation', { name: 'Teacher main navigation' })).toBeVisible({
    timeout: 30_000
  });
});

test('Browser back and forward preserve the teacher home, class, and gradebook views', async ({ page }) => {
  await openTeacherHome(page);
  await openClass(page);

  const gradebook = page.getByRole('button', { name: 'Gradebook', exact: true }).first();
  await gradebook.click();
  await expect(page).toHaveURL(/gradebook|grade/i, { timeout: 30_000 });
  await expect(page.locator('body')).not.toContainText(/something went wrong|page not found|404/i);

  await page.goBack({ waitUntil: 'domcontentloaded' });
  await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/);
  await expect(page.getByRole('navigation', { name: 'Teacher main navigation' })).toBeVisible();

  await page.goForward({ waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/gradebook|grade/i);
});

test('Class status tabs keep cards isolated and restore Active Classes', async ({ page }) => {
  await openTeacherHome(page);

  for (const tabName of ['Upcoming Classes', 'Archived Classes', 'Active Classes'] as const) {
    const tab = page.getByRole('tab', { name: tabName });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await settle(page, 1200);

    const region = page.getByRole('region', { name: 'Your classes' });
    const cards = region.getByRole('article');
    if (tabName === 'Active Classes') {
      await expect(cards.filter({ hasText: CLASS }).first()).toBeVisible({ timeout: 30_000 });
    } else {
      const matching = cards.filter({ hasText: CLASS });
      await expect(matching).toHaveCount(0);
    }
  }
});

test('Teacher top navigation remains consistent across representative class pages', async ({ page }) => {
  await openClass(page);
  const nav = page.getByRole('navigation', { name: 'Teacher main navigation' });

  const buttons = ['CLASSES', 'EBOOK', '1NFÓRMATE', '1WAYRESOURCES', '1WAYLESSONS', '1WAYSTORY', '1WAYTEACHER', 'AP', 'EXAMS'];
  for (const name of buttons)
    await expect(nav.getByRole('button', { name, exact: true })).toBeVisible({ timeout: 30_000 });

  for (const name of ['1WAYRESOURCES', '1WAYLESSONS']) {
    await nav.getByRole('button', { name, exact: true }).click();
    await settle(page, 2200);
    await expect(page.locator('body')).not.toContainText(/something went wrong|page not found|404/i);
    await openClass(page, false);
  }
});

test('Teacher dashboard and class workspace have no horizontal overflow or runtime page errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });

  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 844 });

    await openTeacherHome(page);
    const homeLayout = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
      bodyHeight: document.body.getBoundingClientRect().height
    }));
    expect(homeLayout.overflow, `teacher home overflows at ${width}px`).toBe(false);
    expect(homeLayout.bodyHeight, `teacher home has no visible body at ${width}px`).toBeGreaterThan(200);

    await openClass(page, false);
    const classLayout = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
      bodyHeight: document.body.getBoundingClientRect().height
    }));
    expect(classLayout.overflow, `class workspace overflows at ${width}px`).toBe(false);
    expect(classLayout.bodyHeight, `class workspace has no visible body at ${width}px`).toBeGreaterThan(200);
  }

  const relevant = errors.filter(
    error => !/favicon|third-party|cross-origin|cloudfront|cors|failed to load resource/i.test(error)
  );
  expect(relevant, `runtime or console errors: ${relevant.join(' | ')}`).toEqual([]);
});
