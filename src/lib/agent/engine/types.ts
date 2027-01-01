import type { NormalizedMarket } from "@/lib/agent/market/types"

/** How the strategy reads price action when scoring momentum. */
export type EntryStyle = "momentum" | "pullback" | "stability"

/**
 * Market criteria for discovery and scoring. User-controlled; the Agent never
 * edits these itself.
 */
export type StrategyCriteria = {
  /** Canonical symbols allowed as the quote asset, e.g. ["USDC"]. */
  quoteAssets: string[]
  /** "any" or canonical symbols allowed as the base asset. */
  baseAssets: "any" | string[]
  /** Canonical symbols or lowercase addresses that are never eligible. */
  blockedAssets: string[]
  /** Restrict to these DEX ids; null allows every DEX the provider reports. */
  allowedDexIds: string[] | null
  /** Minimum 24h volume in USD. 0 = no minimum (missing volume data then never blocks); above 0 needs reported volume. */
  minVolume24hUsd: number
  /** Minimum pool age in days. 0 = no minimum (an unreported age then never blocks); above 0 needs a reported creation date. */
  minPoolAgeDays: number
  maxPoolAgeDays: number | null
  entryStyle: EntryStyle
  takeProfitPct: number
  stopLossPct: number
  /**
   * Minimum 24h price decline (percent, positive number) required before an entry.
   * Measured as the 24h price change, not distance from a 24h high. Null = no requirement.
   */
  minPullbackPct?: number | null
  /**
   * Every entry style: points of the 0–25 entry-signal ("momentum") score the strategy must earn (one decimal). Absent on
   * strategies saved before the setting existed: those keep the previous requirement of 10 (momentum.ts). 0 removes only this
   * strength gate.
   */
  minimumMomentumScore?: number | null
}

export type FilterCode =
  | "QUOTE_NOT_ALLOWED"
  | "BASE_NOT_ALLOWED"
  | "ASSET_BLOCKED"
  | "SYMBOL_UNVERIFIED"
  | "DEX_NOT_ALLOWED"
  | "SAME_ASSET"
  | "PRICE_MISSING"
  | "LIQUIDITY_MISSING"
  | "LIQUIDITY_BELOW_MIN"
  | "VOLUME_BELOW_MIN"
  | "POOL_AGE_UNKNOWN"
  | "POOL_TOO_NEW"
  | "POOL_TOO_OLD"

export type FilterCheck = {
  code: FilterCode
  label: string
  passed: boolean
  detail: string
}

export type ScoreComponentId = "liquidity" | "activity" | "transactions" | "momentum" | "maturity"

export type ScoreComponent = {
  id: ScoreComponentId
  label: string
  points: number
  max: number
  detail: string
  /**
   * False when the market data doesn't report what this component needs (e.g. reserves-only pool data has no price change).
   * Its 0 points then mean "unknown", never "measured as weak". Absent = available.
   */
  available?: boolean
}

export type RiskPenaltyId =
  | "thin_liquidity"
  | "new_pool"
  | "very_new_pool"
  | "missing_price_change"
  | "abnormal_volatility"
  | "low_activity"
  | "one_sided_flow"
  | "stale_data"

export type RiskPenalty = {
  id: RiskPenaltyId
  label: string
  points: number
  detail: string
}

export type OpportunityScore = {
  /** 0–100, integer. Fit with strategy criteria — not a probability of profit. */
  total: number
  components: ScoreComponent[]
  penalties: RiskPenalty[]
  /** Share (0–1) of signal + transaction points earned. Used to spot strong signals that policy blocks. */
  signalStrength: number
}

export type EvaluatedMarket = {
  market: NormalizedMarket
  filters: FilterCheck[]
  passed: boolean
  score: OpportunityScore
}

export type DecisionKind = "WAIT" | "PROPOSE" | "BLOCK"

export type DecisionReasonCode =
  | FilterCode
  | "SMOKE_TEST"
  | "SCORE_BELOW_THRESHOLD"
  | "PULLBACK_TOO_SHALLOW"
  | "OBSERVE_ONLY"
  | "ALREADY_HOLDING"
  | "PROPOSAL_PENDING"
  | "DATA_STALE"
  | "OPEN_POSITIONS_LIMIT"
  | "TRADES_PER_DAY_LIMIT"
  | "VOLUME_24H_LIMIT"
  | "INSUFFICIENT_CAPITAL"
  | "DAILY_LOSS_LIMIT"
  | "SLIPPAGE_ABOVE_MAX"
  | "POSITION_SIZE_ABOVE_MAX"
  | "ENTRY_PACING"
  | "REENTRY_COOLDOWN"
  | "NO_ENTRY_SIGNAL"
  /** The entry signal can't be computed: the market data doesn't report the price change it needs. Not "weak". */
  | "SIGNAL_UNAVAILABLE"
  /** Live only: the signal passed, but the measured market activity is too thin to trust it (trades / distinct traders). */
  | "DATA_QUALITY_INSUFFICIENT"
  /** Live only: the venue's first 24h history backfill is still running. Transient; never "unavailable". */
  | "MARKET_HISTORY_WARMING"
  | "ENTRY_CRITERIA_MET"
  /** Observe only: the market passed the quality filters and the Opportunity score threshold. A Discovery, never a trade; Momentum / Pullback are context. */
  | "OBSERVE_MATCH"

export type PolicyResult = {
  id: string
  label: string
  passed: boolean
  detail: string
}

export type MarketDecision = {
  kind: DecisionKind
  marketId: string
  pair: string
  reasonCodes: DecisionReasonCode[]
  /** One-line user-facing reason for the final decision. */
  rationale: string
  /** Concise facts-based assessment. Never model reasoning. */
  assessment: string
  policyChecks: PolicyResult[]
  proposedSizeUsdc: number | null
  estImpactBps: number | null
  score: OpportunityScore
}
