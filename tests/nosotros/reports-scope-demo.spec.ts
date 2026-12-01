import { expect, type Page } from '@playwright/test';
import { BASE, api, apiArray, apiLogin, apiUnwrap, logBug, nosotrosTest, settle } from './helpers.js';
import { caption, makeShots, panel, verdict } from './demo-kit.js';

// HEADED DEMO — District Admin reports: access, scoping, and cross-district isolation.
// Run so you can watch:  npm run test:reports:nosotros:headed
//
// The report UIs were covered at "opens / tabs / a file downloads". This checks the data behind them:
//   STEP 1  students and teachers get no admin-report data; no token is 401.
//   STEP 2  the DA's report filters are scoped to its district (far fewer scopes than the SuperAdmin).
//   STEP 3  the DA opens Proficiency Exams and Standard Exams — every report call the page makes succeeds.
//   STEP 4  the report APIs take ?district_id=… from the client; swapping in another district is refused.
// Read-only.
//
// Observation (not asserted): GET /admin-dashboard/proficiency-exams/filters and
// /standard-exam-report/filters time out (504) for the DA with no parameters, but the report pages do
// not call them that way — they use /admin-dashboard/filters?district_id=…, which returns 200.

const { test } = nosotrosTest('districtadmin', 'reports-scope');
const BEAT = 2200;
const scopesOf = (b: Record<string, unknown>) => {
  const d = (b.data ?? b) as Record<string, unknown>;
  return Array.isArray(d.scopes) ? d.scopes.length : -1;
};

/** Open a report page and collect every /api/admin-dashboard/ response it makes. */
async function openReport(page: Page, route: string) {
  const calls: { path: string; status: number }[] = [];
  const onResp = (r: import('@playwright/test').Response) => {
    if (r.url().includes('/api/admin-dashboard/'))
      calls.push({ path: r.url().replace(`${BASE}/api`, '').split('?')[0], status: r.status() });
  };
  page.on('response', onResp);
  await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' });
  await settle(page, 12_000);
  page.off('response', onResp);
  return calls;
}

