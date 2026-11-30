import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { runPromptTest } from '../prompt/agent.js';
import { resolveDevices } from '../devices.js';
import { exploreSite, exploreRoles, planTests, casePrompt, type RoleView } from '../site/plan.js';
import { writeSuiteReport, SUITES_DIR, type CaseResult, type Suite } from '../site/report.js';
import { accountKey, hasAccount, resolveCredentials, type SiteCredentials } from '../site/login.js';
import { authAllowed } from '../config.js';
import { credentialsFor, roles, type Role } from '../roles.js';
import { formatCost } from '../prompt/models.js';
import { looksLike, npmOff, recoverFlag } from './npm-flags.js';
import { ratingCounts } from '../prompt/requests.js';
import { autoSave, autoSaveOn } from './auto-save.js';

// Test any website from a short prompt:
//   npm run site -- https://example.com "check the search and the contact form"
//   npm run site -- example.com --file prompts/my-site.txt
// It looks at the site, rewrites the prompt into a precise test objective, writes
// several test cases, runs each one in a real browser, and opens a suite report.
// Options:
//   --cases N          most test cases to write (default 6, SITE_MAX_CASES)
//   --plan-only        stop after writing the plan (review it before spending on runs)
//   --allow-submit     let tests submit forms / change data (only on sites you own or test)
//   --device phone|tablet|laptop|desktop|all|...   (comma-separate several)
//   --headed           watch the browser
//   --no-open          don't open the report afterwards
//   --no-save          don't save passed cases as tests (see src/cli/auto-save.ts)
// Test account (the password is filled in by code and never shown to the AI):
//   --site-user NAME --site-pass SECRET [--login-path /login]
//   or in .env: SITE_URL, SITE_USERNAME, SITE_PASSWORD, SITE_LOGIN_PATH (used only on SITE_URL's site;
//   with SITE_URL set, the URL argument can be left out). --no-login ignores the account.
//   --account NAME uses another account for the same site: SITE_USERNAME_NAME / SITE_PASSWORD_NAME
//   in .env (e.g. --account superadmin). Tests saved from the run log in with that account too.
// SkillPassport (the configured BASE_URL, or just the word "skillpassport"):
//   npm run site:skillpassport -- "test UI"
//   It logs in as every role with an account in .env, plans cases across the roles, and runs
//   each case as its role. --roles candidate,superAdmin limits the roles.
// End-to-end journeys (any site): --e2e follows links to more pages before planning and plans a
// few complete user journeys (default 4, up to 80 turns each) instead of isolated checks. Add
//   --allow-submit to run them through their submits (sites you own or test only).
// Only test sites you own or are authorized to test. Read-only by default.

const args = process.argv.slice(2);
const env = (k: string) => process.env[`npm_config_${k}`];
// npm in PowerShell turns --flags into npm_config_* variables instead of passing them.
const flag = (name: string) => args.includes(`--${name}`) || env(name.replace(/-/g, '_')) === 'true';
const headed = flag('headed');
const planOnly = flag('plan-only');
const allowSubmit = flag('allow-submit');
const e2e = flag('e2e');
const autoOpen = !npmOff('open', args);
const save = autoSaveOn(args);
// Journeys are longer, so e2e mode plans fewer of them and gives each more turns.
let maxCases = Number(env('cases') || (e2e ? process.env.SITE_E2E_MAX_CASES || 4 : process.env.SITE_MAX_CASES || 6));
const e2eSteps = Number(process.env.SITE_E2E_MAX_STEPS || 80);
const e2ePages = Number(process.env.SITE_E2E_PAGES || 8);
let deviceSpec = env('device') || 'desktop';
// npm turns --no-login into npm_config_login=false.
const noLogin = npmOff('login', args);
const cliAccount = {
  user: env('site_user'),
  pass: env('site_pass'),
  loginPath: env('login_path'),
  account: env('account')
};
let roleSpec = env('roles');
const files: string[] = [];
const words: string[] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (['--headed', '--plan-only', '--allow-submit', '--no-open', '--no-save', '--no-login', '--e2e'].includes(a))
    continue;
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
  if (a === '--account') {
    cliAccount.account = args[++i];
    continue;
  }
  if (a === '--cases') {
    maxCases = Number(args[++i]);
    continue;
  }
  if (a === '--device' || a === '--devices') {
    deviceSpec = args[++i];
    continue;
  }
  if (a === '--file') {
    files.push(args[++i]);
    continue;
  }
  words.push(a);
}
if (env('file') && existsSync(env('file')!)) files.push(env('file')!);
// PowerShell: npm may have left these as "true" with the value among the loose words.
roleSpec = recoverFlag(roleSpec, 'roles', words, looksLike.roles);
deviceSpec = recoverFlag(deviceSpec, 'device', words, looksLike.device) ?? 'desktop';
if (env('cases') === 'true') maxCases = Number(recoverFlag('true', 'cases', words, looksLike.number));
cliAccount.account = recoverFlag(cliAccount.account, 'account', words, hasAccount);
if (cliAccount.account !== undefined) {
  if (cliAccount.user || cliAccount.pass) {
    console.error('Use either --account or --site-user/--site-pass, not both.');
    process.exit(2);
  }
  if (!hasAccount(cliAccount.account)) {
    const k = accountKey(cliAccount.account) || 'NAME';
    console.error(
      `No account "${cliAccount.account}" in .env. Add SITE_USERNAME_${k} and SITE_PASSWORD_${k} (and SITE_LOGIN_PATH_${k} if it logs in on another page).`
    );
    process.exit(2);
  }
}

