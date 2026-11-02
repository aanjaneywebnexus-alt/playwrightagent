import 'dotenv/config';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { productionGuard } from '../config.js';

// Runs a k6 scenario from load/ with .env passed through, enforces the
// approval flags and caps, and writes artifacts/load/<run-id>/ with:
//   dashboard.html  k6's interactive HTML report (charts over time)
//   summary.json    raw k6 end-of-test metrics
//   report.md/json  pass/fail verdict, key numbers, slowest endpoints

export const SCENARIOS = {
  frontend: 'Anonymous visitors loading public pages and JS/CSS bundles',
  api: 'Logged-in users of every role browsing pages (read-only API calls)',
  login: 'Many users logging in at once (POST /auth/login)',
  browser: 'Real Chromium browsers logging in and clicking through pages',
  mixed: 'Visitors + logged-in API users together (add LOAD_INCLUDE_BROWSER=true for browsers)',
  smoke: 'Original single-request reachability check (load/safe-smoke.js)'
} as const;
export const PROFILES = ['smoke', 'load', 'stress', 'spike', 'soak'] as const;
export type Scenario = keyof typeof SCENARIOS;
export type Profile = (typeof PROFILES)[number];

export type LoadOptions = {
  scenario: Scenario;
  profile: Profile;
  vus?: number;
  duration?: string;
  env?: Record<string, string>;
  quiet?: boolean;
};

type Metric = { type?: string; values?: Record<string, number>; thresholds?: Record<string, { ok: boolean }> };
export type LoadResult = {
  runId: string;
  scenario: Scenario;
  profile: Profile;
  status: 'passed' | 'failed' | 'aborted' | 'error';
  exitCode: number;
  maxVus: number;
  requests: number;
  iterations: number;
  rps: number;
  errorRate: number;
  latencyMs: { avg: number; p50: number; p90: number; p95: number; p99: number; max: number };
  checksPassRate: number | null;
  failedThresholds: string[];
  endpoints: Array<{ name: string; p95: number; ok: boolean }>;
  webVitals: Record<string, number>;
  uiTimingsMs: Record<string, number>;
  byDevice: Record<string, Record<string, number>>;
  outputDir: string;
  error?: string;
  jira?: { key: string; url: string; action: 'created' | 'commented'; at: string };
};

/** The site and API a load test would hit (same defaults as load/lib/config.js). */
export function loadTargets(): string[] {
  return [
    process.env.LOAD_BASE_URL || process.env.BASE_URL || 'https://skillpassport.hireacoder.in',
    process.env.LOAD_API_URL || 'https://skillpassportapi.hireacoder.in'
  ];
}

export function loadAllowed(): string | null {
  if (process.env.LOAD_TEST_APPROVED !== 'true' || process.env.HOSTED_TEST_ENV_APPROVED !== 'true') {
    return 'Load testing is disabled: set LOAD_TEST_APPROVED=true and HOSTED_TEST_ENV_APPROVED=true in .env (only for a site you are authorized to load test).';
  }
  for (const target of loadTargets()) {
    const guard = productionGuard(target, 'Load tests');
    if (guard) return guard;
  }
  return null;
}

const DURATION_RE = /^(\d+)(s|m|h)$/;
function seconds(d: string) {
  const m = DURATION_RE.exec(d);
  if (!m) throw new Error(`Invalid duration "${d}" (use e.g. 30s, 5m, 1h)`);
  return Number(m[1]) * { s: 1, m: 60, h: 3600 }[m[2] as 's' | 'm' | 'h'];
}

