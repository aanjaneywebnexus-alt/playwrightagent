import 'dotenv/config';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { chromium, webkit, firefox, type Page } from '@playwright/test';
import { resolveDevices } from '../devices.js';
import { findUiIssues, reviewWithAi, markUiIssues, clearUiMarks, type UiIssue } from '../ui-audit.js';
import { findA11yIssues, isFailing } from '../a11y.js';
import { resolveCredentials, siteLogin, redact, type SiteCredentials } from '../site/login.js';
import { authAllowed } from '../config.js';
import { login as skillPassportLogin } from '../login.js';
import { credentialsFor, roles, type Role } from '../roles.js';
import { looksLike, npmOff, recoverFlag } from './npm-flags.js';

// UI-only test of a website: visits its pages and checks each one, without clicking through flows.
//   npm run ui -- https://example.com
//   npm run ui -- example.com --pages 20 --device all
//   npm run ui                                  (SITE_URL and its test account from .env, else SkillPassport)
//   npm run ui:skillpassport                    (SkillPassport, logged in as every configured role)
//   npm run ui:skillpassport -- --roles candidate,superAdmin
// For each page: the measured UI checks (covered/overlapping controls and text, text cut off,
// low contrast, broken images, off-screen content) plus the AI visual review, a marked-up
// screenshot, and console errors. Pages are found by following the site's own links from the
// start page (never logout/delete/approve-style links, downloads or other sites); the same pages
// are checked on every device. Nothing is clicked or submitted, apart from logging in.
//
// On SkillPassport (BASE_URL / WORKFLOW_BASE_URL), each role in .env (CANDIDATE_EMAIL, ...) is a
// separate session with its own pages, found from that role's navigation. Logging in needs
// ENABLE_AUTH_TESTS=true and HOSTED_TEST_ENV_APPROVED=true, as for the other authenticated tests;
// without them only the public pages are checked.
// Options:
//   --pages N            most pages per session (default 10, UI_MAX_PAGES)
//   --paths /a,/b        check exactly these pages instead of following links
//   --device phone|tablet|laptop|desktop|all|...   (comma-separate several)
//   --roles a,b|all      SkillPassport roles to log in as (default: every configured role)
//   --no-ai              measured checks only (free)
//   --site-user NAME --site-pass SECRET [--login-path /login] | --no-login   (as in npm run site)
//   --headed             watch the browser
//   --no-open            don't open the report afterwards

const args = process.argv.slice(2);
const env = (k: string) => process.env[`npm_config_${k}`];
// npm in PowerShell turns --flags into npm_config_* variables; --no-x becomes x=false.
const has = (name: string) => args.includes(`--${name}`);
const headed = has('headed') || env('headed') === 'true';
const useAi = !npmOff('ai', args);
const noLogin = npmOff('login', args);
const autoOpen = !npmOff('open', args);
const forceSkillPassport = has('skillpassport') || env('skillpassport') === 'true';
let maxPages = Number(env('pages') || process.env.UI_MAX_PAGES || 10);
let deviceSpec = env('device') || 'desktop';
let pathList = env('paths');
let roleSpec = env('roles') || env('role');
const cliAccount = { user: env('site_user'), pass: env('site_pass'), loginPath: env('login_path') };
const words: string[] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (['--headed', '--no-ai', '--no-login', '--no-open', '--skillpassport'].includes(a)) continue;
  if (a === '--pages') {
    maxPages = Number(args[++i]);
    continue;
  }
  if (a === '--paths') {
    pathList = args[++i];
    continue;
  }
  if (a === '--device' || a === '--devices') {
    deviceSpec = args[++i];
    continue;
  }
  if (a === '--roles' || a === '--role') {
    roleSpec = args[++i];
    continue;
  }
  if (a === '--site-user') {
    cliAccount.user = args[++i];
    continue;
  }
  if (a === '--site-pass') {
    cliAccount.pass = args[++i];
    continue;
  }
  if (a === '--login-path') {
    cliAccount.loginPath = args[++i];
    continue;
  }
  words.push(a);
}
// PowerShell: npm may have left these as "true" with the value among the loose words.
roleSpec = recoverFlag(roleSpec, 'roles', words, looksLike.roles);
deviceSpec = recoverFlag(deviceSpec, 'device', words, looksLike.device) ?? 'desktop';
if (env('pages') === 'true') maxPages = Number(recoverFlag('true', 'pages', words, looksLike.number));
const skillPassportUrl = (
  process.env.WORKFLOW_BASE_URL ||
  process.env.BASE_URL ||
  'https://skillpassport.hireacoder.in'
).trim();
const given = forceSkillPassport
  ? skillPassportUrl
  : words.find(w => /^https?:\/\//i.test(w) || /^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(w)) ||
    process.env.SITE_URL?.trim() ||
    skillPassportUrl;
if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > 200) {
  console.error('--pages must be a whole number from 1 to 200.');
  process.exit(2);
}
const startUrl = /^https?:\/\//i.test(given) ? given : `https://${given}`;
const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
const isSkillPassport = host(startUrl) === host(skillPassportUrl);
const devices = resolveDevices(deviceSpec);