test('DEMO: District Admin reports — access, scoping, and cross-district isolation', async ({ page }) => {
  test.setTimeout(300_000);
  const shots = makeShots('reports-scope');
  const [da, admin, teacher, student] = await Promise.all([
    apiLogin('districtadmin'),
    apiLogin('superadmin'),
    apiLogin('teacher'),
    apiLogin('student')
  ]);
  const daRec = apiUnwrap((await api('GET', `/users/${da.userId}`, admin)).body) as Record<string, unknown>;
  const ownDistrict = String(daRec.org_id ?? '');
  const districts = apiArray(apiUnwrap((await api('GET', '/organizations/districts?page=1&page_size=25&source=2', admin)).body));
  const otherDistrict = String((districts.find(d => String(d.id) !== ownDistrict) ?? {}).id ?? '');

  // --- STEP 1: who may read admin reports ---------------------------------------------------------
  const anon = await api('GET', '/admin-dashboard/program-usage', null);
  const stu = await api('GET', '/admin-dashboard/program-usage', student);
  const tea = await api('GET', '/admin-dashboard/program-usage', teacher);
  const lowBlocked = stu.status >= 400 && tea.status >= 400 && anon.status === 401;
  await page.goto(`${BASE}/home`, { waitUntil: 'domcontentloaded' });
  await settle(page, 1500);
  await caption(page, 'STEP 1', 'Only admins may read admin reports.', lowBlocked ? 'good' : 'bad');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">GET /api/admin-dashboard/program-usage</div>` +
      `<div>no token → ${verdict(anon.status === 401, anon.status)}</div>` +
      `<div>student → ${verdict(stu.status >= 400, stu.status)}</div>` +
      `<div>teacher → ${verdict(tea.status >= 400, tea.status)}</div>`,
    lowBlocked ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'report access');

  // --- STEP 2: DA filters are district-scoped ------------------------------------------------------
  const F = '/admin-dashboard/content-exam-report/filters';
  const daScopes = scopesOf((await api('GET', F, da)).body);
  const adScopes = scopesOf((await api('GET', F, admin)).body);
  const scoped = daScopes > 0 && daScopes < adScopes;
  await caption(page, 'STEP 2', 'The DA’s report filters only cover its own district.', scoped ? 'good' : 'bad');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">Content-exam report filters — scopes</div>` +
      `<div>District Admin: <b>${daScopes}</b></div><div>SuperAdmin: <b>${adScopes}</b></div>`,
    scoped ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(BEAT);
  await shots.shot(page, 'filters scoped');

  // --- STEP 3: the real report pages load ----------------------------------------------------------
  const pages: { name: string; calls: { path: string; status: number }[] }[] = [];
  for (const [name, route] of [
    ['Proficiency Exams', '/proficiency-exams'],
    ['Standard Exams', '/standard-exams']
  ] as const) {
    const calls = await openReport(page, route);
    pages.push({ name, calls });
    const failed = calls.filter(c => c.status >= 400);
    const ok = calls.length > 0 && failed.length === 0;
    const list = [...new Map(calls.map(c => [c.path, c])).values()]
      .map(c => `<div style="font:12px ui-monospace,Consolas,monospace">${c.status} ${c.path}</div>`)
      .join('');
    await caption(page, 'STEP 3', `The DA opens ${name} — every report call the page makes:`, ok ? 'good' : 'bad');
    await panel(page, `<div style="font:700 17px system-ui;margin-bottom:8px">${name}</div>${list}`, ok ? '#0a7d33' : '#b00020');
    await page.waitForTimeout(BEAT + 600);
    await shots.shot(page, `${name} loads`);
  }

  // --- STEP 4: swapping ?district_id= to another district is refused ------------------------------
  const year = '2026-2027';
  const probes = [
    `/admin-dashboard/standard-exam-summary?district_id=${otherDistrict}&year=${year}`,
    `/admin-dashboard/proficiency-exam?district_id=${otherDistrict}&year=${year}`
  ];
  const swaps = [] as { path: string; da: number; admin: number }[];
  for (const p of probes) swaps.push({ path: p.split('?')[0], da: (await api('GET', p, da)).status, admin: (await api('GET', p, admin)).status });
  const isolated = swaps.every(s => s.da >= 400 && s.admin === 200);
  if (!isolated)
    logBug(
      'API: a District Admin can read another district’s report by changing district_id',
      `Swapping ?district_id= to another district returned ${swaps.map(s => `${s.path}=${s.da}`).join(', ')} for the DA.`
    );
  await caption(page, 'STEP 4', 'The page sends ?district_id=… — the DA swaps in another district’s id…', isolated ? 'good' : 'bad');
  await panel(
    page,
    `<div style="font:700 17px system-ui;margin-bottom:8px">Another district’s report</div>` +
      swaps
        .map(s => `<div>${s.path}: DA → ${verdict(s.da >= 400, s.da)} &nbsp; SuperAdmin → <b>${s.admin}</b></div>`)
        .join(''),
    isolated ? '#0a7d33' : '#b00020'
  );
  await page.waitForTimeout(BEAT + 1000);
  await shots.shot(page, `district swap ${isolated ? 'refused' : 'LEAKED'}`);

  const strip = await shots.strip(page);
  console.log(`\nScreenshots: ${shots.count} steps in ${shots.dir}\nStrip: ${strip}\n`);

  expect(anon.status, 'admin reports need a token').toBe(401);
  expect(stu.status, 'a student gets no admin-report data').toBeGreaterThanOrEqual(400);
  expect(tea.status, 'a teacher gets no admin-report data').toBeGreaterThanOrEqual(400);
  expect(scoped, `DA filters are district-scoped (DA ${daScopes} < SuperAdmin ${adScopes})`).toBe(true);
  for (const p of pages) {
    expect(p.calls.length, `${p.name}: the page makes report calls`).toBeGreaterThan(0);
    expect(p.calls.filter(c => c.status >= 400), `${p.name}: every report call succeeds`).toEqual([]);
  }
  expect(otherDistrict, 'another district exists to test against').toBeTruthy();
  expect(isolated, 'a DA cannot read another district’s report by changing district_id').toBe(true);
});
