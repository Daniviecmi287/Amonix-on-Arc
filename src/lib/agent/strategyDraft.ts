import type {
  AgentActivity,
  AgentMode,
  AgentSnapshot,
  LimitChange,
  ProposedStrategyChange,
  RiskLevel,
  Strategy,
  StrategyLimits,
} from "@/lib/agent/types"
import { formatBps, formatCompactUsd, formatUsdc, minMomentumLabel, minPullbackLabel, MODE_LABEL, RISK_LABEL } from "@/lib/agent/format"
import { defaultCriteria, RISK_CRITERIA } from "@/lib/agent/engine/criteria"
import type { EntryStyle, StrategyCriteria } from "@/lib/agent/engine/types"
import { applyCompiledIntent, compileIntent } from "@/lib/agent/strategyIntent"
import { effectiveMomentumMinimum } from "@/lib/agent/engine/momentum"
import { validateStrategy } from "@/lib/agent/strategyValidation"
import { ENTRY_STYLE_LABEL, PULLBACK_FIELD_LABEL, signalScoreLabel } from "@/lib/agent/entrySignal"

/**
 * Local, deterministic strategy drafting for the Agent composer.
 *
 * This is a keyword template, not an LLM. It only pre-fills a proposal that the
 * user reviews and edits before anything starts. No market data is fetched and
 * nothing is executed.
 */

export const DEFAULT_LIMITS: StrategyLimits = {
  capitalUsdc: 100,
  maxPositionUsdc: 10,
  maxOpenPositions: 3,
  maxTradesPerDay: 5,
  volume24hLimitUsdc: 50,
  minLiquidityUsd: 100_000,
  maxSlippageBps: 50,
  dailyLossLimitUsdc: 8,
  minOpportunityScore: 75,
}

/** Actions the Agent can never take on its own, whatever the strategy says. */
export const ALWAYS_DISALLOWED = [
  "Increase its own capital",
  "Increase its own limits",
  "Send funds to arbitrary addresses",
  "Bridge funds unless you enable it",
  "Change risk policy without your confirmation",
]

export const SUGGESTED_PROMPTS = [
  "Find promising opportunities on Arc while keeping risk moderate.",
  "Buy cirBTC on meaningful pullbacks using no more than 10 USDC per trade.",
  "Keep 50% of my portfolio in stablecoins and suggest rebalancing when it drifts.",
  "Monitor my portfolio and tell me when risk increases.",
]

type Template = {
  name: string
  goal: string
  mode: AgentMode
  risk: RiskLevel
  assets: string[]
  actions: string[]
  limits?: Partial<StrategyLimits>
  entryStyle: EntryStyle
  baseAssets: StrategyCriteria["baseAssets"]
}

/** Display label for "any base asset" strategies. */
export const ANY_USDC_MARKET = "Any token in a USDC pair"

const TEMPLATES: Record<"hunter" | "pullback" | "balance" | "watch", Template> = {
  hunter: {
    name: "Opportunity Hunter",
    goal: "Find attractive opportunities on Arc",
    mode: "copilot",
    risk: "medium",
    assets: ["USDC", ANY_USDC_MARKET],
    actions: ["Scan markets", "Analyze pairs", "Propose trades", "Manage approved positions", "Exit approved positions"],
    entryStyle: "momentum",
    baseAssets: "any",
  },
  pullback: {
    name: "Pullback Buyer",
    goal: "Buy cirBTC on meaningful pullbacks",
    mode: "copilot",
    risk: "medium",
    assets: ["USDC", "cirBTC"],
    actions: ["Monitor cirBTC", "Propose buys on pullbacks", "Manage approved positions", "Exit approved positions"],
    limits: { maxOpenPositions: 2, minOpportunityScore: 70 },
    entryStyle: "pullback",
    baseAssets: ["cirBTC"],
  },
  balance: {
    name: "Stablecoin Balance",
    goal: "Keep 50% of the portfolio in stablecoins",
    mode: "copilot",
    risk: "conservative",
    assets: ["USDC", "EURC"],
    actions: ["Monitor allocation", "Propose rebalancing when it drifts"],
    limits: { maxTradesPerDay: 2, maxOpenPositions: 1, minLiquidityUsd: 250_000, dailyLossLimitUsdc: 3 },
    entryStyle: "stability",
    baseAssets: ["EURC"],
  },
  watch: {
    name: "Risk Watch",
    goal: "Monitor the portfolio and flag rising risk",
    mode: "observe",
    risk: "conservative",
    assets: ["USDC", ANY_USDC_MARKET],
    actions: ["Monitor portfolio", "Monitor markets", "Record risk observations in Activity"],
    limits: { maxTradesPerDay: 0, maxOpenPositions: 0, volume24hLimitUsdc: 0 },
    entryStyle: "momentum",
    baseAssets: "any",
  },
}

