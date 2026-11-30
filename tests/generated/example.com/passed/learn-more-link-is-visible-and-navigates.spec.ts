// Saved by npm run prompt:save from prompt run PROMPT-20261117125014-desktop-sqqy5 on 2026-11-17.
// Fingerprint 48f77b8d3ed8: tests/generated/index.json stops the same test being saved twice.
//
// Prompt:
//   Test case TC-02 (navigation, high priority): Learn more link is visible and navigates
//   Overall objective this case belongs to: Smoke test the landing page of https://example.com on desktop (1920x1080) without logging in or changing data. Passing means the page loads successfully at the root URL with the title 'Example Domain', shows the multilingual notice that the domain is reserved for documentation examples, and exposes a working 'Learn more' link. The page has no forms, buttons or other same-site links in the description. Out of scope: login, sign-up, form submission, load/security testing, and the content of external sites beyond confirming the link navigates.
//   Start page: /
//   Steps:
//   1. Open the root path of the site.
//   2. Locate the 'Learn more' link below the notice text.
//   3. Click the 'Learn more' link.
//   Expected results (verify each one and report it as its own check, with evidence):
//   - The 'Learn more' link is visible and styled as a link (underlined).
//   - After clicking, the browser navigates to a different page (the URL changes from https://example.com/).
//   - The destination page loads and shows content instead of an error page.
//   If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.
//
// Checked by this test: 2 check(s) from the run, plus the page it ended on (the assertions below).
// NOT checked by this test (the AI judged these during the run; there is no code to replay them):
//   - Learn more link visible and underlined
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

test('learn-more-link-is-visible-and-navigates [desktop]', async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop-chromium',
    'Saved tests run once, in desktop-chromium; the device is set by test.use above.'
  );
  await page.goto(new URL('/', BASE + '/').href, { waitUntil: 'domcontentloaded' });
  await settle(page);
  // step 1: navigate
  await page.goto(new URL('/', BASE + '/').href, { waitUntil: 'domcontentloaded' });
  await settle(page);
  // step 2: click
  await (await single(locatorFor(page, 'link', 'Learn more', true, null), 'link "Learn more"', null)).click();
  await settle(page);
  // step 3: verify
  {
    const v = {
      check: 'URL changed to different page',
      kind: 'url_contains',
      text: 'iana.org/help/example-domains',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'URL changed to different page' + ': ' + r.measured).toBe(true);
  }
  // step 3: verify
  {
    const v = {
      check: 'Destination shows content',
      kind: 'text_visible',
      text: 'Example Domains',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Destination shows content' + ': ' + r.measured).toBe(true);
  }
  // The run ended on this page.
  expect(new URL(page.url()).pathname).toBe('/help/example-domains');
});
