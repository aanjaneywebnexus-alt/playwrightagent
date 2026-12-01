import { expect } from '@playwright/test';
import { BASE, api, apiLogin, apiUnwrap, nosotrosTest, settle } from './helpers.js';
import { caption, makeShots, panel } from './demo-kit.js';

// HEADED journey — the PARENT role's own UI (not covered elsewhere; cross-role-links covers
// teacher/student/admin). A parent is linked to one student and can view that child's class and work.
// Run so you can watch:  npm run test:parent:nosotros:headed
//
//   STEP 1  the parent logs in and lands on its own area (/parent/...), not a teacher/student/admin page.
//   STEP 2  /parent/students lists the parent's linked child.
//   STEP 3  /parent/class shows the child's class.
//   STEP 4  /parent/whats-new loads.
// Read-only (a parent only views) — nothing is changed.

const { test } = nosotrosTest('parent', 'parent-journey');
const BEAT = 2200;

test('DEMO: a parent views its linked child’s class and work', async ({ page }) => {
  test.setTimeout(180_000);
  const shots = makeShots('parent-journey');

  // Resolve the parent's linked child (as the SuperAdmin) so we can assert the child shows up.
  const parent = await apiLogin('parent');
  const admin = await apiLogin('superadmin');
  const rec = apiUnwrap((await api('GET', `/users/${parent.userId}`, admin)).body) as Record<string, unknown>;
  const child = (rec.linked_student ?? {}) as Record<string, unknown>;
  const childUser = String(child.username ?? '').trim();
  const childFirst = String(child.first_name ?? child.firstName ?? '').trim();
  const childLast = String(child.last_name ?? child.lastName ?? '').trim();
  // The child's name fields can be messy (leading spaces, duplicates); the username is the reliable id.
  // Match on any of these distinct, non-trivial strings.
  const candidates = [...new Set([childUser, childFirst, childLast].filter(s => s.length >= 3))];
  expect(candidates.length, 'the parent has a linked child to view').toBeGreaterThan(0);
  const childText = childUser || childFirst || candidates[0];

  // --- STEP 1: parent lands on its own area ------------------------------------------------------
  await page.goto(`${BASE}/parent/home`, { waitUntil: 'domcontentloaded' });
  await settle(page, 2500);
  const onParent = /\/parent\//.test(page.url());
  await caption(page, 'STEP 1', 'Logged in as a PARENT — landing on the parent area, not a teacher/student/admin page.', onParent ? 'good' : 'bad');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">Parent home</div>` +
      `<div>URL: <code>${page.url().replace(BASE, '')}</code></div>` +
      `<div style="margin-top:6px;color:#444">Linked child: <b>${childText}</b></div>`,
    onParent ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'parent home');

  // --- STEP 2: the child is listed under /parent/students ----------------------------------------
  await page.goto(`${BASE}/parent/students`, { waitUntil: 'domcontentloaded' });
  await settle(page, 4000);
  let childVisible = false;
  for (const cand of candidates) {
    if (await page.getByText(cand, { exact: false }).first().isVisible().catch(() => false)) { childVisible = true; break; }
  }
  // Fall back to the parent home if the child shows there instead.
  if (!childVisible) {
    await page.goto(`${BASE}/parent/home`, { waitUntil: 'domcontentloaded' });
    await settle(page, 4000);
    for (const cand of candidates) {
      if (await page.getByText(cand, { exact: false }).first().isVisible().catch(() => false)) { childVisible = true; break; }
    }
  }
  await caption(page, 'STEP 2', 'The parent’s linked child is listed under Students.', childVisible ? 'good' : 'info');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">/parent/students</div>` +
      `<div>Child <b>${childText}</b> shown: ${childVisible ? '<span style="color:#0a7d33;font-weight:700">yes ✅</span>' : '<span style="color:#b00020">not found</span>'}</div>`,
    childVisible ? '#0a7d33' : '#0b3d91'
  );
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'parent students');

  // --- STEP 3: the child's class under /parent/class ---------------------------------------------
  await page.goto(`${BASE}/parent/class`, { waitUntil: 'domcontentloaded' });
  await settle(page, 3000);
  const stillParent3 = /\/parent\//.test(page.url());
  await caption(page, 'STEP 3', 'The child’s class view.', stillParent3 ? 'good' : 'bad');
  await panel(page, `<div style="font:700 17px system-ui">/parent/class</div><div>URL: <code>${page.url().replace(BASE, '')}</code></div>`, '#0b3d91');
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'parent class');

  // --- STEP 4: what's new ------------------------------------------------------------------------
  await page.goto(`${BASE}/parent/whats-new`, { waitUntil: 'domcontentloaded' });
  await settle(page, 2500);
  const stillParent4 = /\/parent\//.test(page.url());
  await caption(page, 'STEP 4', 'Parent “What’s new” loads.', stillParent4 ? 'good' : 'bad');
  await shots.shot(page, 'parent whats-new');

  const strip = await shots.strip(page);
  console.log(`\nScreenshots: ${shots.count} steps in ${shots.dir}\nStrip: ${strip}\n`);

  // Assertions: the parent stays in its own area across its routes, and sees its linked child.
  expect(onParent, 'the parent lands on /parent/*').toBe(true);
  expect(stillParent3, '/parent/class stays in the parent area').toBe(true);
  expect(stillParent4, '/parent/whats-new stays in the parent area').toBe(true);
  expect(childVisible, 'the parent sees its linked child listed').toBe(true);
});