/**
 * Control level the user asked for in so many words, or null.
 *
 * Only explicit wording counts ("autopilot", "copilot", "observe only",
 * "monitor only", "don't trade"). Aggressive trading language never implies
 * Autopilot. A drafted mode is only a proposal: activation, review and Live
 * authorization are unchanged.
 */
export function explicitModeIntent(prompt: string): AgentMode | null {
  const text = prompt.toLowerCase()
  const negated = (word: string) => new RegExp(`\\b(no|not|without|never|don'?t use|avoid)\\s+(?:on\\s+|in\\s+|using\\s+)?${word}`).test(text)
  if (/\b(observe|monitor|watch)[- ]only\b|\bonly (observe|monitor|watch)\b|\bjust (observe|monitor|watch)\b|\bobserve mode\b|\b(don'?t|do not|never|no) trad(e|ing)\b|\bwithout trading\b/.test(text)) return "observe"
  const auto = /\bauto[- ]?pilot\b/.test(text) && !negated("auto[- ]?pilot")
  const co = /\bco[- ]?pilot\b/.test(text) && !negated("co[- ]?pilot")
  if (auto && !co) return "autopilot"
  if (co && !auto) return "copilot"
  return null
}

function pickTemplate(prompt: string, entryStyle?: EntryStyle) {
  const text = prompt.toLowerCase()
  const mode = explicitModeIntent(prompt)
  // A monitoring template has no trading limits; an explicit Copilot/Autopilot request needs a trading one.
  const watchOnly = /(monitor|watch|tell me|alert|notify)/.test(text) && !/(buy|sell|trade)/.test(text)
  if (mode === "observe" || (watchOnly && mode === null)) return TEMPLATES.watch
  // "allocation of 40 USDC" is a strategy budget, not a portfolio-balance request: only portfolio/asset allocation selects this template.
  if (/(stablecoin|rebalanc|(portfolio|asset) allocation|50%)/.test(text)) return TEMPLATES.balance
  // Pullback only when the words ask for one (compileIntent read "pullback", "dip", "correction", ...). Naming cirBTC or saying
  // "buy" / "trade" is not a pullback request: that used to pick this template and silently make the strategy Pullback.
  if (entryStyle === "pullback" && /(buy|accumulate|trade)/.test(text)) return TEMPLATES.pullback
  return TEMPLATES.hunter
}

export function makeId(prefix: string) {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10)
  return `${prefix}_${random}`
}

export function draftStrategyFromPrompt(prompt: string, now = new Date()): Strategy {
  const compiled = compileIntent(prompt)
  const template = pickTemplate(prompt, compiled.entryStyle)
  const mode = explicitModeIntent(prompt) ?? template.mode
  const limits: StrategyLimits = { ...DEFAULT_LIMITS, ...template.limits }
  const risk = compiled.risk ?? template.risk
  const named = compiled.baseAssets
  // Markets come from the prompt. Templates only supply a default when it names none.
  const baseAssets = named ?? (template === TEMPLATES.pullback ? "any" : template.baseAssets)
  const marketLabel =
    baseAssets === "any" ? "any token in a USDC pair" : baseAssets.join(", ")
  const goal =
    template === TEMPLATES.pullback
      ? `Buy ${marketLabel} on meaningful pullbacks`
      : template === TEMPLATES.watch
        ? named ? `Monitor ${marketLabel} and record rising risk` : template.goal
        : template === TEMPLATES.hunter
          ? named || compiled.entryStyle
            ? `${compiled.entryStyle === "pullback" ? "Buy pullbacks in" : "Find opportunities in"} ${marketLabel}`
            : template.goal
          : template.goal
  const base: Strategy = {
    id: makeId("strategy"),
    version: 1,
    criteria: defaultCriteria(risk, compiled.entryStyle ?? template.entryStyle, baseAssets),
    name: template.name,
    goal,
    prompt: prompt.trim(),
    mode,
    environment: "practice",
    risk,
    limits,
    allowedAssets: template.assets,
    allowedActions: template.actions,
    disallowedActions: ALWAYS_DISALLOWED,
    runState: "draft",
    usedCapitalUsdc: 0,
    createdAt: now.toISOString(),
  }
  const strategy = applyCompiledIntent(base, compiled)
  // Observe never trades, so it owns no capital. The template's default allocation must not look like one.
  if (strategy.mode === "observe") strategy.limits = { ...strategy.limits, capitalUsdc: 0 }
  const derivedAsset =
    template === TEMPLATES.balance && !named
      ? [{ key: "baseAssets", label: "Markets", value: "EURC/USDC (default for a stablecoin strategy)", source: "derived" as const }]
      : []
  strategy.intent = { understood: [...strategy.intent!.understood, ...derivedAsset], unsupported: compiled.unsupported }
  return strategy
}

export type LimitErrors = Partial<Record<keyof StrategyLimits, string>>

/**
 * Settings that only mean something when a strategy can trade. Observe monitors and explains, so these are
 * "Not applicable" there: hidden in forms and labelled as such in details. Zero is never used as "not configured".
 */
export const EXECUTION_ONLY_LIMITS: readonly (keyof StrategyLimits)[] = [
  "capitalUsdc",
  "maxPositionUsdc",
  "maxOpenPositions",
  "maxTradesPerDay",
  "volume24hLimitUsdc",
  "maxSlippageBps",
  "dailyLossLimitUsdc",
]
export const limitApplies = (mode: AgentMode, key: keyof StrategyLimits) => mode !== "observe" || !EXECUTION_ONLY_LIMITS.includes(key)
/**
 * Exit rules manage a position the strategy opened. Observe never opens one (it only evaluates markets), so Take-profit and
 * Stop-loss do not apply there: not shown, not validated, not "Not applicable". The stored values are never cleared, so
 * Copilot / Autopilot → Observe → Copilot / Autopilot gets the previous exits back.
 */
export const EXECUTION_ONLY_CRITERIA: readonly string[] = ["takeProfitPct", "stopLossPct"]
export const criteriaApplies = (mode: AgentMode, key: string) => mode !== "observe" || !EXECUTION_ONLY_CRITERIA.includes(key)
/** Trading limits a risk profile starts from when a strategy that had none (Observe) becomes Copilot or Autopilot. */
const RISK_TRADING_DEFAULTS: Record<RiskLevel, { maxOpenPositions: number; maxTradesPerDay: number }> = {
  conservative: { maxOpenPositions: 1, maxTradesPerDay: 2 },
  medium: { maxOpenPositions: DEFAULT_LIMITS.maxOpenPositions, maxTradesPerDay: DEFAULT_LIMITS.maxTradesPerDay },
  aggressive: { maxOpenPositions: 5, maxTradesPerDay: 10 },
}
/**
 * Required execution settings for a trading mode. Only values that aren't usable (zero, blank, not a number) are
 * filled, with deterministic defaults for the risk profile. A value the user already entered is never overwritten,
 * and an invalid one the user typed stays invalid so normal validation can say so.
 */
export function withTradingDefaults(limits: StrategyLimits, risk: RiskLevel): StrategyLimits {
  const missing = (value: number) => !Number.isFinite(value) || value <= 0
  const next = { ...limits }
  const profile = RISK_TRADING_DEFAULTS[risk]
  if (missing(next.capitalUsdc)) next.capitalUsdc = DEFAULT_LIMITS.capitalUsdc
  if (missing(next.maxPositionUsdc)) next.maxPositionUsdc = Math.min(DEFAULT_LIMITS.maxPositionUsdc, next.capitalUsdc)
  if (missing(next.maxOpenPositions)) next.maxOpenPositions = profile.maxOpenPositions
  if (missing(next.maxTradesPerDay)) next.maxTradesPerDay = profile.maxTradesPerDay
  if (missing(next.dailyLossLimitUsdc)) next.dailyLossLimitUsdc = Math.min(DEFAULT_LIMITS.dailyLossLimitUsdc, next.capitalUsdc)
  if (missing(next.volume24hLimitUsdc)) next.volume24hLimitUsdc = Math.max(next.maxPositionUsdc, Math.min(next.capitalUsdc, next.maxPositionUsdc * next.maxTradesPerDay))
  return next
}
/**
 * The limit rules of the ONE shared validator (strategyValidation.ts), without any account context: what a strategy's own
 * numbers must satisfy whatever the user's capital or policy. Kept for callers that only need limit errors.
 */
export function validateLimits(limits: StrategyLimits, mode: AgentMode): LimitErrors {
  const errors: LimitErrors = {}
  for (const issue of validateStrategy({ mode, limits }, { capital: null, policy: null, executableAssets: [] })) {
    if (issue.field in LIMIT_LABEL) errors[issue.field as keyof StrategyLimits] = issue.message
  }
  return errors
}

export const LIMIT_LABEL: Record<keyof StrategyLimits, string> = {
  capitalUsdc: "Strategy allocation",
  maxPositionUsdc: "Max position",
  maxOpenPositions: "Max open positions",
  maxTradesPerDay: "Max trades / day",
  // The strategy's OWN trading cap (field name kept). Never "volume": that word is the market filter (Minimum 24h volume).
  volume24hLimitUsdc: "24h trading limit",
  minLiquidityUsd: "Minimum liquidity",
  maxSlippageBps: "Maximum slippage",
  dailyLossLimitUsdc: "Daily loss limit",
  minOpportunityScore: "Opportunity score",
}

/**
 * The two 24h rules that were easy to confuse, explained where they are edited and shown. Same rules, same semantics:
 * one is about the market, the other about this strategy.
 */
/** The strategy's Opportunity score setting (the minimum a market must reach): distinct from the Momentum / Pullback signal score (see entrySignal.ts signalScoreTip). */
export const OPPORTUNITY_SCORE_HELP =
  "The minimum overall score a market must reach before it can become a candidate. The score combines market quality, liquidity, activity and strategy signals. A higher value makes the strategy more selective. This is different from the Momentum or Pullback signal score."
export const VOLUME_HELP = {
  minVolume24hUsd: "Market filter: a pool must have traded at least this much in the last 24h (all traders, not this strategy) to be considered.",
  volume24hLimitUsdc: "This strategy's own cap: the most it may spend on new entries in any 24h window. It says nothing about the market's volume.",
} as const

export function formatLimit(key: keyof StrategyLimits, value: number) {
  switch (key) {
    case "capitalUsdc":
    case "maxPositionUsdc":
    case "volume24hLimitUsdc":
    case "dailyLossLimitUsdc":
      return formatUsdc(value)
    case "minLiquidityUsd":
      return formatCompactUsd(value)
    case "maxSlippageBps":
      return formatBps(value)
    default:
      return String(value)
  }
}

export const CRITERIA_LABEL = {
  minVolume24hUsd: "Minimum 24h volume",
  minPoolAgeDays: "Minimum pool age",
  takeProfitPct: "Take-profit",
  stopLossPct: "Stop-loss",
} as const

export type CriteriaKey = keyof typeof CRITERIA_LABEL

export function formatCriteria(key: CriteriaKey, value: number) {
  if (key === "minVolume24hUsd") return formatCompactUsd(value)
  if (key === "minPoolAgeDays") return `${value} day${value === 1 ? "" : "s"}`
  return `${value}%`
}

type Diffable = { risk: RiskLevel; limits: StrategyLimits; criteria?: StrategyCriteria }

/** Human-readable diff between two limit sets, plus risk and exit/discovery criteria. */
/**
 * Every user-visible change between the current strategy and an edit, changed
 * fields only, in review order. Empty = nothing to review (Review is disabled).
 */
export function strategyEditChanges(current: Strategy, next: Strategy): LimitChange[] {
  const changes: LimitChange[] = []
  if (current.name !== next.name) changes.push({ key: "name", label: "Name", from: current.name, to: next.name })
  if (current.goal !== next.goal) changes.push({ key: "goal", label: "Goal", from: current.goal || "—", to: next.goal || "—" })
  if (current.mode !== next.mode) changes.push({ key: "mode", label: "Control level", from: MODE_LABEL[current.mode], to: MODE_LABEL[next.mode] })
  // Markets and entry style are executable rules too: a change to them is a new version (and, in Live, a new Passkey grant).
  if (!sameMarkets(current.criteria.baseAssets, next.criteria.baseAssets)) {
    changes.push({ key: "baseAssets", label: "Markets", from: marketsLabel(current.criteria.baseAssets), to: marketsLabel(next.criteria.baseAssets) })
  }
  if (current.criteria.entryStyle !== next.criteria.entryStyle) {
    changes.push({ key: "entryStyle", label: "Entry style", from: ENTRY_STYLE_LABEL[current.criteria.entryStyle], to: ENTRY_STYLE_LABEL[next.criteria.entryStyle] })
  }
  return [...changes, ...diffLimits(current, next)]
}

/** Markets as the change list names them. "any" = every market the execution venue supports (still narrowed by policy). */
export function marketsLabel(baseAssets: StrategyCriteria["baseAssets"]) {
  return baseAssets === "any" ? "All supported markets" : baseAssets.map((symbol) => `${symbol}/USDC`).join(", ") || "None"
}
const sameMarkets = (a: StrategyCriteria["baseAssets"], b: StrategyCriteria["baseAssets"]) =>
  a === "any" || b === "any" ? a === b : a.length === b.length && a.every((symbol) => b.includes(symbol))
/**
 * An edit that lets the strategy trade markets it couldn't before (a new asset, or a named list → all supported markets).
 * Never silent: the confirmation names it, and in Live it is a new Passkey-bound version like any other change.
 */
export function broadensMarkets(from: StrategyCriteria["baseAssets"], to: StrategyCriteria["baseAssets"]) {
  if (from === "any") return false
  if (to === "any") return true
  return to.some((symbol) => !from.includes(symbol))
}

/** Gaining the ability to propose or act (Observe → Copilot/Autopilot, Copilot → Autopilot). */
export function gainsAuthority(from: AgentMode, to: AgentMode) {
  const rank: Record<AgentMode, number> = { observe: 0, copilot: 1, autopilot: 2 }
  return rank[to] > rank[from]
}

export function diffLimits(from: Diffable, to: Diffable): LimitChange[] {
  const changes: LimitChange[] = []
  if (from.risk !== to.risk) {
    changes.push({ key: "risk", label: "Risk", from: RISK_LABEL[from.risk], to: RISK_LABEL[to.risk] })
  }
  for (const key of Object.keys(LIMIT_LABEL) as (keyof StrategyLimits)[]) {
    if (from.limits[key] !== to.limits[key]) {
      changes.push({
        key,
        label: LIMIT_LABEL[key],
        from: formatLimit(key, from.limits[key]),
        to: formatLimit(key, to.limits[key]),
      })
    }
  }
  if (from.criteria && to.criteria) {
    for (const key of Object.keys(CRITERIA_LABEL) as CriteriaKey[]) {
      if (from.criteria[key] !== to.criteria[key]) {
        changes.push({
          key,
          label: CRITERIA_LABEL[key],
          from: formatCriteria(key, from.criteria[key]),
          to: formatCriteria(key, to.criteria[key]),
        })
      }
    }
    const before = from.criteria.minPullbackPct ?? null
    const after = to.criteria.minPullbackPct ?? null
    if (before !== after) {
      changes.push({
        key: "minPullbackPct",
        label: PULLBACK_FIELD_LABEL,
        from: minPullbackLabel(before),
        to: minPullbackLabel(after),
      })
    }
    // Compared as evaluated (every entry style): a strategy saved without the setting evaluates with 10, so saving 10
    // explicitly is no change.
    const was = effectiveMomentumMinimum(from.criteria)
    const now = effectiveMomentumMinimum(to.criteria)
    if (was !== now) {
      changes.push({
        key: "minimumMomentumScore",
        label: signalScoreLabel(to.criteria.entryStyle),
        from: minMomentumLabel(was),
        to: minMomentumLabel(now),
      })
    }
  }
  return changes
}

/**
 * The "make it more conservative" proposal. Computed from the user's real
 * strategy. It is only a proposal: applying it needs an explicit user action.
 */
export function conservativeChange(strategy: Strategy): ProposedStrategyChange {
  const current = strategy.limits
  const nextLimits: StrategyLimits = {
    ...current,
    maxPositionUsdc: Math.max(1, Math.round(current.maxPositionUsdc * 0.7)),
    minLiquidityUsd: Math.max(250_000, current.minLiquidityUsd * 2.5),
    minOpportunityScore: Math.min(95, current.minOpportunityScore + 10),
    maxSlippageBps: Math.min(current.maxSlippageBps, 30),
    dailyLossLimitUsdc: Math.max(1, Math.round(current.dailyLossLimitUsdc * 0.6)),
  }
  const safer = RISK_CRITERIA.conservative
  const nextCriteria: StrategyCriteria = {
    ...strategy.criteria,
    minVolume24hUsd: Math.max(strategy.criteria.minVolume24hUsd, safer.minVolume24hUsd),
    minPoolAgeDays: Math.max(strategy.criteria.minPoolAgeDays, safer.minPoolAgeDays),
    stopLossPct: Math.min(strategy.criteria.stopLossPct, safer.stopLossPct),
  }
  const nextRisk: RiskLevel = "conservative"
  return {
    strategyId: strategy.id,
    summary: `A more conservative ${strategy.name}: smaller positions, deeper liquidity, older pools and a higher entry bar.`,
    nextRisk,
    nextLimits,
    nextCriteria,
    changes: diffLimits(
      { risk: strategy.risk, limits: current, criteria: strategy.criteria },
      { risk: nextRisk, limits: nextLimits, criteria: nextCriteria }
    ),
  }
}

export function systemEvent(
  title: string,
  subtitle: string,
  strategy: Strategy | null,
  kind: AgentActivity["kind"] = "SYSTEM",
  extra?: Partial<AgentActivity>,
  at: Date = new Date()
): AgentActivity {
  return {
    id: makeId("event"),
    kind,
    at: at.toISOString(),
    environment: strategy?.environment ?? "practice",
    title,
    subtitle,
    strategyName: strategy?.name,
    ...extra,
  }
}

/** Initial, honest state: nothing configured and no history. */
export function emptyAgentSnapshot(): AgentSnapshot {
  return {
    status: "not_configured",
    focusStrategyId: null,
    strategies: [],
    metrics: null,
    live: null,
    positions: [],
    activity: [],
    isSample: false,
  }
}
