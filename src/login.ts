import { expect, type Page, type TestInfo } from '@playwright/test';
import { watchPage, linger } from './watch.js';
import { auditUi, clearUiMarks } from './ui-audit.js';

// ======================================================
// SKILLPASSPORT QA AGENT V3.1
// LOGIN - COMPATIBLE WITH RECORDED ENGINE
// ======================================================

export async function login(page: Page, email: string, password: string, testInfo?: TestInfo): Promise<void> {
  if (!email?.trim()) {
    throw new Error('Login email is missing.');
  }

  if (!password) {
    throw new Error('Login password is missing.');
  }

  const baseURL = (
    process.env.WORKFLOW_BASE_URL ||
    process.env.BASE_URL ||
    'https://skillpassport.hireacoder.in'
  ).replace(/\/$/, '');

  await watchPage(page);
  await page.goto(`${baseURL}/login`, {
    waitUntil: 'domcontentloaded'
  });

  const emailInput = page.getByRole('textbox', {
    name: 'Work Email Address',
    exact: true
  });

  const passwordInput = page.getByRole('textbox', {
    name: 'Password',
    exact: true
  });

  const loginButton = page.getByRole('button', {
    name: 'Log In',
    exact: true
  });

  await expect(emailInput).toBeVisible({
    timeout: 15000
  });

  await expect(passwordInput).toBeVisible();
  await expect(loginButton).toBeVisible();

  if ((await auditUi(page, 'Login page')).length) await linger(page);
  await clearUiMarks(page);

  await emailInput.fill(email);
  await passwordInput.fill(password);

  await expect(loginButton).toBeEnabled();

  await loginButton.click();

  try {
    await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/, { timeout: 20000 });
  } catch (error) {
    const alerts = await page
      .locator('[role="alert"], [data-sonner-toast]')
      .allTextContents()
      .catch(() => []);

    const validation = await page
      .locator('[aria-invalid="true"], [data-slot="form-message"]')
      .allTextContents()
      .catch(() => []);

    // Avoid logging the form inputs, which contain credentials.
    console.log('\n=== LOGIN FAILURE ===');
    console.log('URL:', page.url());
    console.log('Alerts:', alerts);
    console.log('Validation:', validation);
    console.log('=== END LOGIN FAILURE ===\n');

    if (testInfo) {
      await testInfo.attach('login-failure-screenshot', {
        body: await page.screenshot({ fullPage: true }).catch(() => Buffer.alloc(0)),
        contentType: 'image/png'
      });
      await testInfo.attach('login-failure-diagnostics', {
        body: JSON.stringify(
          {
            url: page.url(),
            alerts,
            validation
          },
          null,
          2
        ),
        contentType: 'application/json'
      });
    }

    throw new Error('Login remained on the login page. ' + 'Check authentication errors and role configuration.', {
      cause: error
    });
  }

  console.log('Login completed successfully');
}
