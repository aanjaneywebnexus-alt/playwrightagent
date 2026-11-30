import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';

// Shared pieces for the HEADED security demos: on-page captions/panels, per-step screenshots, and a
// stitched "strip" image of every step for a slide deck. See tests/nosotros/*-demo.spec.ts.
// Screenshots go to artifacts/nosotros/demos/<name>/NN-label.png and a <name>-strip.png.

const DEMOS = path.resolve('artifacts/nosotros/demos');

export type Tone = 'info' | 'bad' | 'good';
const BG: Record<Tone, string> = { info: '#0b3d91', bad: '#b00020', good: '#0a7d33' };

/** Full-width caption banner across the top of the page (what the viewer is seeing right now). */
export async function caption(page: Page, step: string, text: string, tone: Tone = 'info') {
  await page.evaluate(
    ([step, text, bg]) => {
      document.getElementById('qa-caption')?.remove();
      const bar = document.createElement('div');
      bar.id = 'qa-caption';
      bar.style.cssText =
        `position:fixed;top:0;left:0;right:0;z-index:2147483647;padding:14px 20px;` +
        `font:600 18px/1.4 system-ui,Segoe UI,Arial;color:#fff;background:${bg};box-shadow:0 2px 10px rgba(0,0,0,.35)`;
      bar.innerHTML = `<span style="opacity:.75">${step}</span>&nbsp;&nbsp;${text}`;
      document.body.appendChild(bar);
    },
    [step, text, BG[tone]] as const
  );
}

/** A result card under the caption. */
export async function panel(page: Page, html: string, border: string) {
  await page.evaluate(
    ([html, border]) => {
      document.getElementById('qa-panel')?.remove();
      const p = document.createElement('div');
      p.id = 'qa-panel';
      p.style.cssText =
        `position:fixed;top:72px;left:50%;transform:translateX(-50%);z-index:2147483646;max-width:760px;` +
        `width:92%;background:#fff;border:3px solid ${border};border-radius:10px;padding:20px 24px;` +
        `font:14px/1.5 system-ui,Segoe UI,Arial;color:#111;box-shadow:0 12px 40px rgba(0,0,0,.4)`;
      p.innerHTML = html;
      document.body.appendChild(p);
    },
    [html, border] as const
  );
}

/** Green "BLOCKED" / red "ALLOWED" verdict snippet for a panel. */
export const verdict = (secure: boolean, status: number) =>
  secure
    ? `<span style="color:#0a7d33;font-weight:700">BLOCKED (HTTP ${status}) ✅</span>`
    : `<span style="color:#b00020;font-weight:700">ALLOWED (HTTP ${status}) ❌</span>`;

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);

/**
 * A per-demo screenshot recorder. `shot(page, label)` saves a numbered PNG; `strip(page)` stitches
 * them all into one tall image for a deck. Returns absolute paths so the test can print them.
 */
export function makeShots(name: string) {
  const dir = path.join(DEMOS, name);
  rmSync(dir, { recursive: true, force: true }); // fresh each run
  mkdirSync(dir, { recursive: true });
  const steps: { file: string; label: string }[] = [];

  async function shot(page: Page, label: string) {
    const n = String(steps.length + 1).padStart(2, '0');
    const file = path.join(dir, `${n}-${slug(label)}.png`);
    await page.screenshot({ path: file }).catch(() => {});
    steps.push({ file, label });
    return file;
  }

  /** Build one tall image showing every captured step, labelled, saved as <name>-strip.png. */
  async function strip(page: Page) {
    const blocks = steps
      .map(({ file, label }, i) => {
        const b64 = readFileSync(file).toString('base64');
        return (
          `<figure style="margin:0 0 18px">` +
          `<figcaption style="font:700 16px system-ui;color:#0b3d91;margin:0 0 6px">` +
          `${String(i + 1).padStart(2, '0')} — ${label}</figcaption>` +
          `<img src="data:image/png;base64,${b64}" style="width:900px;display:block;border:1px solid #ccc"/>` +
          `</figure>`
        );
      })
      .join('');
    await page.setViewportSize({ width: 960, height: 900 });
    await page.setContent(
      `<!doctype html><meta charset="utf-8"><body style="margin:0;padding:20px;background:#f2f2f2">` +
        `<h1 style="font:800 24px system-ui;color:#111">${name} — step-by-step</h1>${blocks}</body>`
    );
    const out = path.resolve('artifacts/nosotros', `${name}-strip.png`);
    await page.screenshot({ path: out, fullPage: true }).catch(() => {});
    return out;
  }

  return { dir, shot, strip, get count() {
    return steps.length;
  } };
}