export async function runLoadTest(opts: LoadOptions): Promise<LoadResult> {
  const blocked = loadAllowed();
  if (blocked) throw new Error(blocked);
  if (!SCENARIOS[opts.scenario])
    throw new Error(`Unknown scenario "${opts.scenario}". Use: ${Object.keys(SCENARIOS).join(', ')}`);
  if (!PROFILES.includes(opts.profile))
    throw new Error(`Unknown profile "${opts.profile}". Use: ${PROFILES.join(', ')}`);

  const maxVus = Math.max(1, Number(process.env.LOAD_MAX_VUS || 50));
  const maxDuration = process.env.LOAD_MAX_DURATION || '1h';
  if (opts.duration && seconds(opts.duration) > seconds(maxDuration)) {
    throw new Error(`Duration ${opts.duration} exceeds LOAD_MAX_DURATION=${maxDuration}.`);
  }
  const vus = opts.vus ? Math.min(opts.vus, maxVus) : undefined;

  const runId = `LOAD-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}-${opts.scenario}-${opts.profile}`;
  const outputDir = path.join('artifacts', 'load', runId);
  await mkdir(outputDir, { recursive: true });

  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    LOAD_PROFILE: opts.profile,
    LOAD_MAX_VUS: String(maxVus),
    ...(vus ? { LOAD_VUS: String(vus) } : {}),
    ...(opts.duration ? { LOAD_DURATION: opts.duration } : {}),
    K6_WEB_DASHBOARD: 'true',
    K6_WEB_DASHBOARD_PORT: '-1',
    K6_WEB_DASHBOARD_EXPORT: path.join(outputDir, 'dashboard.html'),
    K6_NO_USAGE_REPORT: 'true',
    ...(opts.env ?? {})
  };
  if (opts.scenario === 'browser' || env.LOAD_INCLUDE_BROWSER === 'true') {
    // Reuse the Chromium that Playwright already installed.
    env.K6_BROWSER_EXECUTABLE_PATH ||= chromium.executablePath();
    env.K6_BROWSER_HEADLESS ||= 'true';
  }

  const script = opts.scenario === 'smoke' ? 'load/safe-smoke.js' : `load/${opts.scenario}.js`;
  const summaryFile = path.join(outputDir, 'summary.json');
  const args = [
    'run',
    '--summary-export',
    summaryFile,
    '--summary-mode',
    'compact',
    '--summary-trend-stats',
    'avg,min,med,max,p(75),p(90),p(95),p(99)',
    script
  ];

  const result: LoadResult = {
    runId,
    scenario: opts.scenario,
    profile: opts.profile,
    status: 'error',
    exitCode: -1,
    maxVus: 0,
    requests: 0,
    iterations: 0,
    rps: 0,
    errorRate: 0,
    latencyMs: { avg: 0, p50: 0, p90: 0, p95: 0, p99: 0, max: 0 },
    checksPassRate: null,
    failedThresholds: [],
    endpoints: [],
    webVitals: {},
    uiTimingsMs: {},
    byDevice: {},
    outputDir
  };

  const exitCode = await new Promise<number>((resolve, reject) => {
    const child = spawn(process.env.K6_PATH || 'k6', args, {
      env,
      stdio: opts.quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit'
    });
    let tail = '';
    child.stdout?.on('data', d => {
      tail = (tail + d).slice(-4000);
    });
    child.stderr?.on('data', d => {
      tail = (tail + d).slice(-4000);
    });
    child.on('error', e =>
      reject(new Error(`Could not start k6 (${e.message}). Install it: winget install k6 --source winget`))
    );
    child.on('close', code => {
      if (code !== 0 && opts.quiet) result.error = tail.trim().split('\n').slice(-8).join('\n');
      resolve(code ?? -1);
    });
  });
  result.exitCode = exitCode;

  if (existsSync(summaryFile)) {
    const summary = JSON.parse(await readFile(summaryFile, 'utf8')) as { metrics: Record<string, Metric> };
    fillFromSummary(result, summary.metrics);
  }
  // k6 exit codes: 0 ok, 99 thresholds failed, 108 aborted by an abortOnFail threshold.
  result.status = exitCode === 0 ? 'passed' : exitCode === 99 ? 'failed' : exitCode === 108 ? 'aborted' : 'error';
  if (result.status === 'passed' && result.iterations === 0) {
    // k6 exits 0 when no iteration finished (e.g. every one was interrupted); that is not a pass.
    result.status = 'error';
    result.error =
      'No iteration completed, so there are no measurements. The site may be very slow; retry with a longer --duration.';
  }
  if (result.status === 'error' && !result.error) result.error = `k6 exited with code ${exitCode}`;

  await writeFile(path.join(outputDir, 'report.json'), JSON.stringify(result, null, 2));
  await writeFile(path.join(outputDir, 'report.md'), toMarkdown(result));
  return result;
}

