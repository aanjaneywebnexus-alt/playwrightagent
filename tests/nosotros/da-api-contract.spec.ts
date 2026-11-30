import { expect, test } from '@playwright/test';
import { api, daContext, logBug, type DaIds, type ApiSession } from './helpers.js';
import { DA_ENDPOINTS } from './da-endpoints.js';

// For every endpoint the District Admin can read, check the response contract: a 2xx JSON object,
// not an error envelope, a non-trivial body, and no token/hash leaked. A plaintext password may
// appear only for this admin-class role (flagged), never a session token. npm run test:da:contract

const HARD_SECRET = /"(?:pwd|secret|passwordHash|hash|refreshToken|idToken|accessToken)"\s*:\s*"[^"]+"/i;
const PASSWORD = /"password"\s*:\s*"[^"]*"/i;

test.describe('District Admin API response contracts', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  let ctx: { da: ApiSession; ids: DaIds };
  test.beforeAll(async () => {
    ctx = await daContext();
  });

  for (const ep of DA_ENDPOINTS.filter(e => e.da === 'allow' && e.readable)) {
    test(`${ep.name} returns a clean response to the DA`, async () => {
      const r = await api(ep.method, ep.path(ctx.ids), ctx.da);
      expect(r.status, `${ep.name}: 2xx`).toBeGreaterThanOrEqual(200);
      expect(r.status, `${ep.name}: 2xx`).toBeLessThan(300);
      expect(typeof r.body, `${ep.name}: object body`).toBe('object');
      expect(r.body, `${ep.name}: not null`).not.toBeNull();
      const json = JSON.stringify(r.body);
      expect(json.length, `${ep.name}: non-trivial body`).toBeGreaterThan(2);
      expect((r.body as Record<string, unknown>).ok, `${ep.name}: ok is not false`).not.toBe(false);
      expect(HARD_SECRET.test(json), `${ep.name}: no token/hash/secret leaked`).toBe(false);
      if (PASSWORD.test(json))
        logBug(
          `DA API: ${ep.name} returns plaintext passwords to a District Admin`,
          `${ep.method} ${ep.path(ctx.ids)} as the District Admin returns a plaintext "password" field — the ` +
            `same "Show password" exposure seen for admins, now also for the district-admin role.`
        );
    });
  }
});