// The first argument that looks like a URL or domain (or the word "skillpassport") is the site,
// else SITE_URL from .env; the rest is the prompt.
const skillpassportUrl = (
  process.env.WORKFLOW_BASE_URL ||
  process.env.BASE_URL ||
  'https://skillpassport.hireacoder.in'
).replace(/\/$/, '');
const urlIndex = words.findIndex(
  w => /^skillpassport$/i.test(w) || /^https?:\/\//i.test(w) || /^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(w)
);
const given =
  urlIndex >= 0 ? words[urlIndex].replace(/^skillpassport$/i, skillpassportUrl) : process.env.SITE_URL?.trim();
if (!given) {
  console.error(
    'Usage: npm run site -- <url> "what to test"   (e.g. npm run site -- https://example.com "check the contact form")\nOr set SITE_URL in .env and run: npm run site -- "what to test"\nFor SkillPassport: npm run site:skillpassport -- "what to test"'
  );
  process.exit(2);
}
const url = /^https?:\/\//i.test(given) ? given : `https://${given}`;
const rest = words.filter((_, i) => i !== urlIndex);
const isSkillPassport = new URL(url).hostname === new URL(skillpassportUrl).hostname;

// SkillPassport: role accounts from .env instead of a single site account.
let roleList: Role[] = [];
if (isSkillPassport && !noLogin) {
  const all = Object.keys(roles) as Role[];
  const asked =
    !roleSpec || roleSpec === 'all'
      ? all
      : (roleSpec
          .split(',')
          .map(s => s.trim())
          .filter(Boolean) as Role[]);
  const unknown = asked.filter(r => !all.includes(r));
  if (unknown.length) {
    console.error(`Unknown role(s): ${unknown.join(', ')}. Use: ${all.join(', ')}, or all.`);
    process.exit(2);
  }
  roleList = asked.filter(r => credentialsFor(r));
  if (!authAllowed()) {
    console.log(
      'Logins are disabled (set ENABLE_AUTH_TESTS=true and HOSTED_TEST_ENV_APPROVED=true in .env), so only public pages will be tested.\n'
    );
    roleList = [];
  }
}
let account: SiteCredentials | undefined;
try {
  account = noLogin || isSkillPassport ? undefined : resolveCredentials(url, cliAccount);
} catch (e) {
  console.error((e as Error).message);
  process.exit(2);
}
// A named account was asked for: don't quietly carry on logged out.
if (cliAccount.account && !account && !noLogin) {
  console.error(
    isSkillPassport
      ? '--account is for other sites; SkillPassport uses its role accounts (--roles).'
      : `The "${cliAccount.account}" account in .env belongs to another site (SITE_URL_${accountKey(cliAccount.account)} or SITE_URL), not ${url}.`
  );
  process.exit(2);
}
const promptParts: string[] = [];
for (const f of [...new Set(files)]) promptParts.push((await readFile(f, 'utf8')).trim());
for (const w of rest)
  promptParts.push(/\.(txt|md)$/i.test(w) && existsSync(w) ? (await readFile(w, 'utf8')).trim() : w);
