import { expect, test } from '@playwright/test';
import { BASE, closeQuietly, credsFor, loginAs, type Account } from './helpers.js';

const targets: { account: Account; path: string; heading: string }[] = [
  { account: 'superadmin', path: '/home', heading: 'Dashboard' },
  { account: 'teacher', path: '/teacher/home', heading: 'Welcome to ONE WAY EDUCATION' },
  { account: 'teacher2', path: '/teacher/home', heading: 'Welcome to ONE WAY EDUCATION' },
  { account: 'student', path: '/student/home', heading: '' },
  { account: 'districtadmin', path: '/home', heading: 'Dashboard' },
  { account: 'districtadminall', path: '/home', heading: 'Dashboard' }
];

test('all Nosotros roles can log in, reach home, log out, and lose protected access', async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium', 'Runs once in desktop Chromium.');
  test.setTimeout(15 * 60_000);

  const failures: string[] = [];

  for (const { account, path, heading } of targets) {
    await test.step(`${account}: login, home, logout, and protected-route check`, async () => {
      if (!credsFor(account)) {
        failures.push(`${account}: credentials are not configured`);
        return;
      }

      let context: Awaited<ReturnType<typeof browser.newContext>> | undefined;
      try {
        const session = await loginAs(browser, account);
        context = session.context;
        const { page, result } = session;
        if (!result.ok) throw new Error(`login failed: ${result.message}`);

        await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/, { timeout: 30_000 });
        await expect.poll(() => page.evaluate(() => sessionStorage.getItem('OweAuth.accessToken'))).not.toBeNull();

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

        const userMenu = page.getByRole('button', { name: 'User menu' });
        const adminProfileMenu = page.locator('header .welcomeTopBarRight');
        await expect(userMenu.or(adminProfileMenu)).toBeVisible({ timeout: 30_000 });
        if (await userMenu.isVisible()) {
          await userMenu.click();
        } else {
          await adminProfileMenu.click();
        }
        await page.getByRole('menuitem', { name: 'Logout' }).click();
        await expect(page).toHaveURL(/\/login(?:[/?#]|$)/, { timeout: 20_000 });
        await expect(page.locator('input[type=password]')).toBeVisible();
        await expect.poll(() => page.evaluate(() => sessionStorage.getItem('OweAuth.accessToken'))).toBeNull();

        await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
        await expect(page).toHaveURL(/\/login(?:[/?#]|$)/, { timeout: 20_000 });
        await expect(page.locator('input[type=password]')).toBeVisible();
      } catch (error) {
        failures.push(`${account}: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        if (context) await closeQuietly(context);
      }
    });
  }

  expect(failures, `Login health sweep failures:\n${failures.join('\n')}`).toEqual([]);
});

test('all Nosotros roles retain a valid session after reloading their home page', async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium', 'Runs once in desktop Chromium.');
  test.setTimeout(12 * 60_000);

  const failures: string[] = [];

  for (const { account, path, heading } of targets) {
    await test.step(`${account}: home and authentication survive a page reload`, async () => {
      if (!credsFor(account)) {
        failures.push(`${account}: credentials are not configured`);
        return;
      }

      let context: Awaited<ReturnType<typeof browser.newContext>> | undefined;
      try {
        const session = await loginAs(browser, account);
        context = session.context;
        const { page, result } = session;
        if (!result.ok) throw new Error(`login failed: ${result.message}`);

        await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
        if (heading) {
          await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible({
            timeout: 30_000
          });
        } else {
          await expect(page).toHaveURL(/\/student\/home(?:[/?#]|$)/, { timeout: 30_000 });
          await expect(page.getByRole('button', { name: 'User menu' })).toContainText('123 Student', {
            timeout: 30_000
          });
        }

        await expect.poll(() => page.evaluate(() => sessionStorage.getItem('OweAuth.accessToken'))).not.toBeNull();
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/, { timeout: 30_000 });
        if (heading) {
          await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible({
            timeout: 30_000
          });
        } else {
          await expect(page).toHaveURL(/\/student\/home(?:[/?#]|$)/, { timeout: 30_000 });
          await expect(page.getByRole('button', { name: 'User menu' })).toContainText('123 Student', {
            timeout: 30_000
          });
        }
        await expect.poll(() => page.evaluate(() => sessionStorage.getItem('OweAuth.accessToken'))).not.toBeNull();
      } catch (error) {
        failures.push(`${account}: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        if (context) await closeQuietly(context);
      }
    });
  }

  expect(failures, `Reload health sweep failures:\n${failures.join('\n')}`).toEqual([]);
});
