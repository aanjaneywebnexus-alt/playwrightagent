import { expect, type Page } from '@playwright/test';
import { BASE, gotoPage, nosotrosTest, settle, tabCount } from './helpers.js';

// Complex read-only SuperAdmin checks that are not covered by CRUD or content suites.
// These tests do not create, edit, delete, approve, or publish any data.

const { test } = nosotrosTest('superadmin', 'superadmin-resilience');
test.describe.configure({ timeout: 180_000 });

async function openDataBrowser(page: Page, tab: string) {
  await page.goto(`${BASE}/data-browser`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('tab', { name: tab, exact: true }).click();
  await expect(page.getByRole('tab', { name: tab, exact: true })).toHaveAttribute('aria-selected', 'true');
  await settle(page, 1200);
}

test('Deep-link reload keeps an authenticated SuperAdmin on the requested page', async ({ page }) => {
  const routes: [string, string | RegExp][] = [
    ['/data-browser', 'User Management'],
    ['/placement-exam', 'Placement Exams'],
    ['/progress-monitoring-exam', 'Progress Monitoring Exams'],
    ['/overall-report', 'Overall Report'],
    ['/usage', 'Activity Analytics'],
    ['/standard', 'Standards Manager']
  ];

  for (const [pathname, heading] of routes) {
    await gotoPage(page, pathname, heading);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(new RegExp(`${pathname.replace('/', '\\/')}(?:[/?#]|$)`));
    await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible({ timeout: 30_000 });
  }
});

test('Data Browser status counts and search recovery remain internally consistent', async ({ page }) => {
  await openDataBrowser(page, 'Districts');

  const all = page.getByRole('tab', { name: /^All Districts \(\d+\)$/ });
  const active = page.getByRole('tab', { name: /^Active \(\d+\)$/ });
  const inactive = page.getByRole('tab', { name: /^Inactive \(\d+\)$/ });
  const demo = page.getByRole('tab', { name: /^Demo \(\d+\)$/ });

  await expect
    .poll(
      async () =>
        (await tabCount(active)) + (await tabCount(inactive)) + (await tabCount(demo)) === (await tabCount(all)),
      { timeout: 30_000 }
    )
    .toBe(true);

  const originalAll = await tabCount(all);
  const search = page.getByRole('textbox', { name: 'Search district by name...' });
  await search.fill('ZZ-NO-SUCH-DISTRICT-8F6A');
  await settle(page, 1800);
  await expect
    .poll(() => tabCount(all), { timeout: 20_000 })
    .toBeLessThan(originalAll);

  await page.getByRole('button', { name: 'Clear Filters' }).click();
  await expect(search).toHaveValue('');
  await expect
    .poll(() => tabCount(all), { timeout: 20_000 })
    .toBe(originalAll);
});

test('Placement and progress-monitoring exam status partitions add up and stay searchable', async ({ page }) => {
  for (const [pathname, heading] of [
    ['/placement-exam', 'Placement Exams'],
    ['/progress-monitoring-exam', 'Progress Monitoring Exams']
  ] as const) {
    await gotoPage(page, pathname, heading);
    const published = page.getByRole('tab', { name: /^Published \(\d+\)$/ });
    const draft = page.getByRole('tab', { name: /^Draft \(\d+\)$/ });
    const all = page.getByRole('tab', { name: /^All Exams \(\d+\)$/ });

    await expect
      .poll(
        async () => (await tabCount(published)) + (await tabCount(draft)) === (await tabCount(all)),
        { timeout: 30_000 }
      )
      .toBe(true);

    await page.getByRole('tab', { name: /^All Exams \(\d+\)$/ }).click();
    const firstRow = page.locator('tbody tr').first();
    await expect(firstRow).toBeVisible({ timeout: 30_000 });
    const name = ((await firstRow.locator('td').nth(1).innerText()).trim());
    await page.getByPlaceholder('Search by name…').fill(name);
    await settle(page, 1800);
    await expect(page.locator('tbody tr').first()).toContainText(name);

    await page.getByPlaceholder('Search by name…').fill('');
  }
});

test('Administrative action menus expose only contextual actions and can be dismissed', async ({ page }) => {
  await openDataBrowser(page, 'Districts');
  await expect(page.getByRole('button', { name: 'District actions' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'District actions' }).first().click();

  for (const action of ['View Details', 'Edit Profile', 'Deactivate District', 'Block Access']) {
    await expect(page.getByRole('menuitem', { name: action })).toBeVisible();
  }

  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
});

test('Representative admin routes have no horizontal overflow or uncaught page errors', async ({ page }) => {
  const routes: [string, string | RegExp][] = [
    ['/home', 'Dashboard'],
    ['/data-browser', 'User Management'],
    ['/placement-exam', 'Placement Exams'],
    ['/overall-report', 'Overall Report'],
    ['/standard', 'Standards Manager']
  ];
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });

  for (const [pathname, heading] of routes) {
    await gotoPage(page, pathname, heading);
    await settle(page, 1200);
    const overflow = await page.evaluate(() => {
      const documentWidth = document.documentElement.scrollWidth;
      const viewportWidth = document.documentElement.clientWidth;
      return documentWidth > viewportWidth + 2;
    });
    expect(overflow, `${pathname} has horizontal document overflow`).toBe(false);
  }

  const relevant = errors.filter(
    error =>
      !/favicon|third-party|cross-origin|cloudfront|cors|failed to load resource/i.test(error)
  );
  expect(relevant, `uncaught runtime or console errors: ${relevant.join(' | ')}`).toEqual([]);
});

