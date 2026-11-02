import { expect, test, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { aiReviewOn, reviewScreens } from './ui-ai-review.js';
import { findA11yIssues, isFailing } from './a11y.js';

// UI audit for the scripted (non-AI) workflows. After each step it measures the whole page,
// scrolling through it a screen at a time (the window, or the main inner panel on app-style
// pages), for problems that get in a user's way:
//   covered          a button/field/link whose centre is under another element, so clicks land elsewhere
//   controls-overlap two controls drawn on top of each other
//   text-overlap     text drawn over other text
//   text-on-control  text drawn over a button, field or selector it doesn't belong to
//   text-overflow    a button's label spilling out of the button
//   text-cut-off     text clipped by the box it's in (deliberate "…" or line limits are fine)
//   low-contrast     text below the WCAG AA contrast ratio against what's actually behind it
//   broken-image     an image that failed to load
//   off-screen       a control pushed outside the page width, or the page scrolling sideways
//   a11y:<rule>      WCAG 2.1 AA accessibility problems from axe-core (see a11y.ts)
// With UI_AI_REVIEW=on, Claude also looks at screenshots of each page for what measuring can't
// catch (misalignment, broken layout, placeholder text, visible errors...); see ui-ai-review.ts.
// Problems are outlined and numbered on the page (so they show in step screenshots and in
// watch mode), listed in the console, and added to the Playwright report.
// UI_AUDIT=warn (default) reports them; UI_AUDIT=fail also fails the test at the end
// (the workflow still runs to completion); UI_AUDIT=off disables the audit.
const mode = (process.env.UI_AUDIT || 'warn').trim().toLowerCase();
const MAX_SCREENS = Number(process.env.UI_AUDIT_MAX_SCREENS || 8);
const AI_SCREENS = Number(process.env.UI_AI_MAX_SCREENS || 3);

export interface UiIssue {
  kind: string;
  message: string;
  rects: { x: number; y: number; width: number; height: number }[];
  /** Groups repeats of one problem (e.g. the same low-contrast colours); defaults to the message. */
  key?: string;
  /** Set on AI review findings. */
  severity?: 'high' | 'medium' | 'low';
  /** Set on accessibility findings (axe-core impact). */
  impact?: 'critical' | 'serious' | 'moderate' | 'minor';
}

// Runs inside the page. Kept as plain JavaScript text: functions compiled by tsx
// get a __name() helper that doesn't exist in the browser.
// opts.full: run every check (first screen); otherwise only the ones that depend on what's
// on screen (covered, contrast). opts.shiftY: how far an inner scroll panel is from where it
// will be restored to, so outlines land in the right place.
// Deliberately ignored, to avoid noise: popups, dialogs, menus and toasts sitting over the page
// (they are meant to), fixed/sticky headers and bars, icons/buttons placed inside a text field
// (e.g. a show-password eye), labels over their own field, and anything hidden or aria-hidden.
const AUDIT_SCRIPT = String.raw`function (opts) {
  var vw = document.documentElement.clientWidth, vh = window.innerHeight, sx = window.scrollX, sy = window.scrollY + (opts.shiftY || 0);
  var CONTROLS = 'a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=link], [role=tab], [role=checkbox], [role=radio], [role=combobox], [role=switch], [role=menuitem], [role=option], [role=slider]';
  var LAYERS = '[role=dialog], [role=alertdialog], dialog, [role=listbox], [role=menu], [role=tooltip], [data-radix-popper-content-wrapper], [data-sonner-toaster], [aria-live]';
  var IGNORE = '#__qa-watch, #__qa-audit, [aria-hidden=true], [inert], script, style, noscript, template, svg';
  var FIELDS = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, [role=combobox]';
  var shownCache = new Map(), clipCache = new Map(), issues = [], keys = {};
  // Element pairs already reported are kept on the page across the screens of one sweep,
  // so a problem found as overlapping text on one screen isn't reported again as covered on another.
  if (opts.full || !window.__qaPairs) { window.__qaPairs = {}; window.__qaIds = new WeakMap(); }
  var pairs = window.__qaPairs, ids = window.__qaIds;

  function shown(el) {
    if (shownCache.has(el)) return shownCache.get(el);
    var ok = !el.closest(IGNORE) && (!el.checkVisibility || el.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
    if (ok) { var r = el.getBoundingClientRect(); ok = r.width > 2 && r.height > 2; }
    shownCache.set(el, ok);
    return ok;
  }
  function layer(el) { return el.closest(LAYERS) || document.body; }
  function box(r) { return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }
  function inter(a, b) { return { left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) }; }
  function w(r) { return Math.max(0, r.right - r.left); }
  function h(r) { return Math.max(0, r.bottom - r.top); }
  function area(r) { return w(r) * h(r); }
  function inside(a, b) { return a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1; }
  function onScreen(r) { return r.top >= 0 && r.left >= 0 && r.bottom <= vh && r.right <= vw; }
  // The part of the page an element's content can be seen in, after scroll/overflow containers clip it.
  function clipFor(el) {
    if (!el || el === document.documentElement || el === document.body) return { left: -1e9, top: -1e9, right: 1e9, bottom: 1e9 };
    if (clipCache.has(el)) return clipCache.get(el);
    var st = getComputedStyle(el), c = st.position === 'fixed' ? { left: -1e9, top: -1e9, right: 1e9, bottom: 1e9 } : clipFor(el.parentElement);
    var r = el.getBoundingClientRect();
    if (st.overflowX !== 'visible') c = inter(c, { left: r.left, right: r.right, top: -1e9, bottom: 1e9 });
    if (st.overflowY !== 'visible') c = inter(c, { left: -1e9, right: 1e9, top: r.top, bottom: r.bottom });
    clipCache.set(el, c);
    return c;
  }
  function visibleBox(el) { return inter(box(el.getBoundingClientRect()), clipFor(el.parentElement)); }
  function describe(el) {
    var label = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || el.getAttribute('name') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    var role = el.getAttribute('role');
    return (role || el.tagName.toLowerCase()) + (label ? ' "' + label + '"' : '');
  }
  function snippet(t) { return '"' + t.n.nodeValue.trim().replace(/\s+/g, ' ').slice(0, 40) + '"'; }
  // One problem between two elements is reported once, by the first (most specific) check that finds it.
  function owner(el) { return el.closest(CONTROLS) || el; }
  function pair(a, b) {
    a = owner(a); b = owner(b);
    window.__qaIdSeq = window.__qaIdSeq || 0;
    if (!ids.has(a)) ids.set(a, ++window.__qaIdSeq);
    if (!ids.has(b)) ids.set(b, ++window.__qaIdSeq);
    var x = ids.get(a), y = ids.get(b);
    return x < y ? x + '|' + y : y + '|' + x;
  }
  function add(kind, message, rects, a, b, key) {
    if (keys[key || message]) return;
    if (a && b) { var pk = pair(a, b); if (pairs[pk]) return; pairs[pk] = true; }
    keys[key || message] = true;
    issues.push({ kind: kind, message: message, key: key, rects: rects.map(function (r) { return { x: r.left + sx, y: r.top + sy, width: w(r), height: h(r) }; }) });
  }
  function labelFor(el, control) { var lab = el.closest('label'); return !!lab && (lab.control === control || lab.contains(control)); }
  function pinned(el) {
    for (var a = el; a && a !== document.body; a = a.parentElement) { var p = getComputedStyle(a).position; if (p === 'fixed' || p === 'sticky') return true; }
    return false;
  }

  var controls = [];
  document.querySelectorAll(CONTROLS).forEach(function (el) {
    if (controls.length >= 400 || !shown(el)) return;
    var r = visibleBox(el);
    if (w(r) > 2 && h(r) > 2) controls.push({ el: el, r: r, layer: layer(el), field: el.matches(FIELDS) });
  });

  // Controls whose centre is under something else in the same layer (on-screen ones only:
  // the browser can only tell what's on top within the window, hence the scrolling).
  controls.forEach(function (c) {
    var r = c.el.getBoundingClientRect();
    if (!onScreen(r)) return;
    var hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!hit || hit === c.el || c.el.contains(hit) || hit.contains(c.el) || labelFor(hit, c.el)) return;
    if (hit.closest('#__qa-watch, #__qa-audit') || layer(hit) !== c.layer || pinned(hit)) return;
    add('covered', describe(c.el) + ' is covered by ' + describe(hit) + ', so clicking it hits the wrong element', [c.r, box(hit.getBoundingClientRect())], c.el, hit);
  });

  // Every visible line of text, as tight glyph boxes.
  var texts = [], range = document.createRange(), walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.length < 3000 && walker.nextNode()) {
    var n = walker.currentNode, p = n.parentElement;
    if (!p || !n.nodeValue.trim() || !shown(p)) continue;
    range.selectNodeContents(n);
    var rects = range.getClientRects(), clip = clipFor(p), lyr = layer(p);
    for (var k = 0; k < rects.length; k++) {
      var raw = box(rects[k]), seen = inter(raw, clip);
      if (w(seen) >= 3 && h(seen) >= 3) texts.push({ n: n, el: p, raw: raw, r: seen, layer: lyr });
    }
  }
  texts.sort(function (x, y) { return x.r.top - y.r.top; });

  // Low contrast, against the colours actually painted behind the text (on-screen text only).
  function rgba(c) {
    var m = /rgba?\(([^)]+)\)/.exec(c || '');
    if (!m) return null;
    var p = m[1].split(/[\s,\/]+/).filter(Boolean).map(function (s) { return s.slice(-1) === '%' ? parseFloat(s) / 100 : parseFloat(s); });
    return p.length >= 3 ? { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 } : null;
  }
  function over(top, under) { var a = top.a; return { r: top.r * a + under.r * (1 - a), g: top.g * a + under.g * (1 - a), b: top.b * a + under.b * (1 - a), a: 1 }; }
  function lum(c) {
    function ch(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
  }
  function hex(c) { return '#' + [c.r, c.g, c.b].map(function (v) { return ('0' + Math.round(v).toString(16)).slice(-2); }).join(''); }
  // The colour behind the text, or null when an image, video, gradient or canvas is behind it.
  function backgroundAt(t) {
    var stack = document.elementsFromPoint((t.r.left + t.r.right) / 2, (t.r.top + t.r.bottom) / 2);
    var start = stack.indexOf(t.el);
    if (start < 0) start = stack.findIndex(function (e) { return e.contains(t.el); });
    if (start < 0) return null;
    var layers = [];
    for (var i = start; i < stack.length; i++) {
      var e = stack[i];
      if (e.closest('#__qa-watch, #__qa-audit')) continue;
      if (/^(IMG|VIDEO|CANVAS|PICTURE|IFRAME|svg)$/i.test(e.tagName)) return null;
      var st = getComputedStyle(e);
      if (st.backgroundImage !== 'none') return null;
      for (var ps = 0; ps < 2; ps++) {
        var pst = getComputedStyle(e, ps ? '::after' : '::before'), pc = rgba(pst.backgroundColor);
        if (pst.content !== 'none' && (pst.backgroundImage !== 'none' || (pc && pc.a > 0))) return null;
      }
      var c = rgba(st.backgroundColor);
      if (c && c.a > 0) { layers.push(c); if (c.a >= 0.99) break; }
    }
    var result = { r: 255, g: 255, b: 255, a: 1 };
    for (var j = layers.length - 1; j >= 0; j--) result = layers[j].a >= 0.99 ? layers[j] : over(layers[j], result);
    return result;
  }
  var contrastDone = new Set();
  // Background layers are often marked pointer-events:none, which hides them from
  // elementsFromPoint; make everything hit-testable while measuring, then restore.
  var hitAll = document.createElement('style');
  hitAll.textContent = '* { pointer-events: auto !important; }';
  document.documentElement.appendChild(hitAll);
  try { texts.forEach(function (t) {
    if (contrastDone.has(t.el) || !onScreen(t.r) || t.el.closest(':disabled, [aria-disabled=true], [disabled]')) return;
    contrastDone.add(t.el);
    var st = getComputedStyle(t.el), fg = rgba(st.color);
    if (!fg || fg.a === 0) return;
    var bg = backgroundAt(t);
    if (!bg) return;
    if (fg.a < 1) fg = over(fg, bg);
    var l1 = lum(fg), l2 = lum(bg), ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    var size = parseFloat(st.fontSize), weight = parseInt(st.fontWeight, 10) || 400;
    var need = size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
    if (ratio < need) add('low-contrast', 'text ' + snippet(t) + ' is hard to read: contrast ' + ratio.toFixed(2) + ':1, needs ' + need + ':1 (' + hex(fg) + ' on ' + hex(bg) + '; other text with the same colours has the same problem)',
      [t.r], null, null, 'contrast|' + hex(fg) + '|' + hex(bg) + '|' + need);
  }); } finally { hitAll.remove(); }

  if (opts.full) {
    // Controls drawn over each other.
    for (var i = 0; i < controls.length; i++) for (var j = i + 1; j < controls.length; j++) {
      var a = controls[i], b = controls[j];
      if (a.layer !== b.layer || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      if ((a.field && inside(b.r, a.r)) || (b.field && inside(a.r, b.r))) continue;
      // A small control placed wholly inside a bigger one is a design pattern, not a bug:
      // the expand arrow on a menu item, the x on a tag, a badge button on a card.
      if ((inside(b.r, a.r) && area(b.r) < 0.25 * area(a.r)) || (inside(a.r, b.r) && area(a.r) < 0.25 * area(b.r))) continue;
      var o = inter(a.r, b.r);
      if (w(o) > 2 && h(o) > 2 && area(o) > 0.1 * Math.min(area(a.r), area(b.r)))
        add('controls-overlap', describe(a.el) + ' overlaps ' + describe(b.el), [a.r, b.r], a.el, b.el);
    }

    // Text over text.
    for (var i = 0; i < texts.length; i++) for (var j = i + 1; j < texts.length && texts[j].r.top < texts[i].r.bottom; j++) {
      var a = texts[i], b = texts[j];
      if (a.n === b.n || a.layer !== b.layer) continue;
      var o = inter(a.r, b.r);
      if (area(o) > 0.25 * Math.min(area(a.r), area(b.r))) add('text-overlap', 'text ' + snippet(a) + ' overlaps text ' + snippet(b), [a.r, b.r], a.el, b.el);
    }

    // The box that clips this text, unless the clipping is deliberate ("…", line clamp) or scrollable.
    function cutter(el, raw) {
      for (var a = el, d = 0; a && a !== document.body && d < 8; a = a.parentElement, d++) {
        var st = getComputedStyle(a), r = a.getBoundingClientRect();
        if (st.textOverflow === 'ellipsis' || (st.webkitLineClamp && st.webkitLineClamp !== 'none')) return null;
        var outX = raw.right > r.right + 2 || raw.left < r.left - 2, outY = raw.bottom > r.bottom + 2 || raw.top < r.top - 2;
        var hideX = st.overflowX === 'hidden' || st.overflowX === 'clip', hideY = st.overflowY === 'hidden' || st.overflowY === 'clip';
        if ((outX && hideX) || (outY && hideY)) return r.width > 10 && r.height > 8 ? a : null;
        if ((outX && !hideX && st.overflowX !== 'visible') || (outY && !hideY && st.overflowY !== 'visible')) return null;
        if (st.position === 'fixed') return null;
      }
      return null;
    }

    texts.forEach(function (t) {
      // Text over a control it isn't part of.
      controls.forEach(function (c) {
        if (c.el.contains(t.n) || c.layer !== t.layer || labelFor(t.el, c.el)) return;
        if (area(inter(t.r, c.r)) > 0.3 * area(t.r)) add('text-on-control', 'text ' + snippet(t) + ' sits on top of ' + describe(c.el), [t.r, c.r], t.el, c.el);
      });
      // Button labels spilling out of their button.
      var btn = t.el.closest('button, [role=button], [role=tab]');
      if (btn && shown(btn)) {
        var br = btn.getBoundingClientRect(), bst = getComputedStyle(btn);
        if (bst.overflow === 'visible' && bst.textOverflow !== 'ellipsis' && (t.raw.right > br.right + 2 || t.raw.left < br.left - 2 || t.raw.bottom > br.bottom + 2 || t.raw.top < br.top - 2))
          add('text-overflow', 'label of ' + describe(btn) + ' spills out of the button', [box(br), t.raw], t.el, btn);
      }
      // Text partly hidden by the box it's in.
      if (w(t.raw) - w(t.r) > 2 || h(t.raw) - h(t.r) > 2) {
        var cut = cutter(t.el, t.raw);
        if (cut) add('text-cut-off', 'text ' + snippet(t) + ' is cut off by ' + describe(cut), [box(cut.getBoundingClientRect()), t.raw], t.el, cut);
      }
    });

    // Images that failed to load.
    document.querySelectorAll('img').forEach(function (img) {
      var src = img.currentSrc || img.getAttribute('src') || '';
      if (!src || /\.svg(\?|#|$)/i.test(src) || !shown(img) || !img.complete || img.naturalWidth > 0) return;
      var name = img.getAttribute('alt') || src.split('/').pop().split('?')[0].slice(0, 50);
      add('broken-image', 'image "' + name + '" failed to load', [visibleBox(img)]);
    });

    // Controls pushed off the side of the page.
    controls.forEach(function (c) {
      if (c.r.right > vw + 2 || c.r.left < -2) add('off-screen', describe(c.el) + ' is partly outside the page width (x ' + Math.round(c.r.left) + ' to ' + Math.round(c.r.right) + ', page is ' + vw + 'px)', [c.r]);
    });
    var sw = document.documentElement.scrollWidth;
    if (sw > vw + 2) add('off-screen', 'page scrolls sideways: content is ' + sw + 'px wide in a ' + vw + 'px window', []);
  }
  return issues;
}`;

// Picks what scrolls: the window, or on app-style pages (fixed shell, scrolling content panel)
// the largest scrollable panel. Kept on window.__qaScroller for the steps that follow.
const SCROLLER_SCRIPT = String.raw`function () {
  var doc = document.scrollingElement || document.documentElement, best = null;
  if (doc.scrollHeight - doc.clientHeight < 50) {
    document.querySelectorAll('body *').forEach(function (el) {
      if (el.clientHeight < window.innerHeight * 0.4) return;
      var gain = el.scrollHeight - el.clientHeight;
      if (gain < 50 || (best && gain <= best.gain) || !/(auto|scroll)/.test(getComputedStyle(el).overflowY)) return;
      best = { el: el, gain: gain };
    });
  }
  var s = best ? best.el : doc;
  window.__qaScroller = s;
  return { top: s.scrollTop, height: s.scrollHeight, view: s.clientHeight, inner: !!best };
}`;

// Outlines each issue's elements, numbered to match the report.
const MARK_SCRIPT = String.raw`function (issues) {
  var old = document.getElementById('__qa-audit');
  if (old) old.remove();
  var root = document.createElement('div');
  root.id = '__qa-audit';
  root.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:2147483646;pointer-events:none';
  issues.forEach(function (issue, i) {
    issue.rects.forEach(function (r, j) {
      var b = document.createElement('div');
      b.style.cssText = 'position:absolute;box-sizing:border-box;border:2px dashed #ff8c00;background:rgba(255,140,0,.12);left:' + r.x + 'px;top:' + r.y + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
      if (j === 0) {
        var tag = document.createElement('div');
        tag.textContent = 'UI ' + (i + 1);
        tag.style.cssText = 'position:absolute;left:-2px;top:-20px;padding:1px 5px;background:#ff8c00;color:#000;font:700 11px/16px system-ui,sans-serif;border-radius:3px;white-space:nowrap';
        b.appendChild(tag);
      }
      root.appendChild(b);
    });
  });
  document.documentElement.appendChild(root);
}`;

// Test overlays (watch-mode cursor, issue outlines) are hidden in screenshots sent for AI review.
const HIDE_OVERLAYS = '#__qa-watch, #__qa-audit { display: none !important; }';

type Scroller = { top: number; height: number; view: number; inner: boolean };

// Run `each` once per screen, top to bottom (at most `max` screens), then scroll back to where the page was.
async function eachScreen(
  page: Page,
  max: number,
  each: (index: number, shiftY: number) => Promise<void>
): Promise<void> {
  const s = (await page.evaluate(`(${SCROLLER_SCRIPT})()`).catch(() => null)) as Scroller | null;
  if (!s) return;
  const screens = Math.max(1, Math.min(max, Math.ceil(s.height / Math.max(1, s.view))));
  try {
    for (let i = 0; i < screens; i++) {
      let at = s.top;
      if (screens > 1) {
        at = await page.evaluate(y => {
          const el = (window as any).__qaScroller;
          el.scrollTop = y;
          return el.scrollTop as number;
        }, i * s.view);
        await page.waitForTimeout(150);
      }
      await each(i, s.inner ? at - s.top : 0);
      if (at + s.view >= s.height - 2) break;
    }
  } finally {
    if (screens > 1)
      await page
        .evaluate(y => {
          (window as any).__qaScroller.scrollTop = y;
        }, s.top)
        .catch(() => {});
  }
}

async function measure(page: Page): Promise<UiIssue[]> {
  const found = new Map<string, UiIssue>();
  await eachScreen(page, MAX_SCREENS, async (i, shiftY) => {
    const issues = await page.evaluate(`(${AUDIT_SCRIPT})(${JSON.stringify({ full: i === 0, shiftY })})`).then(
      r => r as UiIssue[],
      () => []
    );
    for (const issue of issues)
      if (!found.has(issue.key ?? issue.message)) found.set(issue.key ?? issue.message, issue);
  });
  return [...found.values()];
}

// Measure the page as it is now, without reporting anything. Only problems seen in two passes
// 600ms apart are kept, so animations and transitions mid-flight aren't reported.
// Also used by the AI agent's check_layout tool and the site explorer.
export async function findUiIssues(page: Page): Promise<UiIssue[]> {
  await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
  const first = await measure(page);
  if (!first.length) return [];
  await page.waitForTimeout(600);
  const firstKeys = new Set(first.map(f => f.key ?? f.message));
  return (await measure(page)).filter(i => firstKeys.has(i.key ?? i.message));
}

// Pages already sent for AI review, per test: the same page (path + visible text) is reviewed once.
const aiReviewed = new Map<string, Set<string>>();

async function aiReview(page: Page, where: string, measured: UiIssue[], testId: string): Promise<UiIssue[]> {
  const signature = await page
    .evaluate(() => location.pathname + '|' + (document.body?.innerText ?? '').slice(0, 4000))
    .catch(() => '');
  const key = createHash('sha1').update(signature).digest('hex');
  const done = aiReviewed.get(testId) ?? new Set<string>();
  aiReviewed.set(testId, done);
  if (done.has(key)) return [];
  done.add(key);
  return reviewWithAi(page, where, measured);
}

/** AI visual review of the page as it is now (screenshots from the top); see ui-ai-review.ts. */
export async function reviewWithAi(page: Page, where: string, measured: UiIssue[]): Promise<UiIssue[]> {
  const shots: Buffer[] = [];
  await eachScreen(page, AI_SCREENS, async () => {
    await page.waitForTimeout(100);
    shots.push(await page.screenshot({ type: 'jpeg', quality: 70, style: HIDE_OVERLAYS }));
  });
  if (!shots.length) return [];
  const size = page.viewportSize() ?? (await page.evaluate(() => ({ width: innerWidth, height: innerHeight })));
  const found = await reviewScreens(shots, {
    where,
    url: page.url().replace(/[?#].*$/, ''),
    viewport: `${size.width}x${size.height}`,
    known: measured.map(m => m.message)
  });
  return found.map(f => ({
    kind: `ai:${f.category}`,
    severity: f.severity,
    rects: [],
    message: `[${f.severity}] ${f.description} (where: ${f.where}${shots.length > 1 ? `, screen ${f.screen} of ${shots.length}` : ''})`
  }));
}

// Audit the page and report problems into the running Playwright test. Outside a Playwright
// test (e.g. the AI prompt agent, which uses findUiIssues via check_layout) it does nothing.
export async function auditUi(page: Page, where: string): Promise<UiIssue[]> {
  if (mode === 'off') return [];
  let info: ReturnType<typeof test.info>;
  try {
    info = test.info();
  } catch {
    return [];
  }
  const measured = [...(await findUiIssues(page)), ...(await findA11yIssues(page))];
  const issues = [...measured, ...(aiReviewOn ? await aiReview(page, where, measured, info.testId) : [])];
  if (!issues.length) return [];

  await markUiIssues(page, issues);
  const url = page.url().replace(/[?#].*$/, '');
  const text = issues.map((i, n) => `UI ${n + 1}. [${i.kind}] ${i.message}`).join('\n');
  console.warn(`\nUI issues at "${where}" (${url}):\n${text}\n`);
  const shot = await page.screenshot().catch(() => undefined);
  if (shot) await info.attach(`UI issues - ${where}.png`, { body: shot, contentType: 'image/png' });
  await info.attach(`UI issues - ${where}.txt`, { body: `${url}\n${text}\n`, contentType: 'text/plain' });

  const done = reported.get(info.testId) ?? new Set<string>();
  reported.set(info.testId, done);
  const fresh = issues.filter(i => !done.has(`${url}|${i.key ?? i.message}`));
  for (const i of fresh) {
    done.add(`${url}|${i.key ?? i.message}`);
    info.annotations.push({ type: `UI issue: ${i.kind}`, description: `${where} (${url}): ${i.message}` });
  }
  // Low contrast, non-critical accessibility findings and visual changes are reported, not failed;
  // AI findings fail only when rated high severity.
  const failing = fresh.filter(isFailing);
  if (mode === 'fail' && failing.length)
    expect
      .soft(
        failing.map(i => i.message),
        `UI issues at "${where}"`
      )
      .toEqual([]);
  return issues;
}

// Issues already reported per test, so a problem on a shared page (e.g. the nav bar) is reported once.
const reported = new Map<string, Set<string>>();

/** Outline and number the issues on the page (UI 1, UI 2...), matching their order in the list. */
export async function markUiIssues(page: Page, issues: UiIssue[]): Promise<void> {
  await page.evaluate(`(${MARK_SCRIPT})(${JSON.stringify(issues)})`).catch(() => {});
}

// Remove the outlines before the workflow carries on.
export async function clearUiMarks(page: Page): Promise<void> {
  await page.evaluate(() => document.getElementById('__qa-audit')?.remove()).catch(() => {});
}
