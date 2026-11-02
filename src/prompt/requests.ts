import type { APIRequestContext } from '@playwright/test';

// ======================================================
// FAILED REQUESTS, EXPLAINED
// Every request that failed during a run (HTTP 4xx/5xx or a network error) is grouped with its
// duplicates, explained in plain language, given a likely cause, who usually fixes it and a
// rating, and, where the browser hides the real answer (e.g. ERR_BLOCKED_BY_ORB), re-requested
// to show what the server actually said. Request problems never change a run's verdict; they are
// reported next to it and kept in a running list (request-register.ts).
// ======================================================

export type Rating = 'bug' | 'check' | 'harmless';
export const RATING_MARK: Record<Rating, string> = {
  bug: '🔴 likely bug',
  check: '🟡 check',
  harmless: '⚪ probably harmless'
};

/** One failed request as the browser reported it. fullUrl (with query) is used for the re-check only, never stored. */
export type RequestFailure = {
  method: string;
  url: string;
  fullUrl?: string;
  status?: number;
  error?: string;
  resourceType?: string;
  pageUrl?: string;
  step?: number;
};

export type RequestIssue = {
  /** Same request + same outcome = same issue, across runs too. */
  key: string;
  method: string;
  url: string;
  host: string;
  /** "HTTP 404" or the browser's network error, e.g. "net::ERR_BLOCKED_BY_ORB". */
  outcome: string;
  resourceType: string;
  count: number;
  pages: string[];
  steps: number[];
  /** What the server really answered, when re-requested. */
  recheck?: string;
  what: string;
  why: string;
  fixBy: string;
  rating: Rating;
};

// Failures on these hosts are analytics/ads/chat widgets: they don't affect the site itself.
const THIRD_PARTY =
  /(^|\.)(google-analytics|googletagmanager|doubleclick|googlesyndication|facebook|fbcdn|hotjar|clarity\.ms|segment\.(io|com)|mixpanel|intercom|sentry|newrelic|nr-data|datadoghq|fullstory|hubspot|linkedin|twitter|tiktok|bing)\./i;
const ASSET = new Set(['image', 'media', 'font', 'stylesheet', 'script']);
const KIND: Record<string, string> = {
  document: 'Page',
  image: 'Image',
  media: 'Video/audio',
  font: 'Font',
  stylesheet: 'Stylesheet',
  script: 'Script',
  xhr: 'API call',
  fetch: 'API call',
  websocket: 'Live connection',
  manifest: 'App manifest',
  other: 'Request'
};
export const kindOf = (resourceType?: string) => KIND[resourceType ?? ''] ?? 'Request';

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname;
  } catch {
    return '';
  }
};
export const issueKey = (f: Pick<RequestFailure, 'method' | 'url' | 'status' | 'error'>) =>
  `${f.method} ${f.url} ${f.status ?? f.error ?? ''}`;

