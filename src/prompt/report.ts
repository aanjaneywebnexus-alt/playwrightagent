import { readdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { PromptRunResult } from './agent.js';
import { costOf, formatCost } from './models.js';
import { kindOf, RATING_MARK, ratingCounts } from './requests.js';
import { issuesOf, recordRun } from './request-register.js';

// HTML views of prompt runs:
//   artifacts/prompt-runs/<run-id>/report.html  - one run, with screenshots
//   artifacts/prompt-runs/index.html            - every run, newest first

export const RUNS_DIR = 'artifacts/prompt-runs';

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
  unverified: '#bf8700'
};

/** How a check was decided, for people reading the report. */
export const SOURCE_MARK: Record<string, { icon: string; label: string }> = {
  code: { icon: '✅', label: 'measured by code' },
  visual: { icon: '👁', label: "AI's judgment from a screenshot" },
  judgment: { icon: '💬', label: "AI's judgment from the page" }
};
export const sourceMark = (source?: string) =>
  SOURCE_MARK[source ?? ''] ?? { icon: '·', label: 'not recorded (older run)' };
// Runs saved before cache writes were recorded under-count; mark their cost as a minimum.
const runCost = (r: PromptRunResult) => {
  const usd = r.cost ?? costOf(r.model, r.usage);
  return { usd, text: `${r.usage.cacheWrite === undefined && usd !== undefined ? '≥' : ''}${formatCost(usd)}` };
};
const badge = (status: string) =>
  `<span class="badge" style="background:${COLORS[status] ?? '#57606a'}">${esc(status.toUpperCase())}</span>`;

const STYLE = `<style>
body{font:14px/1.5 system-ui,Segoe UI,sans-serif;max-width:1100px;margin:24px auto;padding:0 16px;color:#1f2328}
h1{font-size:22px}h2{font-size:17px;margin-top:28px;border-bottom:1px solid #d0d7de;padding-bottom:4px}
.badge{color:#fff;border-radius:12px;padding:2px 10px;font-size:12px;font-weight:600}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #d0d7de;padding:6px 8px;text-align:left;vertical-align:top}
th{background:#f6f8fa}.ok{color:#1a7f37;font-weight:600}.bad{color:#cf222e;font-weight:600}
.prompt{background:#f6f8fa;border-left:4px solid #0969da;padding:8px 12px;white-space:pre-wrap}
.shots{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px}
.shots figure{margin:0}.shots img{width:100%;border:1px solid #d0d7de}.shots figcaption{font-size:12px;color:#57606a}
code{font-size:12px}.muted{color:#57606a;font-size:12px}
.failshot{max-width:420px;margin-top:6px;border:2px solid #d1242f;border-radius:4px}
</style>`;

