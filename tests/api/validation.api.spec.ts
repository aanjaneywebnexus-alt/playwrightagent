import { test, expect } from '@playwright/test';
import { authAllowed } from '../../src/config.js';
import { bearer, expectErrorBody, timedGet, tokenFor } from '../../src/api/client.js';

// Bad input must be rejected cleanly (4xx with the standard error body), never
// crash the server (5xx) or be silently accepted.

const BAD_QUERIES: Array<[string, string, number]> = [
  ['negative page', '/candidate/documents?page=-1&pageSize=10', 422],
  ['non-numeric page', '/candidate/documents?page=abc&pageSize=10', 422],
  ['huge pageSize', '/candidate/documents?page=1&pageSize=100000', 422],
  ['zero pageSize', '/candidate/jobs?page=1&pageSize=0', 422],
  ['lookups without entity', '/lookups', 422],
  ['lookups with unknown entity', '/lookups?entity=bogus', 422],
  ['SQL-injection-looking sort', "/candidate/documents?page=1&pageSize=10&sort=recent'%20OR%201=1--", 422],
  ['script in filter value', '/candidate/documents?page=1&pageSize=10&category=%3Cscript%3Ealert(1)%3C/script%3E', 422]
];

test.describe('Input validation', () => {
  test.skip(!authAllowed(), 'Set ENABLE_AUTH_TESTS=true and HOSTED_TEST_ENV_APPROVED=true');

  for (const [name, path, expected] of BAD_QUERIES) {
    test(`rejects ${name}`, async ({ request }) => {
      const token = await tokenFor(request, 'candidate');
      test.skip(!token, 'candidate could not log in');
      const { res } = await timedGet(request, path, bearer(token!));
      expect(res.status(), `server error on bad input: ${await res.text().then(t => t.slice(0, 200))}`).toBeLessThan(
        500
      );
      expect(res.status()).toBe(expected);
      const body = await expectErrorBody(res);
      expect(JSON.stringify(body), 'error must not echo the raw script back').not.toContain('<script>');
    });
  }

  test('unknown routes return 404 with the standard error body', async ({ request }) => {
    const token = await tokenFor(request, 'candidate');
    const { res } = await timedGet(request, '/this-route-does-not-exist', token ? bearer(token) : {});
    expect(res.status()).toBe(404);
    await expectErrorBody(res, 'NOT_FOUND');
  });
});
