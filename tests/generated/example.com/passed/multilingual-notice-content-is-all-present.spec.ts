// Saved by npm run prompt:save from prompt run PROMPT-20261117125039-desktop-3pwm0 on 2026-11-17.
// Fingerprint fe923fc6a00c: tests/generated/index.json stops the same test being saved twice.
//
// Prompt:
//   Test case TC-03 (content, medium priority): Multilingual notice content is all present
//   Overall objective this case belongs to: Smoke test the landing page of https://example.com on desktop (1920x1080) without logging in or changing data. Passing means the page loads successfully at the root URL with the title 'Example Domain', shows the multilingual notice that the domain is reserved for documentation examples, and exposes a working 'Learn more' link. The page has no forms, buttons or other same-site links in the description. Out of scope: login, sign-up, form submission, load/security testing, and the content of external sites beyond confirming the link navigates.
//   Start page: /
//   Steps:
//   1. Open the root path of the site.
//   2. Scroll through the notice paragraphs and read each language block.
//   Expected results (verify each one and report it as its own check, with evidence):
//   - An Arabic paragraph is visible.
//   - A Chinese paragraph beginning '该域名仅用于文档示例' is visible.
//   - A French paragraph beginning 'L'usage de ce domaine' is visible.
//   - A Russian paragraph beginning 'Данный домен предназначен' is visible.
//   - A Spanish paragraph beginning 'Este dominio está destinado' is visible.
//   - Non-Latin characters render as readable text, with no placeholder boxes.
//   If the page differs from these steps (renamed button, moved link), adapt sensibly and say so in the summary. Report any other defect you notice on the way, including layout problems.
//
// Checked by this test: 5 check(s) from the run, plus the page it ended on (the assertions below).
// NOT checked by this test (the AI judged these during the run; there is no code to replay them):
//   - Non-Latin characters render readably, no placeholder boxes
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

test('multilingual-notice-content-is-all-present [desktop]', async ({ page }, testInfo) => {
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
      check: 'Arabic',
      kind: 'text_visible',
      text: 'هذا النطاق مُخصص للاستخدام',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Arabic' + ': ' + r.measured).toBe(true);
  }
  // step 2: verify
  {
    const v = {
      check: 'Chinese',
      kind: 'text_visible',
      text: '该域名仅用于文档示例',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Chinese' + ': ' + r.measured).toBe(true);
  }
  // step 2: verify
  {
    const v = {
      check: 'French',
      kind: 'text_visible',
      text: 'L’usage de ce domaine',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'French' + ': ' + r.measured).toBe(true);
  }
  // step 2: verify
  {
    const v = {
      check: 'Russian',
      kind: 'text_visible',
      text: 'Данный домен предназначен',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Russian' + ': ' + r.measured).toBe(true);
  }
  // step 2: verify
  {
    const v = {
      check: 'Spanish',
      kind: 'text_visible',
      text: 'Este dominio está destinado',
      role: null,
      name: null,
      within: null,
      compare: null,
      number: null
    } as const;
    const r = await runVerify(page, v);
    await attachFailure(page, testInfo, v, r);
    expect(r.passed, 'Spanish' + ': ' + r.measured).toBe(true);
  }
  // The run ended on this page.
  expect(new URL(page.url()).pathname).toBe('/');
});
