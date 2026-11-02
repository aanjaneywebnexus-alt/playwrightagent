import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { PromptRunResult } from './agent.js';
import {
  groupFailures,
  kindOf,
  parseLegacy,
  RATING_MARK,
  type Rating,
  type RequestFailure,
  type RequestIssue
} from './requests.js';

// ======================================================
// RUNNING LIST OF REQUEST PROBLEMS (artifacts/request-issues/)
// Every distinct failed request (same request, same outcome) seen in any prompt run, with when it
// was first and last seen, in how many runs, on which pages, and its Jira ticket. Updated after
// every run (idempotent: recording the same run twice changes nothing). A problem not seen in the
// latest run on its site is marked "not seen since", so fixes show up. npm run clean keeps it.
// ======================================================

export const REGISTER_DIR = 'artifacts/request-issues';
const REGISTER_FILE = path.join(REGISTER_DIR, 'register.json');
const RUNS_DIR = 'artifacts/prompt-runs';

type Seen = { runId: string; at: string };
export type RegisterEntry = Omit<RequestIssue, 'count' | 'steps'> & {
  site: string;
  firstSeen: Seen;
  lastSeen: Seen;
  /** Occurrences per run, so recording a run again doesn't double-count. */
  runCounts: Record<string, number>;
  jira?: string;
};
type Register = { entries: Record<string, RegisterEntry>; sites: Record<string, Seen> };

const esc = (v: unknown) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  );
const RATING_ORDER: Record<Rating, number> = { bug: 0, check: 1, harmless: 2 };

/** PROMPT-20261028113708-... -> 2026-10-28T11:37:08Z (run ids carry their UTC start time). */
function runTime(runId: string): string {
  const m = /-(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})-/.exec(runId);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : new Date().toISOString();
}

/** The run's issues; runs saved before explanations existed are explained from their raw list (no re-check). */
export function issuesOf(run: PromptRunResult): RequestIssue[] {
  if (run.requestIssues) return run.requestIssues;
  const failures = (run.failedRequests ?? []).map(parseLegacy).filter((f): f is RequestFailure => !!f);
  return groupFailures(failures).map(({ fullUrl, ...i }) => i);
}

async function load(): Promise<Register> {
  return existsSync(REGISTER_FILE) ? JSON.parse(await readFile(REGISTER_FILE, 'utf8')) : { entries: {}, sites: {} };
}

function merge(reg: Register, run: PromptRunResult) {
  const site =
    run.site ??
    (process.env.WORKFLOW_BASE_URL || process.env.BASE_URL || 'https://skillpassport.hireacoder.in').replace(/\/$/, '');
  const at = runTime(run.runId);
  const seen = { runId: run.runId, at };
  if (!reg.sites[site] || reg.sites[site].at < at) reg.sites[site] = seen;
  for (const i of issuesOf(run)) {
    const { count, steps, ...rest } = i;
    const e = reg.entries[i.key];
    if (!e) {
      reg.entries[i.key] = {
        ...rest,
        site,
        firstSeen: seen,
        lastSeen: seen,
        runCounts: { [run.runId]: count },
        ...(run.jira ? { jira: run.jira.key } : {})
      };
      continue;
    }
    e.runCounts[run.runId] = count;
    for (const p of i.pages) if (!e.pages.includes(p) && e.pages.length < 10) e.pages.push(p);
    if (at < e.firstSeen.at) e.firstSeen = seen;
    if (at >= e.lastSeen.at) {
      // The newest run's explanation wins (it may have a re-check the older ones lacked).
      e.lastSeen = seen;
      Object.assign(e, {
        what: i.what,
        why: i.why,
        fixBy: i.fixBy,
        rating: i.rating,
        resourceType: i.resourceType === 'other' ? e.resourceType : i.resourceType
      });
      if (i.recheck) e.recheck = i.recheck;
    }
    if (run.jira) e.jira = run.jira.key;
  }
}

/** Add one run to the list (called whenever a run's report is written) and rewrite the page. */
export async function recordRun(run: PromptRunResult) {
  const reg = await load();
  merge(reg, run);
  await save(reg);
}

