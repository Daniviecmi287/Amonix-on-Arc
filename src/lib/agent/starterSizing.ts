/**
 * Starter sizing: the ONE rule that turns a drafted strategy's monetary defaults into values that fit the user's real,
 * fresh Agent Capital, the selected risk level and the policy. Applied when a proposal is created, and again (in the
 * editor) when the risk level changes, but only for values the user has not stated or edited. Values the user stated in
 * their own words (intent.understood) are never changed here: an impossible stated value stays as written and the editor
 * marks it.
 *
 * Every amount is rounded DOWN to the editor's USDC amount precision (STARTER_SIZING.amountDecimals = 2, i.e. 0.01 USDC),
 * so a starter never asks for more than is there.
 *
 *   unallocated    = unallocated Agent Capital right now (the server's own figure)
 *   riskShare      = Conservative 10% · Medium 25% · Aggressive 50%           (Observe: no allocation at all)
 *   allocation     = min( roundDownToCents(unallocated × riskShare), templateAllocationCap (100 USDC), policy ceiling room )
 *   max position   = min( roundDownToCents(allocation × 10%), policy per action (min(max per action, ask-me-up-to)) )
 *   daily loss     = min( roundDownToCents(allocation × 8%),  policy daily loss limit )
 *   open positions = min( template, policy )   trades / day = min( template, policy )   slippage = min( template, policy )
 *   24h volume     = max( max position, min( allocation, max position × trades / day ) )
 *
 * Minimum viable strategy: a max position of 0.01 USDC, so an allocation of 0.10 USDC. Rounding never produces a zero max
 * position: below that, the starter proposes the minimum viable values and the editor shows the shortfall inline
 * (insufficient Agent Capital), so it is never a usable-looking proposal the account can't fund.
 *
 * The 10% / 8% ratios are the existing template relationships (DEFAULT_LIMITS: 100 → 10 max position, 8 daily loss).
 * With Agent Capital unknown (Live status unreadable) the allocation is a small 1 USDC starter; Start revalidates it
 * against the real figure transactionally.
 */
import type { RiskLevel, StrategyLimits } from "@/lib/agent/types"
import type { PolicyContext } from "@/lib/agent/strategyValidation"

/** The policy's effective per-action limit (same rule as strategyValidation.policyPerActionUsdc; kept here to avoid an import cycle). */
const perAction = (policy: PolicyContext) => Math.min(policy.maxPerActionUsdc, policy.approvalThresholdUsdc)

export const STARTER_SIZING = {
  /** Share of unallocated Agent Capital a new strategy starts with, by risk level. The rest stays unallocated. */
  riskShare: { conservative: 0.1, medium: 0.25, aggressive: 0.5 } as const satisfies Record<RiskLevel, number>,
  /** The template's own allocation (DEFAULT_LIMITS.capitalUsdc): a starter never exceeds it. */
  templateAllocationCapUsdc: 100,
  /** Existing template ratios (10 / 100 and 8 / 100). */
  maxPositionShare: 0.1,
  dailyLossShare: 0.08,
  /** USDC amounts in the editor are rounded down to this many decimals (0.01 USDC). */
  amountDecimals: 2,
  /** The smallest max position a starter proposes. */
  minPositionUsdc: 0.01,
  /** Starter allocation while Agent Capital can't be read. */
  unknownCapitalAllocationUsdc: 1,
} as const

/** The smallest allocation that can hold the minimum max position (0.01 / 10% = 0.10 USDC). */
export const MIN_VIABLE_ALLOCATION_USDC = roundDownToAmount(STARTER_SIZING.minPositionUsdc / STARTER_SIZING.maxPositionShare)

/** Round DOWN to the editor's USDC precision (0.01 USDC). The epsilon absorbs binary noise such as 0.07 × 100 = 7.000000001. */
export function roundDownToAmount(value: number): number {
  const scale = 10 ** STARTER_SIZING.amountDecimals
  return Math.floor(value * scale + 1e-6) / scale
}

export type SizingContext = {
  /**
   * Fresh unallocated Agent Capital, or null when it can't be read. `policyRoomUsdc` = what the policy ceiling alone still
   * allows to be allocated, when the server publishes it.
   */
  capital: { availableUsdc: number; policyRoomUsdc?: number | null } | null
  policy: PolicyContext | null
}

