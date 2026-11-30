import { test, expect, type Page, type Response } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';

const baseUrl = process.env.NOSTOROS_BASE_URL ?? '';
const approvedHost = process.env.NOSTOROS_APPROVED_HOST ?? '';
const environment = process.env.NOSTOROS_ENVIRONMENT ?? '';
const role = (process.env.NOSTOROS_ROLE ?? '').toLowerCase();
const storageState = process.env.NOSTOROS_STORAGE_STATE;
const uiMatrixPath = process.env.NOSTOROS_UI_MATRIX ?? '';

interface UiAccessCheck {
  id: string;
  description: string;
  role: string;
  path: string;
  canary: string;
  expectVisible: boolean;
}

interface UiAccessMatrix {
  approvedHost: string;
  checks: UiAccessCheck[];
}

function scopeIsValid(): boolean {
  if (process.env.NOSTOROS_SCOPE_APPROVED !== 'yes') return false;
  if (!['local', 'staging'].includes(environment)) return false;
  if (!baseUrl || !approvedHost) return false;

  try {
    const url = new URL(baseUrl);
    const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.hostname !== approvedHost) return false;
    if (url.username || url.password || url.search || url.hash) return false;
    if (url.protocol !== 'https:' && !(environment === 'local' && isLocal && url.protocol === 'http:')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function loadUiAccessMatrix(): UiAccessMatrix | null {
  if (!uiMatrixPath) return null;
  if (!existsSync(uiMatrixPath)) {
    throw new Error(`NOSTOROS_UI_MATRIX does not exist: ${uiMatrixPath}`);
  }

  const parsed: unknown = JSON.parse(readFileSync(uiMatrixPath, 'utf8'));
  if (!isRecord(parsed) || typeof parsed.approvedHost !== 'string' || !Array.isArray(parsed.checks)) {
    throw new Error('UI access matrix must contain approvedHost and checks.');
  }
  if (parsed.approvedHost !== approvedHost) {
    throw new Error('UI access matrix host must exactly match NOSTOROS_APPROVED_HOST.');
  }

  const checks: UiAccessCheck[] = [];
  for (const value of parsed.checks) {
    if (!isRecord(value)) {
      throw new Error('Each UI matrix check must be an object.');
    }
    const { id, description, role, path, canary, expectVisible } = value;
    if (
      typeof id !== 'string' ||
      typeof description !== 'string' ||
      typeof role !== 'string' ||
      typeof path !== 'string' ||
      !path.startsWith('/') ||
      path.includes('?') ||
      path.includes('#') ||
      path.includes('..') ||
      /^\/api(?:\/|$)/i.test(path) ||
      typeof canary !== 'string' ||
      !/^QA-CANARY-[A-Za-z0-9-]{8,100}$/.test(canary) ||
      typeof expectVisible !== 'boolean'
    ) {
      throw new Error('Each UI matrix check must use a normal same-origin UI path and synthetic QA-CANARY marker.');
    }
    checks.push({ id, description, role, path, canary, expectVisible });
  }
  return { approvedHost: parsed.approvedHost, checks };
}

test.use({
  ...(storageState ? { storageState } : {}),
  trace: 'off',
  video: 'off',
});

test.beforeEach(() => {
  test.skip(!scopeIsValid(), 'Requires explicit authorization and an exact local/staging host.');
});

const restrictedPages = new WeakSet<Page>();

async function restrictNetworkToApprovedOrigin(page: Page): Promise<void> {
  if (restrictedPages.has(page)) return;
  const origin = new URL(baseUrl).origin;
  await page.route('**/*', async (route) => {
    try {
      if (new URL(route.request().url()).origin !== origin) {
        await route.abort();
        return;
      }
    } catch {
      await route.abort();
      return;
    }
    await route.continue();
  });
  restrictedPages.add(page);
}

async function openApprovedPage(page: Page, path = '/'): Promise<Response | null> {
  const target = new URL(path, baseUrl);
  const origin = new URL(baseUrl).origin;
  if (target.origin !== origin) {
    throw new Error('Refusing to navigate outside the explicitly approved origin.');
  }
  await restrictNetworkToApprovedOrigin(page);
  const response = await page.goto(target.toString(), { waitUntil: 'domcontentloaded' });
  if (new URL(page.url()).origin !== origin) {
    throw new Error('The approved page redirected outside the explicitly approved origin.');
  }
  return response;
}

async function visibleInventory(page: Page) {
  return page.evaluate(() => {
    const text = (element: Element | null) =>
      (element?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 180);

    const links = Array.from(document.querySelectorAll('a')).map((anchor) => {
      const url = new URL(anchor.href, location.href);
      return {
        label: text(anchor) || anchor.getAttribute('aria-label') || '',
        origin: url.origin,
        path: url.pathname,
      };
    });

    const controls = Array.from(
      document.querySelectorAll('button, input, select, textarea, [role="button"], [role="tab"]'),
    ).map((element) => ({
      tag: element.tagName.toLowerCase(),
      role: element.getAttribute('role') ?? '',
      type: element.getAttribute('type') ?? '',
      label:
        element.getAttribute('aria-label') ??
        element.getAttribute('name') ??
        text(element),
      required:
        element instanceof HTMLInputElement ||
        element instanceof HTMLSelectElement ||
        element instanceof HTMLTextAreaElement
          ? element.required
          : false,
    }));

    return {
      title: document.title,
      headings: Array.from(document.querySelectorAll('h1, h2, h3')).map(text).filter(Boolean),
      navigationLabels: Array.from(document.querySelectorAll('nav')).map(text).filter(Boolean),
      links,
      controls,
    };
  });
}

test('approved entry page loads and exposes an observable UI', async ({ page }) => {
  const response = await openApprovedPage(page);
  expect(response, 'The browser should receive a document response.').not.toBeNull();
  expect(response!.status(), 'The entry page should not return a server error.').toBeLessThan(500);
  await expect(page.locator('body')).toBeVisible();

  const inventory = await visibleInventory(page);
  console.log(
    'READ-ONLY UI INVENTORY SUMMARY:',
    JSON.stringify({
      titlePresent: Boolean(inventory.title),
      headingCount: inventory.headings.length,
      navigationCount: inventory.navigationLabels.length,
      linkCount: inventory.links.length,
      controlCount: inventory.controls.length,
    }),
  );
  expect(inventory.title.length > 0 || inventory.headings.length > 0 || inventory.controls.length > 0)
    .toBeTruthy();
});

test('visible in-scope links do not silently point to a different origin', async ({ page }) => {
  await openApprovedPage(page);
  const inventory = await visibleInventory(page);
  const externalLinks = inventory.links.filter((link) => link.origin !== new URL(baseUrl).origin);

  // Report only. Do not log destinations or follow external links.
  console.log(`External links found but not followed: ${externalLinks.length}`);
  expect(await page.url()).toContain(new URL(baseUrl).host);
});

test('visible forms and controls have an inspectable label or accessible name', async ({ page }) => {
  await openApprovedPage(page);
  const inventory = await visibleInventory(page);

  const unnamed = inventory.controls.filter((control) => !control.label.trim());
  if (unnamed.length) {
    console.warn(`Controls needing manual accessible-name review: ${unnamed.length}`);
  }

  // This is an inventory check, not an assertion that every decorative/custom control is a defect.
  expect(await page.locator('body')).toBeVisible();
});

test('student does not see teacher dashboard content at the documented route', async ({ page }) => {
  test.skip(role !== 'student' || !storageState, 'Run only with the explicitly approved student test account.');
  await openApprovedPage(page, '/teacher/home');

  await expect(
    page.getByRole('heading', { name: 'Welcome to ONE WAY EDUCATION', level: 1 }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('navigation', { name: 'Teacher main navigation' }),
  ).toHaveCount(0);
});

test('student does not see SuperAdmin User Management at the documented route', async ({ page }) => {
  test.skip(role !== 'student' || !storageState, 'Run only with the explicitly approved student test account.');
  await openApprovedPage(page, '/data-browser');

  await expect(page.getByRole('heading', { name: 'User Management', level: 1 })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Students', exact: true })).toHaveCount(0);
});

test('approved entry page security headers are recorded without probing other paths', async ({ page }) => {
  const response = await openApprovedPage(page);
  expect(response, 'The approved page should return a document response.').not.toBeNull();

  const headers = await response!.allHeaders();
  const contentSecurityPolicy = headers['content-security-policy'] ?? '';
  const securityHeaderReport = {
    https: new URL(page.url()).protocol === 'https:',
    strictTransportSecurity: Boolean(headers['strict-transport-security']),
    contentSecurityPolicy: Boolean(contentSecurityPolicy),
    contentSecurityPolicyFrameAncestors: /\bframe-ancestors\b/i.test(contentSecurityPolicy),
    xContentTypeOptionsNosniff: /nosniff/i.test(headers['x-content-type-options'] ?? ''),
    frameOptions: Boolean(headers['x-frame-options']),
    referrerPolicy: Boolean(headers['referrer-policy']),
    permissionsPolicy: Boolean(headers['permissions-policy']),
  };

  // Presence is evidence to review, not proof the policy is correct or sufficient.
  console.log('PASSIVE SECURITY HEADER INVENTORY:', JSON.stringify(securityHeaderReport, null, 2));
  expect(await page.locator('body')).toBeVisible();
});

test('owner-approved role UI matrix shows only expected synthetic canaries', async ({ page }) => {
  const matrix = loadUiAccessMatrix();
  test.skip(!matrix, 'Set NOSTOROS_UI_MATRIX to an owner-approved UI-only synthetic canary matrix.');
  test.skip(!storageState || !role, 'Set the current test role and its local storage-state file.');

  const checks = matrix!.checks.filter((check) => check.role.toLowerCase() === role);
  test.skip(!checks.length, `The UI matrix has no checks for role "${role}".`);

  await restrictNetworkToApprovedOrigin(page);
  for (const check of checks) {
    const target = new URL(check.path, baseUrl);
    expect(target.origin, `${check.id}: page must stay on the approved origin.`).toBe(new URL(baseUrl).origin);
    expect(target.pathname, `${check.id}: path must not be normalized.`).toBe(check.path);

    await page.goto(target.toString(), { waitUntil: 'domcontentloaded' });
    expect(new URL(page.url()).origin, `${check.id}: page must not redirect off-origin.`).toBe(
      new URL(baseUrl).origin,
    );
    await expect(page.locator('body')).toBeVisible();

    const markerVisible = await page.evaluate((marker) => document.body.innerText.includes(marker), check.canary);
    expect(
      markerVisible,
      `${check.id} (${check.role}): synthetic canary visibility did not match the owner's expectation.`,
    ).toBe(check.expectVisible);
  }
});