// Links never followed: they log out, change data, or aren't pages.
const SKIP_LINK =
  /\b(log ?out|sign ?out|logoff|delete|remove|unsubscribe|deactivate|cancel|approve|reject|withdraw|archive|checkout|pay|purchase|submit)\b/i;
const SKIP_FILE = /\.(pdf|zip|rar|7z|gz|docx?|xlsx?|pptx?|csv|jpe?g|png|gif|svg|webp|mp4|mp3|mov|exe|dmg|apk)$/i;

const esc = (v: unknown) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  );
const SEV: Record<string, string> = {
  high: '#cf222e',
  medium: '#bc4c00',
  low: '#57606a',
  measured: '#8250df',
  critical: '#cf222e',
  serious: '#bc4c00',
  moderate: '#9a6700',
  minor: '#57606a'
};

// Who the pages are viewed as: logged out, a site test account, or a SkillPassport role.
type Session = {
  who: string;
  /** Log in on the page; resolves to an error message, or '' when logged in. Absent = stay logged out. */
  login?: (page: Page, origin: string) => Promise<string>;
  /** Only check the start page (the logged-out view when accounts are being checked too). */
  startOnly?: boolean;
  secret?: string;
};

type PageResult = {
  who: string;
  device: string;
  path: string;
  url: string;
  title: string;
  status: number | null;
  issues: UiIssue[];
  consoleErrors: string[];
  screenshot: string;
  error?: string;
};

const sessions: Session[] = [];
const notes: string[] = [];
if (isSkillPassport) {
  const configured = (Object.keys(roles) as Role[]).filter(r => credentialsFor(r));
  const wanted = !roleSpec || roleSpec === 'all' ? configured : (roleSpec.split(',').map(r => r.trim()) as Role[]);
  const unknown = wanted.filter(r => !(r in roles));
  if (unknown.length) {
    console.error(`Unknown role(s): ${unknown.join(', ')}. Roles: ${Object.keys(roles).join(', ')}`);
    process.exit(2);
  }
  const missing = wanted.filter(r => !credentialsFor(r));
  if (missing.length) notes.push(`No account in .env for: ${missing.join(', ')} (skipped)`);
  const loginRoles = noLogin ? [] : wanted.filter(r => credentialsFor(r));
  if (loginRoles.length && !authAllowed()) {
    notes.push('Logged-in pages skipped: set ENABLE_AUTH_TESTS=true and HOSTED_TEST_ENV_APPROVED=true to check them');
    loginRoles.length = 0;
  }
  sessions.push({ who: 'public', startOnly: loginRoles.length > 0 });
  for (const role of loginRoles) {
    const c = credentialsFor(role)!;
    sessions.push({
      who: role,
      secret: c.password,
      login: async page => {
        try {
          await skillPassportLogin(page, c.email, c.password);
          return '';
        } catch (e) {
          return (e as Error).message.split('\n')[0];
        }
      }
    });
  }
} else {
  let account: SiteCredentials | undefined;
  try {
    account = noLogin ? undefined : resolveCredentials(startUrl, cliAccount);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(2);
  }
  sessions.push({ who: 'public', startOnly: !!account });
  if (account) {
    const a = account;
    sessions.push({
      who: a.username,
      secret: a.password,
      login: async (page, origin) => {
        const r = await siteLogin(page, origin, a);
        return r.ok ? '' : r.message;
      }
    });
  }
}
const secrets = sessions.map(s => s.secret).filter(Boolean) as string[];
const scrub = (text: string) => secrets.reduce((t, s) => redact(t, { username: '', password: s }), text);

