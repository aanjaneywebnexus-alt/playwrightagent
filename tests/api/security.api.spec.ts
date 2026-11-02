import { test, expect } from '@playwright/test';
import { authAllowed } from '../../src/config.js';
import { API_URL, bearer, tokenFor } from '../../src/api/client.js';

// HTTP-level protections on the API: CORS, security headers, caching of private data.

const APP_ORIGIN = new URL(
  process.env.WORKFLOW_BASE_URL || process.env.BASE_URL || 'https://skillpassport.hireacoder.in'
).origin;

test.describe('API security', () => {
  test.skip(!authAllowed(), 'Set ENABLE_AUTH_TESTS=true and HOSTED_TEST_ENV_APPROVED=true');

  test('CORS allows the app origin', async ({ request }) => {
    const token = await tokenFor(request, 'candidate');
    const res = await request.get(`${API_URL}/auth/me`, {
      headers: { Origin: APP_ORIGIN, ...(token ? bearer(token) : {}) }
    });
    expect(res.headers()['access-control-allow-origin']).toBe(APP_ORIGIN);
  });

  test('CORS does not allow other websites to read API responses', async ({ request }) => {
    const token = await tokenFor(request, 'candidate');
    const res = await request.get(`${API_URL}/auth/me`, {
      headers: { Origin: 'https://evil.example', ...(token ? bearer(token) : {}) },
      failOnStatusCode: false
    });
    const acao = res.headers()['access-control-allow-origin'];
    expect(acao === undefined || acao === APP_ORIGIN, `Access-Control-Allow-Origin was "${acao}"`).toBe(true);
    expect(acao).not.toBe('*');
  });

  test('success and error responses both send X-Content-Type-Options: nosniff', async ({ request }) => {
    const token = await tokenFor(request, 'candidate');
    test.skip(!token, 'candidate could not log in');
    const ok = await request.get(`${API_URL}/auth/me`, { headers: bearer(token!) });
    const error = await request.get(`${API_URL}/auth/me`, { failOnStatusCode: false });
    const missing = [
      [`200 response`, ok],
      [`${error.status()} error response`, error]
    ]
      .filter(([, r]) => (r as typeof ok).headers()['x-content-type-options'] !== 'nosniff')
      .map(([n]) => n);
    // Security headers must be added before authentication runs, or rejected requests go without them.
    expect(missing, 'responses without X-Content-Type-Options: nosniff').toEqual([]);
  });

  test('responses send Strict-Transport-Security (HSTS)', async ({ request }) => {
    const res = await request.get(`${API_URL}/auth/me`, { failOnStatusCode: false });
    expect(res.headers()['strict-transport-security'], 'HSTS tells browsers to always use HTTPS for the API').toMatch(
      /max-age=\d+/
    );
  });

  test('logged-in responses are not cacheable by shared caches', async ({ request }) => {
    const token = await tokenFor(request, 'candidate');
    test.skip(!token, 'candidate could not log in');
    const res = await request.get(`${API_URL}/candidate/profile`, { headers: bearer(token!) });
    const cc = res.headers()['cache-control'] ?? '';
    expect(cc, `Cache-Control was "${cc || '(missing)'}": personal data should be "no-store" or "private"`).toMatch(
      /no-store|private/
    );
  });

  test('server does not reveal its framework version', async ({ request }) => {
    const res = await request.get(`${API_URL}/auth/me`, { failOnStatusCode: false });
    expect(res.headers()['x-powered-by']).toBeUndefined();
  });
});