function fillFromSummary(r: LoadResult, metrics: Record<string, Metric>) {
  // --summary-export puts values directly on the metric object.
  const v = (name: string) =>
    (metrics[name]?.values ?? (metrics[name] as Record<string, number> | undefined)) as
      Record<string, number> | undefined;
  const dur = v('http_req_duration');
  r.requests = v('http_reqs')?.count ?? 0;
  r.iterations = v('iterations')?.count ?? 0;
  r.rps = round(v('http_reqs')?.rate ?? 0);
  r.errorRate = round(v('http_req_failed')?.value ?? v('http_req_failed')?.rate ?? 0, 4);
  r.maxVus = v('vus_max')?.max ?? v('vus_max')?.value ?? 0;
  if (dur)
    r.latencyMs = {
      avg: round(dur.avg),
      p50: round(dur.med),
      p90: round(dur['p(90)']),
      p95: round(dur['p(95)']),
      p99: round(dur['p(99)'] ?? dur['p(95)']),
      max: round(dur.max)
    };
  const checks = v('checks');
  r.checksPassRate = checks ? round(checks.value ?? checks.rate ?? 0, 4) : null;

  for (const [name, m] of Object.entries(metrics)) {
    for (const [expr, t] of Object.entries(m.thresholds ?? {})) {
      // In --summary-export, thresholds map to `true` when they FAILED.
      const failed = typeof t === 'boolean' ? t : !(t as { ok: boolean }).ok;
      if (failed) r.failedThresholds.push(`${name}: ${expr}`);
    }
    const ep = /^http_req_duration\{name:(.+)\}$/.exec(name);
    if (ep) {
      const vals = (m.values ?? m) as Record<string, number>;
      const failed = Object.values(m.thresholds ?? {}).some(t =>
        typeof t === 'boolean' ? t : !(t as { ok: boolean }).ok
      );
      if (vals['p(95)'] !== undefined) r.endpoints.push({ name: ep[1], p95: round(vals['p(95)']), ok: !failed });
    }
    const dev = /^(ui_page_time|ui_login_time)\{device:([^}]+)\}$/.exec(name);
    if (dev) {
      const vals = (m.values ?? m) as Record<string, number>;
      const label = { ui_page_time: 'page load p95 ms', ui_login_time: 'login p95 ms' }[dev[1]]!;
      const v = vals['p(95)'];
      if (v !== undefined) (r.byDevice[dev[2]] ??= {})[label] = round(v);
    }
    if (name === 'ui_login_time' || name === 'ui_page_time') {
      const vals = (m.values ?? m) as Record<string, number>;
      r.uiTimingsMs[name === 'ui_login_time' ? 'login p95' : 'page load p95'] = round(vals['p(95)']);
    }
    if (name.startsWith('browser_web_vital_') && !name.includes('{')) {
      const vals = (m.values ?? m) as Record<string, number>;
      r.webVitals[name.replace('browser_web_vital_', '')] = round(vals['p(75)'] ?? vals.avg, 3);
    }
  }
  r.endpoints.sort((a, b) => b.p95 - a.p95);
}

const round = (n: number | undefined, d = 1) =>
  n === undefined || Number.isNaN(n) ? 0 : Math.round(n * 10 ** d) / 10 ** d;

