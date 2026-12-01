#!/usr/bin/env node
// Failure triage (no AI, no deps). Reads the Playwright JSON report and, for each failed test, prints
// which test failed, the assertion + where, and the APP SURFACE (endpoint/route + HTTP status) it hits.
//
// TIER 1 (always): names the responsible surface — works with no app source.
// TIER 2 (optional): if an app repo is provided, greps it for the failing endpoint/route and lists the
//   candidate source file(s). Repo-agnostic — point it at ANY backend/frontend repo:
//     - CLI:    node tests/tools/triage-failures.mjs --app-repo=./app-src
//     - env:    APP_REPO_DIR=./app-src node tests/tools/triage-failures.mjs
//     - config: .triage.json  ->  { "appRepoDir": "./app-src" }
//
// Usage:  node tests/tools/triage-failures.mjs [report.json] [--app-repo=DIR]
// In CI it also appends to $GITHUB_STEP_SUMMARY and writes artifacts/reports/failure-triage.md.

import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const REPORT = args.find(a => !a.startsWith('-')) || 'artifacts/test-results.json';
const argRepo = (args.find(a => a.startsWith('--app-repo=')) || '').split('=')[1];
const OUT = 'artifacts/reports/failure-triage.md';

function appRepoDir() {
  let dir = argRepo || process.env.APP_REPO_DIR || '';
  if (!dir && existsSync('.triage.json')) {
    try { dir = JSON.parse(readFileSync('.triage.json', 'utf8')).appRepoDir || ''; } catch {}
  }
  return dir && existsSync(dir) ? dir : '';
}