const request = promptParts.join(' ').trim();
if (!Number.isInteger(maxCases) || maxCases < 1 || maxCases > 30) {
  console.error('--cases must be a whole number from 1 to 30.');
  process.exit(2);
}
const devices = resolveDevices(deviceSpec);

const host = new URL(url).hostname.replace(/^www\./, '').replace(/[^\w.-]/g, '');
const suiteId = `SITE-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}-${host}`;
const dir = path.join(SUITES_DIR, suiteId);
await mkdir(dir, { recursive: true });

console.log(
  `\nSite test ${suiteId}${e2e ? ' (end-to-end journeys)' : ''}\nOnly test sites you own or are authorized to test. ${allowSubmit ? 'Data changes ALLOWED (--allow-submit).' : `Read-only: forms are not submitted.${e2e ? ' Journeys stop before each submit; add --allow-submit on a site you own to run them through.' : ''}`}\n`
);

console.log(
  `1/3 Looking at ${url}${account ? ` (test account: ${account.username})` : ''}${e2e ? `, following links to ${e2ePages} more pages` : ''} ...`
);
const { digest, screenshot, login, pages } = await exploreSite(url, devices[0].id, account, e2e ? e2ePages : 0);
if (pages?.length || login?.pages?.length)
  console.log(
    `    Found ${pages?.length ?? 0} more public pages${login?.pages ? ` and ${login.pages.length} behind the login` : ''}.`
  );
await writeFile(path.join(dir, 'landing.jpg'), screenshot);
if (login?.screenshot) await writeFile(path.join(dir, 'after-login.jpg'), login.screenshot);
console.log(
  `    "${digest.title}" (HTTP ${digest.httpStatus ?? 'n/a'}) at ${digest.finalUrl}: ${digest.links.length} links, ${digest.forms.length} forms, ${digest.uiProblems.length} UI problems`
);
if (login)
  console.log(
    `    Login ${login.ok ? 'OK' : 'FAILED'}: ${login.message}${login.ok ? '' : '\n    Cases will only cover public pages. Check the credentials, or set the login page with --login-path / SITE_LOGIN_PATH.'}`
  );
let roleViews: RoleView[] = [];
if (roleList.length) {
  console.log(`    Logging in as ${roleList.length} role(s) to see their home pages ...`);
  // Fewer deeper pages per role than for a single site: there are several roles.
  roleViews = await exploreRoles(url, roleList, devices[0].id, e2e ? Math.ceil(e2ePages / 2) : 0);
  for (const v of roleViews) {
    if (v.screenshot) await writeFile(path.join(dir, `role-${v.role}.jpg`), v.screenshot);
    console.log(
      `    ${v.ok ? 'OK    ' : 'FAILED'} ${v.role}: ${v.message}${v.digest ? ` (${v.digest.links.length} links${v.pages ? `, ${v.pages.length} pages explored` : ''})` : ''}`
    );
  }
}

console.log(`\n2/3 Planning (up to ${maxCases} test cases) ...`);
const plan = await planTests(request, digest, screenshot, {
  maxCases,
  allowSubmit,
  device: devices[0].id,
  login,
  roleViews,
  e2e,
  pages
}).catch(e => {
  if (e instanceof Anthropic.AuthenticationError) {
    console.error(
      '\nThe Anthropic API rejected ANTHROPIC_API_KEY (401). Put a valid key from https://console.anthropic.com/settings/keys in .env.'
    );
    process.exit(1);
  }
  throw e;
});
console.log(`\nImproved test objective:\n  ${plan.improvedPrompt.replace(/\n/g, '\n  ')}\n`);
for (const tc of plan.testCases)
  console.log(
    `  ${tc.id} [${tc.priority}]${tc.startLoggedIn ? ' (logged in)' : ''}${tc.role && tc.role !== 'none' ? ` (as ${tc.role})` : ''} ${tc.title}${tc.needsDataChange && !allowSubmit ? '  (needs data changes: will be skipped)' : ''}`
  );

