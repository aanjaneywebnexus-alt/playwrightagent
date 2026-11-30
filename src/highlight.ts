import type { Locator, Page } from '@playwright/test';

// Failure screenshots that show what went wrong: a red banner saying what failed, and boxes with
// labels around the elements involved. The boxes and banner are drawn over the page only for the
// screenshot and removed straight after, so the page itself is never changed. Used by the AI
// agent (src/prompt/agent.ts), the checks in src/prompt/verify.ts and the tests saved from runs.

export type Mark = {
  locator: Locator;
  /** Shown next to the box; several matches are also numbered 1, 2, 3... */
  label?: string;
  /** red: the problem; orange: where something was looked for. */
  color?: 'red' | 'orange';
  /** Most elements of this locator to box (default 12). */
  max?: number;
};
export type Highlight = { banner: string[]; marks: Mark[] };

const COLORS = { red: '#d1242f', orange: '#e36209' };
const OVERLAY_ID = '__qa_failure_highlight';

/** Screenshot of the visible page with the failure drawn on it, or undefined if that fails. Never throws. */
export async function highlightShot(
  page: Page,
  h: Highlight,
  shot: { path?: string; type?: 'jpeg' | 'png' } = {}
): Promise<Buffer | undefined> {
  try {
    // Bring the first marked element into view so the boxes land on the screenshot.
    for (const m of h.marks) {
      const first = m.locator.first();
      if (await first.isVisible().catch(() => false)) {
        await first.scrollIntoViewIfNeeded({ timeout: 2_000 }).catch(() => {});
        break;
      }
    }
    const boxes: { x: number; y: number; width: number; height: number; label: string; color: string }[] = [];
    for (const m of h.marks) {
      const els = (await m.locator.all().catch(() => [])).slice(0, m.max ?? 12);
      for (const [i, el] of els.entries()) {
        const box = await el.boundingBox({ timeout: 1_000 }).catch(() => null);
        if (!box || !box.width || !box.height) continue;
        const label = els.length > 1 ? `${i + 1}${m.label ? ` · ${m.label}` : ''}` : (m.label ?? '');
        boxes.push({ ...box, label, color: COLORS[m.color ?? 'red'] });
      }
    }
    await page.evaluate(
      ({ id, banner, boxes }) => {
        const root = document.createElement('div');
        root.id = id;
        root.style.cssText =
          'position:fixed;inset:0;pointer-events:none;z-index:2147483647;font:13px/1.35 Arial,sans-serif';
        const top = document.createElement('div');
        top.style.cssText =
          'position:absolute;left:0;right:0;top:0;background:#d1242f;color:#fff;padding:6px 10px;font-weight:bold;white-space:pre-wrap;box-shadow:0 2px 6px rgba(0,0,0,.35)';
        top.textContent = banner.join('\n');
        root.appendChild(top);
        document.documentElement.appendChild(root);
        // The banner goes to the bottom when it would cover a box near the top of the page.
        let bannerHeight = top.getBoundingClientRect().height;
        if (boxes.some(b => b.y < bannerHeight + 8)) {
          top.style.top = 'auto';
          top.style.bottom = '0';
          bannerHeight = 0;
        }
        for (const b of boxes) {
          const box = document.createElement('div');
          box.style.cssText = `position:absolute;left:${b.x - 3}px;top:${b.y - 3}px;width:${b.width + 6}px;height:${b.height + 6}px;border:3px solid ${b.color};border-radius:4px;box-sizing:border-box`;
          root.appendChild(box);
          if (!b.label) continue;
          const tag = document.createElement('div');
          tag.textContent = b.label;
          // Above the box when there's room below the banner, otherwise inside its top edge.
          const above = b.y - 24 > bannerHeight;
          tag.style.cssText = `position:absolute;left:${Math.max(0, b.x - 3)}px;top:${above ? b.y - 24 : b.y + 2}px;background:${b.color};color:#fff;padding:2px 6px;border-radius:3px;font-weight:bold;max-width:420px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis`;
          root.appendChild(tag);
        }
      },
      { id: OVERLAY_ID, banner: h.banner.map(l => l.replace(/\s+/g, ' ').slice(0, 220)), boxes }
    );
    try {
      return await page.screenshot({
        path: shot.path,
        type: shot.type ?? 'jpeg',
        ...((shot.type ?? 'jpeg') === 'jpeg' ? { quality: 70 } : {}),
        animations: 'disabled',
        caret: 'hide',
        timeout: 8_000
      });
    } finally {
      await page.evaluate(id => document.getElementById(id)?.remove(), OVERLAY_ID).catch(() => {});
    }
  } catch {
    return undefined;
  }
}
