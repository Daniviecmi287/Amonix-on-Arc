/**
 * Global Execution Policy vs one Strategy: the effective rule for every constraint that exists at both levels.
 *
 * The Policy is the Agent-wide boundary; the Strategy works inside it. Both are enforced on every entry (proposal,
 * approval, reservation and the final checkpoint), so the stricter of the two always applies. This module only
 * DESCRIBES that result for the user; it enforces nothing and changes nothing. It is the ONE description used by the
 * Live policy card (server status) and by the strategy editor / details (strategyValidation.policyNotices). It lives
 * outside execution/ (and reads the policy structurally) so the strategy editor never imports Live execution code.
 *
 * - Numeric limits with the same unit and meaning: the smaller value applies.
 * - Agent-wide trade budgets per week / month: a Strategy's per-day limit can't exceed them in that window.
 * - Allowlists (assets, protocols, quote assets, network): the intersection applies. An empty intersection means the
 *   Strategy can't trade at all under this Policy.
 * - Denylists: the Policy's blocked assets always apply on top of the Strategy's.
 * - Agent-wide budgets (trades, open positions, daily loss, the Policy ceiling) are SHARED by every Live Strategy,
 *   so a Strategy can never get its own copy of them.
 */
import type { Strategy } from "@/lib/agent/types"

export type EffectiveLimit = {
  id: "per_action" | "trades_day" | "trades_week" | "trades_month" | "open_positions" | "daily_loss" | "slippage" | "allocation" | "assets" | "protocols" | "quote" | "network"
  label: string
  strategy: string
  policy: string
  effective: string
  /** Which side sets the effective value. "both" = equal. */
  limitedBy: "policy" | "strategy" | "both"
  /** The two sides leave nothing: the Strategy can't open entries under this Policy. */
  impossible: boolean
  /** Agent-wide on the Policy side: shared with every other Live Strategy. */
  shared: boolean
  /** Numeric rows: the raw values behind the labels (for callers that format them their own way). */
  values?: { strategy: number; policy: number; effective: number }
}

/** The policy fields this description reads (a structural subset of PolicyLimits). Optional ones add their rows only when present. */
export type EffectivePolicy = {
  maxPerActionUsdc: number
  approvalThresholdUsdc: number
  maxActionsPerDay: number
  maxOpenPositions: number
  dailyLossLimitUsdc: number
  maxSlippageBps: number
  allowedBaseAssets: readonly string[] | "any"
  blockedAssets: readonly string[]
  allowedDexIds: readonly string[] | null
  allocatedCapitalUsdc?: number
  allowedQuoteAssets?: readonly string[]
  maxActionsPerWeek?: number
  maxActionsPerMonth?: number
  allowedNetworks?: readonly string[]
}
export type EffectiveStrategy = Pick<Strategy, "mode" | "limits"> & {
  criteria: Pick<Strategy["criteria"], "baseAssets"> & Partial<Pick<Strategy["criteria"], "blockedAssets" | "allowedDexIds" | "quoteAssets">>
}

const usdc = (value: number) => `${value.toLocaleString("en-US", { maximumFractionDigits: 2 })} USDC`
const list = (items: readonly string[]) => (items.length ? items.join(", ") : "none")
const upper = (items: readonly string[]) => items.map((item) => item.toUpperCase())

function numeric(id: EffectiveLimit["id"], label: string, strategy: number, policy: number, format: (value: number) => string, shared: boolean): EffectiveLimit {
  const effective = Math.min(strategy, policy)
  return {
    id,
    label,
    strategy: format(strategy),
    policy: format(policy),
    effective: format(effective),
    limitedBy: strategy === policy ? "both" : policy < strategy ? "policy" : "strategy",
    impossible: !(effective > 0),
    shared,
    values: { strategy, policy, effective },
  }
}

/** A per-day strategy limit against a longer Agent-wide budget: only the Policy can be the binding side. */
function tradeBudget(id: "trades_week" | "trades_month", label: string, perDay: number, budget: number, window: string): EffectiveLimit {
  const binding = budget < perDay
  return {
    id,
    label,
    strategy: `${perDay}/day`,
    policy: `${budget}/${window}`,
    effective: binding ? `${budget}/${window}` : `${perDay}/day`,
    limitedBy: binding ? "policy" : "strategy",
    impossible: !(budget > 0),
    shared: true,
    values: { strategy: perDay, policy: budget, effective: Math.min(perDay, budget) },
  }
}

