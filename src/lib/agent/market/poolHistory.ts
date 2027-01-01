/**
 * Arc Testnet pool history → the existing market fields (volume, trade counts, price change, pool age).
 *
 * Pure: no RPC, no server imports. The server reader (`src/lib/server/agent/execution/poolHistoryReader.ts`) collects real
 * on-chain facts for ONE Uniswap V2 style pair on ONE chain and passes them here:
 *   - its Swap events since the 24h window start (deduplicated by chain + txHash + logIndex),
 *   - how far back those events are COMPLETELY known (`logsCompleteFrom`),
 *   - the pool's reserve price now and at the first block of each window (archive reads of `getReserves`),
 *   - its creation block, verified by the factory's PairCreated event.
 *
 * Every output is either measured or null (unavailable). Nothing is interpolated, extrapolated or defaulted:
 *   - volume / trade counts for a window exist only when the events of that whole window are known; a fully known
 *     window with no swaps is a MEASURED 0, never confused with unavailable;
 *   - a price change exists only when the pool had reserves at that window's first block (it existed and was priced);
 *     no trades in the window means the price really didn't move, so the change is a measured 0%;
 *   - pool creation is the verified PairCreated block, never the oldest swap seen.
 * Observations from another chain never count.
 */

export type PoolSwap = {
  /** `${chainId}:${txHash}:${logIndex}` (lowercase): the deterministic event identity. */
  id: string
  chainId: number
  blockNumber: bigint
  /** USDC (quote) side of the swap, in whole USDC. One side only, so a swap is never counted twice. */
  quoteAmount: number
  /** "buy" = quote in, base out; "sell" = base in, quote out; null = neither shape (counted as a trade, no side). */
  side: "buy" | "sell" | null
  /** The swap's recipient (`to`, lowercase): who traded. Null when not known. Counts distinct traders, never identity. */
  trader?: string | null
}

export type WindowKey = "h1" | "h6" | "h24"
export const WINDOW_SECONDS: Record<WindowKey, number> = { h1: 3_600, h6: 21_600, h24: 86_400 }

export type PoolHistoryInput = {
  /** The chain the venue trades on. Swaps from any other chain are ignored. */
  chainId: number
  headBlock: bigint
  /** First block of each window (its timestamp is at or after now − window). Null = couldn't be determined. */
  windowStart: Record<WindowKey, bigint | null>
  swaps: readonly PoolSwap[]
  /** Swap events are completely known from this block up to `headBlock`. Null = no complete range. */
  logsCompleteFrom: bigint | null
  /** Pool price (USDC per base) from reserves at the head, and at each window's first block. Null = not readable / no reserves. */
  priceNow: number | null
  priceAt: Record<WindowKey, number | null>
  /** Verified creation (factory PairCreated) block and its time. Null = not verified. */
  createdBlock: bigint | null
  createdAt: string | null
}

export type TradeCounts = { buys: number | null; sells: number | null; total: number | null }
/**
 * Where a pool's history stands for this snapshot:
 * - ready: the 24h window is fully read now;
 * - stale: the last fully read summary, served while a refresh is still running (with its update time);
 * - warming: the first 24h backfill is still running and nothing is known yet (never "unavailable", never 0);
 * - unavailable: a read finished but the 24h window couldn't be fully read (e.g. rate-limited chunks);
 * - failed: the read itself failed (RPC error, wrong chain).
 */
export type HistoryState = "ready" | "stale" | "warming" | "unavailable" | "failed"
export type PoolHistorySummary = {
  volume24hUsd: number | null
  volume1hUsd: number | null
  txns24h: TradeCounts
  txns1h: TradeCounts
  change: { m5: number | null; h1: number | null; h6: number | null; h24: number | null }
  poolCreatedAt: string | null
  /** Distinct swap recipients in the fully read 24h window. Null when the window isn't fully known. */
  distinctTraders24h: number | null
  state: HistoryState
  /** When this summary's history was last fully read (ISO). Null when never. */
  updatedAt: string | null
}

