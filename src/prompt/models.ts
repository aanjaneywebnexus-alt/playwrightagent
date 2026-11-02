// ======================================================
// MODEL PRICES AND PER-MODEL REQUEST SETTINGS
// Shared by the prompt agent, the site planner, the UI review and the ai:* commands.
// Prices are USD per million tokens (Anthropic API list prices, Oct 2026). Cache writes
// are 1.25x input (5-minute cache). Check https://www.anthropic.com/pricing if they change.
// ======================================================

export type TokenUsage = { input: number; output: number; cacheRead: number; cacheWrite?: number };

const PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  'claude-fable-5-1': { input: 10, output: 50, cacheRead: 0.25 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.2 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 }
};

/** Estimated cost in USD, or undefined for a model without a known price. */
export function costOf(model: string, u: TokenUsage): number | undefined {
  const p = PRICES[model];
  if (!p) return undefined;
  return (u.input * p.input + (u.cacheWrite ?? 0) * p.input * 1.25 + u.cacheRead * p.cacheRead + u.output * p.output) / 1e6;
}

export const formatCost = (usd: number | undefined) => usd === undefined ? 'n/a' : usd < 0.01 ? '<$0.01' : `$${usd.toFixed(2)}`;

/**
 * Server-side refusal fallback (re-runs a declined request on another model). Haiku has no
 * server-side fallback and rejects the parameter, so it is sent only to models that take it.
 */
export function fallbackParams(model: string): { betas?: string[]; fallbacks?: 'default' } {
  return /haiku/.test(model) ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
}