/** Intersection of two allowlists, where `null` / "any" means "no restriction". Case-insensitive, like enforcement. */
function scope(id: EffectiveLimit["id"], label: string, strategy: readonly string[] | null, policy: readonly string[] | null): EffectiveLimit {
  const effective = strategy == null ? policy : policy == null ? strategy : strategy.filter((item) => upper(policy).includes(item.toUpperCase()))
  const narrowerStrategy = strategy != null && (policy == null || strategy.length < policy.length)
  const narrowerPolicy = policy != null && (strategy == null || (effective?.length ?? 0) < strategy.length)
  return {
    id,
    label,
    strategy: strategy == null ? "any" : list(strategy),
    policy: policy == null ? "any" : list(policy),
    effective: effective == null ? "any" : list(effective),
    limitedBy: narrowerPolicy ? "policy" : narrowerStrategy ? "strategy" : "both",
    impossible: effective != null && effective.length === 0,
    shared: false,
  }
}

/**
 * Every constraint that exists at both levels. `venueNetwork` (the network the Strategy trades on) adds the network row.
 */
export function effectiveLimits(strategy: EffectiveStrategy, policy: EffectivePolicy, venueNetwork?: string): EffectiveLimit[] {
  const { limits, criteria } = strategy
  const bases = criteria.baseAssets === "any" ? null : criteria.baseAssets
  const policyBases = policy.allowedBaseAssets === "any" ? null : policy.allowedBaseAssets
  // Blocked assets: the Policy's denial always applies, whatever the Strategy allows.
  const blocked = upper([...policy.blockedAssets, ...(criteria.blockedAssets ?? [])])
  const allowedBases = (items: readonly string[] | null) => (items == null ? null : items.filter((item) => !blocked.includes(item.toUpperCase())))
  const rows: EffectiveLimit[] = [
    // An entry is sized by the Strategy's max position, then capped by the Policy's max per action and its "ask me up to".
    numeric("per_action", "Max per action", limits.maxPositionUsdc, Math.min(policy.maxPerActionUsdc, policy.approvalThresholdUsdc), usdc, false),
    numeric("trades_day", "Trades per day", limits.maxTradesPerDay, policy.maxActionsPerDay, (value) => `${value}/day`, true),
    ...(policy.maxActionsPerWeek != null && policy.maxActionsPerWeek < limits.maxTradesPerDay ? [tradeBudget("trades_week", "Trades per week", limits.maxTradesPerDay, policy.maxActionsPerWeek, "week")] : []),
    ...(policy.maxActionsPerMonth != null && policy.maxActionsPerMonth < limits.maxTradesPerDay ? [tradeBudget("trades_month", "Trades per month", limits.maxTradesPerDay, policy.maxActionsPerMonth, "month")] : []),
    numeric("open_positions", "Open positions", limits.maxOpenPositions, policy.maxOpenPositions, String, true),
    numeric("daily_loss", "Daily loss limit", limits.dailyLossLimitUsdc, policy.dailyLossLimitUsdc, usdc, true),
    numeric("slippage", "Max slippage", limits.maxSlippageBps, policy.maxSlippageBps, (value) => `${value} bps`, false),
    // A Strategy's allocation is claimed under the Policy ceiling, which every Strategy's allocations share.
    ...(policy.allocatedCapitalUsdc != null ? [numeric("allocation", "Allocation", strategy.mode === "observe" ? 0 : limits.capitalUsdc, policy.allocatedCapitalUsdc, usdc, true)] : []),
    scope("assets", "Assets", allowedBases(bases), allowedBases(policyBases)),
    scope("protocols", "Protocols", criteria.allowedDexIds ?? null, policy.allowedDexIds),
    ...(policy.allowedQuoteAssets ? [scope("quote", "Quote asset", criteria.quoteAssets ?? ["USDC"], policy.allowedQuoteAssets)] : []),
    ...(venueNetwork && policy.allowedNetworks ? [scope("network", "Network", [venueNetwork], policy.allowedNetworks)] : []),
  ]
  return rows.map((row) => (strategy.mode === "observe" && row.id === "allocation" ? { ...row, impossible: false } : row))
}

/** Only what the user needs to see: where the Policy narrows the Strategy, or where nothing is left. */
export const policyConflicts = (rows: EffectiveLimit[]) => rows.filter((row) => row.impossible || row.limitedBy === "policy")
