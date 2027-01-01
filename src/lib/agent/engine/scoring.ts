import type { NormalizedMarket } from "@/lib/agent/market/types"
import { RISK_PENALTIES, SCORE_WEIGHTS, SCORING } from "@/lib/agent/engine/config"
import { poolAgeDays } from "@/lib/agent/engine/discovery"
import type { EntryStyle, OpportunityScore, RiskPenalty, ScoreComponent } from "@/lib/agent/engine/types"

/**
 * Deterministic, explainable Opportunity Score (0–100).
 *
 *   score = Σ components (liquidity 25, activity 20, transactions 15,
 *           momentum 25, maturity 15) − Σ risk penalties, clamped to 0–100.
 *
 * Every component is a clamped linear or log ramp configured in
 * `engine/config.ts`. Missing inputs earn zero points (and may add a penalty).
 * The score measures fit with the strategy's criteria. It does not predict profit.
 */

const clamp01 = (value: number) => Math.max(0, Math.min(1, value))
const round1 = (value: number) => Math.round(value * 10) / 10
const pct = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(2)}%`

function logRamp(value: number, floor: number, full: number) {
  if (value <= floor) return 0
  return clamp01(Math.log10(value / floor) / Math.log10(full / floor))
}

function liquidityComponent(market: NormalizedMarket, minLiquidityUsd: number): ScoreComponent {
  const max = SCORE_WEIGHTS.liquidity
  if (market.liquidityUsd == null) return { id: "liquidity", label: "Liquidity quality", points: 0, max, detail: "Liquidity not reported", available: false }
  const floor = Math.max(1, minLiquidityUsd)
  const share = logRamp(market.liquidityUsd, floor, floor * SCORING.liquidityFullMultiple)
  return {
    id: "liquidity",
    label: "Liquidity quality",
    points: round1(max * share),
    max,
    detail: `${(market.liquidityUsd / floor).toFixed(1)}× your minimum (full points at ${SCORING.liquidityFullMultiple}×)`,
  }
}

function activityComponent(market: NormalizedMarket): ScoreComponent {
  const max = SCORE_WEIGHTS.activity
  if (market.volume24hUsd == null || market.liquidityUsd == null || market.liquidityUsd <= 0) {
    return { id: "activity", label: "Volume / activity", points: 0, max, detail: "Volume or liquidity not reported", available: false }
  }
  const turnover = market.volume24hUsd / market.liquidityUsd
  return {
    id: "activity",
    label: "Volume / activity",
    points: round1(max * clamp01(turnover / SCORING.turnoverFull)),
    max,
    detail: `24h volume is ${(turnover * 100).toFixed(0)}% of liquidity (full points at ${SCORING.turnoverFull * 100}%)`,
  }
}

function transactionsComponent(market: NormalizedMarket): ScoreComponent {
  const max = SCORE_WEIGHTS.transactions
  const total = market.txns24h.total
  if (total == null) return { id: "transactions", label: "Transaction activity", points: 0, max, detail: "Transactions not reported", available: false }
  return {
    id: "transactions",
    label: "Transaction activity",
    points: round1(max * logRamp(total, SCORING.txnsFloor, SCORING.txnsFull)),
    max,
    detail: `${total.toLocaleString("en-US")} trades in 24h (full points at ${SCORING.txnsFull.toLocaleString("en-US")})`,
  }
}

/** Weighted trend across windows that are present; null when none are. */
export function weightedTrend(market: NormalizedMarket): number | null {
  const parts: { value: number; weight: number }[] = []
  for (const key of Object.keys(SCORING.trendWeights) as (keyof typeof SCORING.trendWeights)[]) {
    const value = market.change[key]
    if (value != null) parts.push({ value, weight: SCORING.trendWeights[key] })
  }
  if (!parts.length) return null
  const weight = parts.reduce((sum, part) => sum + part.weight, 0)
  return parts.reduce((sum, part) => sum + part.value * part.weight, 0) / weight
}

function momentumComponent(market: NormalizedMarket, style: EntryStyle): ScoreComponent {
  const max = SCORE_WEIGHTS.momentum
  const label = style === "pullback" ? "Pullback setup" : style === "stability" ? "Price stability" : "Momentum"
  if (style === "momentum") {
    const trend = weightedTrend(market)
    if (trend == null) return { id: "momentum", label, points: 0, max, detail: "Price change not reported", available: false }
    return {
      id: "momentum",
      label,
      points: round1(max * clamp01(trend / SCORING.trendFullPct)),
      max,
      detail: `Weighted 1h/6h/24h change ${pct(trend)} (full points at +${SCORING.trendFullPct}%)`,
    }
  }
  if (style === "pullback") {
    const h24 = market.change.h24
    const h1 = market.change.h1
    if (h24 == null || h1 == null) return { id: "momentum", label, points: 0, max, detail: "Price change not reported", available: false }
    const dip = -h24
    let dipShare = 0
    if (dip > 0 && dip <= SCORING.pullbackFullDipPct) dipShare = dip / SCORING.pullbackFullDipPct
    else if (dip > SCORING.pullbackFullDipPct && dip < SCORING.pullbackMaxDipPct) {
      dipShare = 1 - (dip - SCORING.pullbackFullDipPct) / (SCORING.pullbackMaxDipPct - SCORING.pullbackFullDipPct)
    }
    const recovery = clamp01(h1 / SCORING.pullbackFullRecoveryPct)
    return {
      id: "momentum",
      label,
      points: round1(max * (0.6 * dipShare + 0.4 * recovery)),
      max,
      detail: `24h ${pct(h24)} pullback, 1h ${pct(h1)} recovery`,
    }
  }
  const h24 = market.change.h24
  if (h24 == null) return { id: "momentum", label, points: 0, max, detail: "Price change not reported", available: false }
  return {
    id: "momentum",
    label,
    points: round1(max * clamp01(1 - Math.abs(h24) / SCORING.stabilityZeroPct)),
    max,
    detail: `24h move ${pct(h24)} (zero points at ±${SCORING.stabilityZeroPct}%)`,
  }
}

function maturityComponent(market: NormalizedMarket, nowMs: number): ScoreComponent {
  const max = SCORE_WEIGHTS.maturity
  const age = poolAgeDays(market, nowMs)
  if (age == null) return { id: "maturity", label: "Market maturity", points: 0, max, detail: "Pool age not reported", available: false }
  return {
    id: "maturity",
    label: "Market maturity",
    points: round1(max * clamp01(age / SCORING.maturityFullDays)),
    max,
    detail: `Pool ${Math.floor(age)} days old (full points at ${SCORING.maturityFullDays} days)`,
  }
}

function penalties(market: NormalizedMarket, minLiquidityUsd: number, nowMs: number, stale: boolean): RiskPenalty[] {
  const out: RiskPenalty[] = []
  const config = RISK_PENALTIES
  if (market.liquidityUsd != null && market.liquidityUsd < minLiquidityUsd * config.thinLiquidity.belowMultipleOfMin) {
    out.push({
      id: "thin_liquidity",
      label: "Thin liquidity",
      points: config.thinLiquidity.points,
      detail: `Less than ${config.thinLiquidity.belowMultipleOfMin}× your minimum liquidity`,
    })
  }
  const age = poolAgeDays(market, nowMs)
  if (age != null && age < config.veryNewPool.underDays) {
    out.push({ id: "very_new_pool", label: "Very new pool", points: config.veryNewPool.points, detail: "Created less than a day ago" })
  } else if (age != null && age < config.newPool.underDays) {
    out.push({ id: "new_pool", label: "New pool", points: config.newPool.points, detail: `Created less than ${config.newPool.underDays} days ago` })
  }
  if (market.change.h1 == null || market.change.h24 == null) {
    out.push({ id: "missing_price_change", label: "Incomplete price history", points: config.missingPriceChange.points, detail: "1h or 24h change not reported" })
  }
  const h24 = market.change.h24
  const h1 = market.change.h1
  if ((h24 != null && Math.abs(h24) >= config.abnormalVolatility.h24AbsPct) || (h1 != null && Math.abs(h1) >= config.abnormalVolatility.h1AbsPct)) {
    out.push({
      id: "abnormal_volatility",
      label: "Abnormal volatility",
      points: config.abnormalVolatility.points,
      detail: `Moves of ±${config.abnormalVolatility.h1AbsPct}% in 1h or ±${config.abnormalVolatility.h24AbsPct}% in 24h`,
    })
  }
  const total = market.txns24h.total
  if (total != null && total < config.lowActivity.txns24hBelow) {
    out.push({ id: "low_activity", label: "Low activity", points: config.lowActivity.points, detail: `Fewer than ${config.lowActivity.txns24hBelow} trades in 24h` })
  }
  const { buys, sells } = market.txns24h
  if (buys != null && sells != null && buys + sells >= config.oneSidedFlow.minTxns) {
    const share = Math.max(buys, sells) / (buys + sells)
    if (share > config.oneSidedFlow.maxShare) {
      out.push({
        id: "one_sided_flow",
        label: "One-sided order flow",
        points: config.oneSidedFlow.points,
        detail: `${Math.round(share * 100)}% of 24h trades were ${buys > sells ? "buys" : "sells"}`,
      })
    }
  }
  if (stale) out.push({ id: "stale_data", label: "Stale market data", points: config.staleData.points, detail: "Data is older than the safe threshold" })
  return out
}

export function scoreMarket(
  market: NormalizedMarket,
  input: { minLiquidityUsd: number; entryStyle: EntryStyle; nowMs: number; stale: boolean }
): OpportunityScore {
  const components = [
    liquidityComponent(market, input.minLiquidityUsd),
    activityComponent(market),
    transactionsComponent(market),
    momentumComponent(market, input.entryStyle),
    maturityComponent(market, input.nowMs),
  ]
  const risk = penalties(market, input.minLiquidityUsd, input.nowMs, input.stale)
  const earned = components.reduce((sum, item) => sum + item.points, 0)
  const lost = risk.reduce((sum, item) => sum + item.points, 0)
  // Signal = strategy signal + absolute trading activity. Turnover is excluded:
  // volume ÷ a tiny pool's liquidity looks "busy" without being tradeable.
  const signal = components.filter((item) => item.id === "momentum" || item.id === "transactions")
  const signalMax = signal.reduce((sum, item) => sum + item.max, 0)
  return {
    total: Math.max(0, Math.min(100, Math.round(earned - lost))),
    components,
    penalties: risk,
    signalStrength: signalMax ? signal.reduce((sum, item) => sum + item.points, 0) / signalMax : 0,
  }
}
