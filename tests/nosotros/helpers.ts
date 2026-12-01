import { test as base, expect, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { highlightShot, type Mark } from '../../src/highlight.js';
import { resolveCredentials, siteLogin } from '../../src/site/login.js';

// Shared pieces for the Nosotros tests (dev.nosotrosonline.com):
//   nosotrosTest(account, 'folder')  a `test` that is already logged in
//   loginAs(browser, account)        a separate, freshly logged-in window (for cross-role tests)
//   setEnvValue                      update a value in .env (e.g. after a test changes a password)
//   settle, showBug, logBug, expectDownload, tabCount, gotoPage
// Every failed test gets a screenshot with a red banner saying what failed; showBug adds boxes
// around the problem; logBug writes the bug to artifacts/nosotros/<date>/BUGS.md.

export const BASE = 'https://dev.nosotrosonline.com';
export const STAMP = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const DAY_DIR = path.resolve('artifacts/nosotros', new Date().toISOString().slice(0, 10));

/**
 * The .env accounts: teacher = SITE_USERNAME (Test Two), the others SITE_USERNAME_<NAME>
 * (superadmin = OWEADMIN, teacher2 = Clark Amelia, student = 123 Student).
 */
export type Account =
  | 'superadmin'
  | 'teacher'
  | 'teacher2'
  | 'student'
  | 'districtadmin'
  | 'districtadminall'
  | 'placementadmin'
  | 'parent';
export const credsFor = (account: Account) => resolveCredentials(BASE, account === 'teacher' ? {} : { account });

/**
 * A `test` whose page is logged in as the account (the login lives in the tab's sessionStorage,
 * so it logs in once and copies that into every page). Screenshots go to
 * artifacts/nosotros/<date>/<folder>/; failures get a red banner with the error.
 */
export function nosotrosTest(account: Account, folder: string) {
  const creds = credsFor(account);
  const shots = path.join(DAY_DIR, folder);
  let session: Record<string, string> = {};
  const test = base.extend({
    page: async ({ page }, use) => {
      await page.addInitScript(
        ([origin, saved]) => {
          if (location.origin === origin && !sessionStorage.getItem('OweAuth.accessToken'))
            for (const [k, v] of Object.entries(saved)) sessionStorage.setItem(k, v);
        },
        [BASE, session] as const
      );
      await use(page);
    }
  });
  test.beforeAll(async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'Runs once, in desktop-chromium.');
    test.skip(!creds, `Needs the ${account} account in .env.`);
    // Logging in can take over a minute when several test files run at once.
    testInfo.setTimeout(120_000);
    const context = await browser.newContext();
    const page = await context.newPage();
    const r = await siteLogin(page, BASE, creds!);
    if (!r.ok) throw new Error(`${account} login failed: ${r.message}`);
    session = await page.evaluate(() => Object.fromEntries(Object.entries(sessionStorage)));
    await context.close();
  });
  test.afterEach(async ({ page }, testInfo) => {
    mkdirSync(shots, { recursive: true });
    const name = testInfo.title.replace(/[^\w-]+/g, '-').slice(0, 80);
    if (testInfo.status === 'passed' || testInfo.status === 'skipped') {
      await page.screenshot({ path: path.join(shots, `${name}.png`) }).catch(() => {});
      return;
    }
    // eslint-disable-next-line no-control-regex -- strips terminal colour codes
    const message = (testInfo.error?.message || 'failed').replace(/\u001b\[[0-9;]*m/g, '');
    const lines = message
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(l => l && !/^(Locator|Call log|- )/.test(l))
      .slice(0, 4);
    const shot = await highlightShot(
      page,
      { banner: [`FAILED: ${testInfo.title}`, ...lines], marks: [] },
      { path: path.join(shots, `FAILED-${name}.png`) }
    );
    if (shot) await testInfo.attach('failure (with what failed)', { body: shot, contentType: 'image/png' });
  });
  return { test, shots };
}

