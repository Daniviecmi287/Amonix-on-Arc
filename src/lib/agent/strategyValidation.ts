/**
 * ONE validation model for a strategy's editable fields, used everywhere a strategy is accepted: proposal generation
 * (feasible defaults), the client editor (inline errors), the server schema check, Apply version, Start strategy (the
 * allocation claim) and Start / Resume Live. Pure: no I/O. Client results improve UX; the server repeats the same checks
 * with its own fresh context, and the capital claim itself stays transactional in the store.
 *
 * Two outputs, kept apart on purpose:
 * - `validateStrategy` → blocking FieldIssues (red): a value the strategy itself can't use, or an allocation the claim
 *   would refuse. These block Done editing, Start, Apply and Resume, on the client and on the server.
 * - `policyNotices` → non-blocking PolicyNotices (amber): the global Live policy is stricter than a valid strategy value,
 *   so the EFFECTIVE limit is the policy's (described once, in effectiveLimits.ts). The strategy keeps its
 *   configured value; Live enforces both (the policy checks in evaluatePolicy / validateQuote and the capacity bound run
 *   on every entry), i.e. the stricter of the two.
 *
 * Every rule mirrors something the engine really enforces or a bound the server schema already had:
 * - Strategy allocation: a trading strategy needs > 0, and the claim refuses more than min(Agent Capital, policy ceiling).
 * - Max position: at least the minimum viable position (0.01 USDC) and within the allocation.
 * - Max open positions / trades per day: whole numbers in bounds.
 * - 24h trading limit (volume24hLimitUsdc): > 0 and at least Max position (an entry is refused when today's volume + its size exceeds it).
 * - Minimum liquidity: > 0. Maximum slippage: 0.01–5% (whole bps).
 * - Daily loss limit: > 0 and within the allocation.
 * - Minimum opportunity score 0–100; Minimum momentum score 0–25, one decimal (missing = 10); Minimum pullback optional,
 *   (0, 100) when set; take-profit (0, 100]; stop-loss (0, 50]; minimum 24h volume and pool age ≥ 0.
 * - Markets: Copilot / Autopilot may only name assets in the Agent's execution venue catalog (execution/venue.ts);
 *   Observe may monitor discovery-only markets.
 */
import { isValidMomentumMinimum, MOMENTUM_SCORE_MAX } from "@/lib/agent/engine/momentum"
import type { StrategyCriteria } from "@/lib/agent/engine/types"
import type { AgentMode, StrategyLimits } from "@/lib/agent/types"
import { MIN_VIABLE_ALLOCATION_USDC, STARTER_SIZING } from "@/lib/agent/starterSizing"
import { effectiveLimits, type EffectiveLimit } from "@/lib/agent/effectiveLimits"

export type CriteriaField = "minVolume24hUsd" | "minPoolAgeDays" | "takeProfitPct" | "stopLossPct" | "minPullbackPct" | "minimumMomentumScore"
export type StrategyField = keyof StrategyLimits | CriteriaField | "baseAssets" | "name"

/** invalid = the value itself; cross_field = conflicts with another field; capital / policy = the allocation claim; market = not executable. */
export type IssueKind = "invalid" | "cross_field" | "capital" | "policy" | "market"
/** What resolves it: Add funds (Agent Capital), Review policy, the related field, or switching to Observe. */
export type IssueAction = "add_funds" | "review_policy" | "use_observe"
export type FieldIssue = { field: StrategyField; kind: IssueKind; message: string; related?: StrategyField; action?: IssueAction }

/**
 * An allocation the account can't cover YET (not enough Agent Capital, or the policy ceiling leaves too little). It says nothing
 * about the strategy's own rules, so a draft with such an issue is a valid strategy: it can be created, saved and edited, and
 * drafting reserves nothing. The allocation is claimed, and this is enforced, when the strategy STARTS (and at Start Live / Apply /
 * Resume on the server). Every other issue (a max position above the allocation, an invalid value, a non-executable market) is
 * intrinsic and keeps blocking.
 */
