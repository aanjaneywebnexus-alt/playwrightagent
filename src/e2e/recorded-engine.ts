import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
  type TestInfo
} from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { login } from '../login.js';
import { announce, linger } from '../watch.js';
import { auditUi, clearUiMarks } from '../ui-audit.js';
import { productionGuard } from '../config.js';

export type Actor = 'candidate' | 'superAdmin' | 'verifier' | 'reviewer' | 'jobAdmin';
const keys: Record<Actor, [string, string]> = {
  candidate: ['CANDIDATE_EMAIL', 'CANDIDATE_PASSWORD'],
  superAdmin: ['SUPER_ADMIN_EMAIL', 'SUPER_ADMIN_PASSWORD'],
  verifier: ['VERIFIER_COMPANY_EMAIL', 'VERIFIER_COMPANY_PASSWORD'],
  reviewer: ['REVIEWER_COMPANY_EMAIL', 'REVIEWER_COMPANY_PASSWORD'],
  jobAdmin: ['JOB_COMPANY_ADMIN_EMAIL', 'JOB_COMPANY_ADMIN_PASSWORD']
};
export function setting(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name} in .env`);
  return value;
}
export function approved(): void {
  if (
    process.env.HOSTED_TEST_ENV_APPROVED !== 'true' ||
    process.env.ENABLE_MUTATIONS !== 'true' ||
    process.env.RUN_E2E !== 'true'
  )
    throw new Error(
      'E2E mutation permission missing: set HOSTED_TEST_ENV_APPROVED=true, ENABLE_MUTATIONS=true and RUN_E2E=true for this authorized TEST environment'
    );
  const guard = productionGuard(
    process.env.WORKFLOW_BASE_URL || process.env.BASE_URL || 'https://skillpassport.hireacoder.in',
    'Data-changing journeys'
  );
  if (guard) throw new Error(guard);
}
export function fixture(name: string): string {
  const fp = path.resolve(setting(name));
  if (!existsSync(fp)) throw new Error(`Missing fixture for ${name}: ${fp}`);
  return fp;
}
export async function unique(locator: Locator, description: string): Promise<Locator> {
  const count = await locator.count();
  if (count !== 1)
    throw new Error(
      `${description}: expected exactly one matching element, found ${count}. No arbitrary first()/nth() selection was made.`
    );
  return locator;
}
export async function clickOne(locator: Locator, description: string): Promise<void> {
  await expect(locator, description).toHaveCount(1);
  await locator.click();
}
export async function exactRecordAction(page: Page, needle: string, buttonName: string | RegExp): Promise<Locator> {
  const containers = [
    page.getByRole('row').filter({ hasText: needle }),
    page.locator('article').filter({ hasText: needle }),
    page.locator('[data-testid*="card"], [data-testid*="row"]').filter({ hasText: needle })
  ];
  const actions = containers.map(container =>
    container.getByRole('button', { name: buttonName, exact: typeof buttonName === 'string' })
  );
  const action = actions.slice(1).reduce((combined, candidate) => combined.or(candidate), actions[0]);
  await expect(action, `Unique action ${String(buttonName)} for record ${JSON.stringify(needle)}`).toHaveCount(1, {
    timeout: 30000
  });
  return action;
}
export async function chooseButton(page: Page, name: string | RegExp): Promise<void> {
  await clickOne(page.getByRole('button', { name, exact: typeof name === 'string' }), `button ${String(name)}`);
}
export async function assertStatus(page: Page, record: string, status: string): Promise<void> {
  const container = await exactVisibleRecord(page, record);
  await expect(container.getByText(status, { exact: true })).toBeVisible();
}
export async function exactVisibleRecord(page: Page, needle: string): Promise<Locator> {
  for (const locator of [
    page.getByRole('row').filter({ hasText: needle }),
    page.locator('article').filter({ hasText: needle })
  ]) {
    if ((await locator.count()) === 1) return locator;
  }
  throw new Error(
    `Record ${JSON.stringify(needle)} not uniquely present in a row/article. Map exact record container for this page.`
  );
}
export class Journey {
  private contexts = new Map<Actor, BrowserContext>();
  private pages = new Map<Actor, Page>();
  public readonly runId = `QA-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 7)}`;
  public readonly history: {
    step: string;
    actor: Actor;
    url: string;
    time: string;
    status: 'passed' | 'failed';
    screenshot?: string;
    error?: string;
    uiIssues?: string[];
  }[] = [];
  constructor(
    private browser: Browser,
    private info: TestInfo
  ) {}
  private async captureStep(page: Page, name: string): Promise<string> {
    const dir = path.resolve('artifacts/e2e', this.runId);
    mkdirSync(dir, { recursive: true });
    const filename = `${name}.png`;
    const screenshotPath = path.join(dir, filename);
    const screenshot = await page.screenshot({ fullPage: true, path: screenshotPath });
    await this.info.attach(filename, { body: screenshot, contentType: 'image/png' });
    return path.relative(process.cwd(), screenshotPath);
  }
  async as(actor: Actor): Promise<Page> {
    const cached = this.pages.get(actor);
    if (cached) return cached;
    const [emailVar, passwordVar] = keys[actor];
    const context = await this.browser.newContext({ acceptDownloads: true });
    this.contexts.set(actor, context);
    const page = await context.newPage();
    this.pages.set(actor, page);
    await login(page, setting(emailVar), setting(passwordVar));
    await expect(page).not.toHaveURL(/\/login(?:\?|$)/, { timeout: 20000 });
    return page;
  }
  async step(actor: Actor, label: string, work: (page: Page) => Promise<void>): Promise<void> {
    const page = await this.as(actor);
    const index = this.history.length + 1;
    const stepName = `${String(index).padStart(2, '0')}-${actor}-${label
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 55)}`;
    await test.step(`${actor}: ${label}`, async () => {
      try {
        await announce(page, `${actor}: ${label}`);
        await work(page);
        const ui = await auditUi(page, `${actor}: ${label}`);
        await linger(page);
        const screenshot = await this.captureStep(page, stepName);
        await clearUiMarks(page);
        this.history.push({
          step: label,
          actor,
          url: page.url(),
          time: new Date().toISOString(),
          status: 'passed',
          screenshot,
          ...(ui.length ? { uiIssues: ui.map(i => `[${i.kind}] ${i.message}`) } : {})
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        let screenshot: string | undefined;
        try {
          screenshot = await this.captureStep(page, `${stepName}-FAILED`);
        } catch (captureError) {
          console.error(`Failed to capture screenshot for ${actor} step "${label}":`, captureError);
        }
        this.history.push({
          step: label,
          actor,
          url: page.url(),
          time: new Date().toISOString(),
          status: 'failed',
          screenshot,
          error: message
        });
        throw new Error(`[${actor}] ${label}: ${message}`, { cause: error });
      }
    });
  }
  async close(): Promise<void> {
    const dir = path.resolve('artifacts/e2e');
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, `${this.runId}.json`),
      JSON.stringify({ runId: this.runId, history: this.history }, null, 2)
    );
    const closeResults = await Promise.allSettled([...this.contexts.values()].map(context => context.close()));
    const closeErrors = closeResults.flatMap(result => (result.status === 'rejected' ? [result.reason] : []));

    if (closeErrors.length > 0) {
      throw new AggregateError(closeErrors, `Failed to close ${closeErrors.length} journey browser context(s).`);
    }
  }
}
export async function chooseNamedRowAction(page: Page, record: string, button: string): Promise<void> {
  const action = await exactRecordAction(page, record, button);
  await action.click();
}