const runId = `UI-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}-${host(startUrl).replace(/[^\w.-]/g, '')}`;
const dir = path.join('artifacts/ui-runs', runId);
await mkdir(dir, { recursive: true });
console.log(`\nUI test ${runId}\n${startUrl} · up to ${maxPages} pages per session · ${devices.map(d => d.id).join(', ')} · ${useAi ? 'measured checks + AI visual review' : 'measured checks only (--no-ai)'}
Viewing as: ${sessions.map(s => s.who + (s.startOnly ? ' (start page)' : '')).join(', ')}${notes.map(n => `\nNote: ${n}`).join('')}
Only test sites you own or are authorized to test. Pages are only viewed; nothing is clicked or submitted apart from logging in.\n`);

const results: PageResult[] = [];
const fixedPaths = pathList
  ? pathList
      .split(',')
      .map(p => p.trim())
      .filter(Boolean)
  : undefined;
// Pages are found once per session (on the first device) and the same ones checked everywhere.
const sessionPaths = new Map<string, string[]>();

for (const device of devices) {
  const engine = { chromium, webkit, firefox }[device.browser];
  const browser = await engine.launch({ headless: !headed });
  try {
    for (const session of sessions) {
      console.log(`=== ${session.who} · ${device.label} ===`);
      const context = await browser.newContext({ ...device.context });
      const page = await context.newPage();
      const consoleErrors: string[] = [];
      page.on('console', m => {
        if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200));
      });
      page.on('pageerror', e => consoleErrors.push(`Uncaught: ${e.message.slice(0, 200)}`));
      try {
        const resp = await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
        const origin = new URL(page.url()).origin;
        if (session.startOnly) {
          results.push(
            await checkPage(
              page,
              session.who,
              device.id,
              new URL(page.url()).pathname,
              consoleErrors,
              resp?.status() ?? null
            )
          );
          await writeReport();
          continue;
        }
        if (session.login) {
          const failed = await session.login(page, origin);
          console.log(`  login ${failed ? `FAILED: ${scrub(failed)}` : 'OK'}`);
          if (failed) {
            results.push({
              who: session.who,
              device: device.id,
              path: '(login)',
              url: page.url(),
              title: '',
              status: null,
              issues: [],
              consoleErrors: [],
              screenshot: '',
              error: `Login failed: ${scrub(failed)}`
            });
            await writeReport();
            continue;
          }
        }
        let paths = fixedPaths ?? sessionPaths.get(session.who);
        if (!paths) {
          paths = await discover(page, origin, maxPages);
          sessionPaths.set(session.who, paths);
        }
        for (const p of paths) {
          const url = new URL(p, origin + '/').href;
          try {
            const r = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
            results.push(await checkPage(page, session.who, device.id, p, consoleErrors, r?.status() ?? null));
          } catch (e) {
            results.push({
              who: session.who,
              device: device.id,
              path: p,
              url,
              title: '',
              status: null,
              issues: [],
              consoleErrors: [],
              screenshot: '',
              error: (e as Error).message.split('\n')[0]
            });
            console.log(`  ${p}: could not load (${(e as Error).message.split('\n')[0]})`);
          }
          await writeReport();
        }
      } finally {
        await context.close().catch(() => {});
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }
}