export const isClaimIssue = (issue: FieldIssue) => issue.field === "capitalUsdc" && (issue.kind === "capital" || issue.kind === "policy")

/** The policy is stricter than a valid strategy value: the effective limit is the policy's. Never blocking. */
export type PolicyNotice = { field: StrategyField | "network" | "protocol"; configured: string; effective: string; message: string }

/** The policy limits a strategy is checked against (a subset of PolicyLimits, so no server types reach the browser). */
export type PolicyContext = {
  maxPerActionUsdc: number
  approvalThresholdUsdc: number
  maxActionsPerDay: number
  maxActionsPerWeek?: number
  maxActionsPerMonth?: number
  maxOpenPositions: number
  maxSlippageBps: number
  dailyLossLimitUsdc: number
  allowedBaseAssets: readonly string[] | "any"
  blockedAssets: readonly string[]
  allowedNetworks?: readonly string[]
  allowedDexIds?: readonly string[] | null
}
/** What the execution venue is (network and protocols), for the network / protocol notices. */
export type VenueContext = { network: string; label: string; dexIds: readonly string[]; /** The venue's executable base assets ("any" means these). */ assets?: readonly string[] }
export type ValidationContext = {
  /**
   * Fresh Agent Capital for this strategy, or null when unknown (then the transactional claim is the only capital check).
   * `availableUsdc` = unallocated Agent Capital; `ownUsdc` = what this strategy already holds; rooms = the two limits behind
   * `availableUsdc` (Agent Capital alone / policy ceiling alone), when published.
   */
  capital: { availableUsdc: number; ownUsdc: number; fundsRoomUsdc?: number | null; policyRoomUsdc?: number | null } | null
  policy: PolicyContext | null
  /** Base assets the Agent can execute: derived from the execution venue catalog (execution/venue.ts), never a second list. */
  executableAssets: readonly string[]
}

export type StrategyInput = {
  name?: string
  mode: AgentMode
  limits: StrategyLimits
  criteria?: Pick<StrategyCriteria, "minVolume24hUsd" | "minPoolAgeDays" | "takeProfitPct" | "stopLossPct" | "baseAssets" | "minPullbackPct" | "minimumMomentumScore"> & {
    minimumMomentumScore?: number | null
  }
}

/** Bounds the engine and the server schema already apply. */
export const STRATEGY_BOUNDS = {
  maxOpenPositions: 20,
  maxTradesPerDay: 100,
  maxSlippageBps: 500,
  maxMinLiquidityUsd: 100_000_000,
  maxTakeProfitPct: 100,
  maxStopLossPct: 50,
  /** The smallest max position a strategy can trade with (the starter-sizing minimum). */
  minPositionUsdc: STARTER_SIZING.minPositionUsdc,
} as const

