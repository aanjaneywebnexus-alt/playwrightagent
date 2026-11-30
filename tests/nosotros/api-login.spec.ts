import { expect, test } from '@playwright/test';
import { apiRaw, credsFor, type Account } from './helpers.js';

// Login endpoint tests (POST /api/auth/login): valid logins per account, and a wide set of
// malformed / wrong inputs that must all be rejected cleanly (a 4xx, never a 2xx, never a 500,
// never a token). npm run test:login:nosotros

const jwtParts = (t: unknown) => (typeof t === 'string' ? t.split('.') : []);
const jwtSub = (t: string) => {
  try {
    return JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString('utf8')).sub ?? '';
  } catch {
    return '';
  }
};
const login = (body: string) =>
  apiRaw('POST', '/auth/login', { headers: { 'content-type': 'application/json' }, body });

test.describe('Nosotros API login', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  // ---- Valid logins: one test per seeded account -------------------------------------------------
  for (const account of ['superadmin', 'teacher', 'teacher2', 'student'] as Account[]) {
    test(`${account} logs in and gets a valid token`, async () => {
      const creds = credsFor(account)!;
      const r = await login(JSON.stringify({ username: creds.username, password: creds.password }));
      expect(r.status, `${account}: 200`).toBe(200);
      expect(r.body.ok, `${account}: ok true`).toBe(true);
      const token = (r.body.data as Record<string, unknown>)?.idToken;
      expect(typeof token, `${account}: a token string`).toBe('string');
      expect(jwtParts(token).length, `${account}: token is a 3-part JWT`).toBe(3);
      expect(jwtSub(String(token)).length, `${account}: token carries a subject`).toBeGreaterThan(0);
    });
  }

  // ---- Inputs that must be rejected (never a 2xx, never a 500, never a token) --------------------
  const U = credsFor('student')!.username;
  const bad: [string, string][] = [
    ['a wrong password', JSON.stringify({ username: U, password: 'definitely-wrong-123' })],
    ['an empty username', JSON.stringify({ username: '', password: 'x' })],
    ['an empty password', JSON.stringify({ username: U, password: '' })],
    ['both empty', JSON.stringify({ username: '', password: '' })],
    ['an unknown user', JSON.stringify({ username: 'no_such_user_qa_98765', password: 'x' })],
    ['a whitespace username', JSON.stringify({ username: '   ', password: 'x' })],
    ['a 5000-character username', JSON.stringify({ username: 'a'.repeat(5000), password: 'x' })],
    ['a SQL-injection-style value', JSON.stringify({ username: "' OR '1'='1", password: "' OR '1'='1" })],
    ['a script tag', JSON.stringify({ username: '<script>alert(1)</script>', password: 'x' })],
    ['unicode gibberish', JSON.stringify({ username: '日本語のユーザー名', password: 'x' })],
    ['no password field', JSON.stringify({ username: U })],
    ['no username field', JSON.stringify({ password: 'x' })],
    ['an empty object', '{}'],
    ['numeric fields', JSON.stringify({ username: 12345, password: 67890 })],
    ['an array username', JSON.stringify({ username: ['a', 'b'], password: 'x' })]
  ];
  for (const [name, body] of bad) {
    test(`rejects ${name}`, async () => {
      const r = await login(body);
      expect(r.status, `${name}: a client error (>=400)`).toBeGreaterThanOrEqual(400);
      expect(r.status, `${name}: not a server crash (<500)`).toBeLessThan(500);
      expect(r.status, `${name}: never a success`).not.toBe(200);
      const token = (r.body.data as Record<string, unknown>)?.idToken;
      expect(token, `${name}: no token issued`).toBeFalsy();
      expect(r.body.ok, `${name}: ok is not true`).not.toBe(true);
    });
  }

  test('rejects a malformed JSON body without crashing', async () => {
    const r = await apiRaw('POST', '/auth/login', { headers: { 'content-type': 'application/json' }, body: '{ not: valid' });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.status).toBeLessThan(500);
    expect(r.status).not.toBe(200);
    expect(/idToken/.test(r.text), 'no token in a malformed-body response').toBe(false);
    expect(/at Object|node_modules|\.ts:\d|\.js:\d/.test(r.text), 'no stack trace leaked').toBe(false);
  });

  test('rejects an empty body without crashing', async () => {
    const r = await apiRaw('POST', '/auth/login', { headers: { 'content-type': 'application/json' } });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.status).toBeLessThan(500);
    expect(r.status).not.toBe(200);
    expect(/idToken/.test(r.text)).toBe(false);
    expect(typeof r.body).toBe('object');
  });
});
