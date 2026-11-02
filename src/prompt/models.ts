// ======================================================
// MODEL PRICES AND PER-MODEL REQUEST SETTINGS
// Shared by the prompt agent, the site planner, the UI review and the ai:* commands.
// Prices are USD per million tokens (Anthropic API list prices, Oct 2026). Cache writes
// are 1.25x input (5-minute cache). Check https://www.anthropic.com/pricing if they change,
// and update PRICES_CHECKED, or override them with MODEL_PRICES in .env.
// ======================================================

export type TokenUsage = { input: number; output: number; cacheRead: number; cacheWrite?: number };

type Price = { input: number; output: number; cacheRead: number };
const PRICES_CHECKED = '2026-10-01';
const STALE_AFTER_DAYS = 90;
const PRICES: Record<string, Price> = {
  'claude-fable-5-1': { input: 10, output: 50, cacheRead: 0.25 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.2 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 }
};
// Read on first use, not at import, so .env has been loaded by then.
let overrides: Record<string, Price> | undefined;

/**
 * Prices from .env override the table, so a price change or a new model needs no code change:
 *   MODEL_PRICES=claude-opus-5-5=4/20/0.2,claude-new-model=3/15/0.3   (input/output/cache read, USD per million tokens)
 */
function envPrices(): Record<string, Price> {
  const out: Record<string, Price> = {};
  for (const entry of (process.env.MODEL_PRICES || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)) {
    const m = /^([\w.-]+)=([\d.]+)\/([\d.]+)\/([\d.]+)$/.exec(entry);
    if (!m) {
      console.warn(
        `Ignoring MODEL_PRICES entry "${entry}": use model=input/output/cacheRead, e.g. claude-opus-5-5=4/20/0.2`
      );
      continue;
    }
    out[m[1]] = { input: Number(m[2]), output: Number(m[3]), cacheRead: Number(m[4]) };
  }
  return out;
}

let staleWarned = false;
function warnIfStale() {
  if (staleWarned || process.env.MODEL_PRICES) return;
  staleWarned = true;
  const days = (Date.now() - Date.parse(PRICES_CHECKED)) / 86_400_000;
  if (days > STALE_AFTER_DAYS)
    console.warn(
      `Note: cost estimates use model prices last checked ${PRICES_CHECKED}. Check https://www.anthropic.com/pricing and set MODEL_PRICES in .env if they changed.`
    );
}

/** Estimated cost in USD, or undefined for a model without a known price. */
export function costOf(model: string, u: TokenUsage): number | undefined {
  warnIfStale();
  overrides ??= envPrices();
  const p = overrides[model] ?? PRICES[model];
  if (!p) return undefined;
  return (
    (u.input * p.input + (u.cacheWrite ?? 0) * p.input * 1.25 + u.cacheRead * p.cacheRead + u.output * p.output) / 1e6
  );
}

export const formatCost = (usd: number | undefined) =>
  usd === undefined ? 'n/a' : usd < 0.01 ? '<$0.01' : `$${usd.toFixed(2)}`;

/**
 * Server-side refusal fallback (re-runs a declined request on another model). Haiku has no
 * server-side fallback and rejects the parameter, so it is sent only to models that take it.
 */
export function fallbackParams(model: string): { betas?: string[]; fallbacks?: 'default' } {
  return /haiku/.test(model) ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
}
