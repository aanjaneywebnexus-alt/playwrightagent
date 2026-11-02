// Device profiles for k6 browser load tests. Mirrors the four main profiles in
// src/devices.ts (k6 can't import TypeScript). k6 browser runs Chromium only.

export const DEVICES = {
  phone: {
    viewport: { width: 412, height: 839 },
    deviceScaleFactor: 2.625,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'
  },
  tablet: {
    viewport: { width: 712, height: 1138 },
    deviceScaleFactor: 2.25,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 8.1.0; SM-T837A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
  },
  laptop: { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
  desktop: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false }
};

// LOAD_BROWSER_DEVICES="phone,tablet,laptop,desktop" (default all four); "all" also works.
export function browserDevices() {
  const raw = (__ENV.LOAD_BROWSER_DEVICES || 'all').trim();
  const ids =
    raw === 'all'
      ? Object.keys(DEVICES)
      : raw
          .split(',')
          .map(s => s.trim())
          .filter(Boolean);
  for (const id of ids)
    if (!DEVICES[id])
      throw new Error(`Unknown LOAD_BROWSER_DEVICES entry "${id}". Use: ${Object.keys(DEVICES).join(', ')}, all`);
  return ids;
}