export async function writeHtmlReport(r: PromptRunResult) {
  const checks = r.checks.length
    ? `<table><tr><th>Result</th><th>How</th><th>Check</th><th>Evidence</th></tr>${r.checks
        .map(c => {
          const m = sourceMark(c.source);
          // A failed check's highlighted screenshot sits right under its evidence.
          const shot = c.screenshot
            ? `<br><a href="${esc(c.screenshot)}" target="_blank"><img class="failshot" src="${esc(c.screenshot)}" loading="lazy" alt="Failure highlighted"></a>`
            : '';
          return `<tr><td class="${c.passed ? 'ok' : 'bad'}">${c.passed ? 'PASS' : 'FAIL'}</td><td title="${esc(m.label)}">${m.icon} <span class="muted">${esc(m.label)}</span></td><td>${esc(c.name)}</td><td>${esc(c.evidence)}${shot}</td></tr>`;
        })
        .join('')}</table>
<p class="muted">✅ measured on the live page by code · 👁 AI judged from a screenshot · 💬 AI judged from the page. Only ✅ checks can make a run PASSED; a "passed" verdict without them, or with a failed one, is UNVERIFIED.</p>`
    : '<p class="muted">No checks reported.</p>';
  const steps = `<table><tr><th>#</th><th>Action</th><th>Input</th><th>Result</th></tr>${r.steps
    .map(
      s =>
        `<tr><td>${s.step}</td><td><code>${esc(s.tool)}</code></td><td><code>${esc(JSON.stringify(s.input))}</code></td><td class="${s.ok ? '' : 'bad'}">${esc(s.result)}</td></tr>`
    )
    .join('')}</table>`;
  const shots = r.screenshots.length
    ? `<div class="shots">${r.screenshots
        .map(f => {
          const name = path.basename(f);
          return `<figure><a href="${esc(name)}" target="_blank"><img src="${esc(name)}" loading="lazy"></a><figcaption>${esc(name)}</figcaption></figure>`;
        })
        .join('')}</div>`
    : '<p class="muted">No screenshots.</p>';
  const list = (items: string[]) =>
    items.length
      ? `<ul>${items
          .slice(0, 50)
          .map(i => `<li><code>${esc(i)}</code></li>`)
          .join('')}</ul>`
      : '<p class="muted">None.</p>';
  const issues = issuesOf(r).sort(
    (a, b) => ['bug', 'check', 'harmless'].indexOf(a.rating) - ['bug', 'check', 'harmless'].indexOf(b.rating)
  );
  const n = ratingCounts(issues);
  const requests = issues.length
    ? `<h2>Request problems seen during this run <span class="muted">(not part of the verdict)</span></h2>
<p>${esc(RATING_MARK.bug)} ${n.bug} · ${esc(RATING_MARK.check)} ${n.check} · ${esc(RATING_MARK.harmless)} ${n.harmless} · <a href="../../request-issues/index.html">all runs</a></p>
<table><tr><th>Rating</th><th>Request</th><th>What happened and why</th><th>Where</th></tr>${issues
        .map(
          i => `<tr>
<td>${esc(RATING_MARK[i.rating])}${i.count > 1 ? ` <b>×${i.count}</b>` : ''}</td>
<td><b>${esc(kindOf(i.resourceType))}</b> ${esc(i.method)} <code>${esc(i.url)}</code><br><span class="muted">${esc(i.outcome)}${i.recheck ? ` · re-check: ${esc(i.recheck)}` : ''}</span></td>
<td>${esc(i.what)} ${esc(i.why)}<br><span class="muted">Fix by: ${esc(i.fixBy)}</span></td>
<td class="muted">${i.steps.length ? `step ${i.steps.join(', ')}<br>` : ''}${i.pages.map(p => esc(p.replace(/^https?:\/\/[^/]+/, '') || '/')).join('<br>')}</td></tr>`
        )
        .join('')}</table>`
    : '';

  const html = `<!doctype html><meta charset="utf-8"><title>${esc(r.runId)} ${esc(r.status)}</title>${STYLE}
<p><a href="../index.html">&larr; All prompt runs</a>${r.suite ? ` · <a href="../../site-runs/${esc(r.suite)}/index.html">&larr; Site test suite ${esc(r.suite)}</a>` : ''}</p>
<h1>${badge(r.status)} ${r.mode === 'hunt' ? 'Bug hunt ' : ''}${esc(r.runId)}</h1>
${r.jira ? `<p>Jira: <a href="${esc(r.jira.url)}" target="_blank">${esc(r.jira.key)}</a> (${esc(r.jira.action)})</p>` : ''}
<div class="prompt">${esc(r.prompt)}</div>
<h2>Summary</h2><p>${esc(r.summary)}</p>
<p class="muted">Device ${esc(r.device?.label ?? 'desktop')} · Model ${esc(r.model)} · mutations ${r.mutationsAllowed ? 'enabled' : 'disabled'} · tokens in/out ${r.usage.input}/${r.usage.output} (cache read ${r.usage.cacheRead}, cache write ${r.usage.cacheWrite ?? 'not recorded'}) ${r.snapshots ? ` · snapshots ${r.snapshots.taken} (${r.snapshots.unchanged} unchanged, not re-sent; ${Math.round(r.snapshots.chars / 1000)}k chars sent)` : ''} · <strong>est. cost ${esc(runCost(r).text)}</strong></p>
${requests}
<h2>Checks</h2>${checks}
<h2>Screenshots</h2>${shots}
<h2>Steps</h2>${steps}
<h2>Console errors</h2>${list(r.consoleErrors)}
<h2>Failed requests (raw)</h2>${r.failedRequests.length ? `<details><summary>${r.failedRequests.length} as the browser reported them${issues.length ? '; explained above' : ''}</summary>${list(r.failedRequests)}</details>` : '<p class="muted">None.</p>'}`;
  await writeFile(path.join(r.outputDir, 'report.html'), html);
  await recordRun(r);
  await writeIndex();
}

export async function writeIndex() {
  const runs: PromptRunResult[] = [];
  for (const dir of existsSync(RUNS_DIR) ? await readdir(RUNS_DIR) : []) {
    const file = path.join(RUNS_DIR, dir, 'report.json');
    if (existsSync(file)) runs.push(JSON.parse(await readFile(file, 'utf8')));
  }
  runs.sort((a, b) => b.runId.localeCompare(a.runId));
  const counts = runs.reduce<Record<string, number>>((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {});
  const rows = runs
    .map(r => {
      const passed = r.checks.filter(c => c.passed).length;
      const rq = ratingCounts(issuesOf(r));
      const rqText = [rq.bug ? `🔴${rq.bug}` : '', rq.check ? `🟡${rq.check}` : ''].filter(Boolean).join(' ');
      return `<tr><td>${badge(r.status)}${rqText ? `<br><span class="muted" title="request problems (not part of the verdict)">${rqText}</span>` : ''}</td><td>${esc(r.device?.id ?? 'desktop')}</td><td><a href="${esc(r.runId)}/report.html">${esc(r.runId)}</a></td><td>${esc(r.prompt.slice(0, 160))}${r.prompt.length > 160 ? '…' : ''}</td><td>${passed}/${r.checks.length}</td><td>${esc(runCost(r).text)}<br><span class="muted">${esc(r.model)}</span></td><td>${esc(r.summary.slice(0, 200))}${r.summary.length > 200 ? '…' : ''}</td><td>${r.jira ? `<a href="${esc(r.jira.url)}" target="_blank">${esc(r.jira.key)}</a>` : ''}</td></tr>`;
    })
    .join('');
  const html = `<!doctype html><meta charset="utf-8"><title>Prompt test runs</title>${STYLE}
<h1>Prompt test runs</h1>
<p>${
    Object.entries(counts)
      .map(([s, n]) => `${badge(s)} ${n}`)
      .join(' &nbsp; ') || 'No runs yet.'
  }</p>
<p class="muted">🔴/🟡 under a status = request problems seen in that run (not part of the verdict) · <a href="../request-issues/index.html">all request problems across runs</a></p>
<p class="muted">Estimated total cost of these runs: ${formatCost(runs.reduce((t, r) => t + (runCost(r).usd ?? 0), 0))} (list prices; your Anthropic Console billing is the exact figure)</p>
<table><tr><th>Status</th><th>Device</th><th>Run</th><th>Prompt</th><th>Checks passed</th><th>Est. cost</th><th>Summary</th><th>Jira</th></tr>${rows}</table>`;
  await writeFile(path.join(RUNS_DIR, 'index.html'), html);
}
