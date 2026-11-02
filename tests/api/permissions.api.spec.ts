import { test, expect } from '@playwright/test';
import { authAllowed } from '../../src/config.js';
import { API_ROLES, bearer, roleOnlyEndpoints, timedGet, tokenFor } from '../../src/api/client.js';

// Permission matrix: each role calls every endpoint that belongs only to the
// other roles, and the server itself must refuse (401/403). Hiding a menu item
// in the UI is not enough.
//
// Access that the business confirms is intended goes in API_PERMISSION_ALLOW, e.g.
//   API_PERMISSION_ALLOW=superAdmin:/reviewer/forms,jobCompanyAdmin:/reviewer/forms
const allowed = new Set(
  (process.env.API_PERMISSION_ALLOW || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
);

test.describe("Permissions: roles cannot use other roles' endpoints", () => {
  test.skip(!authAllowed(), 'Set ENABLE_AUTH_TESTS=true and HOSTED_TEST_ENV_APPROVED=true');

  for (const caller of API_ROLES) {
    for (const owner of API_ROLES) {
      if (owner === caller) continue;
      for (const path of roleOnlyEndpoints(owner)) {
        const route = path.split('?')[0];
        if (allowed.has(`${caller}:${route}`)) continue;
        test(`${caller} is refused GET ${route} (${owner} only)`, async ({ request }) => {
          const token = await tokenFor(request, caller);
          test.skip(!token, `${caller} could not log in`);
          const { res } = await timedGet(request, path, bearer(token!));
          expect(
            [401, 403],
            `${caller} got HTTP ${res.status()} from a ${owner}-only endpoint. If this access is intended, add "${caller}:${route}" to API_PERMISSION_ALLOW.`
          ).toContain(res.status());
        });
      }
    }
  }

  test('no token is refused on every role-only endpoint', async ({ request }) => {
    const open: string[] = [];
    for (const role of API_ROLES)
      for (const path of roleOnlyEndpoints(role)) {
        const { res } = await timedGet(request, path);
        if (res.status() !== 401) open.push(`${path.split('?')[0]} -> ${res.status()}`);
      }
    expect(open, 'endpoints reachable without logging in').toEqual([]);
  });
});