/** Plain-language explanation of one outcome. `recheck` (if any) is the server's real answer. */
export function explain(f: {
  status?: number;
  error?: string;
  resourceType?: string;
  host: string;
  recheckStatus?: number;
  recheckType?: string;
}): Pick<RequestIssue, 'what' | 'why' | 'fixBy' | 'rating'> {
  const thirdParty = THIRD_PARTY.test(f.host + '.');
  const asset = ASSET.has(f.resourceType ?? '');
  const api = f.resourceType === 'xhr' || f.resourceType === 'fetch';
  const harmlessIfThirdParty = (r: Pick<RequestIssue, 'what' | 'why' | 'fixBy' | 'rating'>) =>
    thirdParty
      ? {
          ...r,
          rating: 'harmless' as const,
          fixBy: 'nobody (third-party analytics/ads/widget)',
          why: `${r.why} It's a third-party service (${f.host}), so the site itself is unaffected.`
        }
      : r;

  if (f.error) {
    const e = f.error;
    if (/ERR_ABORTED/.test(e))
      return {
        what: 'The request was cancelled before it finished.',
        why: 'Usually the page moved on or the app cancelled a request it no longer needed (e.g. typing in a search box).',
        fixBy: 'nobody (normal)',
        rating: 'harmless'
      };
    if (/ERR_BLOCKED_BY_ORB/.test(e)) {
      const missing = (f.recheckStatus ?? 0) >= 400;
      const wrongType = f.recheckStatus !== undefined && f.recheckStatus < 400;
      return harmlessIfThirdParty({
        what: `The browser blocked the response (ORB: it expected ${f.resourceType === 'image' || f.resourceType === 'media' ? 'an image or media file' : f.resourceType === 'script' ? 'a script' : f.resourceType === 'stylesheet' ? 'a stylesheet' : f.resourceType === 'font' ? 'a font' : 'a file'} but got something else).`,
        why: missing
          ? `The file doesn't exist or failed on the server (it answered HTTP ${f.recheckStatus} instead of the file), so this ${kindOf(f.resourceType).toLowerCase()} is broken on the page.`
          : wrongType
            ? `The server sent the file with the wrong type (${f.recheckType || 'unknown'}), so the browser refused to use it.`
            : 'Usually the file is missing and the server answered with an error message instead of the file.',
        fixBy: missing
          ? 'storage / content (upload the missing file or fix the stored path)'
          : 'backend / storage config (serve the file with the right Content-Type)',
        rating: 'bug'
      });
    }
    if (/ERR_NAME_NOT_RESOLVED/.test(e))
      return harmlessIfThirdParty({
        what: "The server's domain name doesn't exist (DNS lookup failed).",
        why: 'The address is misspelled, the domain expired, or the service was removed.',
        fixBy: 'frontend config (fix the URL) / DNS',
        rating: 'bug'
      });
    if (/ERR_CONNECTION_(REFUSED|RESET|CLOSED)|ERR_EMPTY_RESPONSE/.test(e))
      return harmlessIfThirdParty({
        what: 'The server refused or dropped the connection.',
        why: 'The service is down, restarting, or not listening on that address.',
        fixBy: 'hosting',
        rating: 'bug'
      });
    if (/ERR_TIMED_OUT|ERR_CONNECTION_TIMED_OUT/.test(e))
      return harmlessIfThirdParty({
        what: 'The server took too long to answer.',
        why: 'The service is overloaded, slow, or unreachable from here.',
        fixBy: 'hosting / backend performance',
        rating: 'check'
      });
    if (/ERR_CERT|ERR_SSL/.test(e))
      return harmlessIfThirdParty({
        what: 'The secure (HTTPS) connection failed.',
        why: "The server's certificate is invalid, expired or doesn't match the domain.",
        fixBy: 'hosting (renew/fix the certificate)',
        rating: 'bug'
      });
    if (/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED/.test(e))
      return {
        what: "The test machine's network dropped.",
        why: 'A problem on the testing side, not the site.',
        fixBy: 'nobody (re-run the test)',
        rating: 'harmless'
      };
    if (/ERR_FAILED/.test(e))
      return harmlessIfThirdParty({
        what: 'The browser refused or could not complete the request.',
        why:
          f.recheckStatus !== undefined
            ? `Re-requesting it returned HTTP ${f.recheckStatus}; in a browser this is usually a CORS block (the server doesn't allow this site to call it). Check the console errors for "CORS".`
            : 'Usually a CORS block (the server does not allow this site to call it); check the console errors for "CORS".',
        fixBy: 'backend config (CORS headers)',
        rating: 'check'
      });
    return harmlessIfThirdParty({
      what: `Network error: ${e}.`,
      why: 'The browser could not complete the request.',
      fixBy: 'unknown (look at the error name)',
      rating: 'check'
    });
  }

  const s = f.status ?? 0;
  const thing = kindOf(f.resourceType).toLowerCase();
  if (s >= 500) {
    if (s === 502 || s === 503 || s === 504)
      return harmlessIfThirdParty({
        what: `HTTP ${s}: the server or a gateway in front of it was down, overloaded or too slow.`,
        why:
          s === 504
            ? 'The backend took too long to answer.'
            : 'The backend was unavailable (deploying, crashed or overloaded).',
        fixBy: 'hosting / backend',
        rating: 'bug'
      });
    return harmlessIfThirdParty({
      what: `HTTP ${s}: the server crashed while handling this ${thing}.`,
      why: 'An unhandled error on the server (a bug, or bad data it did not expect).',
      fixBy: 'backend',
      rating: 'bug'
    });
  }
  if (s === 404 || s === 410)
    return harmlessIfThirdParty({
      what: `HTTP ${s}: the ${thing} doesn't exist.`,
      why: asset
        ? 'The file was deleted or moved, or the page points to the wrong path.'
        : api
          ? 'The page calls an API endpoint that does not exist (renamed, removed, or a wrong ID in the URL).'
          : 'A broken link or a removed page.',
      fixBy: asset
        ? 'frontend / content (fix the path or restore the file)'
        : api
          ? 'frontend or backend (endpoint path/ID)'
          : 'frontend (fix the link)',
      rating: 'bug'
    });
  if (s === 401)
    return harmlessIfThirdParty({
      what: 'HTTP 401: not logged in, or the login session expired.',
      why: 'The request had no valid login token. Expected before logging in; a problem if it happens on a page that should work while logged in.',
      fixBy: 'backend / auth (or expected)',
      rating: 'check'
    });
  if (s === 403)
    return harmlessIfThirdParty({
      what: "HTTP 403: logged in, but this account isn't allowed to do this.",
      why: "The account's role lacks permission. Expected if the test checks permissions; otherwise the page asks for something its own role can't have.",
      fixBy: 'backend permissions (or expected)',
      rating: 'check'
    });
  if (s === 400 || s === 422)
    return harmlessIfThirdParty({
      what: `HTTP ${s}: the server rejected the request's data.`,
      why: 'Missing or invalid fields or parameters. Expected when a test enters invalid input on purpose; otherwise the page sends bad data.',
      fixBy: 'frontend (what it sends) or backend (validation)',
      rating: 'check'
    });
  if (s === 429)
    return harmlessIfThirdParty({
      what: 'HTTP 429: too many requests (rate limited).',
      why: 'The site limits how often it can be called; tests running fast can hit it.',
      fixBy: 'backend config (or slow the test down)',
      rating: 'check'
    });
  if (s === 405)
    return harmlessIfThirdParty({
      what: 'HTTP 405: the server does not accept this kind of request here.',
      why: 'The page uses the wrong method (e.g. GET instead of POST) for this endpoint.',
      fixBy: 'frontend or backend',
      rating: 'bug'
    });
  if (s === 409)
    return harmlessIfThirdParty({
      what: 'HTTP 409: conflict with existing data.',
      why: 'E.g. a duplicate record, or the data changed in the meantime.',
      fixBy: 'backend / expected',
      rating: 'check'
    });
  if (s === 413)
    return harmlessIfThirdParty({
      what: 'HTTP 413: what was sent is too large.',
      why: 'An upload or form exceeded the size the server accepts.',
      fixBy: 'backend config or frontend limits',
      rating: 'check'
    });
  return harmlessIfThirdParty({
    what: `HTTP ${s}.`,
    why: 'The server refused or failed the request.',
    fixBy: 'unknown',
    rating: 'check'
  });
}

