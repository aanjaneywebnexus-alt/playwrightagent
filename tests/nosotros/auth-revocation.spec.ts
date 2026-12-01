import { expect, test } from '@playwright/test';
import { STAMP, api, apiLogin, apiLoginRaw, apiRaw, credsFor, logBug, setEnvValue, type ApiSession } from './helpers.js';

// Auth/session hardening beyond api-auth-session.spec.ts (which covers tampered sub, alg:none, token
// lifetime, username enumeration and logout of the ID token). Endpoints found in the SPA bundle.
//   - refresh-token works, and a refresh token is dead after logout
//   - disabling an account revokes the tokens it already holds
//   - super-admin magic login never issues tokens for junk / a normal user's token
//   - SSO exchange and student self-registration reject junk (invalid bodies only — nothing is created)
//   - access tokens are not accepted from the URL query string
// Mutations: disables the student and re-enables it (SuperAdmin, in a finally). Soft fail-on-vuln
// for revocation gaps. npm run test:authrevoke:nosotros

const TOKEN_IN = (b: unknown) => /"(idToken|accessToken|refreshToken)"\s*:\s*"[^"]{20,}"/.test(JSON.stringify(b));

/**
 * A fresh login that also returns the refresh token + session id (apiLogin only keeps the id token).
 * Retries while the login endpoint is rate-limiting (429): a skipped login here once left teacher2 on a
 * temporary password in CI. `password` overrides the one in .env.
 */
async function freshLogin(account: 'student' | 'teacher2', password?: string) {
  const c = credsFor(account)!;
  let r = await apiLoginRaw(c.username, password ?? c.password);
  for (let i = 0; i < 8 && r.status === 429; i++) {
    await new Promise(res => setTimeout(res, 10_000));
    r = await apiLoginRaw(c.username, password ?? c.password);
  }
  const d = ((r.body as Record<string, unknown>).data ?? {}) as Record<string, unknown>;
  return {
    status: r.status,
    idToken: String(d.idToken ?? ''),
    refreshToken: String(d.refreshToken ?? ''),
    sessionId: (d.sessionId as string | undefined) ?? null,
    username: String(d.username ?? c.username)
  };
}
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

