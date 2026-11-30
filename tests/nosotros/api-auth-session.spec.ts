import { expect, test } from '@playwright/test';
import { api, apiLogin, apiRaw, credsFor, logBug, type ApiSession } from './helpers.js';

// Authentication & session-management gate tests for dev.nosotrosonline.com
// (npm run test:authsession:nosotros). Driven through the API. FAIL-ON-VULN: each test asserts the
// SECURE expectation, so a real weakness turns the test red. Read-only (a logout call only affects
// the throwaway session it creates).
//
// Roles (.env): superadmin, teacher, student.

const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

test.describe('Nosotros auth & session management', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  let teacher: ApiSession, student: ApiSession;
  test.beforeAll(async () => {
    [teacher, student] = await Promise.all([apiLogin('teacher'), apiLogin('student')]);
  });

  // ---- JWT integrity ---------------------------------------------------------------------------

  test('a token with a tampered "sub" (claiming another user) is rejected', async () => {
    const [h, p, s] = student.token.split('.');
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
    const forged = `${h}.${b64url({ ...payload, sub: teacher.userId })}.${s}`;
    const r = await api('GET', `/users/${teacher.userId}`, forged);
    expect(r.status, 'a re-signed/tampered identity claim must not authenticate').toBe(401);
  });

  test('an unsigned alg:none token is rejected', async () => {
    const payload = JSON.parse(Buffer.from(student.token.split('.')[1], 'base64url').toString('utf8'));
    const forged = `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url(payload)}.`;
    const r = await api('GET', `/users/${student.userId}`, forged);
    expect(r.status, 'an unsigned token must not authenticate').not.toBe(200);
  });

  test('access tokens are short-lived (<= 60 min)', async () => {
    const payload = JSON.parse(Buffer.from(student.token.split('.')[1], 'base64url').toString('utf8'));
    expect(payload.exp, 'the token carries an expiry').toBeTruthy();
    const minutes = (payload.exp * 1000 - Date.now()) / 60_000;
    if (minutes > 60)
      logBug('API: access token lifetime is long', `The student token expires in ~${Math.round(minutes)} min (> 60).`);
    expect(minutes, 'token lifetime is at most ~60 minutes').toBeLessThanOrEqual(61);
  });

  // ---- Account enumeration ---------------------------------------------------------------------

  test('login does not reveal whether a username exists', async () => {
    const valid = credsFor('student')!.username;
    const a = await apiRaw('POST', '/auth/login', {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: valid, password: 'definitely-wrong' })
    });
    const b = await apiRaw('POST', '/auth/login', {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: `nope-${Date.now()}`, password: 'definitely-wrong' })
    });
    expect(a.status, 'same status for valid vs invalid username').toBe(b.status);
    const msg = (x: { body: Record<string, unknown> }) => String(x.body.message ?? x.body.code ?? '');
    if (msg(a) !== msg(b))
      logBug(
        'API: login error distinguishes a real username from an unknown one (account enumeration)',
        `valid-user response: "${msg(a)}"  vs  unknown-user response: "${msg(b)}".`
      );
    expect(msg(a), 'the error message does not differ between known and unknown users').toBe(msg(b));
  });

  // ---- Session invalidation (the finding) ------------------------------------------------------

  test('a token is invalidated after logout', async () => {
    // Use a throwaway session so we never log out the shared student session other tests rely on.
    const s = await apiLogin('student');
    const before = await api('GET', `/users/${s.userId}`, s);
    expect(before.status, 'the fresh token works before logout').toBe(200);

    const logout = await apiRaw('POST', '/auth/logout', { headers: { authorization: `Bearer ${s.token}` } });
    expect(logout.status, 'the logout call is accepted').toBeLessThan(500);

    const after = await api('GET', `/users/${s.userId}`, s);
    if (after.status === 200)
      logBug(
        'API: a token still works after logout (no server-side session invalidation)',
        `After POST /api/auth/logout, the same token still returned 200 on GET /api/users/{self}. ` +
          `Logout is client-side only; a stolen/leaked token stays valid until it expires (~30 min). ` +
          `Fix: revoke the token server-side on logout (deny-list / short-lived + rotated refresh tokens).`
      );
    // FAIL-ON-VULN: the token must stop working once the user logs out.
    expect(after.status, 'the token must be rejected (401) after logout').toBe(401);
  });

  // ---- Function-level hardening ----------------------------------------------------------------

  test('a student hitting a teacher-only endpoint is not served data', async () => {
    const r = await api('GET', `/activities/assigned/teacher?classId=1&timezone=UTC`, student);
    // Ideally 403; 400 is acceptable (rejected). What must NOT happen is a 2xx with teacher data.
    expect(r.status < 300, 'a student must not receive a teacher activity list').toBe(false);
  });
});
