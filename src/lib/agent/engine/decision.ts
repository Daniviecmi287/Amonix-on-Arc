import { requiredSignalPoints } from "@/lib/agent/engine/momentum"
import { IMPACT_MODEL, PRACTICE, SCORING } from "@/lib/agent/engine/config"
import type {
  DecisionReasonCode,
  EvaluatedMarket,
  FilterCode,
  MarketDecision,
  PolicyResult,
  StrategyCriteria,
} from "@/lib/agent/engine/types"
import type { AgentMode, StrategyLimits } from "@/lib/agent/types"

/**
 * Phase 2 decision engine: WAIT · PROPOSE · BLOCK. There is no EXECUTE.
 *
 * Candidate → hard filters → score → strategy threshold → policy → decision.
 * Pure and deterministic: the same inputs always produce the same decision.
 */

export type DecisionContext = {
  mode: AgentMode
  limits: StrategyLimits
  criteria: StrategyCriteria
  stale: boolean
  holdingMarketIds: ReadonlySet<string>
  pendingMarketIds: ReadonlySet<string>
  /** Markets exited recently; no simulated re-entry until the cool-down ends. */
  cooldownMarketIds?: ReadonlySet<string>
  openPositions: number
  cashUsdc: number
  tradesToday: number
  volumeTodayUsdc: number
  /** Today's realized + unrealized loss, as a positive USDC amount (0 when in profit). */
  lossTodayUsdc: number
  /**
   * Testnet smoke test only (server-validated). Waives the market-signal gate and nothing else: filters that need volume or
   * pool age, the score threshold, pullback depth and the setup signal. Every other check below still runs.
   */
  smoke?: { sizeUsdc: number; waivedFilters: readonly FilterCode[] }
}

/** Filter failures that are user policy (so a strong signal becomes a visible BLOCK). */
const POLICY_FILTERS: FilterCode[] = [
  "QUOTE_NOT_ALLOWED",
  "BASE_NOT_ALLOWED",
  "ASSET_BLOCKED",
  "SYMBOL_UNVERIFIED",
  "DEX_NOT_ALLOWED",
  "LIQUIDITY_BELOW_MIN",
  "VOLUME_BELOW_MIN",
  "POOL_TOO_NEW",
  "POOL_TOO_OLD",
]

/** Share of activity + momentum points that counts as "the analysis suggests acting". */
export const STRONG_SIGNAL = 0.75

