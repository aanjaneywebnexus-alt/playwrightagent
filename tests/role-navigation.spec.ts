import { test, expect } from '@playwright/test';
import { authAllowed, baseURL } from '../src/config.js';
import { roles, credentialsFor, type Role } from '../src/roles.js';
import { login } from '../src/login.js';
import { appendResult } from '../src/run-log.js';

// Browser-safe GET navigation only. No submission, approvals, payments, uploads, or writes.
const candidateNav = [
  'Dashboard',
  'My Profile',
  'Documents',
  'My Assessments',
  'Add Media',
  'Self-Reviews',
  'Expert Reviews',
  'Applications',
  'Find Jobs',
  'Saved Jobs',
  'Notifications',
  'Settings',
  'Raise Query'
];

for (const role of Object.keys(roles) as Role[]) {
  test(`${role}: map visible navigation and safely visit routes`, async ({ page }, testInfo) => {
    test.skip(!authAllowed(), 'Set ENABLE_AUTH_TESTS=true and HOSTED_TEST_ENV_APPROVED=true');
    const creds = credentialsFor(role);
    test.skip(!creds, `No ${role} test account configured`);
    await login(page, creds!.email, creds!.password, testInfo);
    await expect(page).not.toHaveURL(/\/login(?:[/?#]|$)/, { timeout: 30000 });
    const origin = new URL(baseURL).origin;
    const discovered = await page.locator('a[href]').evaluateAll(els =>
      els.map(el => ({
        name: (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80),
        href: el.getAttribute('href') || ''
      }))
    );
    const safeNav = discovered.filter(link => {
      if (!link.href || /^(javascript:|mailto:|tel:|#)/i.test(link.href)) return false;
      try {
        const u = new URL(link.href, origin);
        return (
          u.origin === origin &&
          !u.search &&
          !u.hash &&
          !/(logout|signout|delete|remove|approve|reject|pay|checkout|submit|verify|publish|invite|create|new\b)/i.test(
            u.pathname
          )
        );
      } catch {
        return false;
      }
    });
    // For candidate, only use explicitly observed menu labels. For other roles,
    // inventory safe anchors, but don't guess which URL is safe to visit.
    const visit =
      role === 'candidate' ? safeNav.filter(x => candidateNav.some(n => x.name.toLowerCase() === n.toLowerCase())) : [];
    const results: { name: string; path: string; status: number | null; visible: boolean; error?: string }[] = [];
    for (const link of visit.slice(0, 20)) {
      const url = new URL(link.href, origin);
      const response = await page
        .goto(url.toString(), { waitUntil: 'domcontentloaded', timeout: 25000 })
        .catch(() => null);
      const redirectedToLogin = /\/login(?:[/?#]|$)/.test(new URL(page.url()).pathname);
      const visible =
        !redirectedToLogin &&
        (await page
          .locator('body')
          .isVisible()
          .catch(() => false));
      results.push({ name: link.name, path: url.pathname, status: response?.status() ?? null, visible });
    }
    await appendResult({
      role,
      kind: 'navigation-inventory',
      discovered: safeNav.map(({ name, href }) => ({ name, path: new URL(href, origin).pathname })),
      results,
      timestamp: new Date().toISOString()
    });
    expect(results.every(r => r.visible && (r.status === null || r.status < 400))).toBeTruthy();
  });
}
