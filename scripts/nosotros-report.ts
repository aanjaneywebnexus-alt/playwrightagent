// Generates two PDFs under "report nosotros all testcases/":
//   node ... descriptions   -> Nosotros-All-Test-Cases.pdf  (what each of the 312 tests does)
//   node ... report         -> Nosotros-Test-Run-Report.pdf (results of the latest run)
// HTML is rendered to PDF with the installed Playwright Chromium (no extra dependencies).
import { chromium } from '@playwright/test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'report nosotros all testcases');
const LIST = process.argv[3]; // path to the captured `playwright --list` text (for descriptions)

// One-line purpose for every spec file in tests/nosotros.
const SUMMARIES: Record<string, string> = {
  'api-authz-matrix.spec.ts': 'Authorization matrix: one test per API endpoint, each checking who may reach it — no token (401) plus student, teacher2 (a non-member teacher), teacher (the owner) and admin — against the live rules.',
  'api-contract.spec.ts': 'Response contracts: each readable endpoint, called as a role allowed to use it, must return a 2xx JSON object, not an error envelope, a non-trivial body, and no token/hash; a plaintext password may reach only an admin.',
  'api-login.spec.ts': 'The login endpoint: valid logins per account issue a proper JWT; a wide set of wrong/malformed inputs are all rejected cleanly (a 4xx, never a 2xx, never a 500, never a token).',
  'api-security.spec.ts': 'Authentication and authorization: a token is required; students and teachers are blocked from staff actions; login edge cases; a disabled account is refused then restored.',
  'api-validation.spec.ts': 'Malformed and wrong-typed POST bodies are handled without a server crash, a redirect, a leaked stack trace, or a leaked secret; the API stays healthy afterwards.',
  'api-methods.spec.ts': 'Wrong HTTP methods (aimed at the login endpoint and all-zero resource ids, so nothing real changes) and bad Authorization headers are all rejected.',
  'e2e-journeys.spec.ts': 'Cross-role journeys over the API: all three roles agree on the student↔class↔teacher links, and disabling the student blocks login then re-enabling restores it with the class intact.',
  'regression.spec.ts': 'Fixture and bug guards: the seeded accounts and roles, the student’s single class and code, the teacher’s roster, the Grade "B" saveable-state guard, and enable/disable idempotency.',
  'cross-role-links.spec.ts': 'The main UI cross-role suite (headed): SuperAdmin, teacher and student acting together — disable/enable, assign→submit→grade, messages, announcements, block access, edit profile, login-as, and password changes, each reverted at the end.',
  'cross-role-class-flow.spec.ts': 'End-to-end UI class flow: a teacher creates and renames a QA class, the SuperAdmin sees both updates, the teacher archives it.',
  'cross-role-resilience.spec.ts': 'Cross-role read-only resilience: authorization boundaries and UI recovery without changing data.',
  'teacher.spec.ts': 'Teacher workflow (UI): creates one "QA-AUTO Class <time>", renames and hides it; opens and reads other classes; adds students; does not send messages or open passwords.',
  'teacher-pages.spec.ts': 'Teacher (UI, read-only): every page in the class top menu opens and shows content.',
  'teacher-complex.spec.ts': 'Independent read-only teacher journeys; no class, grade, message or assignment is changed.',
  'teacher-edge.spec.ts': 'Independent read-only teacher edge-state checks.',
  'teacher-adaptive.spec.ts': 'Independent read-only teacher scenarios; nothing is created, submitted, assigned or graded.',
  'superadmin-home-data-browser.spec.ts': 'SuperAdmin Home dashboard and Data Browser (UI): creates one demo "QA-AUTO District <time>" with a school, edits, deactivates and reactivates it, leaving it deactivated; real records are only read.',
  'superadmin-pages.spec.ts': 'SuperAdmin (UI, read-only): content, report and monitoring pages open, lists search/filter, files download.',
  'superadmin-content.spec.ts': 'SuperAdmin simple content lists (UI): each test creates its own "QA-AUTO <time>" record, confirms it lists, edits, verifies, then deletes (rubrics are hidden, as they have no delete).',
  'superadmin-resilience.spec.ts': 'Complex read-only SuperAdmin checks not covered by the CRUD or content suites; no data is changed.',
  'superadmin-complex.spec.ts': 'Independent read-only SuperAdmin journeys; no content or account state is changed.',
  'superadmin-adaptive.spec.ts': 'Independent read-only SuperAdmin scenarios, kept separate from the resilience suite.',
  'book-assignment.spec.ts': 'SuperAdmin book-assignment builder (UI): builds one "QA-AUTO Assignment <time>" with all 15 question types and 2 sub-questions each, rearranges, saves, reopens and compares; earlier QA-AUTO activities are cleaned up at the start.',
  'final-coverage.spec.ts': 'Independent last-mile coverage: content lists, safety logs, support, and mobile admin shells.',
  'stress-readonly.spec.ts': 'Read-only repetition and recovery tests that raise route/reload confidence without changing records.',
  'report-resilience.spec.ts': 'Independent read-only reporting and export resilience cases.',
  'nosotros-regression.spec.ts': 'Consolidated read-only regression smoke cases for the current dev environment.'
};

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function toPdf(html: string, outFile: string, title: string) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  await page.pdf({
    path: outFile,
    format: 'A4',
    printBackground: true,
    margin: { top: '16mm', bottom: '16mm', left: '14mm', right: '14mm' },
    displayHeaderFooter: true,
    headerTemplate: `<div style="font-size:8px;color:#888;width:100%;padding:0 14mm;">${esc(title)}</div>`,
    footerTemplate:
      '<div style="font-size:8px;color:#888;width:100%;padding:0 14mm;text-align:right;">Page <span class="pageNumber"></span> / <span class="totalPages"></span></div>'
  });
  await browser.close();
}

