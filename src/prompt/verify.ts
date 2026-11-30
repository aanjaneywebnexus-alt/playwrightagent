import type { Locator, Page, TestInfo } from '@playwright/test';
import { highlightShot, type Highlight, type Mark } from '../highlight.js';

// ======================================================
// CODE-VERIFIED CHECKS (the agent's verify tool)
// The agent decides what to check and when; this code measures it on the live page and
// records the result, so a check can't pass on the model's word alone. Every kind retries
// for a few seconds, so a check passes as soon as the page is right (data still loading is
// not a failure) and fails only if it never becomes right.
// ======================================================

export const VERIFY_KINDS = ['text_visible', 'text_absent', 'url_contains', 'count', 'all_contain'] as const;
export type VerifyKind = (typeof VERIFY_KINDS)[number];

export type VerifyInput = {
  check: string;
  kind: VerifyKind;
  /** text_visible / text_absent / url_contains / all_contain: the text to look for. */
  text: string | null;
  /** count / all_contain: ARIA role of the items, e.g. article, listitem, row. */
  role: string | null;
  /** count / all_contain: only items whose accessible name contains this. */
  name: string | null;
  /** Only look inside the container (section, dialog, row, list...) containing this text. */
  within: string | null;
  /** count: how to compare with `number`. */
  compare: 'equals' | 'at_least' | 'at_most' | null;
  number: number | null;
  /** Saved tests only (never set by the AI): text_visible matches this case-insensitive regular expression instead of text. */
  pattern?: string;
};

export type VerifyResult = { passed: boolean; measured: string };

const WAIT_MS = 5_000;
const ABSENT_SETTLE_MS = 1_500;
const POLL_MS = 250;

// Same containers as click's "within" (src/replay.ts), so the agent scopes checks the way it scopes clicks.
const CONTAINERS =
  '[role=row], tr, [role=dialog], dialog, [role=region], section, li, article, [role=listitem], [role=group], form, [role=list], ul, ol, table, main';

/** The innermost containers holding `within` (not every ancestor up to <main>), or the whole page. */
function scope(page: Page, within: string | null): Page | Locator {
  if (!within) return page;
  const holding = () => page.locator(CONTAINERS).filter({ hasText: within });
  return holding().filter({ hasNot: holding() });
}

