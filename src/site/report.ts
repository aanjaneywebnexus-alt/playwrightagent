import { readdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { SiteDigest, SitePlan, TestCase } from './plan.js';
import { formatCost } from '../prompt/models.js';
import { sourceMark } from '../prompt/report.js';
import type { Check } from '../prompt/agent.js';

// HTML views of site test suites (npm run site):
//   artifacts/site-runs/<suite-id>/index.html  - one suite: improved prompt, plan, and each case's verdict
//   artifacts/site-runs/index.html             - every suite, newest first
// Each case links to its full prompt-run report (steps, screenshots, errors).

export const SUITES_DIR = 'artifacts/site-runs';

export type CaseStatus =
  'passed' | 'failed' | 'blocked' | 'incomplete' | 'unverified' | 'skipped' | 'error' | 'pending';
export type CaseResult = {
  testCase: TestCase;
  device: string;
  status: CaseStatus;
  summary: string;
  checks: Check[];
  runId?: string;
  tokens?: { input: number; output: number };
  cost?: number;
  /** Request problems in this case's run, by rating (details in its prompt-run report). */
  requests?: { bug: number; check: number; harmless: number };
};
export type Suite = {
  suiteId: string;
  site: string;
  request: string;
  devices: string[];
  allowSubmit: boolean;
  account?: { username: string; loginOk: boolean; message: string; afterLogin?: SiteDigest };
  /** "e2e" when the cases are end-to-end journeys (--e2e). */
  mode?: 'e2e';
  /** SkillPassport: which roles could log in for planning (screenshots saved as role-<role>.jpg). */
  roles?: { role: string; ok: boolean; message: string; links: number }[];
  startedAt: string;
  finishedAt?: string;
  digest: SiteDigest;
  plan: SitePlan;
  results: CaseResult[];
};

const esc = (v: unknown) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  );
const COLORS: Record<string, string> = {
  passed: '#1a7f37',
  failed: '#cf222e',
  blocked: '#9a6700',
  incomplete: '#57606a',
  unverified: '#bf8700',
  skipped: '#57606a',
  error: '#8250df',
  pending: '#0969da'
};
const badge = (status: string) =>
  `<span class="badge" style="background:${COLORS[status] ?? '#57606a'}">${esc(status.toUpperCase())}</span>`;

const STYLE = `<style>
body{font:14px/1.5 system-ui,Segoe UI,sans-serif;max-width:1150px;margin:24px auto;padding:0 16px;color:#1f2328}
h1{font-size:22px}h2{font-size:17px;margin-top:28px;border-bottom:1px solid #d0d7de;padding-bottom:4px}
.badge{color:#fff;border-radius:12px;padding:2px 10px;font-size:12px;font-weight:600;white-space:nowrap}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #d0d7de;padding:6px 8px;text-align:left;vertical-align:top}
th{background:#f6f8fa}.ok{color:#1a7f37;font-weight:600}.bad{color:#cf222e;font-weight:600}
.box{background:#f6f8fa;border-left:4px solid #0969da;padding:8px 12px;white-space:pre-wrap}
.box.orig{border-left-color:#8c959f}
details{margin:4px 0}summary{cursor:pointer}ol,ul{margin:4px 0;padding-left:20px}
.muted{color:#57606a;font-size:12px}img.shot{max-width:420px;border:1px solid #d0d7de}
</style>`;