/** Group duplicates (same request, same outcome) and explain each group (no re-check yet). */
export function groupFailures(failures: RequestFailure[]): Array<RequestIssue & { fullUrl?: string }> {
  const groups = new Map<string, RequestIssue & { fullUrl?: string }>();
  for (const f of failures) {
    const key = issueKey(f);
    let g = groups.get(key);
    if (!g) {
      const host = hostOf(f.url);
      g = {
        key,
        method: f.method,
        url: f.url,
        host,
        outcome: f.status ? `HTTP ${f.status}` : (f.error ?? 'failed'),
        resourceType: f.resourceType ?? 'other',
        count: 0,
        pages: [],
        steps: [],
        fullUrl: f.fullUrl,
        ...explain({ status: f.status, error: f.error, resourceType: f.resourceType, host })
      };
      groups.set(key, g);
    }
    g.count++;
    if (f.pageUrl && !g.pages.includes(f.pageUrl) && g.pages.length < 10) g.pages.push(f.pageUrl);
    if (f.step !== undefined && !g.steps.includes(f.step)) g.steps.push(f.step);
  }
  return [...groups.values()];
}

/** The server's message in an error body, short and without secrets. */
function messageFrom(body: string): string {
  let text = body;
  try {
    const j = JSON.parse(body);
    text = [j.message, j.error, j.code, j.detail, j.title].filter(v => typeof v === 'string').join(' · ') || body;
  } catch {
    text = body.replace(/<[^>]+>/g, ' ');
  }
  return text
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]')
    .replace(
      /("?(token|access_token|refresh_token|password|secret|apikey|api_key)"?\s*[:=]\s*)"[^"]*"/gi,
      '$1"[hidden]"'
    )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

