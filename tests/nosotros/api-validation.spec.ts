import { expect, test } from '@playwright/test';
import { api, apiContext, type ApiSession, type NosotrosIds } from './helpers.js';

// Malformed / wrong-typed request bodies on POST endpoints. Every body here is intentionally
// invalid or incomplete, so nothing is created. The server must handle them without crashing
// (no 500), without redirecting, and without leaking a stack trace or any secret.
// npm run test:validation:nosotros

const HARD_SECRET = /"(?:password|pwd|secret|passwordHash|hash|refreshToken|idToken|accessToken)"\s*:\s*"[^"]+"/i;
const STACK = /at Object|node_modules|\.ts:\d|\.js:\d|\n\s+at\s/;

type Case = { name: string; path: string; body: unknown };

test.describe('Nosotros API input validation', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Runs once.');
  });
  test.describe.configure({ mode: 'default', retries: 1 });

  let ctx: { admin: ApiSession; teacher: ApiSession; teacher2: ApiSession; student: ApiSession; ids: NosotrosIds };
  test.beforeAll(async () => {
    ctx = await apiContext();
  });

  const cases: Case[] = [
    { name: 'book-groups/list with an empty body', path: '/book-groups/list', body: {} },
    { name: 'book-groups/list with a string where an array is expected', path: '/book-groups/list', body: { includeCovers: true, groupIds: 'not-an-array' } },
    { name: 'book-groups/list with a huge id list', path: '/book-groups/list', body: { includeCovers: true, groupIds: Array.from({ length: 5000 }, (_, i) => i) } },
    { name: 'book-groups/list with wrong types', path: '/book-groups/list', body: { includeCovers: 'yes', groupIds: [{ nested: true }] } },
    { name: 'articles/list_by_book with an empty body', path: '/articles/list_by_book', body: {} },
    { name: 'articles/list_by_book with a non-numeric book_id', path: '/articles/list_by_book', body: { book_id: 'abc' } },
    { name: 'articles/list_by_book with a negative book_id', path: '/articles/list_by_book', body: { book_id: -1 } },
    { name: 'articles/list_by_book with an array book_id', path: '/articles/list_by_book', body: { book_id: ['x'] } },
    { name: 'articles/list_by_book with an absurd book_id', path: '/articles/list_by_book', body: { book_id: 9_999_999_999 } },
    { name: 'create activity with an empty body', path: '/activities/book-assignment', body: {} },
    { name: 'create activity with a string bookId', path: '/activities/book-assignment', body: { bookId: 'x', pageId: 'y' } },
    { name: 'create activity missing questions', path: '/activities/book-assignment', body: { bookId: 32, pageId: 1, activityDetails: { displayName: 'QA-AUTO invalid' } } },
    { name: 'create activity with questions as a string', path: '/activities/book-assignment', body: { bookId: 32, pageId: 1, questions: 'nope' } },
    { name: 'create activity with a script-tag name and no questions', path: '/activities/book-assignment', body: { bookId: 32, pageId: 1, activityDetails: { displayName: '<script>alert(1)</script>' } } },
    { name: 'create activity with a deeply nested junk body', path: '/activities/book-assignment', body: { a: { b: { c: { d: Array(1000).fill('x') } } } } }
  ];

  for (const c of cases) {
    test(`handles ${c.name}`, async () => {
      const r = await api('POST', c.path, ctx.teacher, c.body);
      const json = JSON.stringify(r.body);
      // 1) no server crash
      expect(r.status, `${c.name}: not a 5xx`).toBeLessThan(500);
      // 2) handled: a success or a client error, never a redirect
      expect(r.status < 300 || (r.status >= 400 && r.status < 500), `${c.name}: handled (got ${r.status})`).toBe(true);
      // 3) a JSON object back
      expect(typeof r.body, `${c.name}: object body`).toBe('object');
      // 4) no secret leaked
      expect(HARD_SECRET.test(json), `${c.name}: no secret leaked`).toBe(false);
      // 5) no stack trace / internal path leaked
      expect(STACK.test(json), `${c.name}: no stack trace leaked`).toBe(false);
    });
  }

  test('the API is still healthy after all the bad input', async () => {
    const r = await api('GET', '/login-announcements', ctx.admin);
    expect(r.status).toBe(200);
    expect(typeof r.body).toBe('object');
    expect(r.body).not.toBeNull();
    expect((r.body as Record<string, unknown>).ok).not.toBe(false);
    expect(JSON.stringify(r.body).length).toBeGreaterThan(2);
  });
});
