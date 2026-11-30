import { expect, test } from '@playwright/test';
import { apiRaw, BASE, credsFor } from './helpers.js';

test.describe('Nosotros API security hardening', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });

  test('invalid authorization schemes cannot read protected user data', async () => {
    for (const authorization of ['Bearer invalid-token', 'Basic dGVzdDp0ZXN0', 'Bearer']) {
      const response = await apiRaw('GET', '/users?page=1&page_size=1', {
        headers: { authorization }
      });

      expect(response.status, `${authorization}: protected API request is unauthorized`).toBe(401);
      expect(response.body.data, `${authorization}: no protected data is returned`).toBeUndefined();
    }
  });

  test('failed login does not reveal whether a username exists', async () => {
    const knownUsername = credsFor('student')?.username;
    test.skip(!knownUsername, 'Needs the student account configured.');

    const [known, unknown] = await Promise.all([
      apiRaw('POST', '/auth/login', {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: knownUsername, password: 'invalid-password-for-security-test' })
      }),
      apiRaw('POST', '/auth/login', {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'no-such-user-security-test', password: 'invalid-password-for-security-test' })
      })
    ]);

    expect(known.status, 'known account with wrong password is rejected').toBe(401);
    expect(unknown.status, 'unknown account is rejected').toBe(401);
    expect(known.body.code, 'known-account response uses the same error code').toBe(unknown.body.code);
    expect(known.body.message, 'known-account response uses the same message').toBe(unknown.body.message);
    for (const response of [known, unknown]) {
      const data = response.body.data as Record<string, unknown> | undefined;
      expect(data?.idToken, 'failed login never returns a token').toBeFalsy();
    }
  });

  test('an untrusted origin is not granted cross-origin access to user data', async () => {
    const origin = 'https://security-test.invalid';
    const response = await fetch(`${BASE}/api/users?page=1&page_size=1`, {
      headers: { origin }
    });
    const allowedOrigin = response.headers.get('access-control-allow-origin');
    const allowsCredentials = response.headers.get('access-control-allow-credentials') === 'true';

    expect.soft(allowedOrigin, 'the API does not reflect an arbitrary origin as an allowed origin').not.toBe(origin);
    expect.soft(allowsCredentials, 'an untrusted origin is not granted credentialed access').toBe(false);
    expect.soft(response.status, 'the unauthenticated data request is still rejected').toBe(401);
  });

  test('HTTPS responses advertise transport security', async () => {
    const response = await fetch(`${BASE}/login`);
    const hsts = response.headers.get('strict-transport-security');

    expect.soft(response.url, 'the login page remains on HTTPS').toMatch(/^https:/i);
    expect.soft(hsts ?? '', 'HSTS is configured').toMatch(/max-age=\d+/i);
  });

  test('login page sets content-sniffing and framing protections', async () => {
    const response = await fetch(`${BASE}/login`);
    const noSniff = response.headers.get('x-content-type-options');
    const frameOptions = response.headers.get('x-frame-options');
    const contentSecurityPolicy = response.headers.get('content-security-policy');

    expect.soft(noSniff ?? '', 'MIME sniffing is disabled').toMatch(/^nosniff$/i);
    expect
      .soft(
        frameOptions || contentSecurityPolicy,
        'framing is restricted by X-Frame-Options or Content-Security-Policy'
      )
      .toBeTruthy();
    if (contentSecurityPolicy && !frameOptions) {
      expect.soft(contentSecurityPolicy, 'CSP prevents framing').toMatch(/frame-ancestors\s+(?:'none'|'self')/i);
    }
  });
});