const RECHECK_LIMIT = 10;

/**
 * Re-request (GET only, read-only) the failures where the browser hides the real answer or the
 * server's message is useful, with the run's own login cookies, and add what the server said.
 */
export async function recheckIssues(
  issues: Array<RequestIssue & { fullUrl?: string }>,
  request: APIRequestContext
): Promise<RequestIssue[]> {
  const worth = issues.filter(
    i =>
      i.method === 'GET' &&
      i.rating !== 'harmless' &&
      (i.outcome.startsWith('net::ERR_BLOCKED') ||
        i.outcome === 'net::ERR_FAILED' ||
        i.outcome.startsWith('HTTP 4') ||
        i.outcome.startsWith('HTTP 5'))
  );
  for (const i of worth.slice(0, RECHECK_LIMIT)) {
    try {
      const res = await request.get(i.fullUrl ?? i.url, { timeout: 5_000, failOnStatusCode: false, maxRedirects: 3 });
      const type = (res.headers()['content-type'] ?? '').split(';')[0];
      const body =
        type.startsWith('image/') || type.startsWith('video/') || type.startsWith('audio/') || type.startsWith('font/')
          ? ''
          : messageFrom((await res.text()).slice(0, 2000));
      i.recheck = `HTTP ${res.status()}${type ? ` · ${type}` : ''}${body ? ` · "${body}"` : ''}`;
      if (i.outcome.startsWith('net::'))
        Object.assign(
          i,
          explain({
            error: i.outcome,
            resourceType: i.resourceType,
            host: i.host,
            recheckStatus: res.status(),
            recheckType: type
          })
        );
    } catch (e) {
      i.recheck = `could not re-request it (${(e as Error).message.split('\n')[0].slice(0, 80)})`;
    }
  }
  return issues.map(({ fullUrl, ...i }) => i);
}

/** Parse the plain strings older runs saved ("404 GET url" / "FAILED GET url (net::ERR_...)"). */
export function parseLegacy(line: string): RequestFailure | null {
  const http = /^(\d{3}) (\w+) (\S+)$/.exec(line);
  if (http) return { status: Number(http[1]), method: http[2], url: http[3] };
  const net = /^FAILED (\w+) (\S+) \((.*)\)$/.exec(line);
  if (net) return { method: net[1], url: net[2], error: net[3] };
  return null;
}

export const ratingCounts = (issues: RequestIssue[]) => ({
  bug: issues.filter(i => i.rating === 'bug').length,
  check: issues.filter(i => i.rating === 'check').length,
  harmless: issues.filter(i => i.rating === 'harmless').length
});

/** One line per issue, for the agent's get_page_errors tool and the console. */
export const issueLine = (i: RequestIssue) =>
  `${RATING_MARK[i.rating]} ${i.count > 1 ? `×${i.count} ` : ''}${kindOf(i.resourceType)} ${i.method} ${i.url} → ${i.outcome}${i.recheck ? ` (re-check: ${i.recheck})` : ''}. ${i.what} ${i.why} Fix by: ${i.fixBy}.`;