test.describe('Auth/session revocation & hardening', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  let admin: ApiSession;
  test.beforeAll(async () => {
    admin = await apiLogin('superadmin');
  });

  test('a refresh token mints a new ID token, and is dead after logout', async () => {
    const s = await freshLogin('student');
    expect(s.status, 'student logs in').toBe(200);
    expect(s.refreshToken.length, 'login returns a refresh token').toBeGreaterThan(20);

    const refresh = () =>
      apiRaw('POST', '/auth/refresh-token', {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: s.refreshToken, username: s.username, sessionId: s.sessionId })
      });
    const before = await refresh();
    expect(before.status, 'refresh works while logged in').toBe(200);
    expect(TOKEN_IN(before.body), 'refresh returns a new token').toBe(true);

    await apiRaw('POST', '/auth/logout', {
      headers: { ...bearer(s.idToken), 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: s.refreshToken })
    });
    const after = await refresh();
    const stillMints = after.status < 300 && TOKEN_IN(after.body);
    if (stillMints)
      logBug(
        'Auth: a refresh token still mints tokens after logout',
        `POST /api/auth/refresh-token with a logged-out refresh token returned ${after.status} and new tokens.`
      );
    expect.soft(stillMints, 'after logout the refresh token can no longer mint tokens').toBe(false);
  });

  test("disabling an account revokes the token it already holds", async () => {
    const s = await freshLogin('student');
    const me = () => apiRaw('GET', `/users/${s.idToken ? JSON.parse(Buffer.from(s.idToken.split('.')[1], 'base64url').toString()).sub : ''}`, { headers: bearer(s.idToken) });
    expect((await me()).status, 'the token works before the account is disabled').toBe(200);
    const sub = JSON.parse(Buffer.from(s.idToken.split('.')[1], 'base64url').toString()).sub as string;
    let afterStatus = 0;
    try {
      expect((await api('PUT', `/users/${sub}`, admin, { active: false })).status, 'SuperAdmin disables the student').toBe(200);
      afterStatus = (await me()).status;
    } finally {
      await api('PUT', `/users/${sub}`, admin, { active: true }); // always restore first
    }
    const stillWorks = afterStatus >= 200 && afterStatus < 300;
    if (stillWorks)
      logBug(
        'Auth: a disabled account keeps using the token it already had',
        `After the SuperAdmin disabled the student, a token issued before the disable still returned ${afterStatus} on ` +
          `GET /api/users/{self}. Disabling should revoke live sessions, not only block new logins.`
      );
    expect.soft(stillWorks, 'a disabled account’s existing token is refused').toBe(false);
    expect((await apiLogin('student')).token.length, 'the student logs in again after re-enable').toBeGreaterThan(0);
  });

  test('super-admin magic login never issues tokens for junk or a normal user’s token', async () => {
    const student = await apiLogin('student');
    for (const [label, token] of [
      ['empty', ''],
      ['garbage', 'not-a-real-magic-token'],
      ['a student’s own ID token', student.token]
    ] as const) {
      const r = await apiRaw('POST', '/auth/super-admin-magic-login', {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token })
      });
      expect(r.status, `magic login with ${label}: refused (4xx)`).toBeGreaterThanOrEqual(400);
      expect(r.status, `magic login with ${label}: no crash`).toBeLessThan(500);
      expect(TOKEN_IN(r.body), `magic login with ${label}: no tokens issued`).toBe(false);
    }
  });

  test('SSO exchange and student self-registration reject junk (nothing is created)', async () => {
    for (const [path, body] of [
      ['/auth/sso-login-exchange', {}],
      ['/auth/sso-login-exchange', { code: 'junk', state: 'junk' }],
      ['/auth/register-student', {}]
    ] as const) {
      const r = await apiRaw('POST', path, { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      expect(r.status, `${path} ${JSON.stringify(body)}: refused (4xx)`).toBeGreaterThanOrEqual(400);
      expect(r.status, `${path}: no crash`).toBeLessThan(500);
      expect(TOKEN_IN(r.body), `${path}: no tokens issued`).toBe(false);
    }
  });

  test('changing a password revokes tokens issued with the old one (wrong current password refused)', async () => {
    test.setTimeout(120_000);
    const original = credsFor('teacher2')!.password;
    const username = credsFor('teacher2')!.username;
    const temp = `QaRev${STAMP.slice(-6)}#t`;
    const s = await freshLogin('teacher2');
    expect(s.status, 'teacher2 logs in before the test (if not, its password is already wrong)').toBe(200);
    const sub = JSON.parse(Buffer.from(s.idToken.split('.')[1], 'base64url').toString()).sub as string;
    const me = () => apiRaw('GET', `/users/${sub}`, { headers: bearer(s.idToken) });
    const change = (token: string, currentPassword: string, newPassword: string) =>
      apiRaw('POST', '/users/me/change-password', {
        headers: { ...bearer(token), 'content-type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword })
      });

    // A wrong current password must be refused and change nothing.
    expect((await change(s.idToken, 'Definitely-Wrong-Current-1!', temp)).status, 'wrong current password is refused').toBe(401);

    let changed = 0;
    let oldTokenAfter = 0;
    try {
      changed = (await change(s.idToken, original, temp)).status;
      if (changed >= 200 && changed < 300) setEnvValue('SITE_PASSWORD_TEACHER2', temp); // record at once
      oldTokenAfter = (await me()).status;
    } finally {
      // Restore with the SuperAdmin's reset (POST /users/update-password) — it does not depend on
      // teacher2 being able to log in, so a rate-limited or failed login can't leave the temp password.
      if (changed >= 200 && changed < 300) {
        let restored = 0;
        for (let i = 0; i < 5 && !(restored >= 200 && restored < 300); i++) {
          if (i) await new Promise(res => setTimeout(res, 5_000));
          restored = (await api('POST', '/users/update-password', admin, { username, password: original })).status;
        }
        if (restored >= 200 && restored < 300) setEnvValue('SITE_PASSWORD_TEACHER2', original);
        else
          throw new Error(
            `RESTORE FAILED: teacher2 is still on the temporary password (SuperAdmin reset returned ${restored}). ` +
              `Reset it by hand; .env holds the temp value so it can still log in.`
          );
      }
    }
    expect(changed, 'the password change is accepted').toBeLessThan(300);
    // Verify with the ORIGINAL password explicitly (not whatever .env currently holds).
    expect((await freshLogin('teacher2', original)).status, 'teacher2 logs in with its ORIGINAL password again').toBe(200);

    const stillWorks = oldTokenAfter >= 200 && oldTokenAfter < 300;
    if (stillWorks)
      logBug(
        'Auth: a token issued before a password change keeps working',
        `After teacher2 changed its password, the ID token from before the change still returned ${oldTokenAfter} on ` +
          `GET /api/users/{self}. A password change should end existing sessions (e.g. after a suspected compromise).`
      );
    expect.soft(stillWorks, 'a token from before the password change is refused').toBe(false);
  });

  test('access tokens are not accepted from the URL query string', async () => {
    const s = await apiLogin('student');
    for (const q of ['token', 'access_token', 'idToken']) {
      const r = await apiRaw('GET', `/users/${s.userId}?${q}=${encodeURIComponent(s.token)}`);
      expect(r.status, `?${q}= in the URL is not treated as auth`).toBe(401);
    }
  });
});
