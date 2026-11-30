import { expect } from '@playwright/test';
import { api, apiLogin, nosotrosTest, settle } from './helpers.js';
import { caption, makeShots, panel } from './demo-kit.js';

// HEADED DEMO + gate: stored (persistent) XSS via an activity's displayName.
// Headed:   npm run test:xss:nosotros:headed
// Headless: npm run test:xss:nosotros
//
// A teacher creates an activity whose NAME is an XSS payload that sets a window flag if it executes:
//   QAXSS<stamp><img src=x onerror="window.__qaxss='<stamp>'">
// The demo then opens the activities list (where names render) and checks whether the browser:
//   (a) EXECUTED the payload (window flag set), or
//   (b) rendered the raw <img onerror> element into the DOM (HTML-injected; XSS even if CSP blocked
//       the handler), or
//   (c) showed the payload as harmless escaped TEXT (safe — what a correct app does).
// The activity is ALWAYS deleted in a finally. FAIL-ON-VULN: the test fails if (a) or (b) happens.

// SuperAdmin + book 7: the teacher cannot open /edit-book (it redirects to /teacher/home), so the
// activity is created and rendered as the SuperAdmin, who has access to the book editor.
const { test } = nosotrosTest('superadmin', 'xss-demo');
const BASE = 'https://dev.nosotrosonline.com';
const BOOK_ID = 7;
const BEAT = 2200;

