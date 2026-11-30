import type { Page } from '@playwright/test';

// Element targeting shared by the AI agent (src/prompt/agent.ts) and the tests saved from its
// runs (npm run prompt:save -> tests/generated/), so a saved test finds elements exactly the
// way the agent did when the run passed.

/** An error whose message is meant for the agent (or the test report) as-is. */
export class ToolError extends Error {}

// Button/link names that usually change data. Blocked unless mutations are enabled.
export const MUTATING =
  /\b(submit|approve|reject|delete|remove|apply|assign|verify|upload|save|send|publish|create|confirm|pay|purchase|forward|update|invite|schedule|withdraw|archive|deactivate)\b/i;

/** Elements with this ARIA role and accessible name, optionally inside a container (row, dialog, section...) containing `within`. */
export function locatorFor(page: Page, role: string, name: string, exact: boolean, within: string | null) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const byRole = (root: Page | ReturnType<Page['locator']>) => root.getByRole(role as any, { name, exact });
  if (!within) return byRole(page);
  return byRole(containersFor(page, within));
}

/** The rows, dialogs, sections... containing `within`, as "within" scopes them. */
export function containersFor(page: Page, within: string) {
  return page
    .locator(
      '[role=row], tr, [role=dialog], dialog, [role=region], section, li, article, [role=listitem], [role=group], form'
    )
    .filter({ hasText: within });
}

/**
 * The one element the locator means; fails when there are none or several different ones.
 * Hidden copies (e.g. a desktop and a mobile menu) don't count when a visible one exists. When
 * "within" still leaves several, the one closest to the "within" text wins: a card's own button
 * sits nearer its title than the same button on the next card in the list.
 */
export async function single(locator: ReturnType<Page['locator']>, what: string, within?: string | null) {
  await locator
    .first()
    .waitFor({ state: 'visible', timeout: 10_000 })
    .catch(() => {});
  const visible = locator.filter({ visible: true });
  const candidates = (await visible.count()) ? visible : locator;
  const n = await candidates.count();
  if (n === 0) throw new ToolError(`No element found for ${what}. Take a snapshot and check the exact role/name.`);
  if (n === 1) return candidates;
  // Several matches may be one element nested in several containers; dedupe by handle.
  const handles = await candidates.elementHandles();
  const unique: { handle: (typeof handles)[number]; index: number }[] = [];
  for (const [index, h] of handles.entries()) {
    let dup = false;
    for (const u of unique)
      if (await h.evaluate((a, b) => a === b, u.handle)) {
        dup = true;
        break;
      }
    if (!dup) unique.push({ handle: h, index });
  }
  if (unique.length === 1) return candidates.first();
  if (within) {
    // How many levels up each match is from the nearest ancestor that contains the "within" text.
    const distance = await Promise.all(
      unique.map(u =>
        // No named helpers inside: this runs in the browser, where tsx's name helper doesn't exist.
        u.handle.evaluate((el, text) => {
          const want = text.replace(/\s+/g, ' ').toLowerCase();
          let d = 0;
          for (let node = el.parentElement; node; node = node.parentElement, d++)
            if ((node.textContent ?? '').replace(/\s+/g, ' ').toLowerCase().includes(want)) return d;
          return Number.MAX_SAFE_INTEGER;
        }, within)
      )
    );
    const nearest = Math.min(...distance);
    const winners = unique.filter((_, i) => distance[i] === nearest);
    if (winners.length === 1) return candidates.nth(winners[0].index);
  }
  throw new ToolError(
    `${unique.length} elements match ${what}. Use "within" to scope to the right row/dialog/section, or a more exact name.`
  );
}