const usd = (value: number) => `$${value.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 })}`
const usdc = (value: number) => `${value.toLocaleString("en-US", { maximumFractionDigits: 2 })} USDC`
const pct = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(2)}%`

/** Estimated price impact of a buy, in bps. An estimate from pool depth, not a quote. */
export function estimateImpactBps(sizeUsdc: number, liquidityUsd: number | null, feeBps: number | null) {
  if (liquidityUsd == null || liquidityUsd <= 0) return null
  const depth = liquidityUsd * IMPACT_MODEL.quoteDepthShare
  return Math.round(((sizeUsdc / depth) * 10_000 + (feeBps ?? 0)) * 10) / 10
}

/** Proposed size scales with how far the score clears the threshold. Never above max position. */
export function proposedSize(score: number, threshold: number, limits: StrategyLimits, cashUsdc: number) {
  const headroom = threshold >= 100 ? 1 : Math.max(0, Math.min(1, (score - threshold) / (100 - threshold)))
  const share = PRACTICE.minSizeShare + (1 - PRACTICE.minSizeShare) * headroom
  const size = Math.min(limits.maxPositionUsdc * share, limits.maxPositionUsdc, Math.max(0, cashUsdc))
  return Math.floor(size * 100) / 100
}

/** Concise, facts-only assessment. No hidden reasoning, no invented values. */
export function describeMarket(item: EvaluatedMarket, minLiquidityUsd: number) {
  const { market, score } = item
  const parts: string[] = []
  if (market.liquidityUsd != null) {
    const multiple = market.liquidityUsd / Math.max(1, minLiquidityUsd)
    parts.push(
      multiple >= 1
        ? `Liquidity of ${usd(market.liquidityUsd)} is ${multiple >= 5 ? "well above" : "above"} your ${usd(minLiquidityUsd)} minimum.`
        : `Liquidity of ${usd(market.liquidityUsd)} is below your ${usd(minLiquidityUsd)} minimum.`
    )
  }
  if (market.volume24hUsd != null) {
    parts.push(`24h volume is ${usd(market.volume24hUsd)}.`)
  }
  const { h1, h24 } = market.change
  if (h1 != null && h24 != null) {
    const direction = h1 > 0 && h24 > 0 ? "positive" : h1 < 0 && h24 < 0 ? "negative" : "mixed"
    parts.push(`Short-term momentum is ${direction} (1h ${pct(h1)}, 24h ${pct(h24)}).`)
  }
  if (score.penalties.length) {
    parts.push(`Elevated market risk: ${score.penalties.map((p) => p.label.toLowerCase()).join(", ")}.`)
  }
  return parts.join(" ")
}

function waitDecision(item: EvaluatedMarket, code: DecisionReasonCode, rationale: string, minLiquidityUsd: number, checks: PolicyResult[] = []): MarketDecision {
  return {
    kind: "WAIT",
    marketId: item.market.id,
    pair: item.market.pair,
    reasonCodes: [code],
    rationale,
    assessment: describeMarket(item, minLiquidityUsd),
    policyChecks: checks,
    proposedSizeUsdc: null,
    estImpactBps: null,
    score: item.score,
  }
}

/**
 * Pullback depth as an entry condition. The stored `entryStyle` is the ONE rule that decides which signal is required:
 * only a Pullback strategy has a depth requirement. A Momentum (or Stability) strategy never gets one, whatever its
 * Pullback field holds; the field is kept as typed and simply not used. For a Pullback strategy, `explicit` is the
 * configured minimum decline (hard); unset means "an actual 24h decline of any size" (no depth is invented).
 */
export function pullbackDepthCheck(entryStyle: string | undefined, explicit: number | null, h24: number | null | undefined): PolicyResult | null {
  if (entryStyle !== "pullback") return null
  if (h24 == null) {
    return { id: "pullback", label: "Pullback depth", passed: false, detail: explicit != null ? `24h change is unavailable, so the required ${explicit}% pullback can't be confirmed` : "24h change is unavailable, so a pullback can't be confirmed" }
  }
  if (explicit != null) {
    return { id: "pullback", label: "Pullback depth", passed: -h24 >= explicit, detail: `24h ${pct(h24)} · required at least −${explicit}%` }
  }
  return { id: "pullback", label: "Pullback depth", passed: h24 < 0, detail: `24h ${pct(h24)} · needs an actual dip (no minimum depth configured)` }
}
/** One coherent presentation of the strategy's entry signal: points earned, the most it can earn, and the required minimum. */
export const signalSummary = (label: string, points: number, max: number, minimum: number) => `${label} ${points} / ${max} · required ${minimum}`
/** Returns null when a market is filtered out without a strong signal (counted, not recorded). */
/** " Not reported by the market data: momentum, market maturity." when score inputs are missing (they earn 0, unknown, not weak). */
function unreportedNote(item: EvaluatedMarket) {
  const missing = item.score.components.filter((component) => component.available === false).map((component) => component.label.toLowerCase())
  return missing.length ? ` Not reported by the market data: ${missing.join(", ")}.` : ""
}

/**
 * Observe: market-radar semantics. A market that passes the quality filters (already checked) and clears the Opportunity score
 * threshold is a Discovery. Momentum / Pullback are shown as context (their own values and the strategy's minimum) and never
 * hide it. Observe never trades, so nothing below (size, capital, limits, slippage) applies. Copilot / Autopilot are unaffected:
 * they never reach this function.
 */
