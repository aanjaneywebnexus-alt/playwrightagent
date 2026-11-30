import { expect } from '@playwright/test';
import { BASE, nosotrosTest } from './helpers.js';

// Read-only route and viewport matrix: 20 known SuperAdmin routes x 5 common screen sizes.
// Each case checks the actual page heading, server/runtime errors, and document overflow.
const { test } = nosotrosTest('superadmin', 'site-audit-100');
test.describe.configure({ timeout: 90_000 });
test.use({ trace: 'off', video: 'off' });

const routes: { path: string; heading: string | RegExp; headingLevel?: 1 | 2 | 3 | 4 | 5 | 6 }[] = [
  { path: '/home', heading: 'Dashboard' },
  { path: '/data-browser', heading: 'User Management' },
  { path: '/standard', heading: 'Standards Manager' },
  { path: '/standard-dashboard', heading: 'Standards Dashboard' },
  { path: '/overall-report', heading: 'Overall Report' },
  { path: '/usage', heading: 'Activity Analytics' },
  { path: '/integrations', heading: /Integrations/i },
  { path: '/audio', heading: 'Audio Library' },
  { path: '/image-gallery', heading: 'Image Gallery' },
  { path: '/quotes', heading: 'Quotes' },
  { path: '/pages', heading: 'Pages' },
  { path: '/inappropriate/words', heading: 'Inappropriate Words' },
  { path: '/inappropriate/logs', heading: 'Inappropriate Words Logs' },
  { path: '/inappropriate/vocab-cognates', heading: 'Inappropriate Vocabulary' },
  { path: '/grammar-drills', heading: 'Grammar Drill' },
  { path: '/maya-activity', heading: 'Maya', headingLevel: 2 },
  { path: '/placement-exam', heading: 'Placement Exams' },
  { path: '/progress-monitoring-exam', heading: 'Progress Monitoring Exams' },
  { path: '/proficiency-exams', heading: '1Way Proficiency' },
  { path: '/user-reported-issues', heading: 'Support' }
];

const viewports = [
  { name: 'mobile-390x844', width: 390, height: 844 },
  { name: 'tablet-768x1024', width: 768, height: 1024 },
  { name: 'small-desktop-1024x768', width: 1024, height: 768 },
  { name: 'desktop-1366x768', width: 1366, height: 768 },
  { name: 'wide-desktop-1920x1080', width: 1920, height: 1080 }
] as const;

for (const route of routes) {
  for (const viewport of viewports) {
    test(`${route.path} renders at ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });

      const runtimeErrors: string[] = [];
      const serverErrors: string[] = [];
      page.on('pageerror', error => runtimeErrors.push(error.message));
      page.on('response', response => {
        if (response.url().startsWith(BASE) && response.status() >= 500)
          serverErrors.push(`${response.status()} ${response.url()}`);
      });

      const response = await page.goto(`${BASE}${route.path}`, { waitUntil: 'domcontentloaded' });
      expect(response, `${route.path} returns a document`).not.toBeNull();
      expect(response!.status(), `${route.path} HTTP status`).toBeLessThan(500);
      await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/, { timeout: 30_000 });
      await expect(
        page.getByRole('heading', { name: route.heading, level: route.headingLevel ?? 1 }).first()
      ).toBeVisible({
        timeout: 30_000
      });
      await expect(page.locator('body')).not.toContainText(/something went wrong|page not found|404/i);

      const dimensions = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth,
        bodyHeight: document.body.getBoundingClientRect().height
      }));
      expect(dimensions.bodyHeight, `${route.path} has visible page content`).toBeGreaterThan(200);
      expect(
        dimensions.documentWidth,
        `${route.path} horizontal overflow at ${viewport.width}px (${dimensions.documentWidth}px document)`
      ).toBeLessThanOrEqual(dimensions.viewportWidth + 2);
      expect(runtimeErrors, `${route.path} uncaught browser errors`).toEqual([]);
      expect(serverErrors, `${route.path} server errors`).toEqual([]);
    });
  }
}