const report = await writeReport(true);
const measured = results.reduce((n, r) => n + r.issues.filter(i => !i.severity).length, 0);
const aiHigh = results.reduce((n, r) => n + r.issues.filter(i => i.severity === 'high').length, 0);
const aiOther = results.reduce((n, r) => n + r.issues.filter(i => i.severity && i.severity !== 'high').length, 0);
// Low contrast, non-critical accessibility findings and visual changes are reported but don't fail the run.
const failing = results.reduce((n, r) => n + r.issues.filter(isFailing).length, 0);
const a11y = results.reduce((n, r) => n + r.issues.filter(i => i.impact).length, 0);
console.log(
  `\n=== Summary ===\n${results.length} page checks · ${measured} measured problems (${a11y} accessibility) · ${aiHigh} high + ${aiOther} other AI findings · ${failing} failing\nReport: ${path.resolve(report)}`
);
if (autoOpen) openInBrowser(path.resolve(report));
process.exitCode = failing || results.some(r => r.error?.startsWith('Login failed')) ? 1 : 0;

// Breadth-first through the site's own links, starting from the current page.
async function discover(page: Page, origin: string, max: number): Promise<string[]> {
  const start = new URL(page.url());
  const queue = [start.pathname + start.search],
    seen = new Set(queue),
    found: string[] = [];
  while (queue.length && found.length < max) {
    const p = queue.shift()!;
    if (found.length)
      await page
        .goto(new URL(p, origin + '/').href, { waitUntil: 'domcontentloaded', timeout: 45_000 })
        .catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => {});
    // A link that leads somewhere else entirely (e.g. back to the login) isn't a page of its own.
    const here = new URL(page.url());
    if (here.origin !== origin) continue;
    const key = here.pathname + here.search;
    if (!found.includes(key)) found.push(key);
    const links = await page.locator('a[href]').evaluateAll(as =>
      as.map(a => ({
        href: (a as HTMLAnchorElement).href,
        text: ((a as HTMLElement).innerText || a.getAttribute('aria-label') || '').trim()
      }))
    );
    for (const l of links) {
      let u: URL;
      try {
        u = new URL(l.href);
      } catch {
        continue;
      }
      // On SkillPassport, links with query strings are record-specific actions or filters; only plain routes are followed.
      if (isSkillPassport && u.search) continue;
      const next = u.pathname + u.search;
      if (
        u.origin !== origin ||
        seen.has(next) ||
        SKIP_FILE.test(u.pathname) ||
        SKIP_LINK.test(l.text) ||
        SKIP_LINK.test(u.pathname)
      )
        continue;
      seen.add(next);
      queue.push(next);
    }
  }
  console.log(`  Found ${found.length} page(s): ${found.join(', ')}`);
  return found;
}

