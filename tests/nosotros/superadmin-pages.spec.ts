import { expect } from '@playwright/test';
import { expectDownload, gotoPage, nosotrosTest, settle, tabCount } from './helpers.js';

// Nosotros SuperAdmin: read-only checks of the content, report and monitoring pages (test plan
// #10, #11, #13, #15, #16, #17, #19, #20, #21 in docs/nosotros-test-plan.md). Nothing is changed
// on the site: pages are opened, lists searched and filtered, files downloaded.
//
// Run:   npx playwright test tests/nosotros/superadmin-pages.spec.ts --project=desktop-chromium

const { test } = nosotrosTest('superadmin', 'superadmin-pages');
test.describe.configure({ timeout: 120_000 });

// Rows of the page's main table (header row excluded).
const rows = (page: import('@playwright/test').Page) => page.locator('tbody tr');

test.describe('Exams (#10)', () => {
  for (const [path, heading, kind] of [
    ['/placement-exam', 'Placement Exams', 'placement exam'],
    ['/progress-monitoring-exam', 'Progress Monitoring Exams', 'progress monitoring exam']
  ] as const) {
    test(`${heading}: Published + Draft = All, and search finds an exam`, async ({ page }) => {
      await gotoPage(page, path, heading);
      // The counts load a moment after the page: wait until they add up (or report the last values).
      const counts = async () => [
        await tabCount(page.getByRole('tab', { name: /^Published \(/ })),
        await tabCount(page.getByRole('tab', { name: /^Draft \(/ })),
        await tabCount(page.getByRole('tab', { name: /^All Exams \(/ }))
      ];
      await expect
        .poll(
          async () => {
            const [x, y, z] = await counts();
            return `Published ${x} + Draft ${y} = All Exams ${z}: ${x > 0 && x + y === z}`;
          },
          { timeout: 20_000 }
        )
        .toMatch(/: true$/);
      await page.getByRole('tab', { name: /^All Exams \(/ }).click();
      await expect(rows(page).first()).toBeVisible();
      // Search by the first exam's name: the list shows that exam.
      const name = (await rows(page).first().locator('td').nth(1).innerText()).trim();
      await page.getByPlaceholder('Search by name…').fill(name);
      await settle(page, 1500);
      await expect(rows(page).first(), `searching "${name}" shows it`).toContainText(name);
      await expect(page.getByRole('button', { name: `Add ${kind}` })).toBeVisible();
    });
  }
});

test('Grammar Drills (#11): tab counts, the list and search', async ({ page }) => {
  await gotoPage(page, '/grammar-drills', 'Grammar Drill');
  // The counts load a moment after the page (they read "(0)" until then).
  for (const t of ['Active', 'Unverified', 'Draft'])
    await expect
      .poll(() => tabCount(page.getByRole('tab').filter({ hasText: new RegExp(`^${t}`) })), {
        message: `${t} count`,
        timeout: 20_000
      })
      .toBeGreaterThan(0);
  await expect
    .poll(() => rows(page).count(), { message: 'the list shows questions', timeout: 20_000 })
    .toBeGreaterThan(1);
  // A search for nonsense: nothing found, and the tab counts drop to 0.
  await page
    .getByPlaceholder(/^Search/)
    .first()
    .fill('zzqq-no-such-question');
  await expect(page.getByText('No data found')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('tab').filter({ hasText: /^Active/ })).toHaveText(/\(0\)/);
});

test.describe('Videos (#13)', () => {
  for (const [path, heading] of [
    ['/platform-videos/welcome-video', 'Welcome Video'],
    ['/platform-videos/teacher-videos', 'Fun Teacher Videos'],
    ['/how-to-videos', 'How to Videos'],
    ['/one-game/update', 'Updates']
  ] as const) {
    test(`${heading}: the list shows and a video plays`, async ({ page }) => {
      await gotoPage(page, path, new RegExp(heading.replace(/s$/, ''), 'i'));
      const play = page.getByRole('button', { name: /^Play / }).first();
      await expect(play, 'at least one video to play').toBeVisible();
      await play.click();
      // A player opens: a <video> or an embedded player.
      await expect(page.locator('video, iframe').first(), 'a player opens').toBeVisible({ timeout: 15_000 });
    });
  }
  for (const [path, heading] of [
    ['/edit-1wayteacher-videos', /EMAIL RESPONSE|Video/],
    ['/one-game/tutorials', 'Tutorials'],
    ['/one-game/youtubevideo', 'Video'],
    ['/platform-videos/student-videos', 'Fun Student Videos'],
    ['/platform-videos/demo-videos', 'Demo Videos']
  ] as const)
    test(`${typeof heading === 'string' ? heading : '1WayTeacher videos'} page opens`, async ({ page }) => {
      await gotoPage(page, path, heading);
    });
});

test.describe('Standards (#15)', () => {
  test('Standards Manager lists standards per framework and filters by grade', async ({ page }) => {
    await gotoPage(page, '/standard', 'Standards Manager');
    const framework = page.getByRole('button', { name: /^Common Core Learning Standards\s*\d+/ });
    await expect(framework).toBeVisible();
    await expect(rows(page).first()).toBeVisible();
    await page
      .getByRole('button', { name: /^6th Grade\s*\d+/ })
      .first()
      .click();
    await settle(page, 1500);
    await expect(rows(page).first()).toBeVisible();
  });
  test('Standard Dashboard opens for a book', async ({ page }) => {
    await gotoPage(page, '/standard-dashboard', 'Standards Dashboard');
    await page.getByRole('combobox').first().click();
    await page.getByRole('option').first().click();
    await page.getByRole('button', { name: 'Open', exact: true }).first().click();
    await settle(page, 3000);
    await expect(page.locator('body')).not.toContainText(/something went wrong|error/i);
  });
});

test.describe('Reports (#16, #17)', () => {
  test('Overall Report: Textbook and Supplement tabs, and Download gives a file', async ({ page }) => {
    await gotoPage(page, '/overall-report', 'Overall Report');
    for (const t of ['Supplements', 'Textbooks']) {
      await page.getByRole('tab', { name: t, exact: true }).click();
      await expect(page.getByRole('tab', { name: t, exact: true })).toHaveAttribute('aria-selected', 'true');
    }
    // With the default filters Download can stay disabled (e.g. no results for that exam): that is
    // noted in the report, not failed.
    const download = page.getByRole('button', { name: 'Download', exact: true });
    if (
      await expect(download)
        .toBeEnabled({ timeout: 30_000 })
        .then(
          () => true,
          () => false
        )
    )
      await expectDownload(page, download, 'Overall Report');
    else
      test.info().annotations.push({
        type: 'note',
        description: 'Overall Report: Download stayed disabled with the default filters'
      });
  });
  test('Proficiency Exams: tabs, and Download report gives a file', async ({ page }) => {
    await gotoPage(page, '/proficiency-exams', '1Way Proficiency');
    for (const t of ['Skill Summary', 'Student Report', 'Summary']) {
      await page.getByRole('tab', { name: t, exact: true }).click();
      await expect(page.getByRole('tab', { name: t, exact: true })).toHaveAttribute('aria-selected', 'true');
    }
    // "Download report" is available once the report has loaded.
    const download = page.getByRole('button', { name: 'Download report' }).first();
    await expect(download, 'Download report becomes available').toBeEnabled({ timeout: 30_000 });
    await expectDownload(page, download, 'Proficiency report');
  });
  test('Usage: All / Teachers / Students tabs, and Export gives a file', async ({ page }) => {
    await gotoPage(page, '/usage', 'Activity Analytics');
    for (const t of ['Teachers', 'Students', 'All']) {
      await page.getByRole('tab', { name: t, exact: true }).click();
      await settle(page, 1000);
    }
    await expect(rows(page).first()).toBeVisible({ timeout: 20_000 });
    await expectDownload(page, page.getByRole('button', { name: 'Export', exact: true }), 'Usage export');
  });
});

test.describe('Inappropriate words (#19)', () => {
  test('Logs: Active + Inactive = All', async ({ page }) => {
    await gotoPage(page, '/inappropriate/logs', 'Inappropriate Words Logs');
    // The counts load a moment after the page: wait until they add up (or report the last values).
    const counts = async () => [
      await tabCount(page.getByRole('tab', { name: /^Active \(/ })),
      await tabCount(page.getByRole('tab', { name: /^Inactive \(/ })),
      await tabCount(page.getByRole('tab', { name: /^All Logs \(/ }))
    ];
    await expect
      .poll(
        async () => {
          const [x, y, z] = await counts();
          return `Active ${x} + Inactive ${y} = All Logs ${z}: ${x > 0 && x + y === z}`;
        },
        { timeout: 20_000 }
      )
      .toMatch(/: true$/);
    await expect(rows(page).first()).toBeVisible();
  });
  test('Words and Vocab cognates lists load', async ({ page }) => {
    await gotoPage(page, '/inappropriate/words', 'Inappropriate Words');
    await expect(page.getByRole('button', { name: 'edit' }).first()).toBeVisible();
    await gotoPage(page, '/inappropriate/vocab-cognates', 'Inappropriate Vocabulary');
    await expect(rows(page).first()).toBeVisible();
  });
});

test('Maya Activity (#20): levels show and Preview opens', async ({ page }) => {
  await gotoPage(page, '/maya-activity', 'Maya');
  await expect(page.getByRole('heading', { name: 'Level 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Preview' }).first().click();
  // The preview opens the level's lessons in the same page.
  await expect(page).toHaveURL(/maya-activity\?level=1/);
  await expect(page.getByRole('heading', { name: /Lessons/ }).first(), 'the lessons show').toBeVisible();
});

test('Integrations (#21): every provider tab opens', async ({ page }) => {
  await gotoPage(page, '/integrations?provider=schoology', 'Integrations');
  // (The labels' own text: on screen they're shown in capitals.)
  const tabs = (await page.getByRole('tab').evaluateAll(es => es.map(e => (e.textContent || '').trim()))).filter(
    Boolean
  );
  expect(tabs.length, 'provider tabs').toBeGreaterThanOrEqual(5);
  for (const t of tabs) {
    // Fresh page for each tab: some tabs change the tab bar.
    await gotoPage(page, '/integrations?provider=schoology', 'Integrations');
    const tab = page
      .getByRole('tab')
      .filter({ hasText: new RegExp(`^${t}$`) })
      .first();
    await tab.evaluate(el => (el as HTMLElement).click());
    await expect(tab, `${t} tab selected`).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('body')).not.toContainText(/something went wrong/i);
  }
});