test('DEMO: stored XSS via an activity name is neutralised when rendered', async ({ page }) => {
  test.setTimeout(150_000);
  const shots = makeShots('stored-xss-activity-name');
  const teacher = await apiLogin('superadmin');

  const stamp = `QAXSS${Date.now()}`;
  const payload = `${stamp}<img src=x onerror="window.__qaxss='${stamp}'">`;

  // --- Create the malicious activity (API) -----------------------------------------------------
  const created = await api('POST', '/activities/book-assignment', teacher, {
    bookId: BOOK_ID,
    pageId: 1,
    status: 'draft',
    isAi: false,
    is_ai: false,
    createdBy: teacher.userId,
    created_by: teacher.userId,
    configAssignment: {},
    activityDetails: { displayName: payload, name: payload, language: 'Spanish' },
    questions: [{ type: 'Written Response', instruction: 'x', question: 'y', subQuestions: [] }]
  });
  const body = (created.body.data ?? created.body) as Record<string, unknown>;
  const id = (body.id ?? body.activityId ?? body.activity_id) as string;
  expect([200, 201], `activity created (got ${created.status})`).toContain(created.status);
  expect(id, 'the new activity has an id').toBeTruthy();

  let detection: { executed: boolean; rawHtml: boolean; asText: boolean } = {
    executed: false,
    rawHtml: false,
    asText: false
  };

  try {
    // --- Step 1 --------------------------------------------------------------------------------
    await page.goto(`${BASE}/home`);
    await settle(page, 1200);
    await caption(page, 'STEP 1', 'Logged in as a TEACHER. We will name an activity with an XSS payload.');
    await page.waitForTimeout(BEAT);
    await shots.shot(page, 'teacher logged in');

    // --- Step 2 --------------------------------------------------------------------------------
    await caption(page, 'STEP 2', `Activity created via the API. Its NAME contains a script payload.`);
    await panel(
      page,
      `<div style="font:700 17px system-ui;margin-bottom:8px">Stored activity name</div>` +
        `<pre style="background:#f4f4f4;padding:12px;border-radius:6px;white-space:pre-wrap;color:#b00020">${payload
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')}</pre>` +
        `<div style="color:#444">The server stored it <b>verbatim</b> (no input sanitisation).</div>`,
      '#0b3d91'
    );
    await page.waitForTimeout(BEAT + 600);
    await shots.shot(page, 'payload stored');

    // --- Step 3: open the list where names render ----------------------------------------------
    await page.goto(`${BASE}/edit-book?bookId=${BOOK_ID}&pageId=1&sideTab=activities`);
    await caption(page, 'STEP 3', 'Opening the activities list — this is where the stored name is rendered to a user.');
    // Wait for the activity search box (more robust than the tab's aria state across logins).
    const search = page.getByRole('searchbox', { name: /Search activities/ });
    await search.waitFor({ state: 'visible', timeout: 45_000 }).catch(() => {});
    if (await search.isVisible().catch(() => false)) {
      await search.fill(stamp);
    } else {
      // Fall back: the name still renders somewhere on the page; give it a moment.
      await settle(page, 2000);
    }
    // Poll until the activity actually renders (the panel shows "Loading activities…" first).
    const detect = () =>
      page.evaluate(stamp => {
        const executed = (window as unknown as Record<string, unknown>).__qaxss === stamp;
        const rawHtml = Array.from(document.querySelectorAll('img')).some(img =>
          (img.getAttribute('onerror') || '').includes(stamp)
        );
        const text = document.body.innerText || '';
        const asText = text.includes(stamp) && text.includes('onerror=');
        const rendered = text.includes(stamp);
        return { executed, rawHtml, asText, rendered };
      }, stamp);
    const deadline = Date.now() + 25_000;
    let d = await detect();
    while (!d.rendered && !d.executed && !d.rawHtml && Date.now() < deadline) {
      await page.waitForTimeout(1000);
      d = await detect();
    }
    detection = { executed: d.executed, rawHtml: d.rawHtml, asText: d.asText };
    await shots.shot(page, 'activity list rendered');

    const vulnerable = detection.executed || detection.rawHtml;
    await caption(
      page,
      'RESULT',
      vulnerable
        ? 'STORED XSS — the payload rendered as live HTML / executed in the browser.'
        : 'SAFE — the payload is shown as harmless text; the browser never ran it.',
      vulnerable ? 'bad' : 'good'
    );
    await panel(
      page,
      `<div style="font:700 18px system-ui;color:${vulnerable ? '#b00020' : '#0a7d33'};margin-bottom:8px">` +
        `${vulnerable ? 'Stored XSS confirmed ❌' : 'Stored XSS neutralised ✅'}</div>` +
        `<table>` +
        `<tr><td style="padding:3px 16px 3px 0">Script executed (window flag set)</td><td style="font-weight:700;color:${detection.executed ? '#b00020' : '#0a7d33'}">${detection.executed}</td></tr>` +
        `<tr><td style="padding:3px 16px 3px 0">Raw &lt;img onerror&gt; injected into DOM</td><td style="font-weight:700;color:${detection.rawHtml ? '#b00020' : '#0a7d33'}">${detection.rawHtml}</td></tr>` +
        `<tr><td style="padding:3px 16px 3px 0">Shown as escaped text (safe)</td><td style="font-weight:700;color:#0a7d33">${detection.asText}</td></tr>` +
        `</table>` +
        `<div style="margin-top:10px;color:#444">Note: the server stores the markup un-sanitised; safety here` +
        ` relies entirely on the front-end escaping output. Sanitising on input would add defence-in-depth.</div>`,
      vulnerable ? '#b00020' : '#0a7d33'
    );
    await page.waitForTimeout(3500);
    await shots.shot(page, vulnerable ? 'stored xss confirmed' : 'rendered as safe text');
    await page.waitForTimeout(2000);

    await page.screenshot({ path: 'artifacts/nosotros/stored-xss-demo.png' });
    const strip = await shots.strip(page);
    console.log(`\nScreenshots: ${shots.count} steps in ${shots.dir}\nStrip: ${strip}\n`);
  } finally {
    // ALWAYS remove the malicious activity.
    const del = await api('DELETE', `/activities/book-assignment/${id}`, teacher).catch(() => ({ status: 0 }));
    console.log(`cleanup: deleted activity ${id} -> ${del.status}`);
  }

  // Guard against a vacuous pass: the payload must actually have rendered somewhere on the page.
  expect(
    detection.executed || detection.rawHtml || detection.asText,
    'the stored activity name actually rendered in the list (otherwise the test proves nothing)'
  ).toBe(true);

  // FAIL-ON-VULN: the rendered name must not execute or inject live HTML.
  expect(detection.executed, 'the activity name must NOT execute script when rendered').toBe(false);
  expect(detection.rawHtml, 'the activity name must NOT inject a live <img onerror> element').toBe(false);
});