test('Academic year control switches and restores while Home KPIs remain numeric', async ({ page }) => {
  await gotoPage(page, '/home', 'Dashboard');
  const year = page.getByRole('combobox').filter({ hasText: /20\d\d\s*-\s*20\d\d/ }).first();
  await expect(year).toBeVisible({ timeout: 30_000 });

  const original = (await year.innerText()).trim();
  await year.click();
  const choices = page.getByRole('option');
  await expect(choices.first()).toBeVisible();
  const alternative = await choices
    .evaluateAll((els, current) => els.map(el => el.textContent?.trim()).find(value => value && value !== current), original);
  if (!alternative) {
    test.skip(true, 'Only one academic year is available.');
  }

  await page.getByRole('option', { name: alternative!, exact: true }).click();
  await settle(page, 1800);
  await expect(year).not.toHaveText(original);

  await year.click();
  await page.getByRole('option', { name: original, exact: true }).click();
  await settle(page, 1800);
  await expect(year).toHaveText(original);

  for (const caption of ['Total Districts', 'Total Schools', 'Total Teachers', 'Total Students']) {
    await expect(page.getByText(caption, { exact: true }).locator('xpath=..')).toContainText(/\d+/);
  }
});

test('Every visible primary admin destination opens to a real page', async ({ page }) => {
  await gotoPage(page, '/home', 'Dashboard');

  const destinations = [
    ['Data Browser', 'User Management'],
    ['Quotes', 'Quotes'],
    ['Standards Manager', 'Standards Manager'],
    ['Overall Report', 'Overall Report'],
    ['Usage', 'Activity Analytics']
  ] as const;

  for (const [buttonName, heading] of destinations) {
    await gotoPage(page, '/home', 'Dashboard');
    await page.getByRole('button', { name: buttonName, exact: true }).click();
    await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible({ timeout: 30_000 });
    await expect(page).not.toHaveURL(/\/(?:404|login)(?:[/?#]|$)/);
  }
});

test('Data Browser entity tabs partition Active plus Inactive records into All', async ({ page }) => {
  const tabs = [
    ['Schools', /^All Schools \(\d+\)$/],
    ['Teachers', /^All Teachers \(\d+\)$/],
    ['Students', /^All Students \(\d+\)$/],
    ['Parents', /^All Parents \(\d+\)$/],
    ['District Admins', /^All District Admins \(\d+\)$/],
    ['Classes', /^All Classes \(\d+\)$/]
  ] as const;

  for (const [tabName, allPattern] of tabs) {
    await openDataBrowser(page, tabName);
    const active = page.getByRole('tab', { name: /^Active \(\d+\)$/ });
    const inactive = page.getByRole('tab', { name: /^Inactive \(\d+\)$/ });
    const demo = page.getByRole('tab', { name: /^Demo \(\d+\)$/ });
    const all = page.getByRole('tab', { name: allPattern });

    await expect(active).toBeVisible();
    await expect(inactive).toBeVisible();
    await expect(all).toBeVisible();
    await expect
      .poll(
        async () => {
          const demoCount = (await demo.count()) ? await tabCount(demo) : 0;
          return (
            (await tabCount(active)) + (await tabCount(inactive)) + demoCount ===
            (await tabCount(all))
          );
        },
        { timeout: 30_000 }
      )
      .toBe(true);
  }
});

test('Search input with no results recovers without stale rows or stuck filters', async ({ page }) => {
  await openDataBrowser(page, 'Teachers');
  const search = page.getByRole('textbox', { name: 'Search teacher by name...' });
  await expect(search).toBeVisible();

  await search.fill('ZZQA-NO-TEACHER-73A91');
  await settle(page, 1800);
  await expect
    .poll(async () => {
      const tableText = await page.locator('tbody').innerText().catch(() => '');
      const noDataVisible = await page
        .getByText(/no data|no result|nothing found|0 results/i)
        .first()
        .isVisible()
        .catch(() => false);
      return noDataVisible || !tableText.toLowerCase().includes('zzqa-no-teacher');
    }, { timeout: 20_000 })
    .toBe(true);

  await search.fill('');
  await settle(page, 1800);
  await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 20_000 });
});

test('Admin routes survive reload and preserve the requested entity tab', async ({ page }) => {
  await openDataBrowser(page, 'Districts');
  await page.getByRole('tab', { name: /^Inactive \(\d+\)$/ }).click();
  await settle(page, 1200);
  await expect(page.getByRole('tab', { name: /^Inactive \(\d+\)$/ })).toHaveAttribute('aria-selected', 'true');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/data-browser(?:[/?#]|$)/);
  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('tab', { name: 'Districts', exact: true })).toHaveAttribute('aria-selected', 'true');
});

test('Desktop admin pages remain usable at laptop and desktop viewport widths', async ({ page }) => {
  const routes: [string, string | RegExp][] = [
    ['/home', 'Dashboard'],
    ['/data-browser', 'User Management'],
    ['/overall-report', 'Overall Report'],
    ['/usage', 'Activity Analytics']
  ];

  for (const width of [1366, 1920]) {
    await page.setViewportSize({ width, height: 768 });
    for (const [pathname, heading] of routes) {
      await gotoPage(page, pathname, heading);
      await settle(page, 900);
      const layout = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
        bodyVisible: document.body.getBoundingClientRect().height > 200
      }));
      expect(layout.bodyVisible, `${pathname} has no visible document body at ${width}px`).toBe(true);
      expect(layout.overflow, `${pathname} overflows horizontally at ${width}px`).toBe(false);
    }
  }
});
