import 'dotenv/config';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { baseURL, loginPath } from '../config.js';
// Unauthenticated discovery. Collects UI metadata, never fills or submits forms.
const out = 'artifacts/discovery';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(new URL(loginPath, baseURL).toString(), { waitUntil: 'domcontentloaded', timeout: 30000 });
  const data = await page.evaluate(() => ({
    title: document.title,
    url: location.origin + location.pathname,
    headings: [...document.querySelectorAll('h1,h2,h3')]
      .map(x => x.textContent?.trim())
      .filter(Boolean)
      .slice(0, 30),
    inputs: [...document.querySelectorAll('input')].map(x => ({
      type: x.type,
      name: x.name,
      placeholder: x.placeholder,
      autocomplete: x.autocomplete
    })),
    buttons: [...document.querySelectorAll('button')]
      .map(x => ({ label: x.textContent?.trim().slice(0, 100), type: x.type }))
      .slice(0, 50),
    links: [...document.querySelectorAll('a')]
      .map(x => ({ label: x.textContent?.trim().slice(0, 100), href: x.getAttribute('href') }))
      .slice(0, 50)
  }));
  await writeFile(out + '/public-page.json', JSON.stringify(data, null, 2));
  console.log('Saved public UI metadata:', out + '/public-page.json');
  await page.close();
} finally {
  await browser.close();
}
