import { expect, type Page } from '@playwright/test';
import { BASE, nosotrosTest, settle } from './helpers.js';

// Cross-role read-only resilience. These cases verify authorization boundaries and UI recovery
// without opening logout, sending messages, or changing data.

const superadmin = nosotrosTest('superadmin', 'cross-role-resilience');
const teacher = nosotrosTest('teacher', 'cross-role-resilience');

const CLASS = process.env.NOSOTROS_TEST_CLASS || 'Spanish Art - 3';

async function teacherHome(page: Page) {
  await page.goto(`${BASE}/teacher/home`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Welcome to ONE WAY EDUCATION', level: 1 })).toBeVisible({
    timeout: 30_000
  });
}

async function openTeacherClass(page: Page) {
  await teacherHome(page);
  const card = page
    .getByRole('region', { name: 'Your classes' })
    .getByRole('article')
    .filter({ hasText: CLASS });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await card.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page).toHaveURL(/\/teacher\/class-view-home/, { timeout: 30_000 });
}

superadmin.test.describe('SuperAdmin route resilience', () => {
  superadmin.test('Admin routes cannot expose login or error pages after reload', async ({ page }) => {
    const routes = ['/home', '/data-browser', '/standard', '/overall-report', '/usage', '/integrations'];
    for (const route of routes) {
      await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/);
      await expect(page).not.toHaveURL(/\/(?:404|not-found)(?:[/?#]|$)/);
      await expect(page.locator('body')).not.toContainText(/something went wrong|page not found|404/i);
    }
  });

  superadmin.test('Admin console remains free of application errors across primary routes', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text());
    });

    for (const route of ['/home', '/data-browser', '/grammar-drills', '/usage', '/standard'])
      await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' });
    await settle(page, 2500);

    const relevant = errors.filter(
      error => !/favicon|third-party|cross-origin|cloudfront|cors|failed to load resource/i.test(error)
    );
    expect(relevant, `runtime or console errors: ${relevant.join(' | ')}`).toEqual([]);
  });
});

teacher.test.describe('Teacher route resilience', () => {
  teacher.test('Teacher does not expose the SuperAdmin Data Browser route', async ({ page }) => {
    await openTeacherClass(page);
    await page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/(?:login|teacher\/home|teacher)(?:[/?#]|$)/, { timeout: 30_000 }).catch(() => {
      // Some role guards render an unauthorized shell while preserving the URL.
      return expect(page.getByText(/not authorized|forbidden|permission/i).first()).toBeVisible({
        timeout: 10_000
      });
    });
  });

  teacher.test('Teacher class workspace returns to the current class after repeated reload', async ({ page }) => {
    await openTeacherClass(page);
    for (let i = 0; i < 3; i++) {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await settle(page, 1200);
      await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/);
      await expect(page).toHaveURL(/\/teacher\/class-view-home/, { timeout: 30_000 });
      await expect(page.getByRole('navigation', { name: 'Teacher main navigation' })).toBeVisible({
        timeout: 30_000
      });
    }
  });

  teacher.test('Teacher class workspace remains usable at common device widths', async ({ page }) => {
    for (const width of [390, 768, 1366, 1920]) {
      await page.setViewportSize({ width, height: 844 });
      await openTeacherClass(page);
      const layout = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
        bodyHeight: document.body.getBoundingClientRect().height
      }));
      expect(layout.overflow, `class workspace overflows at ${width}px`).toBe(false);
      expect(layout.bodyHeight, `class workspace has no visible body at ${width}px`).toBeGreaterThan(200);
    }
  });
});
