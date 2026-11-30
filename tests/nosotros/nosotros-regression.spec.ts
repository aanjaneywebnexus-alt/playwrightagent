import { expect } from '@playwright/test';
import { BASE, gotoPage, nosotrosTest, settle } from './helpers.js';

// Consolidated final read-only regression smoke cases for the current dev environment.

const superadmin = nosotrosTest('superadmin', 'nosotros-regression');
const teacher = nosotrosTest('teacher', 'nosotros-regression');

superadmin.test.describe.configure({ timeout: 180_000 });
superadmin.test.use({ trace: 'off', video: 'off' });
teacher.test.describe.configure({ timeout: 180_000 });
teacher.test.use({ trace: 'off', video: 'off' });

superadmin.test.describe('SuperAdmin regression', () => {
  superadmin.test('Core management routes remain free of error screens', async ({ page }) => {
    for (const [path, heading] of [
      ['/quotes', 'Quotes'],
      ['/pages', 'Pages'],
      ['/placement-exam', 'Placement Exams'],
      ['/progress-monitoring-exam', 'Progress Monitoring Exams'],
      ['/grammar-drills', 'Grammar Drill'],
      ['/standard', 'Standards Manager'],
      ['/usage', 'Activity Analytics'],
      ['/integrations', /Integrations/i]
    ] as const) {
      await gotoPage(page, path, heading);
      await settle(page, 500);
      await expect(page.locator('body')).not.toContainText(/something went wrong|page not found|404/i);
    }
  });

  superadmin.test('Core data filters recover from nonsense searches', async ({ page }) => {
    await page.goto(`${BASE}/data-browser`);
    await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({ timeout: 30_000 });
    const search = page.getByRole('textbox', { name: 'Search users, schools, or districts...' });
    await expect(search).toBeVisible();
    await search.fill('ZZQA-NO-ENTITY-100');
    await settle(page, 1500);
    await search.fill('');
    await settle(page, 1500);
  });

  superadmin.test('Desktop report controls remain attached after tab changes', async ({ page }) => {
    await gotoPage(page, '/overall-report', 'Overall Report');
    await page.getByRole('tab', { name: 'Textbooks', exact: true }).click();
    await expect(page.getByRole('tab', { name: 'Textbooks', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: 'Download', exact: true })).toBeAttached();

    await gotoPage(page, '/usage', 'Activity Analytics');
    await page.getByRole('tab', { name: 'All', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeAttached();
  });
});

teacher.test.describe('Teacher regression', () => {
  teacher.test('Core class controls remain visible after reload', async ({ page }) => {
    await page.goto(`${BASE}/teacher/home`);
    await expect(page.getByRole('heading', { name: 'Welcome to ONE WAY EDUCATION', level: 1 })).toBeVisible({
      timeout: 30_000
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Create classes' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'User menu' })).toBeVisible();
  });

  teacher.test('Notifications, messages, and student activity remain reachable', async ({ page }) => {
    await page.goto(`${BASE}/teacher/home`);
    await expect(page.getByRole('heading', { name: 'Welcome to ONE WAY EDUCATION', level: 1 })).toBeVisible({
      timeout: 30_000
    });
    const card = page
      .getByRole('region', { name: 'Your classes' })
      .getByRole('article')
      .filter({ hasText: process.env.NOSOTROS_TEST_CLASS || 'Spanish Art - 3' });
    await expect(card).toBeVisible({ timeout: 30_000 });
    await card.getByRole('button', { name: 'Home', exact: true }).click();
    await expect(page).toHaveURL(/\/teacher\/class-view-home/, { timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Notifications' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Messages', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Student activity' })).toBeVisible();
  });
});