const STYLE = `
  <style>
    :root { --ink:#1a1a2e; --muted:#5b5b6b; --line:#e3e3ec; --accent:#5b2a86; --good:#1a7f45; --bad:#b4232c; --warn:#b26a00; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif; color: var(--ink); font-size: 11px; line-height: 1.45; margin: 0; }
    h1 { font-size: 26px; margin: 0 0 4px; color: var(--accent); }
    h2 { font-size: 15px; margin: 22px 0 6px; padding-bottom: 4px; border-bottom: 2px solid var(--accent); page-break-after: avoid; }
    h3 { font-size: 12px; margin: 12px 0 4px; color: var(--muted); page-break-after: avoid; }
    .sub { color: var(--muted); font-size: 12px; margin: 0 0 14px; }
    table { width: 100%; border-collapse: collapse; margin: 8px 0 14px; }
    th, td { text-align: left; padding: 5px 7px; border-bottom: 1px solid var(--line); vertical-align: top; }
    th { background: #f4f1f8; font-size: 10px; text-transform: uppercase; letter-spacing: .03em; color: var(--muted); }
    td.n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .purpose { color: var(--muted); margin: 2px 0 10px; }
    ol.tests { margin: 4px 0 0; padding-left: 22px; }
    ol.tests li { margin: 3px 0; page-break-inside: avoid; }
    .grp { font-weight: 600; color: var(--accent); margin: 10px 0 2px; }
    .file { page-break-inside: auto; }
    .pill { display: inline-block; padding: 1px 7px; border-radius: 10px; font-size: 10px; font-weight: 600; }
    .pass { background: #e6f4ec; color: var(--good); } .fail { background: #fbe9ea; color: var(--bad); }
    .flaky { background: #fbf1e0; color: var(--warn); } .skip { background: #eee; color: var(--muted); }
    .card { border: 1px solid var(--line); border-radius: 8px; padding: 10px 14px; margin: 6px 0; }
    .big { font-size: 30px; font-weight: 700; }
    .findings li { margin: 5px 0; }
    code { background: #f4f1f8; padding: 1px 4px; border-radius: 3px; font-size: 10px; }
    .note { font-size: 10px; color: var(--muted); }
    .cols { display: flex; gap: 12px; } .cols .card { flex: 1; text-align: center; }
  </style>`;

type Row = { file: string; group: string; title: string };

function parseList(text: string): Row[] {
  const rows: Row[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.includes('›')) continue;
    const parts = line.split('›').map(s => s.trim());
    const loc = parts[1] || '';
    const m = /nosotros[\\/]([a-z0-9-]+\.spec\.ts)/i.exec(loc);
    if (!m) continue;
    const title = parts[parts.length - 1];
    const group = parts.slice(2, -1).join(' › ');
    rows.push({ file: m[1], group, title });
  }
  return rows;
}

