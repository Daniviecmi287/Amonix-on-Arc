/**
 * Swap "Auto" slippage: one deterministic, bounded rule resolved on the server for each quote.
 *
 * No trusted provider recommends a tolerance (Circle App Kit, LI.FI and Uniswap V2 all take the
 * tolerance as an input and echo it back), and AMONIX had no route-aware rule, so Auto uses only data
 * the quote flow already has:
 *  1. Pair class: USDC ↔ EURC (both stablecoins) start at 0.5%; any pair with cirBTC starts at 1%.
 *  2. Measured price impact of the selected route, when the provider reports one (Uniswap V2 reserves).
 *     Only when that impact exceeds the base tolerance is it added on top (rounded up to 0.1%), so a
 *     trade that moves its own pool more than the base still fits a same-size move before execution.
 *  3. Never above AUTO_SLIPPAGE_MAX_BPS (3%, Circle App Kit's own default tolerance), which sits inside
 *     the product bounds (0.01%–50%).
 */
export const AUTO_SLIPPAGE_STABLE_BPS = 50
export const AUTO_SLIPPAGE_VOLATILE_BPS = 100
export const AUTO_SLIPPAGE_MAX_BPS = 300

const STABLE_KEYS = new Set(["USDC", "EURC"])

/** Starting Auto tolerance for a trusted pair, by provider routing key (USDC / EURC / CIRBTC). */
export function autoSlippageBaseBps(fromKey: string, toKey: string): number {
  return STABLE_KEYS.has(fromKey.toUpperCase()) && STABLE_KEYS.has(toKey.toUpperCase())
    ? AUTO_SLIPPAGE_STABLE_BPS
    : AUTO_SLIPPAGE_VOLATILE_BPS
}

/** Provider price impact label ("0.42%") → integer bps, or null when unknown / not reported. */
export function priceImpactBps(priceImpact: string | null | undefined): number | null {
  const match = priceImpact?.trim().match(/^(\d+(?:\.\d+)?)\s*%$/)
  if (!match) return null
  const bps = Number(match[1]) * 100
  return Number.isFinite(bps) && bps >= 0 ? bps : null
}

/** Effective Auto tolerance for a route: base, plus impact headroom only when impact exceeds base. */
export function resolveAutoSlippageBps(baseBps: number, priceImpact: string | null | undefined): number {
  const impact = priceImpactBps(priceImpact)
  if (impact == null || impact <= baseBps) return Math.min(baseBps, AUTO_SLIPPAGE_MAX_BPS)
  const withHeadroom = Math.ceil((baseBps + impact) / 10) * 10
  return Math.min(withHeadroom, AUTO_SLIPPAGE_MAX_BPS)
}