/** A short fixed pause (the site keeps background requests going, so "network idle" never comes). */
export async function settle(page: Page, ms = 600) {
  await page.waitForTimeout(ms);
}

/** Open a page by its path and wait for its main heading. */
export async function gotoPage(page: Page, pathname: string, heading: string | RegExp) {
  await page.goto(`${BASE}${pathname}`);
  await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible({ timeout: 30_000 });
}

/** The number in a tab or button label such as "Active (591)" or "All Exams (26)". */
export async function tabCount(loc: Locator): Promise<number> {
  const text = (await loc.first().textContent()) || '';
  // "Active (591)", or the last number in the label.
  const m = /\(([\d,]+)\)/.exec(text) || /([\d,]+)\D*$/.exec(text);
  return m ? Number(m[1].replace(/,/g, '')) : NaN;
}

/**
 * Click something that should download a file and check the file isn't empty. Some buttons open a
 * small dialog first: if no download starts, a "Download"/"Export" button in a dialog is clicked.
 */
export async function expectDownload(page: Page, trigger: Locator, what: string) {
  const download = page.waitForEvent('download', { timeout: 45_000 });
  await trigger.click();
  const confirm = page
    .getByRole('dialog')
    .getByRole('button', { name: /^(download|export)/i })
    .first();
  // Or a small menu of formats ("Download XLSX", "Download CSV"): take the first.
  const format = page.getByRole('menuitem').first();
  const next = await Promise.race([
    confirm.waitFor({ timeout: 4_000 }).then(
      () => confirm,
      () => null
    ),
    format.waitFor({ timeout: 4_000 }).then(
      () => format,
      () => null
    )
  ]);
  if (next) await next.click();
  const file = await download.catch(() => null);
  expect(file, `${what}: a file downloads`).not.toBeNull();
  const p = await file!.path();
  expect(statSync(p).size, `${what}: the file "${file!.suggestedFilename()}" is not empty`).toBeGreaterThan(0);
  return file!.suggestedFilename();
}

/** Screenshot of a bug: the problem boxed in red, explained in a red banner; attached to the report. */
export async function showBug(page: Page, shots: string, name: string, banner: string[], marks: Mark[]) {
  mkdirSync(shots, { recursive: true });
  const shot = await highlightShot(page, { banner, marks }, { path: path.join(shots, `BUG-${name}.png`) });
  if (shot) await base.info().attach(`bug: ${name}`, { body: shot, contentType: 'image/png' });
}

/** Add a bug to artifacts/nosotros/<date>/BUGS.md and to the test's report. */
export function logBug(title: string, details: string) {
  const text = `## BUG: ${title} (${new Date().toISOString()})\n\n${details}`;
  mkdirSync(DAY_DIR, { recursive: true });
  appendFileSync(path.join(DAY_DIR, 'BUGS.md'), `${text}\n\n`);
  base.info().annotations.push({ type: 'BUG', description: text });
  console.log(text);
}

/**
 * Log in as the account in a new window of its own (its own session), e.g. to check a student can
 * or can't log in. `password` overrides the .env one. The caller closes `context`.
 */
export async function loginAs(browser: Browser, account: Account, password?: string) {
  const creds = credsFor(account);
  if (!creds) throw new Error(`Needs the ${account} account in .env.`);
  const context = await browser.newContext();
  const page = await context.newPage();
  let result = await siteLogin(page, BASE, { ...creds, ...(password ? { password } : {}) });
  // The student home can take 10+ s to replace the login form after the URL has already moved
  // on (siteLogin waits 10 s). Off /login means the site accepted the login: give it longer.
  if (!result.ok && !/\/login\b/.test(new URL(page.url()).pathname)) {
    const gone = await page
      .locator('input[type=password]')
      .first()
      .waitFor({ state: 'hidden', timeout: 45_000 })
      .then(
        () => true,
        () => false
      );
    if (gone) result = { ok: true, message: `Logged in (slowly); now on ${page.url()}.`, url: page.url() };
  }
  return { page, context, result };
}