async function checkPage(
  page: Page,
  who: string,
  device: string,
  label: string,
  consoleErrors: string[],
  status: number | null = null
): Promise<PageResult> {
  consoleErrors.length = 0;
  await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => {});
  const where = `${label} [${who} · ${device}]`;
  const measured = [...(await findUiIssues(page)), ...(await findA11yIssues(page))];
  const ai = useAi ? await reviewWithAi(page, where, measured) : [];
  const issues = [...measured, ...ai];
  await markUiIssues(page, issues);
  const slug = (s: string) =>
    s
      .replace(/[^\w-]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 50);
  const file = `${String(results.length + 1).padStart(3, '0')}-${slug(who) || 'user'}-${device}-${slug(label) || 'home'}.png`;
  await page
    .screenshot({ path: path.join(dir, file), fullPage: true })
    .catch(() => page.screenshot({ path: path.join(dir, file) }));
  await clearUiMarks(page);
  const result: PageResult = {
    who,
    device,
    path: label,
    url: page.url().replace(/[?#].*$/, ''),
    title: await page.title(),
    status,
    issues,
    consoleErrors: consoleErrors.map(scrub),
    screenshot: file
  };
  console.log(
    `  ${label}: ${measured.length} measured, ${ai.length} AI${result.consoleErrors.length ? `, ${result.consoleErrors.length} console errors` : ''}`
  );
  return result;
}

async function writeReport(done = false): Promise<string> {
  await writeFile(
    path.join(dir, 'results.json'),
    JSON.stringify(
      {
        runId,
        startUrl,
        devices: devices.map(d => d.id),
        ai: useAi,
        sessions: sessions.map(s => s.who),
        notes,
        results
      },
      null,
      2
    )
  );
  const count = (pred: (i: UiIssue) => boolean, rs = results) =>
    rs.reduce((n, r) => n + r.issues.filter(pred).length, 0);
  const byKind = results
    .flatMap(r => r.issues)
    .reduce<Record<string, number>>((m, i) => ({ ...m, [i.kind]: (m[i.kind] ?? 0) + 1 }), {});
  const groups = [...new Set(results.map(r => `${r.who}|${r.device}`))];
  const overview =
    groups.length > 1
      ? `<table><tr><th>Viewed as</th><th>Device</th><th>Pages</th><th>Measured</th><th>AI high</th><th>AI other</th></tr>${groups
          .map(g => {
            const [who, device] = g.split('|'),
              rs = results.filter(r => r.who === who && r.device === device);
            const failed = rs.find(r => r.error?.startsWith('Login failed'));
            return `<tr><td><a href="#${esc(g)}">${esc(who)}</a></td><td>${esc(device)}</td><td>${failed ? `<span class="bad">${esc(failed.error)}</span>` : rs.length}</td><td>${count(i => !i.severity, rs)}</td><td>${count(i => i.severity === 'high', rs)}</td><td>${count(i => !!i.severity && i.severity !== 'high', rs)}</td></tr>`;
          })
          .join('')}</table>`
      : '';
  // Problems from shared layout (header, sidebar, badges) show up on every page; list each in full
  // on the first page it appears on, and fold it away on the rest.
  const pagesWith = new Map<string, number>();
  for (const r of results)
    for (const i of r.issues) {
      const k = `${r.who}|${r.device}|${i.key ?? i.message}`;
      pagesWith.set(k, (pagesWith.get(k) ?? 0) + 1);
    }
  const shownOnce = new Set<string>();
  const item = (i: UiIssue, n: number, note = '') =>
    `<li value="${n}"><span class="tag" style="background:${SEV[i.severity ?? i.impact ?? 'measured']}">${esc(i.severity ? `AI ${i.severity}` : i.impact ? `a11y ${i.impact}` : 'measured')}</span> <code>${esc(i.kind)}</code> ${esc(i.message)}${note}</li>`;
  let lastGroup = '';
  const sections = results
    .map((r, idx) => {
      const g = `${r.who}|${r.device}`;
      const heading = g !== lastGroup ? `<h2 class="group" id="${esc(g)}">${esc(r.who)} · ${esc(r.device)}</h2>` : '';
      lastGroup = g;
      const fresh: string[] = [],
        repeated: string[] = [];
      r.issues.forEach((i, n) => {
        const k = `${g}|${i.key ?? i.message}`,
          pages = pagesWith.get(k) ?? 1;
        if (pages > 1 && shownOnce.has(k)) repeated.push(item(i, n + 1));
        else {
          shownOnce.add(k);
          fresh.push(item(i, n + 1, pages > 1 ? ` <span class="muted">(on ${pages} pages)</span>` : ''));
        }
      });
      const list = r.issues.length
        ? `${fresh.length ? `<ol>${fresh.join('')}</ol>` : '<p class="ok">No new problems on this page.</p>'}${repeated.length ? `<details><summary>${repeated.length} problem(s) already listed on an earlier page</summary><ol>${repeated.join('')}</ol></details>` : ''}`
        : '<p class="ok">No problems found.</p>';
      return `${heading}<section><h3>${esc(r.path)} <span class="muted">${esc(r.title)}${r.status ? ` · HTTP ${r.status}` : ''}</span></h3>
<p class="muted"><a href="${esc(r.url)}" target="_blank">${esc(r.url)}</a></p>
${
  r.error
    ? `<p class="bad">${esc(r.error)}</p>`
    : `<div class="row"><a href="${esc(r.screenshot)}" target="_blank"><img src="${esc(r.screenshot)}"${idx < 6 ? '' : ' loading="lazy"'}></a><div>${list}
${
  r.consoleErrors.length
    ? `<details><summary>${r.consoleErrors.length} console error(s)</summary><ul>${r.consoleErrors
        .slice(0, 20)
        .map(e => `<li><code>${esc(e)}</code></li>`)
        .join('')}</ul></details>`
    : ''
}</div></div>`
}</section>`;
    })
    .join('');
  const html = `<!doctype html><meta charset="utf-8"><title>${esc(runId)}</title><style>
body{font:14px/1.5 system-ui,Segoe UI,sans-serif;max-width:1200px;margin:24px auto;padding:0 16px;color:#1f2328}
h1{font-size:22px}h2.group{font-size:18px;margin:36px 0 0;padding:8px 12px;background:#f6f8fa;border-left:4px solid #0969da}
h3{font-size:15px;margin:22px 0 2px;border-top:1px solid #d0d7de;padding-top:12px}
.muted{color:#57606a;font-size:12px;font-weight:400}.ok{color:#1a7f37;font-weight:600}.bad{color:#cf222e;font-weight:600}
.row{display:grid;grid-template-columns:340px 1fr;gap:16px;align-items:start}.row img{width:100%;border:1px solid #d0d7de}
.tag{color:#fff;border-radius:10px;padding:1px 8px;font-size:11px;font-weight:600}ol{margin:0;padding-left:22px}li{margin:3px 0}
table{border-collapse:collapse;margin:8px 0}td,th{border:1px solid #d0d7de;padding:4px 10px;text-align:left}th{background:#f6f8fa}
.stat{display:inline-block;margin-right:18px}@media(max-width:700px){.row{grid-template-columns:1fr}}
</style>
<h1>UI test: <a href="${esc(startUrl)}" target="_blank">${esc(startUrl)}</a></h1>
<p class="muted">${esc(runId)} · ${esc(devices.map(d => d.label).join(', '))} · ${useAi ? 'measured checks + AI visual review' : 'measured checks only'} · viewed as ${esc(sessions.map(s => s.who).join(', '))}${done ? '' : ' · running…'}</p>
${notes.map(n => `<p class="bad">${esc(n)}</p>`).join('')}
<p><span class="stat"><b>${results.length}</b> page checks</span><span class="stat"><b>${count(i => !i.severity)}</b> measured problems</span><span class="stat"><b>${count(i => i.severity === 'high')}</b> high · <b>${count(i => i.severity === 'medium')}</b> medium · <b>${count(i => i.severity === 'low')}</b> low AI findings</span></p>
${overview}
${
  Object.keys(byKind).length
    ? `<p class="muted">${Object.entries(byKind)
        .sort((a, b) => b[1] - a[1])
        .map(([k, n]) => `${esc(k)}: ${n}`)
        .join(' · ')}</p>`
    : ''
}
<p class="muted">Numbers in each list match the orange <b>UI n</b> markers on that screenshot (AI findings have no marker; they say where they are). Click a screenshot for full size.</p>
${sections}`;
  const file = path.join(dir, 'index.html');
  await writeFile(file, html);
  return file;
}

function openInBrowser(file: string) {
  const [cmd, cmdArgs] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '""', file]]
      : process.platform === 'darwin'
        ? ['open', [file]]
        : ['xdg-open', [file]];
  spawn(cmd, cmdArgs, { detached: true, stdio: 'ignore' })
    .on('error', () => {})
    .unref();
}
