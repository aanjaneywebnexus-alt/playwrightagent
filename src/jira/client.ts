import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

// Minimal Jira REST client for filing QA failures.
// Jira Cloud (*.atlassian.net): email + API token, REST v3, rich-text (ADF) descriptions.
// Jira Server / Data Center: personal access token (Bearer), REST v2, wiki-markup descriptions.

export type JiraConfig = {
  baseUrl: string;
  cloud: boolean;
  project: string;
  issueType: string;
  auth: string;
  labels: string[];
  priority?: string;
  component?: string;
  assigneeId?: string;
};

export function jiraConfig(): JiraConfig | null {
  const baseUrl = (process.env.JIRA_BASE_URL || '').trim().replace(/\/+$/, '');
  const project = (process.env.JIRA_PROJECT_KEY || '').trim();
  const token = (process.env.JIRA_API_TOKEN || '').trim();
  if (!baseUrl || !project || !token) return null;
  const cloud = process.env.JIRA_DEPLOYMENT
    ? process.env.JIRA_DEPLOYMENT === 'cloud'
    : /\.atlassian\.net$/i.test(new URL(baseUrl).hostname);
  const email = (process.env.JIRA_EMAIL || '').trim();
  if (cloud && !email)
    throw new Error('JIRA_EMAIL is required for Jira Cloud (the Atlassian account that owns JIRA_API_TOKEN).');
  return {
    baseUrl,
    cloud,
    project,
    issueType: process.env.JIRA_ISSUE_TYPE || 'Bug',
    auth: cloud ? `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}` : `Bearer ${token}`,
    labels: (process.env.JIRA_LABELS || 'qa-agent')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean),
    priority: process.env.JIRA_PRIORITY || undefined,
    component: process.env.JIRA_COMPONENT || undefined,
    assigneeId: process.env.JIRA_ASSIGNEE_ACCOUNT_ID || undefined
  };
}

// Description content, rendered as ADF (Cloud) or wiki markup (Server/DC).
export type Block =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'bullets'; items: string[] }
  | { type: 'numbered'; items: string[] }
  | { type: 'code'; text: string };

const MAX_TEXT = 30_000; // Jira rejects very large descriptions.

function toAdf(blocks: Block[]) {
  const text = (t: string) => (t ? [{ type: 'text', text: t }] : []);
  const item = (t: string) => ({ type: 'listItem', content: [{ type: 'paragraph', content: text(t) }] });
  return {
    type: 'doc',
    version: 1,
    content: blocks.map(b => {
      switch (b.type) {
        case 'heading':
          return { type: 'heading', attrs: { level: 3 }, content: text(b.text) };
        case 'paragraph':
          return { type: 'paragraph', content: text(b.text) };
        case 'bullets':
          return { type: 'bulletList', content: b.items.map(item) };
        case 'numbered':
          return { type: 'orderedList', content: b.items.map(item) };
        case 'code':
          return { type: 'codeBlock', content: text(b.text) };
      }
    })
  };
}

function toWiki(blocks: Block[]) {
  return blocks
    .map(b => {
      switch (b.type) {
        case 'heading':
          return `h3. ${b.text}`;
        case 'paragraph':
          return b.text;
        case 'bullets':
          return b.items.map(i => `* ${i.replace(/\n/g, ' ')}`).join('\n');
        case 'numbered':
          return b.items.map(i => `# ${i.replace(/\n/g, ' ')}`).join('\n');
        case 'code':
          return `{noformat}\n${b.text}\n{noformat}`;
      }
    })
    .join('\n\n');
}

function trimBlocks(blocks: Block[]): Block[] {
  // Keep the description under Jira's size limit by shortening long lists and code.
  let budget = MAX_TEXT;
  return blocks.map(b => {
    if (b.type === 'bullets' || b.type === 'numbered') {
      const items: string[] = [];
      for (const i of b.items) {
        if (budget < 500) {
          items.push(`… ${b.items.length - items.length} more (see attached report)`);
          break;
        }
        const s = i.slice(0, 600);
        budget -= s.length;
        items.push(s);
      }
      return { ...b, items };
    }
    const t = b.text.slice(0, Math.max(200, Math.min(b.text.length, budget)));
    budget -= t.length;
    return { ...b, text: t };
  });
}