const stripAnsi = (s = '') => s.replace(/\u001b\[[0-9;]*m/g, '');
const rel = f => String(f || '').replace(/\\/g, '/').replace(/.*\/tests\//, 'tests/');

// Static map: spec file -> app area + the surface (endpoints/routes) it exercises.
const SURFACE = {
  'login-health.spec.ts': { area: 'Auth / login', surface: 'POST /api/auth/login; role-home routes (/home, /teacher/home, /student/home)' },
  'login-regression.spec.ts': { area: 'Auth / login', surface: 'POST /api/auth/login; role-home routes' },
  'regression.spec.ts': { area: 'Core pages (SuperAdmin)', surface: 'SuperAdmin console routes render without error' },
  'nosotros-regression.spec.ts': { area: 'Core pages (SuperAdmin)', surface: 'SuperAdmin management routes render without error' },
  'e2e-journeys.spec.ts': { area: 'End-to-end journeys', surface: 'multi-step teacher/student UI + API flows' },
  'da-api-scope.spec.ts': { area: 'District Admin API scope', surface: '/api/users, /api/organizations/districts, /api/classes/:id/*' },
  'da-dashboard.spec.ts': { area: 'District Admin dashboard', surface: '/home dashboard (KPI tiles, sidebar modules)' },
  'da-escalation-demo.spec.ts': { area: 'District Admin writes', surface: 'PUT/POST /api/users, POST /api/organizations/districts, book-group assignment' },
  'api-write-authz.spec.ts': { area: 'API write authorization', surface: 'PUT /api/users/:id; POST /api/organizations/districts; POST /api/users; DELETE /api/activities/book-assignment/:id' },
  'class-isolation-demo.spec.ts': { area: 'Class data isolation', surface: '/api/student-activity/class/:id, /api/activities/assigned/student, /api/classes/:id/gradebook/*' },
  'api-security.spec.ts': { area: 'API auth/authz', surface: '/api/auth/login, /api/users, /api/activities/*' },
  'api-vuln-scan.spec.ts': { area: 'API vulnerability scan', surface: 'BOLA / mass-assignment / CORS / JWT on /api/users, /api/auth/login' },
  'api-error-hygiene.spec.ts': { area: 'API error hygiene', surface: '/api/organizations/districts/:id, /api/activities/assigned/teacher, /api/admin-dashboard/*' },
  'api-hardening.spec.ts': { area: 'API hardening', surface: '/api/users CORS; /login response headers (HSTS/frame/sniff)' },
  'api-authz-matrix.spec.ts': { area: 'API read authorization', surface: 'GET endpoints catalogued in api-endpoints.ts' },
  'da-api-authz.spec.ts': { area: 'District Admin API authz', surface: 'DA endpoints in da-endpoints.ts; /api/admin-dashboard/account-expiry' },
  'data-leak.spec.ts': { area: 'BOLA / data leakage', surface: 'GET /api/users/:id cross-user reads' },
  'upload-abuse-demo.spec.ts': { area: 'File upload (presign)', surface: 'POST /api/uploads/files/presign (module allow-list, mime/size, role scoping)' }
};

function extract(msg) {
  const status =
    (msg.match(/\b(?:got|HTTP|status)[^0-9]{0,6}([1-5]\d\d)\b/i) || msg.match(/\((?:got\s*)?([1-5]\d\d)\)/) || msg.match(/\b([45]\d\d)\b/) || [])[1] || '';
  const ep =
    (msg.match(/\b(?:GET|POST|PUT|DELETE|PATCH)\s+\/[\w/:{}().?=&-]+/i) ||
      msg.match(/\/api\/[\w/:{}().?=&-]+/) ||
      msg.match(/\/[a-z][\w-]*\/[\w/:{}().-]+/i) ||
      [])[0] || '';
  return { status, ep };
}

function collectFailures(report) {
  const out = [];
  (function walk(s) {
    for (const su of s.suites || []) {
      for (const sp of su.specs || []) {
        for (const t of sp.tests || []) {
          const bad = (t.results || []).find(r => ['failed', 'timedOut', 'interrupted'].includes(r.status));
          if (bad)
            out.push({
              file: rel(sp.file),
              base: path.basename(String(sp.file || '')),
              line: sp.line,
              title: sp.title || t.title,
              status: bad.status,
              errors: (bad.errors || []).map(e => ({ msg: stripAnsi(e.message || ''), loc: e.location }))
            });
        }
      }
      walk(su);
    }
  })(report);
  return out;
}

// ---- Tier 2: search an arbitrary app repo for the failing surface -------------------------------
const CODE_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rb', '.java', '.php', '.cs', '.kt', '.rs', '.sql', '.graphql', '.yml', '.yaml']);
const SKIP_DIR = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', 'coverage', 'vendor', '.venv', '__pycache__', 'target', '.turbo', '.cache']);

function termsFrom(ep, surface) {
  const t = new Set();
  const clean = s => s.replace(/\?.*$/, '').replace(/^(GET|POST|PUT|DELETE|PATCH)\s+/i, '').replace(/^\/?api\//, '').replace(/^\//, '');
  const add = p => {
    if (!p) return;
    const segs = clean(p).split('/').filter(x => x && !/^:|\{|\}/.test(x));
    for (let i = 0; i < segs.length; i++) t.add(segs.slice(i).join('/'));
    segs.forEach(s => s.length > 3 && t.add(s));
  };
  add(ep);
  for (const m of String(surface || '').matchAll(/\/[\w/:{}-]+/g)) add(m[0]);
  return [...t].filter(x => x.length >= 4).sort((a, b) => b.length - a.length).slice(0, 10);
}

function walkFiles(dir, acc, budget) {
  if (acc.count >= budget) return;
  let entries = [];
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (acc.count >= budget) return;
    if (e.isDirectory()) { if (!SKIP_DIR.has(e.name) && !e.name.startsWith('.')) walkFiles(path.join(dir, e.name), acc, budget); }
    else if (CODE_EXT.has(path.extname(e.name))) {
      const fp = path.join(dir, e.name);
      try { if (statSync(fp).size <= 512 * 1024) { acc.files.push(fp); acc.count++; } } catch {}
    }
  }
}

function searchRepo(repoDir, terms) {
  if (!terms.length) return [];
  const acc = { files: [], count: 0 };
  walkFiles(repoDir, acc, 8000);
  const scored = [];
  for (const fp of acc.files) {
    let text = '';
    try { text = readFileSync(fp, 'utf8'); } catch { continue; }
    const low = text.toLowerCase();
    let best = null;
    for (const term of terms) { // terms are longest-first; first hit is the strongest
      const idx = low.indexOf(term.toLowerCase());
      if (idx >= 0) { best = { term, line: text.slice(0, idx).split('\n').length }; break; }
    }
    if (best) scored.push({ file: path.relative(repoDir, fp).replace(/\\/g, '/'), line: best.line, term: best.term, score: best.term.length });
  }
  scored.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
  return scored.slice(0, 5);
}

function render(failures, report, repoDir) {
  if (!failures.length)
    return `## ✅ Nosotros tests — no failures to triage\n\nAll tests passed (${report?.stats?.expected ?? '?'} passed).\n`;
  const L = [];
  L.push(`## ❌ Nosotros test failures — triage${repoDir ? ' (Tier 2: app repo connected)' : ' (Tier 1, no AI)'}\n`);
  L.push(`**${failures.length} failing test(s).** Each shows the assertion that failed, where it is, the app surface (endpoint/route + status) it exercises${repoDir ? ', and candidate source files from the connected app repo' : ''}.\n`);
  failures.forEach((f, i) => {
    const map = SURFACE[f.base] || { area: '(unmapped spec)', surface: '—' };
    const headline = (f.errors[0]?.msg || '').split(/\r?\n/).find(l => l.trim()) || '(no message)';
    let ep = '', status = '';
    for (const e of f.errors) { const x = extract(e.msg); ep = ep || x.ep; status = status || x.status; }
    const assertLoc = f.errors[0]?.loc ? `${rel(f.errors[0].loc.file)}:${f.errors[0].loc.line}` : `${f.file}:${f.line}`;
    L.push(`### ${i + 1}. ${map.area} — \`${f.base}\``);
    L.push(`- **Test:** ${f.title}`);
    L.push(`- **Failed (${f.status}):** ${headline}`);
    L.push(`- **At:** \`${assertLoc}\``);
    if (ep || status) L.push(`- **Responsible app surface:** ${ep ? `\`${ep}\`` : '(endpoint)'}${status ? ` → returned **${status}**` : ''}`);
    L.push(`- **Area surface:** ${map.surface}`);
    if (repoDir) {
      const hits = searchRepo(repoDir, termsFrom(ep, map.surface));
      if (hits.length) {
        L.push(`- **Candidate files in app repo:**`);
        for (const h of hits) L.push(`    - \`${h.file}:${h.line}\` _(matched "${h.term}")_`);
      } else L.push(`- **Candidate files in app repo:** _(no match for the surface terms)_`);
    }
    L.push('');
  });
  if (!repoDir) L.push(`> Connect an app repo for file-level attribution: set APP_REPO_DIR (or --app-repo=DIR, or .triage.json).`);
  return L.join('\n');
}

function main() {
  if (!existsSync(REPORT)) { console.error(`triage: report not found at ${REPORT}`); process.exit(0); }
  let report;
  try { report = JSON.parse(readFileSync(REPORT, 'utf8')); } catch (e) { console.error(`triage: could not parse ${REPORT}: ${e.message}`); process.exit(0); }
  const repoDir = appRepoDir();
  const md = render(collectFailures(report), report, repoDir);
  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, md + '\n');
  console.log(md);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
}

main();
