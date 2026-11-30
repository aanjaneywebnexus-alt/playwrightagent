import 'dotenv/config';
import type { Locator, Page } from '@playwright/test';

// Test-account login for any site (npm run site). The password is filled in here, by code;
// it is never sent to the model, and redact() scrubs it from anything the model or the
// reports could see.
//
// Credentials come from the CLI (--site-user / --site-pass / --login-path), or from .env:
//   SITE_URL, SITE_USERNAME, SITE_PASSWORD, SITE_LOGIN_PATH (optional)
// More accounts for the same site (e.g. an admin next to a normal user), picked with --account NAME:
//   SITE_USERNAME_NAME, SITE_PASSWORD_NAME, and optionally SITE_LOGIN_PATH_NAME and SITE_URL_NAME
//   (the default SITE_LOGIN_PATH / SITE_URL are used when those are left out).
// .env credentials are only used on the host in SITE_URL, so they never reach another site.

/** `account` is the .env account name (--account NAME); unset for the default account or CLI credentials. */
export type SiteCredentials = { username: string; password: string; loginPath?: string; account?: string };

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

/** The .env suffix for an account name: "superadmin" -> "SUPERADMIN", "school-admin" -> "SCHOOL_ADMIN". */
export const accountKey = (name: string) =>
  name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

/** Whether .env has a username and password for this named account. */
export const hasAccount = (name: string) =>
  !!accountKey(name) &&
  !!process.env[`SITE_USERNAME_${accountKey(name)}`]?.trim() &&
  !!process.env[`SITE_PASSWORD_${accountKey(name)}`];

export function resolveCredentials(
  siteUrl: string,
  cli: { user?: string; pass?: string; loginPath?: string; account?: string }
): SiteCredentials | undefined {
  if (cli.user || cli.pass) {
    if (!cli.user || !cli.pass)
      throw new Error('Give both --site-user and --site-pass (or put SITE_USERNAME / SITE_PASSWORD in .env).');
    return { username: cli.user, password: cli.pass, loginPath: cli.loginPath || undefined };
  }
  const key = cli.account ? accountKey(cli.account) : '';
  if (cli.account && !key) return undefined;
  const suffix = key ? `_${key}` : '';
  const envUrl = (key && process.env[`SITE_URL${suffix}`]?.trim()) || process.env.SITE_URL?.trim(),
    username = process.env[`SITE_USERNAME${suffix}`]?.trim(),
    password = process.env[`SITE_PASSWORD${suffix}`];
  if (!envUrl || !username || !password || host(envUrl) !== host(siteUrl)) return undefined;
  return {
    username,
    password,
    loginPath:
      cli.loginPath ||
      (key && process.env[`SITE_LOGIN_PATH${suffix}`]?.trim()) ||
      process.env.SITE_LOGIN_PATH?.trim() ||
      undefined,
    ...(key ? { account: cli.account!.trim().toLowerCase() } : {})
  };
}

/**
 * Every password configured in .env (site accounts, SkillPassport roles...). A page can show
 * another account's password (an admin looking at a user's details), so all of them are hidden.
 * Short values are left alone, so a value like "1234" doesn't blank out ordinary page text.
 */
function configuredPasswords(): string[] {
  const out = new Set<string>();
  for (const [k, v] of Object.entries(process.env))
    if (v && v.length >= 6 && /(^|_)PASSWORD($|_)/.test(k) && !k.startsWith('npm_')) out.add(v);
  return [...out];
}

/** Replace the account's password, and every password configured in .env, wherever they appear. */
export function redact(text: string, creds?: SiteCredentials): string {
  if (typeof text !== 'string' || !text) return text;
  // Longest first, so a password that contains another is hidden whole.
  const secrets = [...new Set([...(creds?.password ? [creds.password] : []), ...configuredPasswords()])].sort(
    (a, b) => b.length - a.length
  );
  return secrets.reduce((t, s) => t.split(s).join('********'), text);
}

/** A copy of a value with every string in it passed through redact (for run results and reports). */
export function redactDeep<T>(value: T, creds?: SiteCredentials): T {
  if (typeof value === 'string') return redact(value, creds) as T;
  if (Array.isArray(value)) return value.map(v => redactDeep(v, creds)) as T;
  if (value && typeof value === 'object' && !Buffer.isBuffer(value))
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactDeep(v, creds)])) as T;
  return value;
}

