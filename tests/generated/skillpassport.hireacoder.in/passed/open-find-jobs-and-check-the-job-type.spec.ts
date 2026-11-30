// Saved by npm run prompt:save from prompt run PROMPT-20261028113708-desktop-4gnqu on 2026-11-06.
// Fingerprint ce3acb1c8c59: tests/generated/index.json stops the same test being saved twice.
//
// Prompt:
//   Open Find Jobs and check the Job Type filter shows only matching jobs
//
// Checked by this test: 2 check(s) from the run, plus the page it ended on (the assertions below).
import { test, expect, type Page } from '@playwright/test';
import { locatorFor, single } from '../../../../src/replay.js';
import { runVerify } from '../../../../src/prompt/verify.js';
import { resolveDevices } from '../../../../src/devices.js';
import { login } from '../../../../src/login.js';
import { credentialsFor } from '../../../../src/roles.js';
import { authAllowed } from '../../../../src/config.js';

const BASE = (process.env.WORKFLOW_BASE_URL || process.env.BASE_URL || 'https://skillpassport.hireacoder.in').replace(
  /\/$/,
  ''
);
const device = resolveDevices('desktop')[0];
test.use({ ...device.context, browserName: device.browser });

async function settle(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
}

test('open-find-jobs-and-check-the-job-type [desktop]', async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop-chromium',
    'Saved tests run once, in desktop-chromium; the device is set by test.use above.'
  );
  test.skip(
    !authAllowed() || !credentialsFor('candidate'),
    'Needs ENABLE_AUTH_TESTS, HOSTED_TEST_ENV_APPROVED and the candidate account in .env.'
  );
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await settle(page);
  // step 0: login
  await login(page, credentialsFor('candidate')!.email, credentialsFor('candidate')!.password);
  // step 5: navigate
  await page.goto(new URL('/candidate/applications/find-job', BASE + '/').href, { waitUntil: 'domcontentloaded' });
  await settle(page);
  // step 6: click
  await (await single(locatorFor(page, 'combobox', 'Job type', true, null), 'combobox "Job type"')).click();
  await settle(page);
  // step 7: click
  await (await single(locatorFor(page, 'option', 'Part-time', true, null), 'option "Part-time"')).click();
  await settle(page);
  // step 8: verify
  {
    const r = await runVerify(page, {
      check: 'Part-time filter shows only Part-time jobs',
      kind: 'all_contain',
      text: 'Part-time',
      role: 'article',
      name: null,
      within: null,
      compare: null,
      number: null
    });
    expect(r.passed, 'Part-time filter shows only Part-time jobs' + ': ' + r.measured).toBe(true);
  }
  // step 10: verify
  {
    const r = await runVerify(page, {
      check: 'Result count is 2',
      kind: 'text_visible',
      text: '2 jobs found',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null,
      pattern: '\\d[\\d,]* jobs found'
    });
    expect(
      r.passed,
      'Result count is 2 (replayed with any number in place of the live-data number)' + ': ' + r.measured
    ).toBe(true);
  }
  // The run ended on this page.
  expect(new URL(page.url()).pathname).toBe('/candidate/applications/find-job');
});