export async function writeSuiteReport(s: Suite): Promise<string> {
  const dir = path.join(SUITES_DIR, s.suiteId);
  await writeFile(path.join(dir, 'suite.json'), JSON.stringify(s, null, 2));
  const counts = s.results.reduce<Record<string, number>>((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {});
  const tokens = s.results.reduce(
    (t, r) => ({ input: t.input + (r.tokens?.input ?? 0), output: t.output + (r.tokens?.output ?? 0) }),
    { ...s.plan.usage }
  );
  const cost = (s.plan.cost ?? 0) + s.results.reduce((t, r) => t + (r.cost ?? 0), 0);
  const reqTotal = s.results.reduce(
    (t, r) => ({ bug: t.bug + (r.requests?.bug ?? 0), check: t.check + (r.requests?.check ?? 0) }),
    { bug: 0, check: 0 }
  );
  const rows = s.results
    .map(r => {
      const tc = r.testCase,
        passed = r.checks.filter(c => c.passed).length;
      const checks = r.checks.length
        ? `<ul>${r.checks.map(c => `<li class="${c.passed ? 'ok' : 'bad'}">${c.passed ? 'PASS' : 'FAIL'} <span title="${esc(sourceMark(c.source).label)}">${sourceMark(c.source).icon}</span> <span style="font-weight:400;color:#1f2328">${esc(c.name)}: ${esc(c.evidence)}</span></li>`).join('')}</ul>`
        : '';
      return `<tr><td>${badge(r.status)}</td><td><b>${esc(tc.id)}</b><br><span class="muted">${esc(tc.category)} · ${esc(tc.priority)}${tc.startLoggedIn ? ' · logged in' : ''}${tc.role ? ` · ${tc.role === 'none' ? 'logged out' : `as ${esc(tc.role)}`}` : ''}${s.devices.length > 1 ? ` · ${esc(r.device)}` : ''}</span></td>
<td><b>${esc(tc.title)}</b>
<details><summary>Steps and expected results</summary><p class="muted">Start: ${esc(tc.startPath)}</p><ol>${tc.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol><b>Expected</b><ul>${tc.expected.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details></td>
<td>${esc(r.summary)}${r.checks.length ? `<details><summary>${passed}/${r.checks.length} checks passed</summary>${checks}</details>` : ''}${r.requests && (r.requests.bug || r.requests.check) ? `<p class="muted">Request problems (not part of the verdict): ${r.requests.bug ? `🔴 ${r.requests.bug} likely bug ` : ''}${r.requests.check ? `🟡 ${r.requests.check} to check` : ''}, explained in its report</p>` : ''}</td>
<td>${r.runId ? `<a href="../../prompt-runs/${esc(r.runId)}/report.html">report</a>` : ''}</td></tr>`;
    })
    .join('');
  const d = s.digest;
  const html = `<!doctype html><meta charset="utf-8"><title>${esc(s.suiteId)}</title>${STYLE}
<p><a href="../index.html">&larr; All site test suites</a></p>
<h1>${s.mode === 'e2e' ? 'End-to-end test' : 'Site test'}: <a href="${esc(d.finalUrl)}" target="_blank">${esc(d.finalUrl)}</a></h1>
<p>${Object.entries(counts)
    .map(([k, n]) => `${badge(k)} ${n}`)
    .join(' &nbsp; ')}</p>
<p class="muted">${esc(s.suiteId)} · devices ${esc(s.devices.join(', '))} · data changes ${s.allowSubmit ? 'allowed' : 'not allowed (read-only)'} · ${s.account ? `test account ${esc(s.account.username)}` : 'no test account'} · started ${esc(s.startedAt)}${s.finishedAt ? ` · finished ${esc(s.finishedAt)}` : ' · running…'} · tokens in/out ${tokens.input}/${tokens.output} · <strong>est. cost ${esc(formatCost(cost))}</strong></p>
${reqTotal.bug || reqTotal.check ? `<p>Request problems seen (not part of the verdicts): 🔴 ${reqTotal.bug} likely bug · 🟡 ${reqTotal.check} to check · <a href="../../request-issues/index.html">all request problems across runs</a></p>` : ''}
<h2>Your prompt</h2><div class="box orig">${esc(s.request || '(none: general smoke test)')}</div>
<h2>Improved test objective</h2><div class="box">${esc(s.plan.improvedPrompt)}</div>
${s.plan.assumptions.length ? `<h2>Assumptions</h2><ul>${s.plan.assumptions.map(a => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
<h2>Test cases</h2>
<table><tr><th>Result</th><th>Case</th><th>What it tests</th><th>Outcome</th><th></th></tr>${rows}</table>
<h2>What the site looked like</h2>
<p><img class="shot" src="landing.jpg" alt="Landing page"></p>
<p class="muted">HTTP ${esc(d.httpStatus ?? 'n/a')} · "${esc(d.title)}" · ${d.links.length} same-site links · ${d.forms.length} forms</p>
${d.uiProblems.length ? `<p><b>UI problems on the landing page:</b></p><ul>${d.uiProblems.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
${
  s.roles
    ? `<h2>Roles the plan was based on</h2><table><tr><th>Role</th><th>Login</th><th>Home page</th></tr>${s.roles
        .map(
          r =>
            `<tr><td><b>${esc(r.role)}</b></td><td>${badge(r.ok ? 'passed' : 'failed')} ${esc(r.message)}${r.ok ? ` · ${r.links} links` : ''}</td><td>${r.ok ? `<a href="role-${esc(r.role)}.jpg" target="_blank"><img class="shot" style="max-width:240px" src="role-${esc(r.role)}.jpg" alt="${esc(r.role)} home page"></a>` : ''}</td></tr>`
        )
        .join('')}</table>`
    : ''
}
${
  s.account
    ? `<h2>After logging in</h2><p>${badge(s.account.loginOk ? 'passed' : 'failed')} ${esc(s.account.message)}</p>
${
  s.account.afterLogin
    ? `<p><img class="shot" src="after-login.jpg" alt="First page after login"></p>
<p class="muted">"${esc(s.account.afterLogin.title)}" at ${esc(s.account.afterLogin.finalUrl)} · ${s.account.afterLogin.links.length} same-site links · ${s.account.afterLogin.forms.length} forms</p>
${s.account.afterLogin.uiProblems.length ? `<p><b>UI problems after login:</b></p><ul>${s.account.afterLogin.uiProblems.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}`
    : ''
}`
    : ''
}`;
  const file = path.join(dir, 'index.html');
  await writeFile(file, html);
  await writeSuitesIndex();
  return file;
}

export async function writeSuitesIndex() {
  const suites: Suite[] = [];
  for (const dir of existsSync(SUITES_DIR) ? await readdir(SUITES_DIR) : []) {
    const file = path.join(SUITES_DIR, dir, 'suite.json');
    if (existsSync(file)) suites.push(JSON.parse(await readFile(file, 'utf8')));
  }
  suites.sort((a, b) => b.suiteId.localeCompare(a.suiteId));
  const rows = suites
    .map(s => {
      const c = s.results.reduce<Record<string, number>>((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {});
      return `<tr><td><a href="${esc(s.suiteId)}/index.html">${esc(s.suiteId)}</a></td><td>${esc(s.digest.finalUrl)}</td><td>${esc(s.request.slice(0, 140))}</td><td>${Object.entries(
        c
      )
        .map(([k, n]) => `${badge(k)} ${n}`)
        .join(' ')}</td></tr>`;
    })
    .join('');
  await writeFile(
    path.join(SUITES_DIR, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Site test suites</title>${STYLE}
<h1>Site test suites</h1><table><tr><th>Suite</th><th>Site</th><th>Prompt</th><th>Results</th></tr>${rows}</table>`
  );
}