function observeMatch(item: EvaluatedMarket, ctx: DecisionContext, scoreCheck: PolicyResult, threshold: number, minLiquidity: number): MarketDecision {
  // Like every entry, a new Discovery needs fresh market data.
  if (ctx.stale) return waitDecision(item, "DATA_STALE", "Market data is stale, so no new Discovery is created until fresh data arrives.", minLiquidity, [{ id: "freshness", label: "Market data freshness", passed: false, detail: "Market data is stale" }])
  const explicitDepth = ctx.criteria.minPullbackPct != null && ctx.criteria.minPullbackPct > 0 ? ctx.criteria.minPullbackPct : null
  const pullback = pullbackDepthCheck(ctx.criteria.entryStyle, explicitDepth, item.market.change.h24)
  const signal = item.score.components.find((component) => component.id === "momentum")
  const minPoints = signal ? requiredSignalPoints(ctx.criteria) : 0
  const checks: PolicyResult[] = [scoreCheck]
  const notes: string[] = []
  if (signal) {
    const measurable = signal.available !== false
    const weak = measurable && signal.points < minPoints
    const note = !measurable ? `${signal.label} can't be measured (price change not reported)` : `${signal.label}${weak ? " weak" : ""} ${signal.points}/${signal.max}`
    notes.push(note)
    checks.push({ id: "signal", label: `${signal.label} (context)`, passed: true, detail: `${note} · your minimum ${minPoints} · context only in Observe` })
  }
  if (pullback && !pullback.passed) {
    notes.push(pullback.detail)
    checks.push({ id: "pullback", label: "Pullback depth (context)", passed: true, detail: `${pullback.detail} · context only in Observe` })
  }
  return waitDecision(
    item,
    "OBSERVE_MATCH",
    `Opportunity score ${item.score.total} clears your threshold of ${threshold}.${notes.length ? ` ${notes.join(". ")}.` : ""} Discovery only: Observe never trades.`,
    minLiquidity,
    checks
  )
}