const UNKNOWN_COUNTS: TradeCounts = { buys: null, sells: null, total: null }
export const EMPTY_HISTORY: PoolHistorySummary = { volume24hUsd: null, volume1hUsd: null, txns24h: UNKNOWN_COUNTS, txns1h: UNKNOWN_COUNTS, change: { m5: null, h1: null, h6: null, h24: null }, poolCreatedAt: null, distinctTraders24h: null, state: "unavailable", updatedAt: null }
/** Nothing known yet because the first backfill is still running. */
export const WARMING_HISTORY: PoolHistorySummary = { ...EMPTY_HISTORY, state: "warming" }
export const FAILED_HISTORY: PoolHistorySummary = { ...EMPTY_HISTORY, state: "failed" }

/** Keep one event per identity (the last one seen wins, e.g. a re-fetched tail after a reorg). */
export function dedupeSwaps(swaps: readonly PoolSwap[]): PoolSwap[] {
  const byId = new Map<string, PoolSwap>()
  for (const swap of swaps) byId.set(swap.id.toLowerCase(), swap)
  return [...byId.values()]
}

/**
 * Whether every swap of a window is known. A window that starts before the pool existed is complete from the creation
 * block (a younger pool's full history IS its window), but only when the creation is verified.
 */
function windowComplete(input: PoolHistoryInput, key: WindowKey): boolean {
  const start = input.windowStart[key]
  if (start == null || input.logsCompleteFrom == null) return false
  if (input.logsCompleteFrom <= start) return true
  return input.createdBlock != null && input.createdBlock >= start && input.logsCompleteFrom <= input.createdBlock
}

function windowActivity(input: PoolHistoryInput, swaps: readonly PoolSwap[], key: WindowKey): { volume: number | null; counts: TradeCounts; traders: number | null } {
  if (!windowComplete(input, key)) return { volume: null, counts: UNKNOWN_COUNTS, traders: null }
  const start = input.windowStart[key]!
  const inWindow = swaps.filter((swap) => swap.blockNumber >= start && swap.blockNumber <= input.headBlock)
  const volume = inWindow.reduce((sum, swap) => sum + swap.quoteAmount, 0)
  return {
    volume: Math.round(volume * 1e6) / 1e6,
    counts: { buys: inWindow.filter((swap) => swap.side === "buy").length, sells: inWindow.filter((swap) => swap.side === "sell").length, total: inWindow.length },
    // A swap without a known recipient makes the trader count unknown, never smaller.
    traders: inWindow.some((swap) => !swap.trader) ? null : new Set(inWindow.map((swap) => swap.trader!.toLowerCase())).size,
  }
}

function priceChange(now: number | null, then: number | null): number | null {
  if (now == null || then == null || !(now > 0) || !(then > 0)) return null
  return Math.round(((now / then - 1) * 100) * 1e6) / 1e6
}

export function summarizePoolHistory(input: PoolHistoryInput, venueChainId: number, updatedAt: string | null = null): PoolHistorySummary {
  // Another chain's observations are never Live evidence for this venue.
  if (input.chainId !== venueChainId) return FAILED_HISTORY
  const swaps = dedupeSwaps(input.swaps.filter((swap) => swap.chainId === venueChainId))
  const day = windowActivity(input, swaps, "h24")
  const hour = windowActivity(input, swaps, "h1")
  return {
    volume24hUsd: day.volume,
    volume1hUsd: hour.volume,
    txns24h: day.counts,
    txns1h: hour.counts,
    change: {
      m5: null,
      h1: priceChange(input.priceNow, input.priceAt.h1),
      h6: priceChange(input.priceNow, input.priceAt.h6),
      h24: priceChange(input.priceNow, input.priceAt.h24),
    },
    poolCreatedAt: input.createdBlock != null ? input.createdAt : null,
    distinctTraders24h: day.traders,
    state: day.volume != null ? "ready" : "unavailable",
    updatedAt: day.volume != null ? updatedAt : null,
  }
}

/** The USDC side of one V2 Swap event, never both sides (max of in/out: a normal swap has exactly one non-zero). */
export function quoteSide(amounts: { quoteIn: number; quoteOut: number; baseIn: number; baseOut: number }): Pick<PoolSwap, "quoteAmount" | "side"> {
  const side = amounts.quoteIn > 0 && amounts.baseOut > 0 ? "buy" : amounts.baseIn > 0 && amounts.quoteOut > 0 ? "sell" : null
  return { quoteAmount: Math.max(amounts.quoteIn, amounts.quoteOut), side }
}
