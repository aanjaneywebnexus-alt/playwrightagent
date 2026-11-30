import { expect, test } from '@playwright/test';
import { apiRaw, daContext, type DaIds, type ApiSession } from './helpers.js';

// District Admin: wrong HTTP methods on DA routes (aimed at all-zero / nonexistent ids so nothing
// changes) and bad Authorization headers on a DA-readable route are all rejected. npm run test:da:methods

const ZERO = '00000000-0000-0000-0000-000000000000';
const HARD_SECRET = /"(?:password|pwd|secret|hash|refreshToken|idToken|accessToken)"\s*:\s*"[^"]+"/i;

test.describe('District Admin API methods and headers', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  let ctx: { da: ApiSession; ids: DaIds };
  test.beforeAll(async () => {
    ctx = await daContext();
  });
  const bearer = (t: string) => ({ authorization: `Bearer ${t}`, 'content-type': 'application/json' });

  const methodCases: { name: string; method: string; path: string; body?: string }[] = [
    { name: 'POST the districts list (GET-only)', method: 'POST', path: '/organizations/districts', body: '{}' },
    { name: 'DELETE the districts collection', method: 'DELETE', path: '/organizations/districts' },
    { name: 'PUT the login-announcements list', method: 'PUT', path: '/login-announcements', body: '{}' },
    { name: 'DELETE a nonexistent user', method: 'DELETE', path: `/users/${ZERO}` },
    { name: 'PUT a nonexistent user', method: 'PUT', path: `/users/${ZERO}`, body: '{"active":true}' },
    { name: 'DELETE a nonexistent activity', method: 'DELETE', path: `/activities/book-assignment/${ZERO}` },
    { name: 'POST the standards catalog', method: 'POST', path: '/standards/catalog', body: '{}' }
  ];
  for (const c of methodCases) {
    test(`DA: rejects ${c.name}`, async () => {
      const r = await apiRaw(c.method, c.path, { headers: bearer(ctx.da.token), body: c.body });
      expect(r.status, `${c.name}: not 2xx`).not.toBeLessThan(300);
      expect(r.status, `${c.name}: a 4xx`).toBeGreaterThanOrEqual(400);
      expect(r.status, `${c.name}: not a 5xx`).toBeLessThan(500);
      expect(HARD_SECRET.test(r.text), `${c.name}: no secret leaked`).toBe(false);
      expect(/node_modules|\.ts:\d|\n\s+at\s/.test(r.text), `${c.name}: no stack trace`).toBe(false);
    });
  }

  test.describe('a DA-readable route rejects a bad Authorization header', () => {
    const path = () => `/organizations/districts?page=1&page_size=5&source=2`;
    const cases: { name: string; header: (t: string) => Record<string, string> }[] = [
      { name: 'no header', header: () => ({}) },
      { name: '"Bearer" with no token', header: () => ({ authorization: 'Bearer' }) },
      { name: 'a garbage token', header: () => ({ authorization: 'Bearer not.a.real.jwt' }) },
      { name: 'a token with no scheme', header: t => ({ authorization: t }) },
      { name: 'the wrong scheme', header: t => ({ authorization: `Token ${t}` }) },
      { name: 'a Basic header', header: () => ({ authorization: 'Basic YWJjQWRtaW46eA==' }) },
      { name: 'a truncated token', header: t => ({ authorization: `Bearer ${t.slice(0, 24)}` }) }
    ];
    for (const c of cases) {
      test(`DA route rejects ${c.name}`, async () => {
        const r = await apiRaw('GET', path(), { headers: c.header(ctx.da.token) });
        expect(r.status, `${c.name}: not 2xx`).not.toBeLessThan(300);
        expect(r.status, `${c.name}: a 4xx`).toBeGreaterThanOrEqual(400);
        expect(r.status, `${c.name}: not a 5xx`).toBeLessThan(500);
        expect(/idToken|"password"/.test(r.text), `${c.name}: no data/secret leaked`).toBe(false);
        expect(typeof r.body, `${c.name}: object body`).toBe('object');
      });
    }
  });
});
