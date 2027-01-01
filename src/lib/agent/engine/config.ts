/**
 * Central configuration for AMONIX Agent market intelligence.
 *
 * Every weight and threshold used by discovery, scoring, decisions and the
 * Practice engine lives here so the behaviour is reviewable in one place.
 */

/** Market data freshness. */
export const FRESHNESS = {
  /** Server cache lifetime. One provider round-trip per window at most. */
  cacheTtlMs: 60_000,
  /** A manual refresh cannot reach the provider more often than this. */
  minRefreshIntervalMs: 60_000,
  /** After this age market data is "stale": no new PROPOSE decisions. */
  staleAfterMs: 3 * 60_000,
  /** After this age cached data is dropped and shown as unavailable. */
  maxServeStaleMs: 15 * 60_000,
  /** Default back-off when the provider rate-limits without Retry-After. */
  rateLimitBackoffMs: 60_000,
  /** Per-request provider timeout. */
  requestTimeoutMs: 8_000,
} as const

/**
 * Opportunity score: 100 points split across components, minus risk
 * penalties. It measures fit with the strategy's criteria, never profit odds.
 */
export const SCORE_WEIGHTS = {
  liquidity: 25,
  activity: 20,
  transactions: 15,
  momentum: 25,
  maturity: 15,
} as const

export const SCORING = {
  /** Liquidity earns full points at this multiple of the strategy minimum (log scale). */
  liquidityFullMultiple: 20,
  /** 24h volume / liquidity turnover that earns full activity points. */
  turnoverFull: 0.5,
  /** 24h transaction counts for zero and full transaction points (log scale). */
  txnsFloor: 50,
  txnsFull: 5_000,
  /** Weighted momentum (%) that earns full trend points. */
  trendFullPct: 3,
  /** Trend weighting across windows. */
  trendWeights: { h1: 0.5, h6: 0.35, h24: 0.15 },
  /** Pullback style: a 24h dip of this size earns the dip points. */
  pullbackFullDipPct: 5,
  /** Pullback style: dips deeper than this earn nothing (falling market). */
  pullbackMaxDipPct: 15,
  /** Pullback style: 1h recovery that earns full recovery points. */
  pullbackFullRecoveryPct: 1,
  /** Stability style: absolute 24h move at which stability points reach zero. */
  stabilityZeroPct: 5,
  /** Pool age that earns full maturity points. */
  maturityFullDays: 30,
  /**
   * Entry requirement: the strategy's own signal component (momentum, pullback
   * or stability) must earn at least this share of its points. Market quality
   * alone (deep, busy, mature pool) is never a reason to enter.
   */
  minEntrySignalShare: 0.4,
  /** A policy-filtered market is only reported as BLOCKED when its liquidity is at least this share of the minimum. */
  blockReportMinLiquidityShare: 0.25,
} as const

/** Points removed when data suggests elevated execution risk. */
export const RISK_PENALTIES = {
  thinLiquidity: { points: 10, belowMultipleOfMin: 2 },
  newPool: { points: 10, underDays: 7 },
  veryNewPool: { points: 20, underDays: 1 },
  missingPriceChange: { points: 5 },
  abnormalVolatility: { points: 15, h24AbsPct: 20, h1AbsPct: 8 },
  lowActivity: { points: 10, txns24hBelow: 100 },
  oneSidedFlow: { points: 8, minTxns: 50, maxShare: 0.7 },
  staleData: { points: 20 },
} as const

/** Practice simulation parameters. */
export const PRACTICE = {
  /** At most one new simulated entry per evaluation. */
  maxEntriesPerCycle: 1,
  /** Proposed size scales from this share of max position at threshold to 100% at score 100. */
  minSizeShare: 0.6,
  /** Keep at most this many Agent activity entries per account. */
  activityLimit: 200,
  /** Only the top N candidates generate WAIT records per refresh. */
  waitRecordsPerCycle: 3,
  /** HOLD is recorded when unrealized PnL moves into a new bucket of this size (%). */
  holdBucketPct: 2,
  /** No simulated re-entry into a market within this window after exiting it. */
  reentryCooldownMs: 30 * 60_000,
} as const

/**
 * Price-impact model used when no live quote exists. Treats half the pool's
 * USD liquidity as the quote-side depth. This is an estimate, not a quote.
 */
export const IMPACT_MODEL = {
  quoteDepthShare: 0.5,
} as const

export const SCORE_EXPLANATION =
  "The score ranks how well this market fits the strategy and does not predict profit. All required entry conditions must also pass before the Agent can propose or execute an entry."

/**
 * Live data quality: before a Live market that passed its strategy's signal can become a proposal, its MEASURED 24h activity
 * must show more than a couple of trades from more than one or two wallets, so a two-trade price spike or one bot trading
 * with itself can't read as an opportunity. Arc Testnet defaults, deliberately conservative; they apply to strategy entries
 * only (never to exits, manual closes or the explicit execution validation). Values that aren't measured fail the check.
 */
export const LIVE_DATA_QUALITY = {
  minTrades24h: 10,
  minDistinctTraders24h: 3,
}
