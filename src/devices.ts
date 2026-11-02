import { devices, type BrowserContextOptions } from '@playwright/test';

// Device profiles shared by the prompt agent and the Playwright projects.
// The four main types run in Chromium (Android phone/tablet emulation is native
// to Chromium). "iphone"/"ipad" use WebKit, Safari's engine, for iOS checks.
// Any other Playwright device name ("Galaxy S24", "iPad Mini", ...) also works.
// load/lib/devices.js mirrors the four main profiles for k6 browser load tests.

export type DeviceProfile = {
  id: string;
  label: string;
  browser: 'chromium' | 'webkit' | 'firefox';
  context: BrowserContextOptions;
};

const mobileHint =
  'Small touch screen: navigation may be behind a menu (hamburger) button, tables may become cards, and content may need scrolling.';

export const DEVICE_PRESETS: Record<string, DeviceProfile & { hint: string }> = {
  phone: {
    id: 'phone',
    label: 'Smartphone (Pixel 7, 412x839, touch)',
    browser: 'chromium',
    context: { ...devices['Pixel 7'] },
    hint: mobileHint
  },
  tablet: {
    id: 'tablet',
    label: 'Tablet (Galaxy Tab S4, 712x1138 portrait, touch)',
    browser: 'chromium',
    context: { ...devices['Galaxy Tab S4'] },
    hint: 'Medium touch screen in portrait: layout may switch to a collapsed sidebar or mobile menu.'
  },
  laptop: {
    id: 'laptop',
    label: 'Laptop (1366x768)',
    browser: 'chromium',
    context: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } },
    hint: 'Short laptop screen: content below the fold may need scrolling.'
  },
  desktop: {
    id: 'desktop',
    label: 'Desktop (1920x1080)',
    browser: 'chromium',
    context: { ...devices['Desktop Chrome'], viewport: { width: 1920, height: 1080 } },
    hint: 'Large desktop screen.'
  },
  iphone: {
    id: 'iphone',
    label: 'iPhone 15 (Safari/WebKit, 393x659, touch)',
    browser: 'webkit',
    context: { ...devices['iPhone 15'] },
    hint: mobileHint
  },
  ipad: {
    id: 'ipad',
    label: 'iPad Pro 11 (Safari/WebKit, 834x1194, touch)',
    browser: 'webkit',
    context: { ...devices['iPad Pro 11'] },
    hint: 'Medium touch screen in portrait: layout may switch to a collapsed sidebar or mobile menu.'
  },
  // Same desktop size in the other two engines, for cross-browser checks.
  firefox: {
    id: 'firefox',
    label: 'Firefox desktop (1920x1080)',
    browser: 'firefox',
    context: { ...devices['Desktop Firefox'], viewport: { width: 1920, height: 1080 } },
    hint: 'Large desktop screen in Firefox.'
  },
  safari: {
    id: 'safari',
    label: 'Safari desktop (WebKit, 1920x1080)',
    browser: 'webkit',
    context: { ...devices['Desktop Safari'], viewport: { width: 1920, height: 1080 } },
    hint: 'Large desktop screen in Safari (WebKit).'
  }
};

export const MAIN_DEVICES = ['phone', 'tablet', 'laptop', 'desktop'];

/** "phone,tablet" | "all" | "Galaxy S24" -> device profiles. Defaults to desktop. */
export function resolveDevices(spec?: string): Array<DeviceProfile & { hint: string }> {
  const raw = (spec || process.env.PROMPT_DEVICES || 'desktop').trim();
  const ids =
    raw.toLowerCase() === 'all'
      ? MAIN_DEVICES
      : raw
          .split(',')
          .map(s => s.trim())
          .filter(Boolean);
  return ids.map(id => {
    const preset = DEVICE_PRESETS[id.toLowerCase()];
    if (preset) return preset;
    const pw = devices[id] ?? Object.entries(devices).find(([n]) => n.toLowerCase() === id.toLowerCase())?.[1];
    if (!pw)
      throw new Error(
        `Unknown device "${id}". Use ${Object.keys(DEVICE_PRESETS).join(', ')}, all, or a Playwright device name like "Galaxy S24".`
      );
    const vp = pw.viewport;
    return {
      id: id.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      label: `${id} (${vp.width}x${vp.height}${pw.hasTouch ? ', touch' : ''})`,
      browser: pw.defaultBrowserType,
      context: { ...pw },
      hint: pw.isMobile ? mobileHint : ''
    };
  });
}
