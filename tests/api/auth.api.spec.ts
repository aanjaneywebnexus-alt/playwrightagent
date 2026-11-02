import { test, expect } from '@playwright/test';
import { authAllowed } from '../../src/config.js';
import { credentialsFor } from '../../src/roles.js';
import { API_ROLES, API_URL, bearer, deviceIdFor, expectErrorBody, timedGet, tokenFor } from '../../src/api/client.js';

// POST /auth/login and GET /auth/me. Wrong-credential cases use an email that
// doesn't exist, so the suite can never lock out a real test account.
const UNKNOWN_USER = {
  email: 'qa-nonexistent-user@example.test',
  password: 'Wrong-Passw0rd!',
  deviceId: deviceIdFor('unknown')
};

test.describe('Auth API', () => {
  test.skip(!authAllowed(), 'Set ENABLE_AUTH_TESTS=true and HOSTED_TEST_ENV_APPROVED=true');

  for (const role of API_ROLES) {
    test(`login as ${role} returns a token and the user's own profile`, async ({ request }) => {
      const creds = credentialsFor(role);
      test.skip(!creds, `No ${role} credentials in .env`);
      const token = await tokenFor(request, role);
      expect(token, 'login returns accessToken').toBeTruthy();
      const { res } = await timedGet(request, '/auth/me', bearer(token!));
      expect(res.status()).toBe(200);
      const me = await res.json();
      expect(me.email?.toLowerCase()).toBe(creds!.email.toLowerCase());
      expect(me.role?.slug, 'user has a role').toBeTruthy();
      expect(JSON.stringify(me), '/auth/me must never return a password').not.toMatch(/"password(hash)?"\s*:/i);
    });
  }

  test('login with unknown email is rejected with a generic message', async ({ request }) => {
    const res = await request.post(`${API_URL}/auth/login`, { data: UNKNOWN_USER, failOnStatusCode: false });
    expect(res.status()).toBe(401);
    const body = await expectErrorBody(res);
    expect(body.accessToken).toBeUndefined();
    // Same message for wrong email and wrong password, so attackers can't discover accounts.
    expect(body.message).toMatch(/invalid email or password/i);
  });

  test('login with missing fields returns 422 with field errors', async ({ request }) => {
    const res = await request.post(`${API_URL}/auth/login`, { data: {}, failOnStatusCode: false });
    expect(res.status()).toBe(422);
    const body = await expectErrorBody(res, 'VALIDATION_ERROR');
    expect(Object.keys(body.details?.fieldErrors ?? {})).toEqual(expect.arrayContaining(['email', 'password']));
  });

  test('login with an invalid deviceId returns 422', async ({ request }) => {
    const res = await request.post(`${API_URL}/auth/login`, {
      data: { ...UNKNOWN_USER, deviceId: 'not-a-uuid' },
      failOnStatusCode: false
    });
    expect(res.status()).toBe(422);
    await expectErrorBody(res, 'VALIDATION_ERROR');
  });

  test('login with malformed JSON returns a 4xx client error, not a server error', async ({ request }) => {
    const res = await request.post(`${API_URL}/auth/login`, {
      headers: { 'Content-Type': 'application/json' },
      data: '{not valid json',
      failOnStatusCode: false
    });
    expect(res.status(), "malformed request body is the client's fault: expected 400, not 5xx").toBeGreaterThanOrEqual(
      400
    );
    expect(res.status()).toBeLessThan(500);
    await expectErrorBody(res);
  });

  test('/auth/me without a token returns 401', async ({ request }) => {
    const { res } = await timedGet(request, '/auth/me');
    expect(res.status()).toBe(401);
    await expectErrorBody(res, 'UNAUTHORIZED');
  });

  test('/auth/me with a forged token returns 401', async ({ request }) => {
    const forged =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJhdHRhY2tlciIsInJvbGUiOiJzdXBlci1hZG1pbiJ9.invalidsignature';
    const { res } = await timedGet(request, '/auth/me', bearer(forged));
    expect(res.status()).toBe(401);
    await expectErrorBody(res, 'UNAUTHORIZED');
  });
});
