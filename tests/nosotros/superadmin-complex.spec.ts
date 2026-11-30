import { expect } from '@playwright/test';
import { gotoPage, nosotrosTest, settle } from './helpers.js';

// Independent read-only SuperAdmin journeys. No content or account state is changed.

const { test } = nosotrosTest('superadmin', 'superadmin-complex');
test.describe.configure({ timeout: 180_000 });
test.use({ trace: 'off', video: 'off' });

test('Support center search and status filters return a coherent view', async ({ page }) => {
  await gotoPage(page, '/user-reported-issues', 'Support');
  const search = page.getByRole('textbox', { name: /search/i }).first();
  if (await search.isVisible())
    await search.fill('ZZQA-NO-SUPPORT-TICKET-91');
  await settle(page, 1500);
  await expect(page.locator('body')).not.toContainText(/something went wrong|page not found|404/i);
});

test('Inappropriate logs expose stable tabs and searchable records', async ({ page }) => {
  await gotoPage(page, '/inappropriate/logs', /Inappropriate|Logs/i);
  const tabs = page.getByRole('tab');
  await expect(tabs.first()).toBeVisible({ timeout: 30_000 });
  for (let i = 0; i < await tabs.count(); i++) {
    await tabs.nth(i).click();
    await settle(page, 700);
  }
  const search = page.getByRole('textbox', { name: /search/i }).first();
  if (await search.isVisible()) {
    await search.fill('ZZQA-NO-LOG-73');
    await settle(page, 1200);
  }
  await expect(page.locator('body')).not.toContainText(/something went wrong|page not found|404/i);
});

test('Standards framework and grade filters return matching framework content', async ({ page }) => {
  await gotoPage(page, '/standard', 'Standards Manager');
  const framework = page.getByRole('button', { name: /^Common Core Learning Standards\s*\d+/ }).first();
  await expect(framework).toBeVisible({ timeout: 30_000 });
  await framework.click();
  await settle(page, 1200);
  await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 30_000 });

  const grade = page.getByRole('button', { name: /^\d+(st|nd|rd|th) Grade\s*\d+/ }).first();
  if (await grade.isVisible()) {
    await grade.click();
    await settle(page, 1200);
  }
  await expect(page.locator('body')).not.toContainText(/something went wrong|page not found|404/i);
});

test('Grammar drills search handles zero matches and can be cleared', async ({ page }) => {
  await gotoPage(page, '/grammar-drills', 'Grammar Drill');
  const search = page.getByPlaceholder(/^Search/).first();
  await expect(search).toBeVisible({ timeout: 30_000 });
  await search.fill('ZZQA-NO-GRAMMAR-DRILL-82');
  await settle(page, 1800);

  await expect(page.getByText('No data found', { exact: true })).toBeVisible({ timeout: 20_000 });

  await search.fill('');
  await settle(page, 1800);
  await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 30_000 });
});

test('Welcome and teacher videos open a playable player', async ({ page }) => {
  for (const [path, heading] of [
    ['/platform-videos/welcome-video', 'Welcome Video'],
    ['/platform-videos/teacher-videos', 'Fun Teacher Videos']
  ] as const) {
    await gotoPage(page, path, new RegExp(heading.replace(/s$/, ''), 'i'));
    const play = page.getByRole('button', { name: /^Play / }).first();
    await expect(play).toBeVisible({ timeout: 30_000 });
    await play.click();
    await expect(page.locator('video, iframe').first()).toBeVisible({ timeout: 30_000 });
  }
});

test('Integration tabs open provider pages and return to the integrations shell', async ({ page }) => {
  await gotoPage(page, '/integrations', /Integrations/i);
  for (const name of ['Schoology', 'Classlink', 'Clever', 'Canvas', 'Google', 'Login Attempts', 'Live Users']) {
    const tab = page.getByRole('tab', { name, exact: true });
    await expect(tab).toBeVisible({ timeout: 30_000 });
    await tab.click();
    await settle(page, 900);
    await expect(page.locator('body')).not.toContainText(/something went wrong|page not found|404/i);
  }
});

test('Overall Report tabs switch while preserving a usable download control', async ({ page }) => {
  await gotoPage(page, '/overall-report', 'Overall Report');
  for (const name of ['Supplements', 'Textbooks']) {
    const tab = page.getByRole('tab', { name, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
  }
  await expect(page.getByRole('button', { name: 'Download', exact: true })).toBeAttached();
});

test('Maya and usage areas load content and controls without state changes', async ({ page }) => {
  await gotoPage(page, '/maya-activity', /Maya/i);
  await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 30_000 });

  await gotoPage(page, '/usage', 'Activity Analytics');
  for (const name of ['Teachers', 'Students', 'All']) {
    const tab = page.getByRole('tab', { name, exact: true });
    await tab.click();
    await settle(page, 900);
    await expect(tab).toHaveAttribute('aria-selected', 'true');
  }
  await expect(page.getByRole('table').first()).toBeAttached();
});