function buildDescriptions(rows: Row[]): string {
  const byFile = new Map<string, Row[]>();
  for (const r of rows) (byFile.get(r.file) ?? byFile.set(r.file, []).get(r.file)!).push(r);
  const files = [...byFile.keys()].sort((a, b) => byFile.get(b)!.length - byFile.get(a)!.length);

  const overview = files
    .map(f => `<tr><td>${esc(f)}</td><td class="n">${byFile.get(f)!.length}</td><td>${esc(SUMMARIES[f] ?? '')}</td></tr>`)
    .join('');

  const sections = files
    .map(f => {
      const list = byFile.get(f)!;
      const groups = new Map<string, Row[]>();
      for (const r of list) (groups.get(r.group) ?? groups.set(r.group, []).get(r.group)!).push(r);
      const body = [...groups.entries()]
        .map(([g, items]) => {
          const head = g ? `<div class="grp">${esc(g)}</div>` : '';
          const lis = items.map(it => `<li>${esc(it.title)}</li>`).join('');
          return `${head}<ol class="tests">${lis}</ol>`;
        })
        .join('');
      return `<div class="file"><h2>${esc(f)} <span class="note">— ${list.length} test${list.length === 1 ? '' : 's'}</span></h2>
        <p class="purpose">${esc(SUMMARIES[f] ?? '')}</p>${body}</div>`;
    })
    .join('');

  return `<!doctype html><html><head><meta charset="utf-8">${STYLE}</head><body>
    <h1>Nosotros — All Test Cases</h1>
    <p class="sub">${rows.length} automated test cases across ${files.length} suites · dev.nosotrosonline.com · generated ${new Date().toISOString().slice(0, 10)}</p>
    <p class="note">Each line below is one test case; its title states what it checks. Suites are grouped by file, most tests first.
      API suites (api-*) call the REST API directly; cross-role and the teacher/superadmin suites drive the browser.
      Every test that changes data reverts it, and any password change is written to <code>.env</code> and set back.</p>
    <h2>Overview</h2>
    <table><thead><tr><th>Suite file</th><th class="n">Tests</th><th>What the suite covers</th></tr></thead><tbody>${overview}
      <tr><td><strong>Total</strong></td><td class="n"><strong>${rows.length}</strong></td><td></td></tr></tbody></table>
    ${sections}
    <h2>Findings logged during development</h2>
    <ol class="findings">
      <li><strong>Student can read any user profile</strong> — <code>GET /api/users/:id</code> returns 200 to a student (should be 403); broken object-level authorization. No password is exposed to non-admins.</li>
      <li><strong>Assign endpoint accepts a student</strong> — <code>POST /api/activities/:id/class-assignments</code> answers a student 200 "draft saved" instead of 403, but performs no actual assignment (no escalation).</li>
      <li><strong>Admin user list returns plaintext passwords</strong> — the Data Browser "Show password" feature; only an admin receives it, never a student or teacher.</li>
    </ol></body></html>`;
}