function items(page: Page, v: VerifyInput): Locator {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return scope(page, v.within)
    .getByRole(v.role as any, v.name ? { name: v.name } : {})
    .filter({ visible: true });
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** Retry `probe` until it reports ok or the time is up; return the last measurement. */
async function poll<T extends { ok: boolean }>(probe: () => Promise<T>, ms = WAIT_MS): Promise<T> {
  const deadline = Date.now() + ms;
  let last = await probe();
  while (!last.ok && Date.now() < deadline) {
    await new Promise(r => setTimeout(r, POLL_MS));
    last = await probe();
  }
  return last;
}

function need<K extends keyof VerifyInput>(v: VerifyInput, ...keys: K[]): string | null {
  const missing = keys.filter(k => v[k] === null || v[k] === '');
  return missing.length ? `"${v.kind}" needs ${missing.join(' and ')}.` : null;
}

/**
 * " within ..." for the measurement, naming the container actually searched, so a check that
 * widened to a big area (e.g. <main>, because the text sits in a plain <div>) says so.
 */
async function describeScope(page: Page, within: string | null): Promise<string> {
  if (!within) return '';
  const box = scope(page, within) as Locator;
  const n = await box.count();
  if (!n) return ` within "${within}" (no container holds that text, so nothing was found)`;
  const what = await box.first().evaluate(el => {
    const name =
      el.getAttribute('aria-label') || el.querySelector('h1,h2,h3,h4,legend,caption')?.textContent?.trim() || '';
    return `<${el.tagName.toLowerCase()}${el.getAttribute('role') ? ` role=${el.getAttribute('role')}` : ''}>${name ? ` "${name.slice(0, 40)}"` : ''}`;
  });
  return ` within "${within}" (searched ${n > 1 ? `${n} containers, first ` : ''}${what})`;
}

/** Measure one check on the live page. Never throws for a failed check; only for bad input. */
export async function runVerify(page: Page, v: VerifyInput): Promise<VerifyResult> {
  const r = await measure(page, v);
  // Described after measuring: the container (e.g. a results list) may only appear once data loads.
  return { ...r, measured: r.measured.replace(WHERE, await describeScope(page, v.within)) };
}

const WHERE = '\u0000where\u0000';

async function measure(page: Page, v: VerifyInput): Promise<VerifyResult> {
  const where = v.within ? WHERE : '';
  switch (v.kind) {
    case 'text_visible': {
      const bad = need(v, 'text');
      if (bad) throw new Error(bad);
      const r = await poll(async () => ({
        ok:
          (await scope(page, v.within)
            .getByText(v.pattern ? new RegExp(v.pattern, 'i') : v.text!)
            .filter({ visible: true })
            .count()) > 0
      }));
      return {
        passed: r.ok,
        measured: r.ok
          ? `"${v.text}" is visible${where}`
          : `"${v.text}" was not visible${where} within ${WAIT_MS / 1000}s`
      };
    }
    case 'text_absent': {
      const bad = need(v, 'text');
      if (bad) throw new Error(bad);
      // Give late messages (errors after a request) time to appear before calling it absent.
      await page.waitForTimeout(ABSENT_SETTLE_MS);
      const n = await scope(page, v.within).getByText(v.text!).filter({ visible: true }).count();
      return {
        passed: n === 0,
        measured:
          n === 0 ? `"${v.text}" is not shown${where}` : `"${v.text}" IS shown${where} (${n} time${n === 1 ? '' : 's'})`
      };
    }
    case 'url_contains': {
      const bad = need(v, 'text');
      if (bad) throw new Error(bad);
      const r = await poll(async () => {
        const url = decodeURIComponent(page.url());
        return { ok: url.includes(v.text!), url };
      });
      return { passed: r.ok, measured: `URL is ${r.url}` };
    }
    case 'count': {
      const bad = need(v, 'role', 'compare', 'number');
      if (bad) throw new Error(bad);
      const n = v.number!;
      const fits = (c: number) => (v.compare === 'equals' ? c === n : v.compare === 'at_least' ? c >= n : c <= n);
      const r = await poll(async () => {
        const c = await items(page, v).count();
        return { ok: fits(c), c };
      });
      const expected = `${v.compare === 'equals' ? '' : v.compare === 'at_least' ? 'at least ' : 'at most '}${n}`;
      return {
        passed: r.ok,
        measured: `${r.c} ${v.role}${v.name ? ` "${v.name}"` : ''}${where} (expected ${expected})`
      };
    }
    case 'all_contain': {
      const bad = need(v, 'role', 'text');
      if (bad) throw new Error(bad);
      const want = norm(v.text!);
      const r = await poll(async () => {
        const texts = (await items(page, v).allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim());
        const missing = texts.filter(t => !norm(t).includes(want));
        return { ok: texts.length > 0 && missing.length === 0, total: texts.length, missing };
      });
      if (!r.total) {
        return {
          passed: false,
          measured: `no visible ${v.role} items${where} - the items may have no role (unlabeled); use a text check instead`
        };
      }
      return {
        passed: r.ok,
        measured: r.ok
          ? `all ${r.total} ${v.role} items${where} contain "${v.text}"`
          : `${r.missing.length} of ${r.total} ${v.role} items${where} don't contain "${v.text}", e.g. "${r.missing[0].slice(0, 80)}"`
      };
    }
  }
}

/**
 * What to draw on the screenshot of a failed check: a banner saying what failed, and boxes around
 * what the check looked at (where it searched, the text that shouldn't be there, the items it
 * counted, the items missing a value). `extra` adds banner lines, e.g. recent console errors.
 */
export function failureHighlight(page: Page, v: VerifyInput, r: VerifyResult, extra: string[] = []): Highlight {
  const searched: Mark[] = v.within
    ? [{ locator: scope(page, v.within) as Locator, label: 'searched here', color: 'orange' }]
    : [];
  const banner = [`✖ FAILED: ${v.check}`, r.measured, ...extra];
  switch (v.kind) {
    case 'text_visible':
      return {
        banner: [...banner.slice(0, 1), `Expected to see "${v.text}"; ${r.measured}`, ...extra],
        marks: searched
      };
    case 'text_absent':
      return {
        banner,
        marks: [
          ...searched,
          { locator: scope(page, v.within).getByText(v.text!).filter({ visible: true }), label: 'should not be here' }
        ]
      };
    case 'url_contains':
      return {
        banner: [...banner.slice(0, 1), `Expected the URL to contain "${v.text}"; ${r.measured}`, ...extra],
        marks: []
      };
    case 'count':
      return { banner, marks: [...searched, { locator: items(page, v), label: `${v.role}`, max: 30 }] };
    case 'all_contain':
      return {
        banner,
        marks: [
          ...searched,
          { locator: items(page, v).filter({ hasNotText: v.text! }), label: `no "${v.text}"`, max: 30 }
        ]
      };
  }
}

/**
 * In a saved test: when a check failed, attach a highlighted screenshot to the Playwright report
 * (npx playwright show-report) so the failure can be seen, not just read.
 */
export async function attachFailure(page: Page, testInfo: TestInfo, v: VerifyInput, r: VerifyResult): Promise<void> {
  if (r.passed) return;
  const body = await highlightShot(page, failureHighlight(page, v, r), { type: 'png' });
  if (body) await testInfo.attach(`FAILED ${v.check}`.slice(0, 100), { body, contentType: 'image/png' });
}
