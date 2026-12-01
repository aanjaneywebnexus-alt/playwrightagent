#!/usr/bin/env node
// Tier-1 failure triage (no AI, no deps). Reads the Playwright JSON report and, for each failed test,
// prints which test failed, the assertion that failed and where, and the APP SURFACE (endpoint/route +
// HTTP status) it exercises — the black-box "responsible code" we can name without the app's source.
//
// Usage:  node tests/tools/triage-failures.mjs [path/to/test-results.json]
// In CI it also appends the report to $GITHUB_STEP_SUMMARY. Writes artifacts/reports/failure-triage.md.
// Tier 2 (name the actual app files) plugs in where marked, once the Nosotros app repo is available.

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const REPORT = process.argv[2] || 'artifacts/test-results.json';
const OUT = 'artifacts/reports/failure-triage.md';

const stripAnsi = (s = '') => s.replace(/\u001b\[[0-9;]*m/g, '');
const rel = f => String(f || '').replace(/\\/g, '/').replace(/.*\/tests\//, 'tests/');

// Static map: spec file -> the app area and the surface (endpoints/routes) it exercises.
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

// Pull an endpoint/route + HTTP status out of an assertion message, when present.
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

function render(failures, report) {
  if (!failures.length)
    return `## ✅ Nosotros tests — no failures to triage\n\nAll tests passed (${report?.stats?.expected ?? '?'} passed).\n`;
  const L = [];
  L.push(`## ❌ Nosotros test failures — triage (Tier 1, no AI)\n`);
  L.push(`**${failures.length} failing test(s).** Each shows the assertion that failed, where it is, and the app surface (endpoint/route + status) it exercises — the responsible surface we can name without the app's source.\n`);
  failures.forEach((f, i) => {
    const map = SURFACE[f.base] || { area: '(unmapped spec)', surface: '—' };
    // The first non-empty error line is the assertion headline; scan all errors for an endpoint/status.
    const headline = (f.errors[0]?.msg || '').split(/\r?\n/).find(l => l.trim()) || '(no message)';
    let ep = '', status = '';
    for (const e of f.errors) {
      const x = extract(e.msg);
      ep = ep || x.ep;
      status = status || x.status;
    }
    const assertLoc = f.errors[0]?.loc ? `${rel(f.errors[0].loc.file)}:${f.errors[0].loc.line}` : `${f.file}:${f.line}`;
    L.push(`### ${i + 1}. ${map.area} — \`${f.base}\``);
    L.push(`- **Test:** ${f.title}`);
    L.push(`- **Failed (${f.status}):** ${headline}`);
    L.push(`- **At:** \`${assertLoc}\``);
    if (ep || status)
      L.push(`- **Responsible app surface:** ${ep ? `\`${ep}\`` : '(endpoint)'}${status ? ` → returned **${status}**` : ''}`);
    L.push(`- **Area surface:** ${map.surface}`);
    // --- Tier 2 hook: with the Nosotros app repo available, grep it for `ep`/route here and list files. ---
    L.push('');
  });
  L.push(`> Tier 2 (name the actual handler/component file) activates once the Nosotros app repo is connected.`);
  return L.join('\n');
}

function main() {
  if (!existsSync(REPORT)) {
    console.error(`triage: report not found at ${REPORT}`);
    process.exit(0);
  }
  let report;
  try {
    report = JSON.parse(readFileSync(REPORT, 'utf8'));
  } catch (e) {
    console.error(`triage: could not parse ${REPORT}: ${e.message}`);
    process.exit(0);
  }
  const failures = collectFailures(report);
  const md = render(failures, report);
  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, md + '\n');
  console.log(md);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
}

main();