const suite: Suite = {
  suiteId,
  site: digest.origin,
  request,
  devices: devices.map(d => d.id),
  allowSubmit,
  // The username and login outcome only; the password is never written anywhere.
  ...(account && login
    ? { account: { username: account.username, loginOk: login.ok, message: login.message, afterLogin: login.digest } }
    : {}),
  ...(roleViews.length
    ? {
        roles: roleViews.map(({ role, ok, message, digest }) => ({
          role,
          ok,
          message,
          links: digest?.links.length ?? 0
        }))
      }
    : {}),
  startedAt: new Date().toISOString(),
  digest,
  plan,
  ...(e2e ? { mode: 'e2e' as const } : {}),
  results: devices.flatMap(d =>
    plan.testCases.map(tc => ({ testCase: tc, device: d.id, status: 'pending' as const, summary: '', checks: [] }))
  )
};
await writeFile(path.join(dir, 'plan.json'), JSON.stringify(plan, null, 2));
let report = await writeSuiteReport(suite);

if (planOnly) {
  for (const r of suite.results) {
    r.status = 'skipped';
    r.summary = 'Not run (--plan-only).';
  }
  suite.finishedAt = new Date().toISOString();
  report = await writeSuiteReport(suite);
  console.log(`\nPlan only. Report: ${path.resolve(report)}`);
  if (autoOpen) openInBrowser(path.resolve(report));
  process.exit(0);
}

console.log(`\n3/3 Running ${suite.results.length} test case run(s) ...`);
for (const r of suite.results as CaseResult[]) {
  const tc = r.testCase;
  if (tc.needsDataChange && !allowSubmit) {
    r.status = 'skipped';
    r.summary = 'Needs data changes (submitting or creating something). Rerun with --allow-submit on a site you own.';
    await writeSuiteReport(suite);
    continue;
  }
  console.log(`\n>>> ${tc.id} [${r.device}] ${tc.title}`);
  try {
    const role = tc.role && tc.role !== 'none' ? (tc.role as Role) : undefined;
    const run = await runPromptTest(casePrompt(plan, tc, e2e), {
      site: digest.origin,
      allowMutations: allowSubmit,
      device: r.device,
      headed,
      suite: suiteId,
      credentials: account,
      startLoggedIn: tc.startLoggedIn,
      role,
      ...(e2e ? { maxSteps: e2eSteps } : {}),
      // A role case starts on that role's home page unless the plan names a page.
      startPath: role && tc.startPath === '/' ? undefined : tc.startPath
    });
    Object.assign(r, {
      status: run.status,
      summary: run.summary,
      checks: run.checks,
      runId: run.runId,
      tokens: { input: run.usage.input, output: run.usage.output },
      cost: run.cost,
      requests: ratingCounts(run.requestIssues ?? [])
    });
    if (save) await autoSave(run, tc.title);
  } catch (e) {
    r.status = 'error';
    r.summary = (e as Error).message.split('\n')[0];
  }
  console.log(`=== ${r.status.toUpperCase()} === ${r.summary}`);
  await writeSuiteReport(suite);
}

suite.finishedAt = new Date().toISOString();
report = await writeSuiteReport(suite);
console.log('\n=== Summary ===');
for (const r of suite.results) {
  const passed = r.checks.filter(c => c.passed).length;
  console.log(
    `${r.status.toUpperCase().padEnd(10)} ${r.testCase.id.padEnd(6)} ${r.device.padEnd(8)} ${`${passed}/${r.checks.length} checks`.padEnd(12)} ${r.testCase.title.slice(0, 70)}`
  );
}
const total = (plan.cost ?? 0) + suite.results.reduce((t, r) => t + (r.cost ?? 0), 0);
console.log(
  `\nEstimated cost: ${formatCost(total)} (plan ${formatCost(plan.cost)} + ${suite.results.filter(r => r.runId).length} case runs)`
);
console.log(`Report: ${path.resolve(report)}`);
if (autoOpen) openInBrowser(path.resolve(report));
process.exitCode = suite.results.some(r => ['failed', 'error', 'incomplete', 'unverified'].includes(r.status)) ? 1 : 0;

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
