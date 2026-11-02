import 'dotenv/config';
import { spawn } from 'node:child_process';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { runPromptTest } from '../prompt/agent.js';
import { resolveDevices } from '../devices.js';
import { roles } from '../roles.js';
import { looksLike, npmOff, recoverFlag } from './npm-flags.js';
import { resolveCredentials, type SiteCredentials } from '../site/login.js';

// Bug hunt: Claude explores a site (or a SkillPassport role) for a set time like a curious tester,
// trying edge cases, and reports every defect it finds. Read-only unless --allow-submit.
//   npm run hunt -- https://example.com --minutes 10
//   npm run hunt -- --skillpassport --role candidate --minutes 10
//   npm run hunt -- example.com --focus "search and filters"
// Options: --minutes N (default HUNT_MINUTES, 10), --role R (SkillPassport), --focus "...",
//   --device, --headed, --no-open, --allow-submit, --site-user/--site-pass/--login-path, --no-login.
// The result is a normal prompt-run report (artifacts/prompt-runs/<id>/report.html): one check per
// experiment, failed checks are the defects. Hunts aren't filed in Jira automatically; use
// npm run jira <run-id> for one you want filed. They can't be saved as reusable tests.

const args = process.argv.slice(2);
const env = (k: string) => process.env[`npm_config_${k}`];
const has = (name: string) => args.includes(`--${name}`);
const skillPassport = has('skillpassport') || env('skillpassport') === 'true';
const headed = has('headed') || env('headed') === 'true';
const autoOpen = !npmOff('open', args);
const allowSubmit = has('allow-submit') || env('allow_submit') === 'true';
const noLogin = npmOff('login', args);
let minutes = Number(env('minutes') || process.env.HUNT_MINUTES || 10);
let role = env('role');
let focus = env('focus');
let deviceSpec = env('device') || 'desktop';
const cliAccount = { user: env('site_user'), pass: env('site_pass'), loginPath: env('login_path') };
const words: string[] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (['--skillpassport', '--headed', '--no-open', '--allow-submit', '--no-login'].includes(a)) continue;
  if (a === '--minutes') {
    minutes = Number(args[++i]);
    continue;
  }
  if (a === '--role') {
    role = args[++i];
    continue;
  }
  if (a === '--focus') {
    focus = args[++i];
    continue;
  }
  if (a === '--device' || a === '--devices') {
    deviceSpec = args[++i];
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
role = recoverFlag(role, 'role', words, looksLike.role);
deviceSpec = recoverFlag(deviceSpec, 'device', words, looksLike.device) ?? 'desktop';
if (env('minutes') === 'true') minutes = Number(recoverFlag('true', 'minutes', words, looksLike.number));
if (!Number.isFinite(minutes) || minutes < 1 || minutes > 60) {
  console.error('--minutes must be between 1 and 60.');
  process.exit(2);
}
const urlWord = words.find(w => /^https?:\/\//i.test(w) || /^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(w));
if (!focus) focus = words.filter(w => w !== urlWord).join(' ') || undefined;
if (!skillPassport && !urlWord) {
  console.error(
    'Usage: npm run hunt -- <url> [--minutes 10] [--focus "..."]   or   npm run hunt -- --skillpassport --role candidate'
  );
  process.exit(2);
}
if (role && !(role in roles)) {
  console.error(`Unknown role "${role}". Roles: ${Object.keys(roles).join(', ')}`);
  process.exit(2);
}
const site = skillPassport ? undefined : /^https?:\/\//i.test(urlWord!) ? urlWord! : `https://${urlWord}`;
let account: SiteCredentials | undefined;
try {
  account = site && !noLogin ? resolveCredentials(site, cliAccount) : undefined;
} catch (e) {
  console.error((e as Error).message);
  process.exit(2);
}
const device = resolveDevices(deviceSpec)[0];

const brief = `BUG HUNT: exploratory testing for about ${minutes} minutes. You are not checking one feature. Explore and try to break things like a curious, careful tester, then report every defect you find.
${role ? `First log in as the "${role}" role with the login tool, then explore what that role can reach.\n` : account ? 'You start logged in with the test account; explore the logged-in area too.\n' : ''}${focus ? `Focus on: ${focus}\n` : ''}
How to explore:
- Visit the main areas reachable from the navigation, one by one, preferring breadth. On each new page: snapshot, check_layout, get_page_errors, and a screenshot.
- In search boxes, filters and form fields, try odd but harmless input WITHOUT submitting forms that change data: empty, a single space, 300 characters of text, unicode and emoji (QA-TEST-ü漢字😀), HTML-looking text (<b>QA-TEST</b>), negative and huge numbers, dates far in the past or future. Watch for crashes, raw error messages, broken layout, and missing or wrong validation.
- Try navigation edge cases: going back to the previous page, reloading a page in the middle of a task (navigate to the same path), opening deep links directly, pressing Escape on dialogs, clicking the same control twice.
- Hover menus and tooltips; try sorting, paging and tabs where they exist.
- Don't repeat the same experiment on many pages.

Reporting: call finish with one check per experiment or finding: passed=true when the app behaved well, passed=false for a defect, with precise evidence (page, what you did, what happened, screenshot name). Status "failed" if you found any defect, "passed" if you found none, "blocked" only if you could not explore at all. The summary lists the defects, most serious first.`;

console.log(`\nBug hunt on ${site ?? 'SkillPassport'}${role ? ` as ${role}` : ''}${account ? ` (test account ${account.username})` : ''} · ${minutes} min · ${device.label} · ${allowSubmit ? 'data changes ALLOWED' : 'read-only'}${focus ? ` · focus: ${focus}` : ''}
Only hunt on sites you own or are authorized to test.\n`);

try {
  const r = await runPromptTest(brief, {
    site,
    headed,
    device: device.id,
    credentials: account,
    mode: 'hunt',
    allowMutations: allowSubmit,
    minutes,
    maxSteps: Math.min(250, Math.round(minutes * 10))
  });
  const defects = r.checks.filter(c => !c.passed);
  console.log(`\n=== ${r.status.toUpperCase()} === ${r.summary}`);
  console.log(`${defects.length} defect(s) in ${r.checks.length} experiment(s):`);
  for (const c of defects) console.log(`  DEFECT  ${c.name} - ${c.evidence}`);
  const report = path.resolve(r.outputDir, 'report.html');
  console.log(
    `\nReport: ${report}\nFile a defect in Jira: npm run jira ${r.runId}   (tokens in/out ${r.usage.input}/${r.usage.output})`
  );
  if (autoOpen) {
    const [cmd, a] =
      process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '""', report]]
        : process.platform === 'darwin'
          ? ['open', [report]]
          : ['xdg-open', [report]];
    spawn(cmd, a, { detached: true, stdio: 'ignore' })
      .on('error', () => {})
      .unref();
  }
  process.exitCode = r.status === 'passed' ? 0 : 1;
} catch (e) {
  if (e instanceof Anthropic.AuthenticationError)
    console.error(
      'The Anthropic API rejected ANTHROPIC_API_KEY (401). Put a valid key in .env (npm run doctor checks it).'
    );
  else console.error((e as Error).message);
  process.exitCode = 1;
}