/** Set KEY=value in .env (and in this run's environment), adding the line if it's missing. */
export function setEnvValue(key: string, value: string) {
  const file = path.resolve('.env');
  const text = readFileSync(file, 'utf8');
  const line = new RegExp(`^${key}=.*$`, 'm');
  writeFileSync(
    file,
    line.test(text)
      ? text.replace(line, () => `${key}=${value}`)
      : `${text.trimEnd()}
${key}=${value}
`
  );
  process.env[key] = value;
}

/** Close a window made by loginAs; a failure to close doesn't hide the test's real error. */
export async function closeQuietly(context: BrowserContext) {
  await context.close().catch(() => {});
}

// ---- API (for the API-manipulation / security tests) ----------------------------------------------
// The site's API is at BASE/api. Login returns a JWT; every other call sends it as a Bearer token.

export type ApiSession = { token: string; userId: string; account: Account };

/** The `sub` claim (the user's id) from a JWT, without verifying it. */
function jwtSub(token: string): string {
  const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  return payload.sub || payload['custom:userId'] || '';
}

/** Log in through POST /api/auth/login and return the token and user id (no browser).
 *  The login endpoint is rate-limited per client, so a burst elsewhere (e.g. the throttling test) can
 *  briefly return 429 to a valid login. Retry on 429 with backoff so setup logins don't flake. */
export async function apiLogin(account: Account, password?: string): Promise<ApiSession> {
  const creds = credsFor(account);
  if (!creds) throw new Error(`Needs the ${account} account in .env.`);
  const MAX_ATTEMPTS = 8;
  let lastStatus = 0;
  let lastMessage = 'no token';
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const res = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: creds.username, password: password ?? creds.password })
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; data?: { idToken?: string }; message?: string };
    const token = json.data?.idToken;
    if (res.ok && token) return { token, userId: jwtSub(token), account };
    lastStatus = res.status;
    lastMessage = json.message || 'no token';
    // Only a transient 429 is worth retrying; any other failure is a real error, so stop immediately.
    if (res.status !== 429) break;
    if (attempt < MAX_ATTEMPTS) await new Promise(r => setTimeout(r, 10_000));
  }
  throw new Error(`${account} API login failed (${lastStatus}): ${lastMessage}`);
}

/** Low-level request with full control of headers and raw body (for malformed-input tests). */
export async function apiRaw(
  method: string,
  pathAndQuery: string,
  opts: { headers?: Record<string, string>; body?: string } = {}
): Promise<{ status: number; text: string; body: Record<string, unknown> }> {
  const res = await fetch(`${BASE}/api${pathAndQuery}`, { method, headers: opts.headers ?? {}, body: opts.body });
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(text);
  } catch {
    body = {};
  }
  return { status: res.status, text, body };
}

/** POST /api/auth/login as given, returning the raw status and parsed body (for auth tests). */
export async function apiLoginRaw(username: string, password: string) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body: body as Record<string, unknown> };
}

/** Unwrap the common `{data|user: …}` envelope. */
export const apiUnwrap = (b: Record<string, unknown>) => (b.data ?? b.user ?? b) as Record<string, unknown>;

/** Pull the first array out of a list-ish response (classes, items, users, …). */
export function apiArray(v: unknown): Record<string, unknown>[] {
  if (Array.isArray(v)) return v as Record<string, unknown>[];
  const o = (v ?? {}) as Record<string, unknown>;
  for (const k of ['classes', 'items', 'students', 'users', 'data', 'rows', 'results', 'teachers', 'districts'])
    if (Array.isArray(o[k])) return o[k] as Record<string, unknown>[];
  return [];
}

