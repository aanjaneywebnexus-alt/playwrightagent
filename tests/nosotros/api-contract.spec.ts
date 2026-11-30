import { expect, test } from '@playwright/test';
import { api, apiContext, logBug, type ApiSession, type NosotrosIds } from './helpers.js';
import { READABLE, type AuthedRole } from './api-endpoints.js';

// One test per readable endpoint, checking the response contract as a role allowed to call it:
// a 2xx, a JSON object, not an error envelope, a non-trivial body, and no token/hash leaked.
// A plaintext `password` field must never reach a student or teacher; the admin user list does
// expose passwords (the Data Browser's "Show password" feature) — that is flagged, not failed.
// npm run test:contract:nosotros

// Tokens, hashes and secrets must never appear in any of these read responses.
const HARD_SECRET = /"(?:pwd|secret|passwordHash|hash|refreshToken|idToken|accessToken)"\s*:\s*"[^"]+"/i;
const PASSWORD = /"password"\s*:\s*"[^"]*"/i;

test.describe('Nosotros API response contracts', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  let ctx: { admin: ApiSession; teacher: ApiSession; teacher2: ApiSession; student: ApiSession; ids: NosotrosIds };
  test.beforeAll(async () => {
    ctx = await apiContext();
  });

  for (const { ep, role } of READABLE) {
    test(`${ep.name} returns a clean response to ${role}`, async () => {
      const sessions: Record<AuthedRole, ApiSession> = {
        student: ctx.student,
        teacher2: ctx.teacher2,
        teacher: ctx.teacher,
        admin: ctx.admin
      };
      const r = await api(ep.method, ep.path(ctx.ids), sessions[role]);

      // 1) success status
      expect(r.status, `${ep.name}: 2xx for ${role}`).toBeGreaterThanOrEqual(200);
      expect(r.status, `${ep.name}: 2xx for ${role}`).toBeLessThan(300);
      // 2) a JSON object
      expect(typeof r.body, `${ep.name}: body is an object`).toBe('object');
      expect(r.body, `${ep.name}: body is not null`).not.toBeNull();
      // 3) not an error envelope
      expect((r.body as Record<string, unknown>).ok, `${ep.name}: ok is not false`).not.toBe(false);
      // 4) non-trivial payload
      const json = JSON.stringify(r.body);
      expect(json.length, `${ep.name}: body is non-trivial`).toBeGreaterThan(2);
      // 5) no token/hash/secret ever, and no plaintext password to a non-admin
      expect(HARD_SECRET.test(json), `${ep.name}: no token/hash/secret field in the body`).toBe(false);
      if (PASSWORD.test(json)) {
        expect(role, `${ep.name}: a password field must not reach a ${role}`).toBe('admin');
        logBug(
          `API: ${ep.name} returns plaintext passwords (admin)`,
          `GET ${ep.path(ctx.ids)} as admin returns a "password" field in plaintext. This backs the Data ` +
            `Browser's "Show password" feature; intended for admins, but it means user passwords are kept/` +
            `returned in plaintext, which is a security risk.`
        );
      }
    });
  }
});
