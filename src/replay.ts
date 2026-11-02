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
  const containers = page
    .locator(
      '[role=row], tr, [role=dialog], dialog, [role=region], section, li, article, [role=listitem], [role=group], form'
    )
    .filter({ hasText: within });
  return byRole(containers);
}

/** The one element the locator means; fails when there are none or several different ones. */
export async function single(locator: ReturnType<Page['locator']>, what: string) {
  await locator
    .first()
    .waitFor({ state: 'visible', timeout: 10_000 })
    .catch(() => {});
  const n = await locator.count();
  if (n === 0) throw new ToolError(`No element found for ${what}. Take a snapshot and check the exact role/name.`);
  if (n > 1) {
    // Several matches may be one element nested in several containers; dedupe by handle.
    const handles = await locator.elementHandles();
    const unique: typeof handles = [];
    for (const h of handles) {
      let dup = false;
      for (const u of unique)
        if (await h.evaluate((a, b) => a === b, u)) {
          dup = true;
          break;
        }
      if (!dup) unique.push(h);
    }
    if (unique.length > 1)
      throw new ToolError(
        `${unique.length} elements match ${what}. Use "within" to scope to the right row/dialog/section, or a more exact name.`
      );
    return locator.first();
  }
  return locator;
}
