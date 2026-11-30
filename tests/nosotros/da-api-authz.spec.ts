import { expect, test } from '@playwright/test';
import { api, daContext, logBug, type DaIds, type ApiSession } from './helpers.js';
import { DA_ENDPOINTS } from './da-endpoints.js';

// District Admin API authorization: one test per endpoint — no token (401), the DA's access
// (allow = 2xx / deny = 4xx) as the live site does, and the SuperAdmin baseline. Plus the two
// flagged anomalies (account-expiry 500, cross-district org read). npm run test:da:authz
// Account: abcAdmin (district ABC). Read-only.

test.describe('District Admin API authorization', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  let ctx: { da: ApiSession; admin: ApiSession; ids: DaIds };
  test.beforeAll(async () => {
    ctx = await daContext();
  });

  test('the District Admin logs in and is scoped to a district', async () => {
    expect(ctx.da.token.length, 'a token was issued').toBeGreaterThan(0);
    expect(ctx.da.userId.length, 'the token carries a subject').toBeGreaterThan(0);
    expect(ctx.ids.orgId.length, 'the DA has a district (org) id').toBeGreaterThan(0);
    expect(ctx.ids.otherOrg.length, 'a second district exists to test scope against').toBeGreaterThan(0);
    expect(ctx.ids.otherOrg).not.toBe(ctx.ids.orgId);
  });

  for (const ep of DA_ENDPOINTS) {
    test(`${ep.method} ${ep.name} — DA ${ep.da}`, async () => {
      const path = ep.path(ctx.ids);
      const anon = await api(ep.method, path, null);
      expect(anon.status, `${ep.name}: no token is 401`).toBe(401);

      const r = await api(ep.method, path, ctx.da);
      const allowed = r.status >= 200 && r.status < 300;
      expect(allowed, `${ep.name}: DA ${ep.da} (got ${r.status})`).toBe(ep.da === 'allow');

      const adm = await api(ep.method, path, ctx.admin);
      expect(adm.status, `${ep.name}: admin baseline is not a server error`).toBeLessThan(500);
      // Denials are a clean client error, not a crash.
      if (ep.da === 'deny') expect(r.status, `${ep.name}: DA denial is a 4xx`).toBeGreaterThanOrEqual(400);
      expect(r.status, `${ep.name}: DA response is not a 5xx`).toBeLessThan(500);
    });
  }

  test('admin-dashboard account-expiry must not error (500) for a District Admin', async () => {
    const r = await api('GET', '/admin-dashboard/account-expiry', ctx.da);
    const adm = await api('GET', '/admin-dashboard/account-expiry', ctx.admin);
    expect(adm.status, 'the SuperAdmin gets a clean 200').toBe(200);
    if (r.status >= 500)
      logBug(
        'DA API: /admin-dashboard/account-expiry returns 500 for a District Admin',
        `GET /api/admin-dashboard/account-expiry as the District Admin returned ${r.status}; the SuperAdmin gets 200. ` +
          `A role that lacks access should get a 403, not a server error.`
      );
    // FAIL-ON-VULN: a role without access must get a clean 4xx (403), never a server error.
    expect(r.status, 'DA account-expiry must not be a 5xx (expected 403 or 200)').toBeLessThan(500);
  });

  test("a District Admin must not read another district's org record", async () => {
    const own = await api('GET', `/organizations/districts/${ctx.ids.orgId}?source=2`, ctx.da);
    const other = await api('GET', `/organizations/districts/${ctx.ids.otherOrg}?source=2`, ctx.da);
    const otherUsers = await api(
      'GET',
      `/users?org_id=${ctx.ids.otherOrg}&source=2&role=teacher&page=1&page_size=5`,
      ctx.da
    );
    expect(own.status, 'DA reads its own district').toBe(200);
    expect(otherUsers.status, "DA cannot list another district's users (user data is scoped)").toBe(403);
    if (other.status >= 200 && other.status < 300)
      logBug(
        "DA API: a District Admin can read another district's org record",
        `GET /api/organizations/districts/{otherOrg} as the ABC District Admin returned ${other.status}. ` +
          `User data is correctly scoped (listing another district's users is 403), but the district org ` +
          `record itself is readable across districts.`
      );
    // FAIL-ON-VULN: red while the record of another district is readable.
    expect(
      other.status >= 200 && other.status < 300,
      "another district's org record must not be readable (expected 403/404)"
    ).toBe(false);
  });
});
