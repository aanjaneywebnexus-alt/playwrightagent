// Anonymous visitors opening the site: the HTML page plus every JS/CSS bundle it
// references (what a first-time visitor downloads). Tests the web server/CDN.
import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { BASE_URL, baseThresholds, stagesFor, thinkTime, userAgent } from './lib/config.js';

const PAGES = (__ENV.LOAD_PUBLIC_PAGES || '/,/login')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);
// Fraction of visits that are returning visitors with cached assets (HTML only).
const CACHED_RATIO = Number(__ENV.LOAD_CACHED_RATIO || 0.5);

export const options = {
  scenarios: {
    visitors: { executor: 'ramping-vus', startVUs: 0, stages: stagesFor(), gracefulRampDown: '30s', exec: 'visitors' }
  },
  thresholds: {
    ...baseThresholds,
    ...Object.fromEntries(PAGES.map(p => [`http_req_duration{name:GET page ${p}}`, ['p(95)<2000']])),
    'http_req_duration{name:GET asset js}': ['p(95)<3000'],
    'http_req_duration{name:GET asset css}': ['p(95)<2000']
  }
};

export function setup() {
  // Read the asset list from the live HTML once, so new deploys are picked up automatically.
  const res = http.get(`${BASE_URL}/login`, { tags: { name: 'setup' } });
  const assets = [
    ...new Set([...String(res.body).matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map(m => m[1]))
  ];
  return { assets };
}

export function visitors(data) {
  const page = PAGES[Math.floor(Math.random() * PAGES.length)];
  group(`page ${page}`, () => {
    const params = { headers: { 'User-Agent': userAgent(), Accept: 'text/html' }, tags: { name: `GET page ${page}` } };
    const html = http.get(`${BASE_URL}${page}`, params);
    check(html, {
      'page 200': r => r.status === 200,
      'page has app root': r => String(r.body).includes('<div id="root"') || String(r.body).includes('/assets/')
    });
    if (Math.random() >= CACHED_RATIO && data.assets.length) {
      const res = http.batch(
        data.assets.map(a => [
          'GET',
          `${BASE_URL}${a}`,
          null,
          {
            headers: { 'User-Agent': userAgent() },
            tags: { name: a.endsWith('.css') ? 'GET asset css' : 'GET asset js' }
          }
        ])
      );
      check(res, { 'all assets 200': rs => rs.every(r => r.status === 200) });
    }
  });
  sleep(thinkTime());
}
