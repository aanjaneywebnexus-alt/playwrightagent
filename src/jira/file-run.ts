import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { PromptRunResult } from '../prompt/agent.js';
import type { LoadResult } from '../load/run.js';
import { addComment, attachFiles, createIssue, findOpenIssue, issueUrl, jiraConfig, type Block } from './client.js';
import { issueLine } from '../prompt/requests.js';
import { issuesOf } from '../prompt/request-register.js';

// Files a prompt-test or load-test run as a Jira issue with its screenshots and
// reports attached. The same failure (same prompt/scenario + same failed checks)
// gets one ticket: later runs add a comment and fresh screenshots to the open
// issue instead of creating duplicates.

export type JiraLink = { key: string; url: string; action: 'created' | 'commented'; at: string };
type AnyRun = (PromptRunResult | LoadResult) & { jira?: JiraLink };

// The device is left out of the fingerprint on purpose: the same failure on
// phone and tablet is one ticket, with a comment per device.
const isPrompt = (r: AnyRun): r is PromptRunResult & { jira?: JiraLink } => r.runId.startsWith('PROMPT-');
const SITE = () => process.env.WORKFLOW_BASE_URL || process.env.BASE_URL || 'https://skillpassport.hireacoder.in';
const MAX_ATTACH = () => Number(process.env.JIRA_MAX_ATTACHMENTS || 12);

/** Statuses that are filed automatically after a run (JIRA_AUTO_CREATE, default "failed"). */
export function autoFileStatuses(): string[] {
  const v = (process.env.JIRA_AUTO_CREATE ?? 'failed').trim().toLowerCase();
  if (!v || v === 'off' || v === 'false' || v === 'none') return [];
  return v.split(',').map(s => s.trim());
}

/** Called by the CLIs after each run. Never throws: a Jira problem must not hide the test result. */
export async function autoFile(run: AnyRun & { outputDir: string }, log = console.log): Promise<JiraLink | null> {
  if (!autoFileStatuses().includes(run.status)) return null;
  let cfg;
  try {
    cfg = jiraConfig();
  } catch (e) {
    log(`Jira: ${(e as Error).message}`);
    return null;
  }
  if (!cfg) return null;
  try {
    const link = await fileRun(run.outputDir);
    log(`Jira: ${link.action} ${link.key} ${link.url}`);
    return link;
  } catch (e) {
    log(`Jira: could not file this run (${(e as Error).message}). Retry with: npm run jira ${run.runId}`);
    return null;
  }
}

/** Resolve "PROMPT-…"/"LOAD-…" ids, "latest", or a folder path to a run folder. */
export function resolveRunDir(ref: string): string {
  if (existsSync(path.join(ref, 'report.json'))) return ref;
  const roots = ['artifacts/prompt-runs', 'artifacts/load'];
  if (ref === 'latest') {
    const all = roots.flatMap(r =>
      existsSync(r)
        ? readdirSync(r)
            .filter(d => existsSync(path.join(r, d, 'report.json')))
            .map(d => path.join(r, d))
        : []
    );
    const newest = all.sort((a, b) =>
      path.basename(b).replace(/^\D+/, '').localeCompare(path.basename(a).replace(/^\D+/, ''))
    )[0];
    if (!newest) throw new Error('No runs found.');
    return newest;
  }
  for (const r of roots) if (existsSync(path.join(r, ref, 'report.json'))) return path.join(r, ref);
  throw new Error(`Run "${ref}" not found in ${roots.join(' or ')}.`);
}