export function decide(item: EvaluatedMarket, ctx: DecisionContext): MarketDecision | null {
  const { limits } = ctx
  const minLiquidity = limits.minLiquidityUsd
  const threshold = limits.minOpportunityScore

  const waived = ctx.smoke?.waivedFilters ?? []
  const filtersPassed = ctx.smoke ? item.filters.every((check) => check.passed || waived.includes(check.code)) : item.passed
  if (!filtersPassed) {
    const failures = item.filters.filter((check) => !check.passed && !waived.includes(check.code))
    const policyFailures = failures.filter((check) => POLICY_FILTERS.includes(check.code))
    const strong = item.score.signalStrength >= STRONG_SIGNAL
    const nearlyTradeable =
      item.market.liquidityUsd != null && item.market.liquidityUsd >= minLiquidity * SCORING.blockReportMinLiquidityShare
    if (!strong || !nearlyTradeable || policyFailures.length === 0 || policyFailures.length !== failures.length) return null
    return {
      kind: "BLOCK",
      marketId: item.market.id,
      pair: item.market.pair,
      reasonCodes: policyFailures.map((check) => check.code),
      rationale: `Strong market activity, but ${policyFailures[0].label.toLowerCase()} is outside your strategy limits.`,
      assessment: describeMarket(item, minLiquidity),
      policyChecks: item.filters.map((check) => ({ id: check.code, label: check.label, passed: check.passed, detail: check.detail })),
      proposedSizeUsdc: null,
      estImpactBps: null,
      score: item.score,
    }
  }

  if (ctx.holdingMarketIds.has(item.market.id)) {
    return waitDecision(item, "ALREADY_HOLDING", "A position is already open in this market.", minLiquidity)
  }
  if (ctx.cooldownMarketIds?.has(item.market.id)) {
    return waitDecision(item, "REENTRY_COOLDOWN", "This market was exited recently. Re-entry waits for the cool-down to end.", minLiquidity)
  }
  if (ctx.pendingMarketIds.has(item.market.id)) {
    return waitDecision(item, "PROPOSAL_PENDING", "A proposal for this market is waiting for your review.", minLiquidity)
  }
  // Entry conditions, in order: market filters (already passed) → opportunity score → pullback depth → recovery/setup → policy.
  // The score ranks market fit. It never replaces a hard entry condition.
  // Testnet smoke: this signal block is the only thing waived. It is replaced by one explicit, visible check.
  const smokeCheck: PolicyResult | null = ctx.smoke
    ? { id: "smoke", label: "Testnet smoke test", passed: true, detail: "Test only. The market-signal gate is waived because Arc Testnet pool reserves carry no volume, pool age or price history." }
    : null
  if (!ctx.smoke && item.score.total < threshold) {
    return waitDecision(
      item,
      "SCORE_BELOW_THRESHOLD",
      `Opportunity score ${item.score.total} is below your score threshold of ${threshold}.${unreportedNote(item)}`,
      minLiquidity,
      [{ id: "score", label: "Score threshold", passed: false, detail: `${item.score.total} < ${threshold} minimum score` }]
    )
  }
  const scoreCheck: PolicyResult = smokeCheck ?? { id: "score", label: "Score threshold", passed: true, detail: `${item.score.total} ≥ ${threshold} minimum score` }
  if (ctx.mode === "observe" && !ctx.smoke) return observeMatch(item, ctx, scoreCheck, threshold, minLiquidity)
  // Pullback depth is eligibility, for Pullback strategies only (pullbackDepthCheck). A configured minimum is a hard depth;
  // with none configured a pullback strategy still needs an actual 24h dip (no depth is invented). 0 is not a valid stored
  // value (the shared validator rejects it); if one ever arrives it is read as unset, never as "no dip needed".
  // Recovery below can confirm a valid pullback, never replace it.
  const explicitDepth = ctx.criteria.minPullbackPct != null && ctx.criteria.minPullbackPct > 0 ? ctx.criteria.minPullbackPct : null
  const pullbackCheck = ctx.smoke ? null : pullbackDepthCheck(ctx.criteria.entryStyle, explicitDepth, item.market.change.h24)
  if (pullbackCheck && !pullbackCheck.passed && item.market.change.h24 == null) {
    return waitDecision(
      item,
      "SIGNAL_UNAVAILABLE",
      `The market passes quality filters, but the market data doesn't report its 24h price change, so the required pullback can't be confirmed. ${pullbackCheck.detail}.`,
      minLiquidity,
      [scoreCheck, pullbackCheck]
    )
  }
  if (pullbackCheck && !pullbackCheck.passed) {
    return waitDecision(
      item,
      "PULLBACK_TOO_SHALLOW",
      `The market matches the strategy overall, but the required pullback has not happened yet. ${pullbackCheck.detail}.`,
      minLiquidity,
      [scoreCheck, pullbackCheck]
    )
  }
  // Recovery/setup confirmation: a deep, busy pool is not an entry signal by itself.
  const signal = ctx.smoke ? undefined : item.score.components.find((component) => component.id === "momentum")
  // Unknown is not weak: without the price change the signal can't be measured, and the wait says exactly that.
  if (signal && signal.available === false) {
    return waitDecision(
      item,
      "SIGNAL_UNAVAILABLE",
      `The market passes quality filters, but its ${signal.label.toLowerCase()} can't be measured: the market data doesn't report price change. No entry without it.`,
      minLiquidity,
      [scoreCheck, ...(pullbackCheck ? [pullbackCheck] : []), { id: "signal", label: "Required entry signal", passed: false, detail: `${signal.label} not measurable: price change not reported` }]
    )
  }
  // The strategy version's own Minimum momentum score, for every entry style (missing → 10, an explicit 0 stays 0). For a
  // pullback it gates the Pullback setup score after the depth check above. The score threshold above, the filters before it
  // and every check after it still apply.
  const minPoints = signal ? requiredSignalPoints(ctx.criteria) : 0
  if (signal) {
    if (signal.points < minPoints) {
      const setup = signalSummary(signal.label, signal.points, signal.max, minPoints)
      return waitDecision(
        item,
        "NO_ENTRY_SIGNAL",
        `The market passes quality filters, but the ${signal.label.toLowerCase()} is too weak for an entry. ${setup}.`,
        minLiquidity,
        [scoreCheck, ...(pullbackCheck ? [pullbackCheck] : []), { id: "signal", label: "Required entry signal", passed: false, detail: setup }]
      )
    }
  }
  if (ctx.mode === "observe") {
    return waitDecision(item, "OBSERVE_ONLY", "Observe mode monitors only and never proposes trades.", minLiquidity)
  }

  const size = ctx.smoke ? Math.max(0, Math.min(ctx.smoke.sizeUsdc, limits.maxPositionUsdc, ctx.cashUsdc)) : proposedSize(item.score.total, threshold, limits, ctx.cashUsdc)
  const impact = estimateImpactBps(size, item.market.liquidityUsd, item.market.feeBps)
  // In engine order: score threshold → pullback depth → the required entry signal (a separate gate the score can't replace)
  // → size, capital and limit checks. Route and execution checks follow in Live.
  const checks: PolicyResult[] = [
    scoreCheck,
    ...(pullbackCheck ? [pullbackCheck] : []),
    ...(signal ? [{ id: "signal", label: "Required entry signal", passed: true, detail: `${signal.label} ${signal.points}/${signal.max} · at least ${minPoints} required` }] : []),
    { id: "size", label: "Position size", passed: size > 0 && size <= limits.maxPositionUsdc, detail: `${usdc(size)} ≤ ${usdc(limits.maxPositionUsdc)} max position` },
    {
      id: "capital",
      label: "Available capital",
      passed: size > 0 && size <= ctx.cashUsdc,
      detail: `${usdc(ctx.cashUsdc)} of this strategy\u2019s allocation available`,
    },
    {
      id: "positions",
      label: "Open positions",
      passed: ctx.openPositions < limits.maxOpenPositions,
      detail: `${ctx.openPositions} of ${limits.maxOpenPositions} open`,
    },
    {
      id: "trades",
      label: "Trades today",
      passed: ctx.tradesToday < limits.maxTradesPerDay,
      detail: `${ctx.tradesToday} of ${limits.maxTradesPerDay} used`,
    },
    {
      id: "volume",
      label: "24h trading limit",
      passed: ctx.volumeTodayUsdc + size <= limits.volume24hLimitUsdc,
      detail: `${usdc(ctx.volumeTodayUsdc + size)} of ${usdc(limits.volume24hLimitUsdc)} after this entry`,
    },
    {
      id: "loss",
      label: "Daily loss limit",
      passed: ctx.lossTodayUsdc < limits.dailyLossLimitUsdc,
      detail: `${usdc(ctx.lossTodayUsdc)} of ${usdc(limits.dailyLossLimitUsdc)} used`,
    },
    {
      id: "slippage",
      label: "Estimated slippage",
      passed: impact != null && impact <= limits.maxSlippageBps,
      detail:
        impact == null
          ? "Could not be estimated"
          : `~${(impact / 100).toFixed(2)}% ≤ ${(limits.maxSlippageBps / 100).toFixed(2)}% max (estimated from pool depth)`,
    },
    { id: "freshness", label: "Market data freshness", passed: !ctx.stale, detail: ctx.stale ? "Market data is stale" : "Market data is current" },
  ]

  const codeFor: Record<string, DecisionReasonCode> = {
    size: "POSITION_SIZE_ABOVE_MAX",
    capital: "INSUFFICIENT_CAPITAL",
    positions: "OPEN_POSITIONS_LIMIT",
    trades: "TRADES_PER_DAY_LIMIT",
    volume: "VOLUME_24H_LIMIT",
    loss: "DAILY_LOSS_LIMIT",
    slippage: "SLIPPAGE_ABOVE_MAX",
    freshness: "DATA_STALE",
  }
  const failed = checks.filter((check) => !check.passed)
  if (failed.length) {
    return {
      kind: "BLOCK",
      marketId: item.market.id,
      pair: item.market.pair,
      reasonCodes: failed.map((check) => codeFor[check.id]).filter(Boolean),
      rationale: `Entry criteria met, but your ${failed[0].label.toLowerCase()} policy prevents it.`,
      assessment: describeMarket(item, minLiquidity),
      policyChecks: checks,
      proposedSizeUsdc: size,
      estImpactBps: impact,
      score: item.score,
    }
  }
  return {
    kind: "PROPOSE",
    marketId: item.market.id,
    pair: item.market.pair,
    reasonCodes: [ctx.smoke ? "SMOKE_TEST" : "ENTRY_CRITERIA_MET"],
    rationale: ctx.smoke
      ? "Testnet smoke test (test only): a small proposal for your approval. The market-signal gate is waived; every policy, allocation and authorization check still applied and passed."
      : // The strategy's own entry and limit checks (listed below it). Live policy, route and execution checks are separate and
        // run only for an Arc Testnet Live proposal, so this never claims execution readiness.
        `Score ${item.score.total} clears your threshold of ${threshold}, and the strategy's own entry and limit checks pass.`,
    assessment: describeMarket(item, minLiquidity),
    policyChecks: checks,
    proposedSizeUsdc: size,
    estImpactBps: impact,
    score: item.score,
  }
}
