// Saved by npm run prompt:save from prompt run PROMPT-20261117125125-desktop-3nh2t on 2026-11-17.
// Fingerprint 21110bda74de: tests/generated/index.json stops the same test being saved twice.
//
// Prompt:
//   Test case TC-05 (error-handling, low priority): Unknown path error handling
//   Overall objective this case belongs to: Smoke test the landing page of https://example.com on desktop (1920x1080) without logging in or changing data. Passing means the page loads successfully at the root URL with the title 'Example Domain', shows the multilingual notice that the domain is reserved for documentation examples, and exposes a working 'Learn more' link. The page has no forms, buttons or other same-site links in the description. Out of scope: login, sign-up, form submission, load/security testing, and the content of external sites beyond confirming the link navigates.
//   Start page: /this-page-does-not-exist
//   Steps:
//   1. Open the path /this-page-does-not-exist directly.
//   2. Observe the response page.
//   Expected results (verify each one and report it as its own check, with evidence):
//   - The page does not show a blank screen or a browser-level connection error.
//   - A readable response is shown, either a not-found message or the standard notice page.
//   - If the page shows an error, it is a clear message such as 'Not Found' or a 404 indication.
//   If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.
//
// Checked by this test: 1 check(s) from the run, plus the page it ended on (the assertions below).
// NOT checked by this test (the AI judged these during the run; there is no code to replay them):
//   - No blank screen or connection error
//   - Clear error message if error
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

test('unknown-path-error-handling [desktop]', async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop-chromium',
    'Saved tests run once, in desktop-chromium; the device is set by test.use above.'
  );
  await page.goto(new URL('/this-page-does-not-exist', BASE + '/').href, { waitUntil: 'domcontentloaded' });
  await settle(page);
  // step 1: navigate
  await page.goto(new URL('/this-page-does-not-exist', BASE + '/').href, { waitUntil: 'domcontentloaded' });
  await settle(page);
  // step 2: verify
  {
    const v = {
      check: 'Readable notice shown',
      kind: 'text_visible',
      text: 'This domain is for use in documentation examples',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Readable notice shown' + ': ' + r.measured).toBe(true);
  }
  // The run ended on this page.
  expect(new URL(page.url()).pathname).toBe('/this-page-does-not-exist');
});
