import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import type { UiIssue } from './ui-audit.js';

// Accessibility audit (UI_A11Y=on, the default): axe-core's WCAG 2.1 A/AA rules on the page as it
// is now. Each broken rule becomes one UiIssue (kind "a11y:<rule>") listing how many elements fail
// and outlining up to 10 of them. Only "critical" problems fail a run; serious, moderate and minor
// ones are reported, like low contrast. axe's colour-contrast rule is off because ui-audit.ts
// measures contrast more accurately (it sees background layers axe can't).
export const a11yOn = !['off', 'false', '0', 'no'].includes((process.env.UI_A11Y || 'on').trim().toLowerCase());

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

export async function findA11yIssues(page: Page): Promise<UiIssue[]> {
  if (!a11yOn) return [];
  const results = await new AxeBuilder({ page })
    .withTags(TAGS)
    .disableRules(['color-contrast'])
    .exclude('#__qa-watch')
    .exclude('#__qa-audit')
    .analyze()
    .catch(() => null);
  if (!results) return [];
  const scroll = await page.evaluate(() => ({ x: scrollX, y: scrollY })).catch(() => ({ x: 0, y: 0 }));
  const issues: UiIssue[] = [];
  for (const v of results.violations) {
    const rects: UiIssue['rects'] = [];
    for (const node of v.nodes.slice(0, 10)) {
      // Targets inside iframes or shadow roots are nested arrays; those aren't outlined.
      const selector = node.target.length === 1 && typeof node.target[0] === 'string' ? node.target[0] : null;
      const box = selector
        ? await page
            .locator(selector)
            .first()
            .boundingBox({ timeout: 1_000 })
            .catch(() => null)
        : null;
      if (box) rects.push({ x: box.x + scroll.x, y: box.y + scroll.y, width: box.width, height: box.height });
    }
    const example = v.nodes[0]?.html.replace(/\s+/g, ' ').slice(0, 90) ?? '';
    const impact = (v.impact ?? 'minor') as NonNullable<UiIssue['impact']>;
    issues.push({
      kind: `a11y:${v.id}`,
      impact,
      message: `${v.help} [${impact}]: ${v.nodes.length} element(s), e.g. ${example}`,
      // Same rule failing on the same first element is the same problem across pages (shared layout).
      key: `a11y|${v.id}|${JSON.stringify(v.nodes[0]?.target ?? '')}`,
      rects
    });
  }
  return issues;
}

/** Problems that should fail a run: everything except low contrast and non-critical accessibility findings. */
export function isFailing(i: UiIssue): boolean {
  if (i.severity) return i.severity === 'high';
  if (i.kind === 'low-contrast' || i.kind === 'visual-change') return false;
  return !i.impact || i.impact === 'critical';
}
