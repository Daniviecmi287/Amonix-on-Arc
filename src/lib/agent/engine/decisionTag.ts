import type { DecisionReasonCode, MarketDecision } from "@/lib/agent/engine/types"

/**
 * One short line saying why the Agent did or didn't act on a market, from the decision the engine already made.
 * A score above the threshold is never shown as sufficient by itself: when it passed but something else stopped
 * the entry, the line says "Score passed · <that condition>".
 */
const LABEL: Partial<Record<DecisionReasonCode, string>> = {
  SCORE_BELOW_THRESHOLD: "Below threshold",
  DATA_QUALITY_INSUFFICIENT: "Data quality blocked",
  MARKET_HISTORY_WARMING: "History loading",
  PULLBACK_TOO_SHALLOW: "No pullback yet",
  ALREADY_HOLDING: "Holding",
  PROPOSAL_PENDING: "Waiting for your review",
  REENTRY_COOLDOWN: "Re-entry cool-down",
  ENTRY_PACING: "Next refresh",
  OBSERVE_ONLY: "Observe only",
  DATA_STALE: "Market data stale",
  SLIPPAGE_ABOVE_MAX: "Slippage above your max",
  POSITION_SIZE_ABOVE_MAX: "Size above your max",
  INSUFFICIENT_CAPITAL: "No allocation left",
  OPEN_POSITIONS_LIMIT: "Open-position limit",
  TRADES_PER_DAY_LIMIT: "Daily trade limit",
  VOLUME_24H_LIMIT: "24h trading limit",
  DAILY_LOSS_LIMIT: "Daily loss limit",
  LIQUIDITY_BELOW_MIN: "Liquidity below minimum",
  LIQUIDITY_MISSING: "Liquidity not reported",
  VOLUME_BELOW_MIN: "Volume below minimum",
  POOL_AGE_UNKNOWN: "Pool age unknown",
  POOL_TOO_NEW: "Pool too new",
  POOL_TOO_OLD: "Pool too old",
  BASE_NOT_ALLOWED: "Asset not allowed",
  QUOTE_NOT_ALLOWED: "Quote asset not allowed",
  ASSET_BLOCKED: "Asset blocked",
  DEX_NOT_ALLOWED: "Protocol not allowed",
  SYMBOL_UNVERIFIED: "Unverified asset",
  PRICE_MISSING: "No price",
  SIGNAL_UNAVAILABLE: "Signal unavailable",
}

export function decisionTag(decision: MarketDecision | null | undefined, threshold: number): string | null {
  if (!decision) return null
  // Browser evaluation runs on Arc Mainnet discovery: a match there is never an executable Live proposal.
  if (decision.kind === "PROPOSE") return "Discovery only · Arc Mainnet"
  const code = decision.reasonCodes[0]
  if (code === "OBSERVE_MATCH") return "Discovery only · Arc Mainnet"
  if (code === "SCORE_BELOW_THRESHOLD") return LABEL.SCORE_BELOW_THRESHOLD!
  const label =
    code === "NO_ENTRY_SIGNAL"
      ? `${decision.score.components.find((component) => component.id === "momentum")?.label ?? "Entry signal"} too weak`
      : code === "SIGNAL_UNAVAILABLE"
        ? `${decision.score.components.find((component) => component.id === "momentum")?.label ?? "Entry signal"} unavailable`
        : (code && LABEL[code]) ?? (decision.kind === "BLOCK" ? "Blocked by your limits" : "Waiting")
  return decision.score.total >= threshold ? `Score passed · ${label}` : label
}