function buildReport(json: any): string {
  type T = { file: string; group: string; title: string; status: string; ms: number; error?: string };
  const tests: T[] = [];
  const walk = (s: any, file: string) => {
    const f = s.file ? path.basename(s.file) : file;
    for (const sp of s.specs ?? []) {
      for (const t of sp.tests ?? []) {
        const results = t.results ?? [];
        const last = results[results.length - 1] ?? {};
        const outcome = t.status || last.status || 'unknown'; // expected/unexpected/flaky/skipped
        const status =
          outcome === 'expected' ? 'passed' : outcome === 'unexpected' ? 'failed' : outcome === 'flaky' ? 'flaky' : outcome;
        tests.push({
          file: f,
          group: (sp.title && sp.title !== sp.titlePath?.slice(-1)[0] ? '' : '') || '',
          title: sp.title,
          status,
          ms: last.duration ?? 0,
          error: (last.error?.message || '').replace(/\u001b\[[0-9;]*m/g, '').split('\n')[0]
        });
      }
    }
    for (const c of s.suites ?? []) walk(c, f);
  };
  for (const s of json.suites ?? []) walk(s, '');
  const n = (st: string) => tests.filter(t => t.status === st).length;
  const passed = n('passed'), failed = n('failed'), flaky = n('flaky'), skipped = n('skipped');
  const byFile = new Map<string, T[]>();
  for (const t of tests) (byFile.get(t.file) ?? byFile.set(t.file, []).get(t.file)!).push(t);
  const fileRows = [...byFile.keys()].sort().map(f => {
    const g = byFile.get(f)!;
    const p = g.filter(t => t.status === 'passed').length;
    const fl = g.filter(t => t.status === 'flaky').length;
    const fa = g.filter(t => t.status === 'failed').length;
    const sk = g.filter(t => t.status === 'skipped').length;
    return `<tr><td>${esc(f)}</td><td class="n">${g.length}</td><td class="n">${p}</td><td class="n">${fa}</td><td class="n">${fl}</td><td class="n">${sk}</td></tr>`;
  }).join('');
  const failures = tests.filter(t => t.status === 'failed');
  const failBlock = failures.length
    ? `<h2>Failures</h2><table><thead><tr><th>Suite</th><th>Test</th><th>Error</th></tr></thead><tbody>${failures
        .map(t => `<tr><td>${esc(t.file)}</td><td>${esc(t.title)}</td><td>${esc(t.error || '')}</td></tr>`)
        .join('')}</tbody></table>`
    : `<h2>Failures</h2><p class="purpose">None — no test failed on its final attempt.</p>`;
  const flakyBlock = flaky
    ? `<h2>Flaky (passed on retry)</h2><ol class="tests">${tests.filter(t => t.status === 'flaky').map(t => `<li>${esc(t.file)} — ${esc(t.title)}</li>`).join('')}</ol>`
    : '';
  const started = json.stats?.startTime ? new Date(json.stats.startTime).toISOString().replace('T', ' ').slice(0, 19) : '';
  const durMin = json.stats?.duration ? (json.stats.duration / 60000).toFixed(1) : '?';
  return `<!doctype html><html><head><meta charset="utf-8">${STYLE}</head><body>
    <h1>Nosotros — Test Run Report</h1>
    <p class="sub">dev.nosotrosonline.com · run started ${esc(started)} · ${durMin} min · desktop-chromium</p>
    <div class="cols">
      <div class="card"><div class="big" style="color:var(--good)">${passed}</div><div class="note">passed</div></div>
      <div class="card"><div class="big" style="color:var(--bad)">${failed}</div><div class="note">failed</div></div>
      <div class="card"><div class="big" style="color:var(--warn)">${flaky}</div><div class="note">flaky</div></div>
      <div class="card"><div class="big" style="color:var(--muted)">${skipped}</div><div class="note">skipped</div></div>
      <div class="card"><div class="big">${tests.length}</div><div class="note">total</div></div>
    </div>
    <h2>By suite</h2>
    <table><thead><tr><th>Suite file</th><th class="n">Tests</th><th class="n">Pass</th><th class="n">Fail</th><th class="n">Flaky</th><th class="n">Skip</th></tr></thead><tbody>${fileRows}</tbody></table>
    ${failBlock}
    ${flakyBlock}
    <p class="note" style="margin-top:18px">Generated from artifacts/test-results.json with the installed Playwright Chromium.</p>
    </body></html>`;
}

(async () => {
  const mode = process.argv[2];
  if (mode === 'descriptions') {
    const rows = parseList(readFileSync(LIST, 'utf8'));
    const html = buildDescriptions(rows);
    writeFileSync(path.join(OUT_DIR, 'Nosotros-All-Test-Cases.html'), html);
    await toPdf(html, path.join(OUT_DIR, 'Nosotros-All-Test-Cases.pdf'), 'Nosotros — All Test Cases');
    console.log('wrote Nosotros-All-Test-Cases.pdf with', rows.length, 'test cases');
  } else if (mode === 'report') {
    const jsonPath = path.join(ROOT, 'artifacts', 'test-results.json');
    if (!existsSync(jsonPath)) throw new Error('artifacts/test-results.json not found — run the tests first.');
    const json = JSON.parse(readFileSync(jsonPath, 'utf8'));
    const html = buildReport(json);
    writeFileSync(path.join(OUT_DIR, 'Nosotros-Test-Run-Report.html'), html);
    await toPdf(html, path.join(OUT_DIR, 'Nosotros-Test-Run-Report.pdf'), 'Nosotros — Test Run Report');
    console.log('wrote Nosotros-Test-Run-Report.pdf');
  } else {
    throw new Error('usage: nosotros-report.ts <descriptions|report> [listFile]');
  }
})();