export function formatLoadResult(r: LoadResult) {
  const lines = [
    `${r.status.toUpperCase()}: ${r.scenario} / ${r.profile} (peak ${r.maxVus} virtual users)`,
    `Iterations ${r.iterations}, requests ${r.requests} at ${r.rps}/s, error rate ${(r.errorRate * 100).toFixed(2)}%${r.checksPassRate !== null ? `, checks passed ${(r.checksPassRate * 100).toFixed(1)}%` : ''}`,
    `Latency ms: avg ${r.latencyMs.avg}, p50 ${r.latencyMs.p50}, p90 ${r.latencyMs.p90}, p95 ${r.latencyMs.p95}, p99 ${r.latencyMs.p99}, max ${r.latencyMs.max}`
  ];
  if (r.endpoints.length)
    lines.push(
      'Slowest endpoints (p95 ms): ' +
        r.endpoints
          .slice(0, 8)
          .map(e => `${e.name} ${e.p95}${e.ok ? '' : ' [SLOW]'}`)
          .join('; ')
    );
  if (Object.keys(r.uiTimingsMs).length)
    lines.push(
      'Real browser ms: ' +
        Object.entries(r.uiTimingsMs)
          .map(([k, v]) => `${k} ${v}`)
          .join(', ')
    );
  for (const [d, v] of Object.entries(r.byDevice))
    lines.push(
      `  ${d.padEnd(8)} ` +
        Object.entries(v)
          .map(([k, n]) => `${k} ${n}`)
          .join(', ')
    );
  if (Object.keys(r.webVitals).length)
    lines.push(
      'Web vitals p75: ' +
        Object.entries(r.webVitals)
          .map(([k, v]) => `${k.toUpperCase()} ${v}`)
          .join(', ')
    );
  if (r.failedThresholds.length) lines.push('Failed thresholds: ' + r.failedThresholds.join('; '));
  if (r.error) lines.push('Error: ' + r.error);
  return lines.join('\n');
}

function toMarkdown(r: LoadResult) {
  return (
    [
      `# Load test ${r.runId}: ${r.status.toUpperCase()}`,
      '',
      `**Scenario:** ${r.scenario} (${SCENARIOS[r.scenario]})  `,
      `**Profile:** ${r.profile} | peak virtual users ${r.maxVus}`,
      '',
      '| Metric | Value |',
      '|---|---|',
      `| Requests | ${r.requests} (${r.rps}/s) |`,
      `| Error rate | ${(r.errorRate * 100).toFixed(2)}% |`,
      `| Checks passed | ${r.checksPassRate === null ? 'n/a' : (r.checksPassRate * 100).toFixed(1) + '%'} |`,
      `| Latency avg / p50 / p90 | ${r.latencyMs.avg} / ${r.latencyMs.p50} / ${r.latencyMs.p90} ms |`,
      `| Latency p95 / p99 / max | ${r.latencyMs.p95} / ${r.latencyMs.p99} / ${r.latencyMs.max} ms |`,
      ...Object.entries(r.uiTimingsMs).map(([k, v]) => `| Real browser ${k} | ${v} ms |`),
      ...Object.entries(r.webVitals).map(([k, v]) => `| Web vital ${k.toUpperCase()} (p75) | ${v} |`),
      ...Object.entries(r.byDevice).map(
        ([d, v]) =>
          `| Real browser on ${d} | ${Object.entries(v)
            .map(([k, n]) => `${k} ${n}`)
            .join(', ')} |`
      ),
      '',
      '## Endpoints (slowest first, p95 ms)',
      ...(r.endpoints.length ? r.endpoints.map(e => `- ${e.ok ? '' : '**SLOW** '}${e.name}: ${e.p95}`) : ['- n/a']),
      '',
      '## Failed thresholds',
      ...(r.failedThresholds.length ? r.failedThresholds.map(t => `- ${t}`) : ['- none']),
      ...(r.error ? ['', '## Error', '```', r.error, '```'] : []),
      '',
      'Charts over time: open `dashboard.html` in this folder.'
    ].join('\n') + '\n'
  );
}
