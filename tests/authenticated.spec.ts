import { test, expect } from '@playwright/test';
import { authAllowed } from '../src/config.js';
import { roles, credentialsFor, type Role } from '../src/roles.js';
import { login } from '../src/login.js';
for (const role of Object.keys(roles) as Role[]) {
  test(`${role}: authenticated read-only smoke`, async ({ page }, testInfo) => {
    test.skip(!authAllowed(), 'Read-only auth must be enabled and production approved.');
    const creds = credentialsFor(role);
    test.skip(!creds, `No credentials for ${role}`);
    await login(page, creds!.email, creds!.password, testInfo);
    await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/, { timeout: 25000 });
    await expect(page.locator('body')).not.toBeEmpty();
    // Do not save session storage, cookies, tokens, network payloads or full-page artifacts on success.
  });
}