export async function fileRun(runDir: string, opts: { force?: boolean } = {}): Promise<JiraLink> {
  const cfg = jiraConfig();
  if (!cfg)
    throw new Error(
      'Jira is not configured: set JIRA_BASE_URL, JIRA_PROJECT_KEY and JIRA_API_TOKEN (plus JIRA_EMAIL for Jira Cloud) in .env.'
    );
  const reportFile = path.join(runDir, 'report.json');
  const run = JSON.parse(await readFile(reportFile, 'utf8')) as AnyRun;
  if (run.jira && !opts.force) return run.jira; // already filed; don't duplicate on re-runs of this command

  const { summary, blocks, fingerprintSource, kindLabel } = isPrompt(run)
    ? describePrompt(run)
    : describeLoad(run as LoadResult);
  const fingerprint = `qa-fp-${createHash('sha1').update(fingerprintSource).digest('hex').slice(0, 10)}`;
  const files = attachmentsFor(runDir, run);

  const existing = await findOpenIssue(cfg, fingerprint);
  let link: JiraLink;
  if (existing) {
    await addComment(cfg, existing, [
      {
        type: 'paragraph',
        text: `Seen again in run ${run.runId} (${run.status.toUpperCase()})${isPrompt(run) && run.device ? ` on ${run.device.label}` : ''} at ${new Date().toISOString()}. New screenshots and report attached.`
      },
      ...blocks.filter(b => b.type !== 'heading' || b.text !== 'Environment')
    ]);
    link = { key: existing, url: issueUrl(cfg, existing), action: 'commented', at: new Date().toISOString() };
  } else {
    const key = await createIssue(cfg, summary, blocks, [kindLabel, fingerprint, `qa-${run.status}`]);
    link = { key, url: issueUrl(cfg, key), action: 'created', at: new Date().toISOString() };
  }
  await attachFiles(cfg, link.key, files);

  run.jira = link;
  await writeFile(reportFile, JSON.stringify(run, null, 2));
  return link;
}

function attachmentsFor(runDir: string, run: AnyRun): string[] {
  const inDir = (f: string) => path.join(runDir, f);
  const shots = isPrompt(run) ? run.screenshots.map(s => inDir(path.basename(s))).filter(existsSync) : [];
  // Failure screenshots first so they survive the attachment cap.
  shots.sort(
    (a, b) => Number(/FAILED|final-state|missing|error/i.test(b)) - Number(/FAILED|final-state|missing|error/i.test(a))
  );
  const reports = ['report.html', 'report.md', 'dashboard.html'].map(inDir).filter(existsSync);
  return [...shots.slice(0, Math.max(0, MAX_ATTACH() - reports.length)), ...reports];
}

/** Failed requests, explained: likely bugs and ones to check as bullets; harmless ones only counted. */
function requestBlocks(r: PromptRunResult): Block[] {
  const issues = issuesOf(r);
  if (!issues.length) return [];
  const worth = issues.filter(i => i.rating !== 'harmless');
  const harmless = issues.length - worth.length;
  return [
    { type: 'heading', text: 'Request problems seen during the run (not part of the verdict)' },
    ...(worth.length ? [{ type: 'bullets', items: worth.slice(0, 20).map(issueLine) } as Block] : []),
    ...(harmless
      ? [
          {
            type: 'paragraph',
            text: `Plus ${harmless} probably harmless (cancelled requests, third-party analytics); see the attached report.`
          } as Block
        ]
      : [])
  ];
}

function describePrompt(r: PromptRunResult) {
  const failed = r.checks.filter(c => !c.passed);
  const headline = failed[0]?.name || r.summary.split(/[.:]/)[0];
  const actions = r.steps
    .filter(s => !['snapshot', 'screenshot', 'get_page_errors', 'wait_for_text'].includes(s.tool))
    .map(s => `${describeStep(s.tool, s.input)}${s.ok ? '' : `  → FAILED: ${s.result}`}`);
  const blocks: Block[] = [
    { type: 'heading', text: 'Result' },
    { type: 'paragraph', text: `${r.status.toUpperCase()}: ${r.summary}` },
    ...(failed.length
      ? [
          { type: 'heading', text: 'Failed checks' } as Block,
          { type: 'bullets', items: failed.map(c => `${c.name}: ${c.evidence}`) } as Block
        ]
      : []),
    ...(r.checks.some(c => c.passed)
      ? [
          { type: 'heading', text: 'Passed checks' } as Block,
          { type: 'bullets', items: r.checks.filter(c => c.passed).map(c => `${c.name}: ${c.evidence}`) } as Block
        ]
      : []),
    { type: 'heading', text: 'Steps to reproduce' },
    { type: 'numbered', items: actions.length ? actions : ['(no browser actions recorded)'] },
    { type: 'heading', text: 'Test prompt' },
    { type: 'code', text: r.prompt },
    ...(r.consoleErrors.length
      ? [
          { type: 'heading', text: 'Console errors' } as Block,
          { type: 'code', text: r.consoleErrors.slice(0, 30).join('\n') } as Block
        ]
      : []),
    ...requestBlocks(r),
    { type: 'heading', text: 'Environment' },
    {
      type: 'bullets',
      items: [
        `Site: ${SITE()}`,
        `Device: ${r.device?.label ?? 'Desktop'}`,
        `Run: ${r.runId}`,
        `Found by: SkillPassport QA agent (prompt test, ${r.model})`,
        `Mutations: ${r.mutationsAllowed ? 'enabled' : 'disabled'}`,
        'Attachments: screenshots + full HTML/Markdown report'
      ]
    }
  ];
  return {
    summary: `[QA]${r.device ? `[${r.device.id}]` : ''} ${headline} (${shortPrompt(r.prompt)})`,
    blocks,
    fingerprintSource: `prompt|${r.prompt.trim()}|${
      failed
        .map(c => c.name)
        .sort()
        .join('|') || r.status
    }`,
    kindLabel: 'qa-prompt-test'
  };
}

