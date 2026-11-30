// Saved by npm run prompt:save from prompt run PROMPT-20261117124939-desktop-lekln on 2026-11-17.
// Fingerprint ba20cd9750b5: tests/generated/index.json stops the same test being saved twice.
//
// Prompt:
//   Test case TC-01 (functional, high priority): Landing page loads with correct title and main notice
//   Overall objective this case belongs to: Smoke test the landing page of https://example.com on desktop (1920x1080) without logging in or changing data. Passing means the page loads successfully at the root URL with the title 'Example Domain', shows the multilingual notice that the domain is reserved for documentation examples, and exposes a working 'Learn more' link. The page has no forms, buttons or other same-site links in the description. Out of scope: login, sign-up, form submission, load/security testing, and the content of external sites beyond confirming the link navigates.
//   Start page: /
//   Steps:
//   1. Open the root path of the site.
//   2. Observe the browser tab title and the visible page content.
//   Expected results (verify each one and report it as its own check, with evidence):
//   - The page loads with HTTP success and the URL stays at https://example.com/.
//   - The tab title is 'Example Domain'.
//   - The English text 'This domain is for use in documentation examples without needing permission. This is not a service; avoid relying on it for testing and monitoring purposes.' is visible.
//   - The book icon is displayed above the text.
//   If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.
//
// Checked by this test: 2 check(s) from the run, plus the page it ended on (the assertions below).
// NOT checked by this test (the AI judged these during the run; there is no code to replay them):
//   - Book icon displayed above text
//   - Tab title is 'Example Domain'
//   - HTTP success
//   - Layout
import { test, expect, type Page } from '@playwright/test';
import { locatorFor, single } from '../../../../src/replay.js';
import { attachFailure, runVerify } from '../../../../src/prompt/verify.js';
import { resolveDevices } from '../../../../src/devices.js';

const BASE = 'https://example.com';
const device = resolveDevices('desktop')[0];
test.use({ ...device.context, browserName: device.browser });

async function settle(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
}

test('landing-page-loads-with-correct-title-and-main [desktop]', async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop-chromium',
    'Saved tests run once, in desktop-chromium; the device is set by test.use above.'
  );
  await page.goto(new URL('/', BASE + '/').href, { waitUntil: 'domcontentloaded' });
  await settle(page);
  // step 1: navigate
  await page.goto(new URL('/', BASE + '/').href, { waitUntil: 'domcontentloaded' });
  await settle(page);
  // step 2: verify
  {
    const v = {
      check: 'URL stays at root',
      kind: 'url_contains',
      text: 'https://example.com/',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'URL stays at root' + ': ' + r.measured).toBe(true);
  }
  // step 2: verify
  {
    const v = {
      check: 'English notice visible',
      kind: 'text_visible',
      text: 'This domain is for use in documentation examples without needing permission. This is not a service; avoid relying on it for testing and monitoring purposes.',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'English notice visible' + ': ' + r.measured).toBe(true);
  }
  // The run ended on this page.
  expect(new URL(page.url()).pathname).toBe('/');
});
