import { expect, test } from '@playwright/test';
import { api, apiLogin, apiUnwrap, logBug, type ApiSession } from './helpers.js';

// LMS integration sync-status APIs (Schoology / ClassLink / Canvas / Clever / Google Classroom), found
// in the SPA bundle. Only the SuperAdmin integrations UI was covered before. Status reads ONLY — the
// "?trigger=" variant (which can start a real sync) is never sent. Read-only.
// npm run test:integrations:nosotros

type Role = 'student' | 'teacher' | 'districtadmin' | 'superadmin';
const ROLES: Role[] = ['student', 'teacher', 'districtadmin', 'superadmin'];
const PROVIDERS = ['schoology', 'classlink', 'canvas', 'clever', 'google-classroom'];
const STATUS = (p: string) => `/${p}/sync/status`;
const SECRET = /"(access_?token|refresh_?token|client_?secret|api_?key|secret|password|private_?key|consumer_?secret)"\s*:\s*"[^"]{6,}"/i;

test.describe('LMS integration sync APIs', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  const s = {} as Record<Role, ApiSession>;
  test.beforeAll(async () => {
    const all = await Promise.all(ROLES.map(r => apiLogin(r)));
    ROLES.forEach((r, i) => (s[r] = all[i]));
  });

  test('every sync-status endpoint requires a token', async () => {
    for (const p of [...PROVIDERS.map(STATUS), '/clever/events/poll-status'])
      expect((await api('GET', `${p}`, null)).status, `${p}: no token is 401`).toBe(401);
  });

  test('no sync response leaks integration secrets, and none crash (no 5xx)', async () => {
    for (const p of [...PROVIDERS.map(STATUS), '/clever/events/poll-status'])
      for (const role of ROLES) {
        const r = await api('GET', p, s[role]);
        expect(r.status, `${p} as ${role}: not a 5xx`).toBeLessThan(500);
        expect(SECRET.test(JSON.stringify(r.body)), `${p} as ${role}: no token/secret in the body`).toBe(false);
      }
  });

  test("sync status is per-caller: a teacher only ever sees its own role's status", async () => {
    for (const p of ['classlink', 'canvas', 'clever', 'google-classroom']) {
      const r = await api('GET', STATUS(p), s.teacher);
      expect(r.status, `${p}: teacher reads its status`).toBe(200);
      expect((apiUnwrap(r.body) as Record<string, unknown>).role, `${p}: status is the teacher's own`).toBe('teacher');
    }
  });

  test('Clever event polling is limited to LMS admins', async () => {
    for (const role of ['student', 'teacher'] as Role[])
      expect((await api('GET', '/clever/events/poll-status', s[role])).status, `${role} is refused`).toBe(403);
  });

  test('Schoology status for an unlinked user is a clean, explained 4xx', async () => {
    const r = await api('GET', STATUS('schoology'), s.teacher);
    expect(r.status).toBe(400);
    expect(String((r.body as Record<string, unknown>).message ?? '')).toMatch(/not linked/i);
  });

  // FINDING (soft): ClassLink mishandles a caller with no organisation, unlike its sibling providers.
  test('FINDING: ClassLink sync status works for the SuperAdmin like the other providers', async () => {
    const siblings = await Promise.all(['canvas', 'clever', 'google-classroom'].map(p => api('GET', STATUS(p), s.superadmin)));
    for (const r of siblings) expect(r.status, 'sibling providers serve the SuperAdmin (baseline)').toBe(200);
    const cl = await api('GET', STATUS('classlink'), s.superadmin);
    if (cl.status !== 200)
      logBug(
        'API: ClassLink sync status fails for a caller with no organisation (unhandled null)',
        `GET /api/classlink/sync/status as the SuperAdmin returned ${cl.status} ("${String((cl.body as Record<string, unknown>).message ?? '')}"): ` +
          `the handler passes the string "null" into a UUID query. Canvas, Clever and Google Classroom handle the same ` +
          `caller with 200.`
      );
    expect.soft(cl.status, 'ClassLink should handle a caller with no organisation like its siblings (200)').toBe(200);
  });
});