/** Rebuild the list from every saved run, oldest first (npm run issues). */
export async function rebuildRegister(): Promise<number> {
  const reg: Register = { entries: {}, sites: {} };
  const { readdir } = await import('node:fs/promises');
  const dirs = existsSync(RUNS_DIR) ? (await readdir(RUNS_DIR)).filter(d => d.startsWith('PROMPT-')).sort() : [];
  let n = 0;
  for (const d of dirs) {
    const f = path.join(RUNS_DIR, d, 'report.json');
    if (!existsSync(f)) continue;
    merge(reg, JSON.parse(await readFile(f, 'utf8')));
    n++;
  }
  await save(reg);
  return n;
}

async function save(reg: Register) {
  await mkdir(REGISTER_DIR, { recursive: true });
  await writeFile(REGISTER_FILE, JSON.stringify(reg, null, 2));
  await writeFile(path.join(REGISTER_DIR, 'index.html'), render(reg));
}

function render(reg: Register): string {
  const entries = Object.values(reg.entries)
    .map(e => {
      const latest = reg.sites[e.site];
      const stale = !!latest && e.lastSeen.at < latest.at;
      return {
        e,
        stale,
        runs: Object.keys(e.runCounts).length,
        total: Object.values(e.runCounts).reduce((a, b) => a + b, 0)
      };
    })
    .sort(
      (a, b) =>
        Number(a.stale) - Number(b.stale) ||
        RATING_ORDER[a.e.rating] - RATING_ORDER[b.e.rating] ||
        b.e.lastSeen.at.localeCompare(a.e.lastSeen.at)
    );
  const active = entries.filter(x => !x.stale);
  const count = (r: Rating) => active.filter(x => x.e.rating === r).length;
  const runLink = (s: Seen) =>
    existsSync(path.join(RUNS_DIR, s.runId))
      ? `<a href="../prompt-runs/${esc(s.runId)}/report.html">${esc(s.at.slice(0, 16).replace('T', ' '))}</a>`
      : esc(s.at.slice(0, 16).replace('T', ' '));
  const rows = entries
    .map(
      ({ e, stale, runs, total }) => `<tr class="${stale ? 'stale' : ''}">
<td>${esc(RATING_MARK[e.rating])}${stale ? `<br><span class="muted">not seen in the latest run on this site</span>` : ''}</td>
<td><b>${esc(kindOf(e.resourceType))}</b> ${esc(e.method)} <code>${esc(e.url)}</code><br><span class="muted">${esc(e.outcome)}${e.recheck ? ` · re-check: ${esc(e.recheck)}` : ''}</span></td>
<td>${esc(e.what)} ${esc(e.why)}<br><span class="muted">Fix by: ${esc(e.fixBy)}</span></td>
<td>${runLink(e.firstSeen)}</td><td>${runLink(e.lastSeen)}</td>
<td>${runs} run${runs === 1 ? '' : 's'}<br><span class="muted">${total}× in all</span></td>
<td class="muted">${e.pages.map(p => esc(p.replace(/^https?:\/\/[^/]+/, '') || '/')).join('<br>')}</td>
<td>${e.jira ? esc(e.jira) : ''}</td></tr>`
    )
    .join('');
  return `<!doctype html><meta charset="utf-8"><title>Request problems</title>
<style>
body{font:14px/1.5 system-ui,Segoe UI,sans-serif;max-width:1300px;margin:24px auto;padding:0 16px;color:#1f2328}
h1{font-size:22px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #d0d7de;padding:6px 8px;text-align:left;vertical-align:top}
th{background:#f6f8fa}code{font-size:12px;word-break:break-all}.muted{color:#57606a;font-size:12px}tr.stale td{opacity:.6}
</style>
<p><a href="../prompt-runs/index.html">&larr; All prompt runs</a></p>
<h1>Request problems across all runs</h1>
<p>Still happening: ${RATING_MARK.bug} ${count('bug')} · ${RATING_MARK.check} ${count('check')} · ${RATING_MARK.harmless} ${count('harmless')}${entries.length > active.length ? ` · ${entries.length - active.length} not seen in the latest run on their site (possibly fixed)` : ''}</p>
<p class="muted">Every distinct failed request (same request, same outcome) from every prompt, site and hunt run. These never change a test's verdict; they're kept here so problems can be tracked and fixed. Updated after each run; rebuild from all runs with <code>npm run issues</code>.</p>
<table><tr><th>Rating</th><th>Request</th><th>What happened and why</th><th>First seen</th><th>Last seen</th><th>Seen in</th><th>Pages</th><th>Jira</th></tr>${rows || '<tr><td colspan="8">No request problems recorded.</td></tr>'}</table>`;
}