/** The starter allocation for a risk level and context (exported so the formula is testable on its own). */
export function starterAllocationUsdc(risk: RiskLevel, context: SizingContext): number {
  if (!context.capital) return STARTER_SIZING.unknownCapitalAllocationUsdc
  const unallocated = Math.max(0, context.capital.availableUsdc)
  const room = context.capital.policyRoomUsdc
  const bounds = [roundDownToAmount(unallocated * STARTER_SIZING.riskShare[risk]), STARTER_SIZING.templateAllocationCapUsdc]
  if (typeof room === "number" && Number.isFinite(room)) bounds.push(roundDownToAmount(Math.max(0, room)))
  // Below the minimum viable strategy the editor shows the shortfall (insufficient Agent Capital) instead.
  return Math.max(MIN_VIABLE_ALLOCATION_USDC, Math.min(...bounds))
}

/** The limit keys starter sizing generates. */
export const SIZED_LIMIT_KEYS = ["capitalUsdc", "maxPositionUsdc", "dailyLossLimitUsdc", "volume24hLimitUsdc", "maxOpenPositions", "maxTradesPerDay", "maxSlippageBps"] as const satisfies readonly (keyof StrategyLimits)[]

/**
 * Feasible defaults for every sized limit not in `keep` (values the user stated or edited). Kept values are used as they
 * are, so derived values follow them (an edited allocation drives the generated max position). Observe holds no capital
 * and has no execution limits, so it is returned unchanged.
 */
export function sizeStarterLimits(
  limits: StrategyLimits,
  choice: { mode: "observe" | "copilot" | "autopilot"; risk: RiskLevel },
  context: SizingContext,
  keep: ReadonlySet<string>
): StrategyLimits {
  if (choice.mode === "observe") return limits
  const next = { ...limits }
  const kept = (key: keyof StrategyLimits) => keep.has(key)
  const policy = context.policy
  if (!kept("capitalUsdc")) {
    let allocation = starterAllocationUsdc(choice.risk, context)
    // A stated max position larger than the starter allocation gets an allocation that can hold it, within what is unallocated.
    if (kept("maxPositionUsdc") && Number.isFinite(next.maxPositionUsdc) && next.maxPositionUsdc > allocation) {
      const room = context.capital ? Math.min(Math.max(0, context.capital.availableUsdc), next.maxPositionUsdc) : next.maxPositionUsdc
      allocation = Math.max(MIN_VIABLE_ALLOCATION_USDC, roundDownToAmount(room))
    }
    next.capitalUsdc = allocation
  }
  const capital = Number.isFinite(next.capitalUsdc) && next.capitalUsdc > 0 ? next.capitalUsdc : MIN_VIABLE_ALLOCATION_USDC
  const atLeastMinimum = (value: number) => Math.max(STARTER_SIZING.minPositionUsdc, roundDownToAmount(value))
  if (!kept("maxPositionUsdc")) next.maxPositionUsdc = atLeastMinimum(Math.min(capital * STARTER_SIZING.maxPositionShare, policy ? perAction(policy) : Infinity))
  if (!kept("dailyLossLimitUsdc")) next.dailyLossLimitUsdc = atLeastMinimum(Math.min(capital * STARTER_SIZING.dailyLossShare, policy ? policy.dailyLossLimitUsdc : Infinity))
  if (policy) {
    if (!kept("maxOpenPositions")) next.maxOpenPositions = Math.max(1, Math.min(next.maxOpenPositions, policy.maxOpenPositions))
    if (!kept("maxTradesPerDay")) next.maxTradesPerDay = Math.max(1, Math.min(next.maxTradesPerDay, policy.maxActionsPerDay))
    if (!kept("maxSlippageBps")) next.maxSlippageBps = Math.max(1, Math.min(next.maxSlippageBps, policy.maxSlippageBps))
  }
  if (!kept("volume24hLimitUsdc")) {
    const trades = Number.isFinite(next.maxTradesPerDay) && next.maxTradesPerDay > 0 ? next.maxTradesPerDay : 1
    next.volume24hLimitUsdc = atLeastMinimum(Math.max(next.maxPositionUsdc, Math.min(capital, next.maxPositionUsdc * trades)))
  }
  return next
}

/** The limit keys the user stated in their own words (never resized). */
export const statedLimitKeys = (strategy: { intent?: { understood: { key: string }[] } }) => new Set((strategy.intent?.understood ?? []).map((rule) => rule.key))

/** A drafted strategy with starter-sized limits for its own risk level. The user's stated values are left as written. */
export function applyStarterSizing<T extends { mode: "observe" | "copilot" | "autopilot"; risk: RiskLevel; limits: StrategyLimits; intent?: { understood: { key: string }[] } }>(strategy: T, context: SizingContext): T {
  return { ...strategy, limits: sizeStarterLimits(strategy.limits, { mode: strategy.mode, risk: strategy.risk }, context, statedLimitKeys(strategy)) }
}