const floor2 = (value: number) => Math.floor(value * 100 + 1e-6) / 100
const ceil2 = (value: number) => Math.ceil(value * 100 - 1e-6) / 100
export const usdcAmount = (value: number) => `${(Math.round(value * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })} USDC`
const pct = (bps: number) => `${(bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)
const positive = (value: unknown) => finite(value) && value > 0
const wholeInRange = (value: unknown, min: number, max: number) => finite(value) && Number.isInteger(value) && value >= min && value <= max
/** The policy's effective per-action limit: the smaller of max per action and "ask me up to" (both cap an entry). */
export const policyPerActionUsdc = (policy: PolicyContext) => Math.min(policy.maxPerActionUsdc, policy.approvalThresholdUsdc)

/** The most this strategy's allocation can be right now, or null when capital is unknown. */
export function claimableUsdc(capital: ValidationContext["capital"]): number | null {
  if (!capital) return null
  return floor2(Math.max(0, capital.availableUsdc) + Math.max(0, capital.ownUsdc))
}

/** "X/USDC can be monitored…" with the catalog's executable assets, or a truthful line when the catalog has none. */
function notExecutableMessage(symbol: string, executable: readonly string[]): string {
  if (!executable.length) return `${symbol}/USDC can be monitored, but no market is executable by the Agent right now. Use Observe.`
  return `${symbol}/USDC can be monitored but is not executable by the Agent. Use Observe, or choose ${executable.join(" or ")}.`
}

export function validateStrategy(input: StrategyInput, context: ValidationContext): FieldIssue[] {
  const issues: FieldIssue[] = []
  const add = (issue: FieldIssue) => {
    if (!issues.some((existing) => existing.field === issue.field)) issues.push(issue)
  }
  const { limits, mode } = input
  const trades = mode !== "observe"
  if (input.name !== undefined && !input.name.trim()) add({ field: "name", kind: "invalid", message: "Enter a name." })

  if (trades) {
    // Strategy allocation: positive, then the account (Agent Capital vs policy ceiling decide the action).
    if (!positive(limits.capitalUsdc)) add({ field: "capitalUsdc", kind: "invalid", message: "Enter a strategy allocation above 0 USDC." })
    else {
      const claimable = claimableUsdc(context.capital)
      if (claimable != null && limits.capitalUsdc > claimable + 1e-9) {
        const short = ceil2(limits.capitalUsdc - claimable)
        const own = Math.max(0, context.capital?.ownUsdc ?? 0)
        const policyRoom = context.capital?.policyRoomUsdc
        const fundsRoom = context.capital?.fundsRoomUsdc
        const policyBinds = finite(policyRoom) && limits.capitalUsdc > floor2(policyRoom + own) + 1e-9 && (!finite(fundsRoom) || policyRoom <= fundsRoom + 1e-9)
        if (policyBinds) {
          add({ field: "capitalUsdc", kind: "policy", action: "review_policy", message: `Your policy ceiling leaves ${usdcAmount(floor2(policyRoom + own))} to allocate. Reduce this allocation by ${usdcAmount(short)} or review your policy.` })
        } else if (claimable + 1e-9 < MIN_VIABLE_ALLOCATION_USDC) {
          // Not even the minimum viable strategy fits: say so instead of suggesting a reduction that can't work.
          add({ field: "capitalUsdc", kind: "capital", action: "add_funds", message: `Agent Capital is too low for a trading strategy: ${usdcAmount(claimable)} is available and a strategy needs at least ${usdcAmount(MIN_VIABLE_ALLOCATION_USDC)} (a ${usdcAmount(STRATEGY_BOUNDS.minPositionUsdc)} max position). Add funds to continue.` })
        } else {
          add({ field: "capitalUsdc", kind: "capital", action: "add_funds", message: `Only ${usdcAmount(claimable)} is currently available. Reduce this allocation by ${usdcAmount(short)} or add funds.` })
        }
      }
    }
    // Max position.
    if (!positive(limits.maxPositionUsdc)) add({ field: "maxPositionUsdc", kind: "invalid", message: "Enter a max position above 0 USDC." })
    else if (limits.maxPositionUsdc + 1e-9 < STRATEGY_BOUNDS.minPositionUsdc) add({ field: "maxPositionUsdc", kind: "invalid", message: `Use a max position of at least ${usdcAmount(STRATEGY_BOUNDS.minPositionUsdc)}.` })
    else if (positive(limits.capitalUsdc) && limits.maxPositionUsdc > limits.capitalUsdc + 1e-9) {
      add({ field: "maxPositionUsdc", kind: "cross_field", related: "capitalUsdc", message: `Max position cannot exceed the ${usdcAmount(limits.capitalUsdc)} strategy allocation.` })
    }
    // Counts (the policy's shared budgets only narrow them: see policyNotices).
    if (!wholeInRange(limits.maxOpenPositions, 1, STRATEGY_BOUNDS.maxOpenPositions)) {
      add({ field: "maxOpenPositions", kind: "invalid", message: `Use a whole number from 1 to ${STRATEGY_BOUNDS.maxOpenPositions}.` })
    }
    if (!wholeInRange(limits.maxTradesPerDay, 1, STRATEGY_BOUNDS.maxTradesPerDay)) {
      add({ field: "maxTradesPerDay", kind: "invalid", message: `Use a whole number from 1 to ${STRATEGY_BOUNDS.maxTradesPerDay}.` })
    }
    // 24h trading limit (this strategy's own cap; not the market's volume).
    if (!positive(limits.volume24hLimitUsdc)) add({ field: "volume24hLimitUsdc", kind: "invalid", message: "Enter a 24h trading limit above 0 USDC." })
    else if (positive(limits.maxPositionUsdc) && limits.volume24hLimitUsdc + 1e-9 < limits.maxPositionUsdc) {
      add({ field: "volume24hLimitUsdc", kind: "cross_field", related: "maxPositionUsdc", message: `The 24h trading limit must be at least the ${usdcAmount(limits.maxPositionUsdc)} max position, or no full-size entry fits.` })
    }
    // Slippage (stored in bps; whole bps, 0.01–5%).
    if (!wholeInRange(limits.maxSlippageBps, 1, STRATEGY_BOUNDS.maxSlippageBps)) add({ field: "maxSlippageBps", kind: "invalid", message: "Use a slippage from 0.01% to 5%, with at most two decimals." })
    // Daily loss.
    if (!positive(limits.dailyLossLimitUsdc)) add({ field: "dailyLossLimitUsdc", kind: "invalid", message: "Enter a daily loss limit above 0 USDC." })
    else if (positive(limits.capitalUsdc) && limits.dailyLossLimitUsdc > limits.capitalUsdc + 1e-9) {
      add({ field: "dailyLossLimitUsdc", kind: "cross_field", related: "capitalUsdc", message: `Daily loss limit cannot exceed the ${usdcAmount(limits.capitalUsdc)} strategy allocation.` })
    }
  }
  // Every mode (they shape evaluation, also in Observe).
  if (!positive(limits.minLiquidityUsd) || limits.minLiquidityUsd > STRATEGY_BOUNDS.maxMinLiquidityUsd) add({ field: "minLiquidityUsd", kind: "invalid", message: "Enter a minimum liquidity above 0 USD." })
  if (!finite(limits.minOpportunityScore) || limits.minOpportunityScore < 0 || limits.minOpportunityScore > 100) add({ field: "minOpportunityScore", kind: "invalid", message: "Use a score from 0 to 100." })

  const criteria = input.criteria
  if (criteria) {
    if (!finite(criteria.minVolume24hUsd) || criteria.minVolume24hUsd < 0) add({ field: "minVolume24hUsd", kind: "invalid", message: "Enter a minimum 24h volume of 0 USD or more." })
    if (!finite(criteria.minPoolAgeDays) || criteria.minPoolAgeDays < 0) add({ field: "minPoolAgeDays", kind: "invalid", message: "Enter a minimum pool age of 0 days or more." })
    // Exits manage positions; Observe never opens one, so they are neither shown nor validated there (values stay stored).
    if (trades && (!finite(criteria.takeProfitPct) || criteria.takeProfitPct <= 0 || criteria.takeProfitPct > STRATEGY_BOUNDS.maxTakeProfitPct)) add({ field: "takeProfitPct", kind: "invalid", message: "Use a take-profit above 0% and at most 100%." })
    if (trades && (!finite(criteria.stopLossPct) || criteria.stopLossPct <= 0 || criteria.stopLossPct > STRATEGY_BOUNDS.maxStopLossPct)) add({ field: "stopLossPct", kind: "invalid", message: "Use a stop-loss above 0% and at most 50%." })
    // Optional: empty (null) is no hard minimum. When set, a real 24h decline.
    const pullback = criteria.minPullbackPct
    if (pullback != null && (!finite(pullback) || pullback <= 0 || pullback >= 100)) add({ field: "minPullbackPct", kind: "invalid", message: "Use a decline between 0 and 100%, or leave it empty." })
    // Missing = the previous 10; an explicit value must be 0–25 with one decimal (0 stays 0).
    const momentum = criteria.minimumMomentumScore
    if (momentum != null && !isValidMomentumMinimum(momentum)) add({ field: "minimumMomentumScore", kind: "invalid", message: `Use a score from 0 to ${MOMENTUM_SCORE_MAX}, with at most one decimal.` })
    // Markets: only an executing mode needs an Agent-executable market. Observe may monitor discovery-only markets.
    if (trades && criteria.baseAssets !== "any") {
      const assets = criteria.baseAssets
      if (!assets.length) add({ field: "baseAssets", kind: "invalid", message: "Choose at least one market." })
      const executable = new Set(context.executableAssets.map((symbol) => symbol.toUpperCase()))
      const unsupported = assets.find((symbol) => !executable.has(symbol.toUpperCase()))
      if (unsupported) add({ field: "baseAssets", kind: "market", action: "use_observe", message: notExecutableMessage(unsupported, context.executableAssets) })
    }
  }
  return issues
}

/** First issue per field, in the order fields are checked (the order the editor focuses them). */
export const issueByField = (issues: readonly FieldIssue[]) => new Map(issues.map((issue) => [issue.field, issue]))

const plural = (value: number, word: string) => `${value} ${word}${value === 1 ? "" : "s"}`

/**
 * Where the global Live policy is stricter than this strategy's (valid) configured values, in the editor's words. It reads
 * the ONE policy-vs-strategy description (effectiveLimits.ts, also behind the Live policy card), so the editor,
 * the strategy details and Live never disagree. The strategy keeps its value; Live enforces the stricter of the two.
 * Observe trades nothing, so it has none. With `venue`, "any" markets / protocols mean the venue's own catalog.
 */
export function policyNotices(input: StrategyInput & { criteria?: { allowedDexIds?: readonly string[] | null; blockedAssets?: readonly string[] } }, policy: PolicyContext | null, venue?: VenueContext | null): PolicyNotice[] {
  if (!policy || input.mode === "observe") return []
  const criteria = input.criteria
  const assets = criteria?.baseAssets ?? "any"
  const rows = effectiveLimits(
    {
      mode: input.mode,
      limits: input.limits,
      criteria: {
        baseAssets: assets === "any" && venue?.assets ? [...venue.assets] : assets,
        blockedAssets: criteria?.blockedAssets ? [...criteria.blockedAssets] : [],
        allowedDexIds: criteria?.allowedDexIds ? [...criteria.allowedDexIds] : venue ? [...venue.dexIds] : null,
      },
    },
    {
      maxPerActionUsdc: policy.maxPerActionUsdc,
      approvalThresholdUsdc: policy.approvalThresholdUsdc,
      maxActionsPerDay: policy.maxActionsPerDay,
      ...(policy.maxActionsPerWeek != null ? { maxActionsPerWeek: policy.maxActionsPerWeek } : {}),
      ...(policy.maxActionsPerMonth != null ? { maxActionsPerMonth: policy.maxActionsPerMonth } : {}),
      maxOpenPositions: policy.maxOpenPositions,
      dailyLossLimitUsdc: policy.dailyLossLimitUsdc,
      maxSlippageBps: policy.maxSlippageBps,
      allowedBaseAssets: policy.allowedBaseAssets === "any" ? "any" : [...policy.allowedBaseAssets],
      blockedAssets: [...policy.blockedAssets],
      allowedDexIds: policy.allowedDexIds ? [...policy.allowedDexIds] : null,
      ...(policy.allowedNetworks ? { allowedNetworks: [...policy.allowedNetworks] } : {}),
    },
    venue?.network
  )
  const conflict = (id: EffectiveLimit["id"]) => {
    const row = rows.find((item) => item.id === id)
    return row && (row.limitedBy === "policy" || row.impossible) && Number.isFinite(row.values?.strategy ?? 0) ? row : null
  }
  const out: PolicyNotice[] = []
  const perAction = conflict("per_action")
  if (perAction?.values) {
    const { strategy, effective } = perAction.values
    out.push({ field: "maxPositionUsdc", configured: usdcAmount(strategy), effective: usdcAmount(effective), message: `Strategy limit: ${usdcAmount(strategy)} per position. Current policy allows ${usdcAmount(effective)} per action, so the effective limit is ${usdcAmount(effective)}.` })
  }
  const positions = conflict("open_positions")
  if (positions?.values) {
    const { strategy, effective } = positions.values
    out.push({ field: "maxOpenPositions", configured: String(strategy), effective: String(effective), message: `Strategy limit: ${plural(strategy, "open position")}. Current policy allows ${effective} across all strategies, so the effective limit is ${effective}.` })
  }
  // Trades: day, then the shared week / month budgets (the first binding one is the one the user meets first).
  const day = conflict("trades_day")
  const longer = conflict("trades_week") ?? conflict("trades_month")
  if (day?.values) {
    const { strategy, effective } = day.values
    out.push({ field: "maxTradesPerDay", configured: `${strategy}/day`, effective: `${effective}/day`, message: `Strategy limit: ${strategy}/day. Current policy allows ${effective}/day, so the effective limit is ${effective}.` })
  } else if (longer?.values) {
    const window = longer.id === "trades_week" ? "week" : "month"
    out.push({ field: "maxTradesPerDay", configured: longer.strategy, effective: longer.effective, message: `Strategy limit: ${longer.strategy}. Current policy allows ${plural(longer.values.policy, "trade")} per ${window} across all strategies, so this strategy can make at most ${longer.values.policy} in any ${window}.` })
  }
  const slippage = conflict("slippage")
  if (slippage?.values) {
    const { strategy, effective } = slippage.values
    out.push({ field: "maxSlippageBps", configured: pct(strategy), effective: pct(effective), message: `Strategy limit: ${pct(strategy)} slippage. Current policy allows ${pct(effective)}, so the effective limit is ${pct(effective)}.` })
  }
  const loss = conflict("daily_loss")
  if (loss?.values) {
    const { strategy, effective } = loss.values
    out.push({ field: "dailyLossLimitUsdc", configured: usdcAmount(strategy), effective: usdcAmount(effective), message: `Strategy limit: ${usdcAmount(strategy)} per day. Current policy allows ${usdcAmount(effective)} of losses per day across all strategies, so the effective limit is ${usdcAmount(effective)}.` })
  }
  const markets = conflict("assets")
  if (markets) {
    // The strategy's own list (effectiveLimits already removes denylisted assets from its "strategy" column).
    const configured = assets === "any" ? "any" : assets.join(", ")
    out.push({
      field: "baseAssets",
      configured,
      effective: markets.effective,
      message: markets.impossible
        ? `Strategy markets: ${configured}. Current policy allows none of them, so this strategy can't trade until the policy allows one.`
        : `Strategy markets: ${configured}. Current policy allows ${markets.effective}, so the effective markets are ${markets.effective}.`,
    })
  }
  const network = conflict("network")
  if (network && venue) out.push({ field: "network", configured: venue.label, effective: "none", message: `This strategy trades on ${venue.label}. Current policy doesn't allow that network, so it can't trade until the policy allows it.` })
  const protocols = conflict("protocols")
  if (protocols) {
    out.push({
      field: "protocol",
      configured: protocols.strategy,
      effective: protocols.effective,
      message: protocols.impossible
        ? `This strategy trades through ${protocols.strategy}. Current policy doesn't allow that protocol, so it can't trade until the policy allows it.`
        : `Strategy protocols: ${protocols.strategy}. Current policy allows ${protocols.effective}, so the effective protocols are ${protocols.effective}.`,
    })
  }
  return out
}
