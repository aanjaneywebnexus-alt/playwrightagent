import { expect } from '@playwright/test';
import { gotoPage, nosotrosTest, settle } from './helpers.js';

// Independent read-only reporting and export resilience cases.

const { test } = nosotrosTest('superadmin', 'report-resilience');
test.describe.configure({ timeout: 180_000 });
test.use({ trace: 'off', video: 'off' });

test('Usage audience tabs restore All and keep Export attached', async ({ page }) => {
  await gotoPage(page, '/usage', 'Activity Analytics');
  for (const name of ['Teachers', 'Students', 'All']) {
    const tab = page.getByRole('tab', { name, exact: true });
    await tab.click();
    await settle(page, 700);
    await expect(tab).toHaveAttribute('aria-selected', 'true');
  }
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeAttached();
});

test('Overall report tabs switch repeatedly without stale selection', async ({ page }) => {
  await gotoPage(page, '/overall-report', 'Overall Report');
  for (let i = 0; i < 2; i++) {
    for (const name of ['Supplements', 'Textbooks']) {
      const tab = page.getByRole('tab', { name, exact: true });
      await tab.click();
      await expect(tab).toHaveAttribute('aria-selected', 'true');
    }
  }
});

test('Proficiency report tabs remain usable in sequence', async ({ page }) => {
  await gotoPage(page, '/proficiency-exams', '1Way Proficiency');
  for (const name of ['Skill Summary', 'Student Report', 'Summary']) {
    const tab = page.getByRole('tab', { name, exact: true });
    await tab.click();
    await settle(page, 700);
    await expect(tab).toHaveAttribute('aria-selected', 'true');
  }
});

test('Placement and progress exam search clear restores their complete list', async ({ page }) => {
  for (const [path, heading] of [
    ['/placement-exam', 'Placement Exams'],
    ['/progress-monitoring-exam', 'Progress Monitoring Exams']
  ] as const) {
    await gotoPage(page, path, heading);
    const all = page.getByRole('tab', { name: /^All Exams \(\d+\)$/ });
    await all.click();
    await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 30_000 });

    const search = page.getByPlaceholder('Search by name…');
    await search.fill('ZZQA-NO-EXAM-483');
    await settle(page, 1200);
    await search.fill('');
    await settle(page, 1200);
    await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 30_000 });
  }
});