function describeLoad(r: LoadResult) {
  const slow = r.endpoints.filter(e => !e.ok);
  const blocks: Block[] = [
    { type: 'heading', text: 'Result' },
    {
      type: 'paragraph',
      text: `${r.status.toUpperCase()}: ${r.scenario} load test, ${r.profile} profile, peak ${r.maxVus} virtual users.`
    },
    {
      type: 'bullets',
      items: [
        `Requests: ${r.requests} (${r.rps}/s)`,
        `Error rate: ${(r.errorRate * 100).toFixed(2)}%`,
        `Latency p50/p95/p99/max: ${r.latencyMs.p50} / ${r.latencyMs.p95} / ${r.latencyMs.p99} / ${r.latencyMs.max} ms`,
        ...Object.entries(r.webVitals).map(([k, v]) => `Web vital ${k.toUpperCase()} (p75): ${v}`)
      ]
    },
    { type: 'heading', text: 'Failed thresholds' },
    { type: 'bullets', items: r.failedThresholds.length ? r.failedThresholds : ['none'] },
    ...(slow.length
      ? [
          { type: 'heading', text: 'Slow endpoints (p95 ms)' } as Block,
          { type: 'bullets', items: slow.map(e => `${e.name}: ${e.p95}`) } as Block
        ]
      : []),
    ...(r.error ? [{ type: 'heading', text: 'Error' } as Block, { type: 'code', text: r.error } as Block] : []),
    { type: 'heading', text: 'How to reproduce' },
    { type: 'code', text: `npm run load -- ${r.scenario} ${r.profile}` },
    { type: 'heading', text: 'Environment' },
    {
      type: 'bullets',
      items: [
        `Site: ${SITE()}`,
        `Run: ${r.runId}`,
        'Found by: SkillPassport QA agent (k6 load test)',
        'Attachments: dashboard.html (charts over time) + report.md'
      ]
    }
  ];
  const what = slow.length
    ? `slow ${slow
        .slice(0, 2)
        .map(e => e.name)
        .join(', ')}`
    : r.failedThresholds[0]?.split(':')[0] || r.status;
  return {
    summary: `[QA][Load] ${r.scenario}/${r.profile}: ${what}`,
    blocks,
    fingerprintSource: `load|${r.scenario}|${r.profile}|${
      r.failedThresholds
        .map(t => t.split(':')[0])
        .sort()
        .join('|') || r.status
    }`,
    kindLabel: 'qa-load-test'
  };
}

function shortPrompt(p: string) {
  const one = p.replace(/\s+/g, ' ').trim();
  return one.length > 80 ? one.slice(0, 77) + '…' : one;
}

function describeStep(tool: string, input: any): string {
  switch (tool) {
    case 'login':
      return `Log in as ${input.role}`;
    case 'navigate':
      return `Open ${input.path}`;
    case 'click':
      return `Click ${input.role} "${input.name}"${input.within ? ` in "${input.within}"` : ''}`;
    case 'fill':
      return `Enter "${input.value}" in ${input.role} "${input.name}"`;
    case 'select_option':
      return `Select "${input.option}" in "${input.name}"`;
    case 'press_key':
      return `Press ${input.key}`;
    case 'upload_file':
      return `Upload the ${input.fixture} test file${input.name ? ` to "${input.name}"` : ''}`;
    case 'run_load_test':
      return `Run load test ${input.scenario}/${input.profile}${input.vus ? ` with ${input.vus} users` : ''}${input.duration ? ` for ${input.duration}` : ''}`;
    default:
      return `${tool} ${JSON.stringify(input)}`;
  }
}