export type NosotrosIds = { orgId: string; classId: string; studentId: string; teacherId: string; book: string };

/** Log in as all four roles and resolve the common ids the API tests need. */
export async function apiContext(): Promise<{
  admin: ApiSession;
  teacher: ApiSession;
  teacher2: ApiSession;
  student: ApiSession;
  ids: NosotrosIds;
}> {
  const [admin, teacher, teacher2, student] = await Promise.all([
    apiLogin('superadmin'),
    apiLogin('teacher'),
    apiLogin('teacher2'),
    apiLogin('student')
  ]);
  const srec = apiUnwrap((await api('GET', `/users/${student.userId}`, admin)).body);
  const classes = apiArray(apiUnwrap((await api('GET', `/users/${student.userId}/classes?view=list`, student)).body));
  return {
    admin,
    teacher,
    teacher2,
    student,
    ids: {
      orgId: String(srec.org_id ?? ''),
      classId: String(classes[0]?.id ?? ''),
      studentId: student.userId,
      teacherId: teacher.userId,
      book: '32'
    }
  };
}

export type DaIds = NosotrosIds & { otherOrg: string; daId: string; oosTeacherId: string };

/** Log in the District Admin (and the roles/ids the DA API tests need), incl. a non-ABC district. */
export async function daContext(): Promise<{
  da: ApiSession;
  admin: ApiSession;
  teacher: ApiSession;
  teacher2: ApiSession;
  student: ApiSession;
  ids: DaIds;
}> {
  const [da, admin, teacher, teacher2, student] = await Promise.all([
    apiLogin('districtadmin'),
    apiLogin('superadmin'),
    apiLogin('teacher'),
    apiLogin('teacher2'),
    apiLogin('student')
  ]);
  const daRec = apiUnwrap((await api('GET', `/users/${da.userId}`, admin)).body);
  const orgId = String(daRec.org_id ?? '');
  const classes = apiArray(apiUnwrap((await api('GET', `/users/${student.userId}/classes?view=list`, student)).body));
  const classId = String(classes[0]?.id ?? '');
  const districts = apiArray(
    apiUnwrap((await api('GET', '/organizations/districts?page=1&page_size=20&source=2', admin)).body)
  );
  const otherOrg = String((districts.find(d => String(d.id) !== orgId) ?? {}).id ?? '');
  // A teacher outside the DA's schools (first teacher found in another district), for scope tests.
  let oosTeacherId = '';
  for (const d of districts) {
    if (String(d.id) === orgId) continue;
    const u = apiArray(
      apiUnwrap((await api('GET', `/users?org_id=${d.id}&source=2&role=teacher&page=1&page_size=3`, admin)).body)
    );
    if (u[0]?.id) {
      oosTeacherId = String(u[0].id);
      break;
    }
  }
  return {
    da,
    admin,
    teacher,
    teacher2,
    student,
    ids: {
      orgId,
      classId,
      studentId: student.userId,
      teacherId: teacher.userId,
      otherOrg,
      daId: da.userId,
      oosTeacherId,
      book: '32'
    }
  };
}

/**
 * Call BASE/api<path>. `token` (or a session) is sent as a Bearer header; pass `null` for no auth.
 * `body` is JSON-encoded. Returns the status and the parsed body (never throws on 4xx/5xx).
 */
export async function api(
  method: string,
  pathAndQuery: string,
  auth: ApiSession | string | null,
  body?: unknown,
  options: { timeoutMs?: number } = {}
): Promise<{ status: number; body: Record<string, unknown> }> {
  const token = typeof auth === 'string' ? auth : auth?.token;
  const res = await fetch(`${BASE}/api${pathAndQuery}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {})
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    ...(options.timeoutMs !== undefined ? { signal: AbortSignal.timeout(options.timeoutMs) } : {})
  });
  const parsed = await res.json().catch(() => ({}));
  return { status: res.status, body: parsed as Record<string, unknown> };
}