const USER_FIELD = [
  'input[type=email]',
  'input[autocomplete=username]',
  'input[autocomplete=email]',
  'input[name*=user i]',
  'input[name*=email i]',
  'input[name*=login i]',
  'input[id*=user i]',
  'input[id*=email i]',
  'input[id*=login i]'
].join(', ');
const SUBMIT = /^(log ?in|sign ?in|continue|next|submit|enter)\b/i;

async function firstVisible(locator: Locator, timeout = 0): Promise<Locator | undefined> {
  if (timeout)
    await locator
      .first()
      .waitFor({ state: 'visible', timeout })
      .catch(() => {});
  const n = await locator.count();
  for (let i = 0; i < n; i++) if (await locator.nth(i).isVisible()) return locator.nth(i);
  return undefined;
}

// The button that submits the form `field` is in, else a visible Log in / Sign in / Next button.
async function submitButton(page: Page, field: Locator): Promise<Locator | undefined> {
  const form = field.locator('xpath=ancestor::form[1]');
  if (await form.count()) {
    const inForm = await firstVisible(form.locator('button[type=submit], input[type=submit], button:not([type])'));
    if (inForm) return inForm;
  }
  return firstVisible(page.getByRole('button', { name: SUBMIT }));
}

async function settle(page: Page) {
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
}

/**
 * Log in with the test account. Opens loginPath (else the current page, following a
 * "Log in"/"Sign in" link if there's no password field), fills username and password,
 * handles username-first forms, submits, and checks the password field went away.
 */
export async function siteLogin(
  page: Page,
  baseURL: string,
  creds: SiteCredentials,
  loginPath?: string
): Promise<{ ok: boolean; message: string; url: string }> {
  const path = loginPath || creds.loginPath;
  if (path) {
    const target = new URL(path, baseURL + '/');
    if (target.origin !== new URL(baseURL).origin)
      return {
        ok: false,
        message: `Login path "${path}" is not on ${baseURL}; give a path like /login.`,
        url: page.url()
      };
    try {
      await page.goto(target.href, { waitUntil: 'domcontentloaded' });
    } catch (e) {
      return {
        ok: false,
        message: `Could not open the login page ${target.href}: ${(e as Error).message.split('\n')[0]}`,
        url: page.url()
      };
    }
  }
  await settle(page);

  let password = await firstVisible(page.locator('input[type=password]'), 3_000);
  let user = await firstVisible(page.locator(USER_FIELD));
  if (!password && !user) {
    const link = await firstVisible(
      page
        .getByRole('link', { name: /^(log ?in|sign ?in)\b/i })
        .or(page.getByRole('button', { name: /^(log ?in|sign ?in)\b/i }))
    );
    if (!link)
      return {
        ok: false,
        message: `No login form or "Log in" link found on ${page.url()}. Set the login page with --login-path or SITE_LOGIN_PATH.`,
        url: page.url()
      };
    await link.click();
    await settle(page);
    password = await firstVisible(page.locator('input[type=password]'), 5_000);
    user = await firstVisible(page.locator(USER_FIELD));
  }
  if (user) await user.fill(creds.username);
  if (!password) {
    // Username first, password on the next step.
    const next = user && (await submitButton(page, user));
    if (!next)
      return { ok: false, message: 'Found a username field but no password field or Next button.', url: page.url() };
    await next.click();
    password = await firstVisible(page.locator('input[type=password]'), 10_000);
    if (!password)
      return { ok: false, message: 'No password field appeared after entering the username.', url: page.url() };
  }
  await password.fill(creds.password);
  const before = page.url();
  const submit = await submitButton(page, password);
  if (submit) await submit.click();
  else await password.press('Enter');
  await page.waitForURL(u => u.href !== before, { timeout: 15_000 }).catch(() => {});
  await settle(page);

  // Some sites change the URL first and swap the login form out a moment later, so give the
  // form time to go before calling the login failed.
  const stillThere = await page
    .locator('input[type=password]')
    .first()
    .waitFor({ state: 'hidden', timeout: 10_000 })
    .then(
      () => false,
      () => true
    );
  if (stillThere) {
    const errors = await page
      .locator('[role=alert], [aria-live], .error, .alert, [class*=error i], [aria-invalid=true]')
      .allInnerTexts()
      .catch(() => []);
    const shown = redact(
      errors
        .map(e => e.trim())
        .filter(Boolean)
        .slice(0, 3)
        .join(' | '),
      creds
    );
    return {
      ok: false,
      message: `Still on the login form after submitting${shown ? `; the page says: ${shown}` : ''}.`,
      url: page.url()
    };
  }
  return { ok: true, message: `Logged in; now on ${page.url()} ("${await page.title()}").`, url: page.url() };
}
