import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { BASE, closeQuietly, loginAs, logBug, settle, type Account } from './helpers.js';
import { caption, makeShots, panel } from './demo-kit.js';

// HEADED DEMO — accessibility (WCAG 2.1 A/AA via axe-core) on each role's main page.
// Run so you can watch:  npm run test:a11y:nosotros:headed
//
// Same policy as the agent's src/a11y.ts: WCAG 2.1 A/AA rules, colour-contrast off (measured
// elsewhere), and only CRITICAL problems count. Every page already has known critical problems
// (baseline 2026-12-01), so this is a REGRESSION GUARD: it fails only when a page gains a critical
// rule that is not in its baseline. Known problems are outlined in red on screen and logged once.
// Read-only.

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

// Known critical rules per page (2026-12-01). meta-viewport = "maximum-scale=1, user-scalable=no"
// on every page (zoom disabled); label = 2 unlabelled login inputs; button-name = icon buttons with
// no accessible name; aria-allowed-attr / aria-required-children = invalid ARIA.
const PAGES: { label: string; account: Account | null; path: string; baseline: string[] }[] = [
  { label: 'Login', account: null, path: '/login', baseline: ['label', 'meta-viewport'] },
  { label: 'Teacher home', account: 'teacher', path: '/teacher/home', baseline: ['meta-viewport'] },
  { label: 'Student home', account: 'student', path: '/student/home', baseline: ['meta-viewport'] },
  { label: 'District Admin dashboard', account: 'districtadmin', path: '/home', baseline: ['button-name', 'meta-viewport'] },
  { label: 'District Admin data browser', account: 'districtadmin', path: '/data-browser', baseline: ['aria-allowed-attr', 'button-name', 'meta-viewport'] },
  { label: 'SuperAdmin home', account: 'superadmin', path: '/home', baseline: ['aria-required-children', 'button-name', 'meta-viewport'] },
  { label: 'Parent home', account: 'parent', path: '/parent/home', baseline: ['meta-viewport'] }
];

/** Outline every element of the given violations in red (string selectors only). */
async function outline(page: Page, selectors: string[]) {
  await page.evaluate(sels => {
    for (const s of sels)
      try {
        document.querySelectorAll(s).forEach(el => {
          (el as HTMLElement).style.outline = '3px solid #b00020';
          (el as HTMLElement).style.outlineOffset = '2px';
        });
      } catch {}
  }, selectors);
}

test('DEMO: accessibility — no page gains a new critical WCAG problem', async ({ browser }) => {
  test.setTimeout(600_000);
  const shots = makeShots('accessibility');
  const known: string[] = [];

  for (const p of PAGES) {
    const s = p.account ? await loginAs(browser, p.account) : null;
    const page = s ? s.page : await (await browser.newContext()).newPage();
    try {
      await page.goto(`${BASE}${p.path}`, { waitUntil: 'domcontentloaded' });
      await settle(page, 6000);
      const r = await new AxeBuilder({ page }).withTags(TAGS).disableRules(['color-contrast']).analyze();
      const critical = r.violations.filter(v => v.impact === 'critical');
      const serious = r.violations.filter(v => v.impact === 'serious');
      const fresh = critical.filter(v => !p.baseline.includes(v.id));
      for (const v of critical.filter(v => p.baseline.includes(v.id))) known.push(`${p.label}: ${v.id} — ${v.help} (${v.nodes.length})`);

      const selectors = critical.flatMap(v => v.nodes.map(n => n.target)).filter(t => t.length === 1 && typeof t[0] === 'string').map(t => t[0] as string);
      await outline(page, selectors);
      await caption(
        page,
        p.label,
        fresh.length ? `NEW critical accessibility problem(s): ${fresh.map(v => v.id).join(', ')}` : `${critical.length} known critical problem(s) outlined in red — none new.`,
        fresh.length ? 'bad' : 'info'
      );
      await panel(
        page,
        `<div style="font:700 16px system-ui;margin-bottom:6px">${p.label} — WCAG 2.1 A/AA</div>` +
          critical
            .map(
              v =>
                `<div style="color:${p.baseline.includes(v.id) ? '#b00020' : '#7a0000'}"><b>${v.id}</b> (${v.nodes.length}) — ${v.help}${p.baseline.includes(v.id) ? '' : ' <b>[NEW]</b>'}</div>`
            )
            .join('') +
          (serious.length ? `<div style="margin-top:6px;color:#444">serious (reported only): ${serious.map(v => `${v.id}(${v.nodes.length})`).join(', ')}</div>` : ''),
        fresh.length ? '#b00020' : '#0b3d91'
      );
      await page.waitForTimeout(2600);
      await shots.shot(page, `${p.label}`);

      expect.soft(fresh.map(v => v.id), `${p.label}: no critical WCAG rule beyond its baseline`).toEqual([]);
    } finally {
      if (s) await closeQuietly(s.context);
      else await page.context().close();
    }
  }

  if (known.length)
    logBug(
      'Accessibility: known critical WCAG 2.1 problems (baseline)',
      known.join('\n') +
        '\nThe site-wide one: <meta name="viewport" content="... maximum-scale=1, user-scalable=no ..."> blocks zoom on every page (WCAG 1.4.4).'
    );
  const scratch = await browser.newPage();
  const strip = await shots.strip(scratch);
  await scratch.close();
  console.log(`\nScreenshots: ${shots.count} pages in ${shots.dir}\nStrip: ${strip}\n`);
});
