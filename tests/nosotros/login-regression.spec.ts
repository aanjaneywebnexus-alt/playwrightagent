import { expect, test } from '@playwright/test';
import { closeQuietly, credsFor, loginAs, type Account, BASE } from './helpers.js';

const loginTargets: { account: Account; path: string; heading: string }[] = [
  { account: 'superadmin', path: '/home', heading: 'Dashboard' },
  { account: 'teacher', path: '/teacher/home', heading: 'Welcome to ONE WAY EDUCATION' },
  { account: 'teacher2', path: '/teacher/home', heading: 'Welcome to ONE WAY EDUCATION' },
  { account: 'student', path: '/student/home', heading: '' },
  { account: 'districtadmin', path: '/home', heading: 'Dashboard' },
  { account: 'districtadminall', path: '/home', heading: 'Dashboard' }
];

test.describe('Nosotros browser login regression', () => {
  for (const { account, path, heading } of loginTargets) {
    test(`${account} signs in and reaches its role home`, async ({ browser }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop-chromium', 'Runs once in desktop Chromium.');
      test.skip(!credsFor(account), `Needs the ${account} account in .env.`);
      test.setTimeout(120_000);

      const { page, context, result } = await loginAs(browser, account);
      try {
        expect(result.ok, `${account} login: ${result.message}`).toBe(true);

        await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
        await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/, { timeout: 30_000 });
        if (heading) {
          await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible({
            timeout: 30_000
          });
        } else {
          await expect(page).toHaveURL(/\/student\/home(?:[/?#]|$)/, { timeout: 30_000 });
          await expect(page.locator('body')).not.toContainText(/something went wrong|page not found|404/i);
        }
      } finally {
        await closeQuietly(context);
      }
    });
  }
});