async function call<T>(
  cfg: JiraConfig,
  method: string,
  apiPath: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {}
): Promise<T> {
  const res = await fetch(`${cfg.baseUrl}${apiPath}`, {
    method,
    headers: {
      Authorization: cfg.auth,
      Accept: 'application/json',
      ...(body instanceof FormData ? {} : body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...extraHeaders
    },
    body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 600);
    const hint =
      res.status === 401
        ? ' (check JIRA_EMAIL / JIRA_API_TOKEN)'
        : res.status === 403
          ? ' (the account lacks permission in this project)'
          : '';
    throw new Error(`Jira ${method} ${apiPath.split('?')[0]} failed: HTTP ${res.status}${hint}: ${detail}`);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : {}) as T;
}

const api = (cfg: JiraConfig) => (cfg.cloud ? '/rest/api/3' : '/rest/api/2');

export async function whoAmI(cfg: JiraConfig) {
  const me = await call<{ displayName?: string; emailAddress?: string; name?: string }>(
    cfg,
    'GET',
    `${api(cfg)}/myself`
  );
  const project = await call<{ key: string; name: string; issueTypes?: Array<{ name: string }> }>(
    cfg,
    'GET',
    `${api(cfg)}/project/${encodeURIComponent(cfg.project)}`
  );
  return {
    user: me.displayName || me.name || me.emailAddress || 'unknown',
    project: `${project.key} (${project.name})`,
    issueTypes: (project.issueTypes || []).map(t => t.name)
  };
}

/** Open (not Done) issue in the project carrying this fingerprint label, if any. */
export async function findOpenIssue(cfg: JiraConfig, fingerprint: string): Promise<string | null> {
  const jql = `project = "${cfg.project}" AND labels = "${fingerprint}" AND statusCategory != Done ORDER BY created DESC`;
  const q = `jql=${encodeURIComponent(jql)}&maxResults=1&fields=summary`;
  // Jira Cloud replaced /search with /search/jql; Server/DC still uses /search.
  const r = await call<{ issues?: Array<{ key: string }> }>(
    cfg,
    'GET',
    cfg.cloud ? `/rest/api/3/search/jql?${q}` : `/rest/api/2/search?${q}`
  );
  return r.issues?.[0]?.key ?? null;
}

export async function createIssue(
  cfg: JiraConfig,
  summary: string,
  blocks: Block[],
  labels: string[]
): Promise<string> {
  const b = trimBlocks(blocks);
  const fields: Record<string, unknown> = {
    project: { key: cfg.project },
    issuetype: { name: cfg.issueType },
    summary: summary.replace(/\s+/g, ' ').slice(0, 250),
    description: cfg.cloud ? toAdf(b) : toWiki(b),
    labels: [...new Set([...cfg.labels, ...labels])].map(l => l.replace(/\s+/g, '-'))
  };
  if (cfg.priority) fields.priority = { name: cfg.priority };
  if (cfg.component) fields.components = [{ name: cfg.component }];
  if (cfg.assigneeId) fields.assignee = cfg.cloud ? { accountId: cfg.assigneeId } : { name: cfg.assigneeId };
  const r = await call<{ key: string }>(cfg, 'POST', `${api(cfg)}/issue`, { fields });
  return r.key;
}

export async function addComment(cfg: JiraConfig, key: string, blocks: Block[]) {
  const b = trimBlocks(blocks);
  await call(cfg, 'POST', `${api(cfg)}/issue/${key}/comment`, { body: cfg.cloud ? toAdf(b) : toWiki(b) });
}

export async function attachFiles(cfg: JiraConfig, key: string, files: string[]) {
  if (!files.length) return 0;
  const form = new FormData();
  for (const f of files) form.append('file', new Blob([await readFile(f)]), path.basename(f));
  // Jira requires this header on attachment uploads (XSRF protection).
  await call(cfg, 'POST', `${api(cfg)}/issue/${key}/attachments`, form, { 'X-Atlassian-Token': 'no-check' });
  return files.length;
}

export const issueUrl = (cfg: JiraConfig, key: string) => `${cfg.baseUrl}/browse/${key}`;
