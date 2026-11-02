import type { BrowserContext, Locator, Page } from '@playwright/test';

// Watch mode (WATCH=true, or any `npm run watch:*` script) runs the scripted, non-AI
// workflows the way a person would: in a visible browser, a red cursor glides to each
// element, the element is outlined, there is a short pause, text is typed key by key,
// and a banner at the bottom of the page names the current step. Off by default, so normal runs
// keep full speed. Tune with WATCH_PACE_MS, WATCH_TYPE_DELAY_MS, WATCH_STEP_PAUSE_MS.
export const watching = process.env.WATCH === 'true';

function ms(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  const value = Number(raw);
  return raw && Number.isFinite(value) && value >= 0 ? value : fallback;
}
const pace = ms('WATCH_PACE_MS', 700); // pause on each element before acting on it
const typeDelay = ms('WATCH_TYPE_DELAY_MS', 70); // delay between keystrokes
const stepPause = ms('WATCH_STEP_PAUSE_MS', 1500); // pause after each workflow step to see the result

// Plain JavaScript text, injected into every page: cursor, click pulse and step banner.
// The cursor position and step text survive navigations through sessionStorage.
const OVERLAY = `(() => {
  if (window.__qaWatch) return;
  window.__qaWatch = true;
  const store = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch { return null; } };
  const mount = () => {
    const root = document.createElement('div');
    root.id = '__qa-watch';
    root.innerHTML = '<style>#__qa-watch{pointer-events:none;position:fixed;inset:0;z-index:2147483647}'
      + '#__qa-watch .c{position:fixed;left:-40px;top:-40px;width:22px;height:22px;margin:-13px 0 0 -13px;border-radius:50%;'
      + 'background:rgba(255,64,64,.3);border:2px solid #ff4040;box-shadow:0 0 6px rgba(0,0,0,.4);transition:transform .12s,background .12s}'
      + '#__qa-watch .c.down{transform:scale(.55);background:rgba(255,64,64,.8)}'
      + '#__qa-watch .b{position:fixed;left:50%;transform:translateX(-50%);bottom:12px;max-width:70vw;padding:6px 12px;border-radius:6px;'
      + 'background:rgba(20,20,20,.85);color:#fff;font:600 14px/1.4 system-ui,sans-serif}'
      + '#__qa-watch .b:empty{display:none}</style><div class="c"></div><div class="b"></div>';
    document.documentElement.appendChild(root);
    const cursor = root.querySelector('.c'), banner = root.querySelector('.b');
    const at = (store('__qaCursor') || '').split(',');
    if (at.length === 2) { cursor.style.left = at[0] + 'px'; cursor.style.top = at[1] + 'px'; }
    banner.textContent = store('__qaStep') || '';
    window.__qaSetStep = t => { store('__qaStep', t); banner.textContent = t; };
    addEventListener('mousemove', e => {
      cursor.style.left = e.clientX + 'px'; cursor.style.top = e.clientY + 'px';
      store('__qaCursor', e.clientX + ',' + e.clientY);
    }, true);
    addEventListener('mousedown', () => cursor.classList.add('down'), true);
    addEventListener('mouseup', () => cursor.classList.remove('down'), true);
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', mount); else mount();
})()`;

// Input types that can be typed into key by key; anything else (date, color, range...) is filled directly.
const TYPEABLE = new Set(['text', 'email', 'password', 'search', 'tel', 'url', 'number', 'textarea']);
const overlaid = new WeakSet<BrowserContext>();
let patched = false;

// Move the cursor to the element, outline it, and give the viewer time to see what is about to happen.
async function approach(locator: Locator): Promise<void> {
  const page = locator.page();
  await locator.scrollIntoViewIfNeeded({ timeout: 3_000 }).catch(() => {});
  const box = await locator.boundingBox({ timeout: 1_000 }).catch(() => null);
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 25 }).catch(() => {});
  await locator
    .evaluate(
      (el, hold) => {
        const node = el as HTMLElement,
          outline = node.style.outline,
          offset = node.style.outlineOffset;
        node.style.outline = '3px solid #ff4040';
        node.style.outlineOffset = '2px';
        setTimeout(() => {
          node.style.outline = outline;
          node.style.outlineOffset = offset;
        }, hold);
      },
      pace + 500,
      { timeout: 1_000 }
    )
    .catch(() => {});
  await page.waitForTimeout(pace);
}

// Patched once per worker: every Locator shares one prototype, so this covers all scripted
// actions (journeys, recorded runner, login, discovery helpers) without touching each call site.
function patchLocator(proto: Record<string, any>): void {
  for (const name of [
    'click',
    'dblclick',
    'check',
    'uncheck',
    'setChecked',
    'selectOption',
    'setInputFiles',
    'press'
  ]) {
    const real = proto[name];
    proto[name] = async function (this: Locator, ...args: unknown[]) {
      await approach(this);
      return real.apply(this, args);
    };
  }
  const realFill = proto.fill;
  proto.fill = async function (this: Locator, value: string, options?: { timeout?: number }) {
    await approach(this);
    const kind = await this.evaluate(
      el => (el instanceof HTMLInputElement ? el.type : el.tagName.toLowerCase()),
      undefined,
      { timeout: 1_000 }
    ).catch(() => '');
    if (!value || !TYPEABLE.has(kind)) return realFill.call(this, value, options);
    await realFill.call(this, '', options);
    // Cap long values at about 3 seconds of typing.
    await this.pressSequentially(value, {
      delay: Math.min(typeDelay, 3_000 / value.length),
      timeout: options?.timeout
    });
  };
}

// Call with a page before driving it. No-op unless watch mode is on.
export async function watchPage(page: Page): Promise<void> {
  if (!watching) return;
  const context = page.context();
  if (!overlaid.has(context)) {
    overlaid.add(context);
    await context.addInitScript(OVERLAY);
  }
  await page.evaluate(OVERLAY).catch(() => {});
  if (!patched) {
    patched = true;
    patchLocator(Object.getPrototypeOf(page.locator('body')));
  }
}

// Show which role and step is running, and bring that role's window to the front.
export async function announce(page: Page, text: string): Promise<void> {
  if (!watching) return;
  await page.bringToFront().catch(() => {});
  await page
    .evaluate(t => {
      try {
        sessionStorage.setItem('__qaStep', t);
      } catch {
        /* storage blocked */
      }
      (window as any).__qaSetStep?.(t);
    }, text)
    .catch(() => {});
}

// Hold on the result of a step before the screenshot and the next step.
export async function linger(page: Page): Promise<void> {
  if (watching) await page.waitForTimeout(stepPause);
}
