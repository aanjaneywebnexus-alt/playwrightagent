import { expect, test } from '@playwright/test';
import { apiContext, apiRaw, type ApiSession, type NosotrosIds } from './helpers.js';

// Negative HTTP-method and auth-header tests. Wrong methods are aimed at the login endpoint and at
// nonexistent (all-zero) resource ids, so nothing real can be changed. Bad Authorization headers
// on a protected read must all be rejected. npm run test:methods:nosotros

const ZERO = '00000000-0000-0000-0000-000000000000';
const HARD_SECRET = /"(?:password|pwd|secret|hash|refreshToken|idToken|accessToken)"\s*:\s*"[^"]+"/i;

test.describe('Nosotros API methods and headers', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  let ctx: { admin: ApiSession; teacher: ApiSession; teacher2: ApiSession; student: ApiSession; ids: NosotrosIds };
  test.beforeAll(async () => {
    ctx = await apiContext();
  });
  const bearer = (t: string) => ({ authorization: `Bearer ${t}`, 'content-type': 'application/json' });

  // ---- Wrong methods (safe targets) --------------------------------------------------------------
  const methodCases: { name: string; method: string; path: string; body?: string }[] = [
    { name: 'GET on the login endpoint (POST-only)', method: 'GET', path: '/auth/login' },
    { name: 'DELETE on the login endpoint', method: 'DELETE', path: '/auth/login' },
    { name: 'PUT on the login endpoint', method: 'PUT', path: '/auth/login', body: '{}' },
    { name: 'DELETE a nonexistent user', method: 'DELETE', path: `/users/${ZERO}` },
    { name: 'PUT a nonexistent user', method: 'PUT', path: `/users/${ZERO}`, body: '{"active":true}' },
    { name: 'DELETE a nonexistent activity', method: 'DELETE', path: `/activities/book-assignment/${ZERO}` },
    { name: 'GET a nonexistent book', method: 'GET', path: '/books/999999999' }
  ];
  for (const c of methodCases) {
    test(`rejects ${c.name}`, async () => {
      const r = await apiRaw(c.method, c.path, { headers: bearer(ctx.admin.token), body: c.body });
      // 1) not a success (the action must not go through)
      expect(r.status, `${c.name}: not 2xx`).not.toBeLessThan(300);
      // 2) a client error, not a crash
      expect(r.status, `${c.name}: a 4xx`).toBeGreaterThanOrEqual(400);
      expect(r.status, `${c.name}: not a 5xx`).toBeLessThan(500);
      // 3) a JSON object (or empty) back, never a secret
      expect(HARD_SECRET.test(r.text), `${c.name}: no secret leaked`).toBe(false);
      // 4) no stack trace leaked
      expect(/node_modules|\.ts:\d|\n\s+at\s/.test(r.text), `${c.name}: no stack trace`).toBe(false);
    });
  }

  // ---- Bad Authorization headers on a protected read ---------------------------------------------
  test.describe('a protected read rejects a bad Authorization header', () => {
    const protectedPath = () => `/users?org_id=${ctx.ids.orgId}&source=2&role=teacher&page=1&page_size=5`;
    const headerCases: { name: string; header: (t: string) => Record<string, string> }[] = [
      { name: 'no Authorization header', header: () => ({}) },
      { name: '"Bearer" with no token', header: () => ({ authorization: 'Bearer' }) },
      { name: '"Bearer " with a garbage token', header: () => ({ authorization: 'Bearer not.a.real.token' }) },
      { name: 'a token with no scheme', header: t => ({ authorization: t }) },
      { name: 'the wrong scheme ("Token ...")', header: t => ({ authorization: `Token ${t}` }) },
      { name: 'a Basic auth header', header: () => ({ authorization: 'Basic YWRtaW46YWRtaW4=' }) },
      { name: 'a truncated bearer token', header: t => ({ authorization: `Bearer ${t.slice(0, 20)}` }) }
    ];
    for (const c of headerCases) {
      test(`rejects ${c.name}`, async () => {
        const r = await apiRaw('GET', protectedPath(), { headers: c.header(ctx.admin.token) });
        expect(r.status, `${c.name}: not 2xx`).not.toBeLessThan(300);
        expect(r.status, `${c.name}: a 4xx`).toBeGreaterThanOrEqual(400);
        expect(r.status, `${c.name}: not a 5xx`).toBeLessThan(500);
        expect(/idToken|"password"/.test(r.text), `${c.name}: no data/secret leaked`).toBe(false);
        expect(typeof r.body, `${c.name}: object body`).toBe('object');
      });
    }
  });
});
