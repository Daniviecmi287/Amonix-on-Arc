import { CANONICAL_ASSETS } from "@/lib/agent/engine/assets"
import { RISK_CRITERIA } from "@/lib/agent/engine/criteria"
import type { EntryStyle } from "@/lib/agent/engine/types"
import { effectiveMomentumMinimum } from "@/lib/agent/engine/momentum"
import { formatBps, formatCompactUsd, formatUsdc, minMomentumLabel, RISK_LABEL } from "@/lib/agent/format"
import { PULLBACK_FIELD_LABEL, pullbackRuleLabel, signalScoreLabel } from "@/lib/agent/entrySignal"
import type { IntentPatch, IntentRule, RiskLevel, Strategy, StrategyCriteria, StrategyIntentReport, StrategyLimits, UnsupportedIntent } from "@/lib/agent/types"

/**
 * Deterministic intent compiler.
 *
 * Turns a natural-language request into explicit, supported Strategy rules and
 * a list of conditions the engine cannot evaluate. Language models may help
 * read the words, but this module is what decides which rules exist. Nothing
 * here trades, fetches data or touches authority.
 */

export type CompiledIntent = {
  risk?: RiskLevel
  entryStyle?: EntryStyle
  baseAssets?: string[] | "any"
  capitalUsdc?: number
  maxPositionUsdc?: number
  maxOpenPositions?: number
  maxTradesPerDay?: number
  dailyLossLimitUsdc?: number
  minLiquidityUsd?: number
  maxSlippageBps?: number
  minOpportunityScore?: number
  stopLossPct?: number
  takeProfitPct?: number
  minVolume24hUsd?: number
  minPullbackPct?: number
  understood: IntentRule[]
  unsupported: UnsupportedIntent[]
}

/** Qualitative wording maps to explicit numbers, always labelled "derived". */
export const DERIVED = { strongLiquidityUsd: 500_000, smallPositionUsdc: 5 } as const

const SYMBOLS = Object.keys(CANONICAL_ASSETS)

/** The market scope "every market the execution venue supports" (criteria.baseAssets = "any"), as the review names it. */
export const ALL_SUPPORTED_MARKETS = "All supported markets"
/** The label strategies drafted before this wording existed carry for the same scope. */
const LEGACY_ANY_MARKET = "Any token in a USDC pair"
/** Explicit all-markets wording only. "Find opportunities" alone never widens a strategy's markets. */
const ALL_MARKETS =
  /\bany (?:token|asset|coin|market|pair|pool)s?\b|\ball (?:the )?(?:supported |available |usdc )?(?:tokens|markets|pairs|pools)\b|\bevery (?:supported |available )?(?:token|market|pair|pool)\b|\bbat ky\b|\btat ca (?:cac )?(?:thi truong|cap)\b/

function normalize(prompt: string) {
  return prompt
    .toLowerCase()
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
}

const NUM = String.raw`\$?\s*(\d+(?:\.\d+)?)\s*([km])?`
function amount(value: string, suffix?: string) {
  const n = Number(value)
  if (!Number.isFinite(n)) return NaN
  return suffix === "k" ? n * 1_000 : suffix === "m" ? n * 1_000_000 : n
}
function find(text: string, patterns: string[]) {
  for (const pattern of patterns) {
    const match = text.match(new RegExp(pattern))
    if (match) return match
  }
  return null
}
const usd = (value: number) => formatCompactUsd(value)

export function compileIntent(prompt: string): CompiledIntent {
  const t = normalize(prompt)
  const out: CompiledIntent = { understood: [], unsupported: [] }
  const say = (key: string, label: string, value: string, source: IntentRule["source"] = "stated") =>
    out.understood.push({ key, label, value, source })
  const unsupported = (item: UnsupportedIntent) => {
    if (!out.unsupported.some((existing) => existing.id === item.id)) out.unsupported.push(item)
  }

  // Risk
  if (/\bconservativ\w*|\bcautious\w*|\blow[- ]risk\b|\bsafe(?:ly)?\b|\bthan trong\b|\ban toan\b|\brui ro thap\b/.test(t)) out.risk = "conservative"
  else if (/\baggressiv\w*|\bhigh[- ]risk\b|\brisky\b|\bmanh tay\b|\brui ro cao\b/.test(t)) out.risk = "aggressive"
  else if (/\bmoderat\w*|\bmedium\b|\bbalanced risk\b|\brui ro vua\b/.test(t)) out.risk = "medium"
  if (out.risk) say("risk", "Risk", RISK_LABEL[out.risk])

  // Entry style
  if (/\bpullbacks?\b|\bpull back\b|\bdips?\b|\bretrac\w*|\bcorrection\b|\bdieu chinh\b|\bgia giam\b|\bmua khi giam\b/.test(t)) out.entryStyle = "pullback"
  else if (/\bmomentum\b|\bbreakouts?\b|\btrend\w*\b/.test(t)) out.entryStyle = "momentum"
  else if (/\bstabilit\w*|\bstable\b|\brebalanc\w*/.test(t)) out.entryStyle = "stability"
  if (out.entryStyle) say("entryStyle", "Entry style", ENTRY_RULE_TEXT[out.entryStyle])

  // Assets. Every named asset is a market ("cirBTC and EURC" → both; "cirBTC/USDC only" → exactly that pair). Only when no
  // asset is named can wording widen the scope, and only an explicit "all/any … markets" does: the scope is then every
  // market the execution venue supports, still narrowed by the Live policy. Nothing else (e.g. "opportunities") widens it.
  const named = SYMBOLS.filter((symbol) => symbol !== "USDC" && new RegExp(`\\b${symbol.toLowerCase()}\\b`).test(t))
  const nonUsdcPair = t.match(new RegExp(`\\b(${SYMBOLS.filter((symbol) => symbol !== "USDC").map((symbol) => symbol.toLowerCase()).join("|")})\\s*[/-]\\s*(${SYMBOLS.filter((symbol) => symbol !== "USDC").map((symbol) => symbol.toLowerCase()).join("|")})\\b`))
  if (nonUsdcPair && nonUsdcPair[1] !== nonUsdcPair[2]) {
    unsupported({
      id: "non_usdc_pair",
      requested: `${nonUsdcPair[0].toUpperCase()} pair`,
      reason: "Strategies trade USDC pairs only. The named assets are used as separate USDC markets.",
    })
  }
  if (named.length) {
    out.baseAssets = named
    say("baseAssets", "Markets", named.map((symbol) => `${symbol}/USDC`).join(", "))
  } else if (ALL_MARKETS.test(t)) {
    out.baseAssets = "any"
    say("baseAssets", "Markets", ALL_SUPPORTED_MARKETS)
  }

  // Per-entry cap and allocation
  const cap = find(t, [
    `${NUM}\\s*(?:usdc|usd|\\$)\\s*(?:per|each|a|/)\\s*(?:trade|entry|position|buy)`,
    `(?:max(?:imum)?|no more than|not more than|never use more than|never more than|at most|up to|limit(?:ed)? to|toi da)\\s*(?:of\\s+)?${NUM}\\s*(?:usdc|usd)\\b`,
  ])
  if (cap) {
    const value = amount(cap[1], cap[2])
    if (value > 0) {
      out.maxPositionUsdc = value
      say("maxPositionUsdc", "Max position", `${formatUsdc(value)} per entry`)
    }
  }
  const alloc = find(t, [`(?:allocate|allocation|budget|capital|von)\\s*(?:of\\s+|is\\s+|:\\s*)?${NUM}\\s*(?:usdc|usd)?`])
  if (alloc) {
    const value = amount(alloc[1], alloc[2])
    if (value > 0) {
      out.capitalUsdc = value
      say("capitalUsdc", "Strategy allocation", formatUsdc(value))
    }
  }

  // Exits
  const sl = find(t, [`stop[- ]?loss\\s*(?:of|at|:)?\\s*(\\d+(?:\\.\\d+)?)\\s*%`, `(\\d+(?:\\.\\d+)?)\\s*%\\s*stop(?:[- ]?loss)?`])
  if (sl) {
    out.stopLossPct = Number(sl[1])
    say("stopLossPct", "Stop-loss", `${out.stopLossPct}%`)
  }
  const tp = find(t, [`take[- ]?profit\\s*(?:of|at|:)?\\s*(\\d+(?:\\.\\d+)?)\\s*%`, `(\\d+(?:\\.\\d+)?)\\s*%\\s*(?:take[- ]?profit|profit target)`])
  if (tp) {
    out.takeProfitPct = Number(tp[1])
    say("takeProfitPct", "Take-profit", `${out.takeProfitPct}%`)
  }

  // Market filters
  const vol = find(t, [
    `volume\\s*(?:is\\s*|of\\s*)?(?:above|over|at least|>=|>|more than|greater than|exceeding|exceeds|minimum of|min)\\s*${NUM}`,
    `${NUM}\\s*(?:\\+\\s*)?(?:24h |daily )?volume`,
  ])
  if (vol) {
    const value = amount(vol[1], vol[2])
    if (value > 0) {
      out.minVolume24hUsd = value
      say("minVolume24hUsd", "Minimum 24h volume", usd(value))
    }
  }
  const liq = find(t, [`liquidity\\s*(?:is\\s*|of\\s*)?(?:above|over|at least|>=|>|more than|greater than|exceeding|exceeds|minimum of|min)\\s*${NUM}`])
  if (liq) {
    const value = amount(liq[1], liq[2])
    if (value > 0) {
      out.minLiquidityUsd = value
      say("minLiquidityUsd", "Minimum liquidity", usd(value))
    }
  } else if (/\b(strong|high|deep|good|solid|healthy)\s+liquidity\b/.test(t)) {
    out.minLiquidityUsd = DERIVED.strongLiquidityUsd
    say("minLiquidityUsd", "Minimum liquidity", `${usd(DERIVED.strongLiquidityUsd)} (from "strong liquidity")`, "derived")
  }

  // Pullback depth: "5% pullback", with or without a reference price.
  const pull = find(t, [
    `(\\d+(?:\\.\\d+)?)\\s*%\\s*(?:pullback|pull back|dip|drop|decline|correction|retracement|fall|giam)`,
    `(?:pullback|dip|drop|decline|correction|retracement)\\s*(?:of|by|at least|>=)\\s*(\\d+(?:\\.\\d+)?)\\s*%`,
  ])
  const peakRef = /\b(?:from|off|below|since|vs\.?|versus|relative to)\s+(?:its\s+|the\s+|a\s+|their\s+)?(?:24\s?h(?:our)?\s+|daily\s+|recent\s+|weekly\s+|all[- ]time\s+|local\s+|session\s+)?(?:high|peak|top|ath|max(?:imum)?)\b/.test(t)
  if (pull) {
    const value = Number(pull[1])
    if (value > 0 && value < 100) {
      if (peakRef) {
        unsupported({
          id: "pullback_from_high",
          requested: `${value}% pullback from a recent high`,
          reason: "The Strategy engine reads the 24h price change. It does not track highs or peaks.",
          alternative: { label: `Wait for a 24h decline of at least ${value}%`, patch: { minPullbackPct: value } },
        })
      } else {
        out.minPullbackPct = value
        say("minPullbackPct", "Pullback entry", `24h price change at or below -${value}%`)
      }
    }
  } else if (peakRef) {
    unsupported({
      id: "pullback_from_high",
      requested: "A pullback measured from a recent high",
      reason: "The Strategy engine reads the 24h price change. It does not track highs or peaks.",
    })
  }

  // Frequency and caps
  const trades = find(t, [`(?:max(?:imum)?|at most|no more than|up to)?\\s*(\\d+)\\s*trades?\\s*(?:per|a|each|/)\\s*day`])
  if (trades) {
    out.maxTradesPerDay = Number(trades[1])
    say("maxTradesPerDay", "Max trades / day", String(out.maxTradesPerDay))
  } else if (/\b(one|1) trade (?:per|a) day\b/.test(t)) {
    out.maxTradesPerDay = 1
    say("maxTradesPerDay", "Max trades / day", "1")
  }
  const open = find(t, [`(?:max(?:imum)?|at most|no more than|up to)\\s*(\\d+)\\s*(?:open\\s*)?positions?`, `(\\d+)\\s*open positions?`])
  if (open) {
    out.maxOpenPositions = Number(open[1])
    say("maxOpenPositions", "Max open positions", String(out.maxOpenPositions))
  }
  const loss = find(t, [`(?:daily loss(?: limit)?|max(?:imum)? daily loss)\\s*(?:of|at|is|=|:)?\\s*${NUM}`])
  if (loss) {
    const value = amount(loss[1], loss[2])
    if (value >= 0) {
      out.dailyLossLimitUsdc = value
      say("dailyLossLimitUsdc", "Daily loss limit", formatUsdc(value))
    }
  }
  const score = find(t, [`(?:opportunity )?score\\s*(?:of|above|over|at least|>=|>|:)\\s*(\\d{1,3})\\b`])
  if (score && Number(score[1]) <= 100) {
    out.minOpportunityScore = Number(score[1])
    say("minOpportunityScore", "Opportunity score", String(out.minOpportunityScore))
  }
  const slip = find(t, [`slippage\\s*(?:of|under|below|max|at most|<=?|less than|:)?\\s*(\\d+(?:\\.\\d+)?)\\s*%`])
  if (slip) {
    out.maxSlippageBps = Math.round(Number(slip[1]) * 100)
    say("maxSlippageBps", "Maximum slippage", formatBps(out.maxSlippageBps))
  }

  // Qualitative sizing and stops
  if (out.maxPositionUsdc == null && /\bsmall (?:position|size|entr\w*|trade)s?\b|\bvi the nho\b/.test(t)) {
    out.maxPositionUsdc = DERIVED.smallPositionUsdc
    say("maxPositionUsdc", "Max position", `${formatUsdc(DERIVED.smallPositionUsdc)} per entry (from "small position")`, "derived")
  }
  if (out.stopLossPct == null && /\b(strict|tight|strong|hard)\s+stop(?:[- ]?loss)?\b/.test(t)) {
    const base = RISK_CRITERIA[out.risk ?? "medium"].stopLossPct
    out.stopLossPct = Math.max(0.5, Math.round(base * 0.5 * 2) / 2)
    say("stopLossPct", "Stop-loss", `${out.stopLossPct}% (from "strict stop loss")`, "derived")
  }

  // Unsupported conditions. Never approximated silently.
  const indicators = t.match(/\b(rsi|macd|ema|sma|moving average|bollinger|fibonacci|stochastic|support|resistance)\b/)
  if (indicators) {
    unsupported({
      id: "indicators",
      requested: `Technical indicator: ${indicators[1].toUpperCase()}`,
      reason: "Technical indicators are not part of the Strategy engine.",
    })
  }
  if (/\b(sentiment|news|twitter|social media|whales?|influencers?)\b/.test(t)) {
    unsupported({ id: "sentiment", requested: "News, social or whale signals", reason: "The Strategy engine does not read news, sentiment or wallet activity." })
  }
  if (/\blimit orders?\b|\b(?:when|if|once)\s+(?:the\s+)?price\s+(?:is\s+)?(?:above|below|reaches|hits|drops to|falls to|crosses|>|<)/.test(t)) {
    unsupported({ id: "price_trigger", requested: "A price-level trigger or limit order", reason: "Strategies do not place limit orders or trigger on a price level." })
  }
  if (/\btrailing\b/.test(t)) {
    unsupported({ id: "trailing_stop", requested: "Trailing stop", reason: "Only fixed stop-loss and take-profit percentages are supported." })
  }
  if (/\bdca\b|\bevery (day|week|hour|month)\b|\bweekly\b|\bhourly\b|\bscheduled?\b|\bdollar[- ]cost\b/.test(t)) {
    unsupported({ id: "schedule", requested: "Scheduled or recurring buys", reason: "Strategies enter on market criteria, not on a schedule." })
  }
  if (/\bleverag\w*|\b\d+x\b|\bmargin\b|\bfutures?\b|\bperps?\b|\bshort[- ]sell\w*|\bshorting\b|\bgo short\b/.test(t)) {
    unsupported({ id: "leverage", requested: "Leverage, margin or short positions", reason: "Strategies only buy and sell spot assets with their own allocation." })
  }
  if (/\btell me when\b|\bnotify me\b|\balert me\b|\bsend me\b|\bemail me\b|\bping me\b|\bthong bao\b|\bbao cho toi\b/.test(t)) {
    unsupported({
      id: "alerts",
      requested: "Send alerts or notifications",
      reason: "Strategies do not send external alerts yet.",
      alternative: { label: "Record observations in Agent Activity", patch: {} },
    })
  }
  const offChain: [RegExp, string, string?][] = [
    [/\b(?:bitcoin|btc|wbtc)\b/, "Bitcoin", "cirBTC"],
    [/\b(?:ethereum|eth)\b/, "ETH", "WETH"],
    [/\b(?:solana|sol)\b/, "SOL"],
    [/\b(?:bnb|usdt|tether|dai|matic|polygon|avax|avalanche|doge|dogecoin|xrp|ada|cardano)\b/, "Assets outside Arc"],
  ]
  for (const [pattern, label, alt] of offChain) {
    const hit = t.match(pattern)
    if (hit && !(label === "Bitcoin" && named.includes("cirBTC") && !/\bwbtc\b|\bbitcoin\b/.test(t))) {
      unsupported({
        id: `asset_${label.toLowerCase().replace(/\W+/g, "_")}`,
        requested: `${hit[0].toUpperCase() === hit[0] || hit[0].length <= 4 ? hit[0].toUpperCase() : hit[0]} market`,
        reason: "Strategies trade only canonical assets on Arc.",
        alternative: alt ? { label: `Use ${alt} instead`, patch: { baseAssets: [alt] } } : undefined,
      })
    }
  }

  return out
}

/**
 * Applies stated rules over a Strategy. Observe never takes trade-limit
 * overrides (it cannot trade), but market criteria still apply.
 */
export function applyCompiledIntent(strategy: Strategy, compiled: CompiledIntent): Strategy {
  const observe = strategy.mode === "observe"
  const limits: StrategyLimits = { ...strategy.limits }
  if (compiled.capitalUsdc != null && !observe) limits.capitalUsdc = compiled.capitalUsdc
  if (!observe) {
    // Values from the user's own words are kept exactly as stated, even when impossible: the editor marks them (shared
    // validator) instead of silently lowering them. Only the template's own defaults are kept consistent below.
    if (compiled.maxPositionUsdc != null) limits.maxPositionUsdc = compiled.maxPositionUsdc
    if (compiled.maxOpenPositions != null) limits.maxOpenPositions = compiled.maxOpenPositions
    if (compiled.maxTradesPerDay != null) limits.maxTradesPerDay = compiled.maxTradesPerDay
    if (compiled.dailyLossLimitUsdc != null) limits.dailyLossLimitUsdc = compiled.dailyLossLimitUsdc
    if (compiled.minOpportunityScore != null) limits.minOpportunityScore = compiled.minOpportunityScore
    if (compiled.maxSlippageBps != null) limits.maxSlippageBps = compiled.maxSlippageBps
    if (compiled.maxPositionUsdc != null || compiled.maxTradesPerDay != null || compiled.capitalUsdc != null) {
      limits.volume24hLimitUsdc = Math.max(limits.maxPositionUsdc, Math.min(limits.capitalUsdc, limits.maxPositionUsdc * limits.maxTradesPerDay))
    }
    if (compiled.maxPositionUsdc == null && limits.maxPositionUsdc > limits.capitalUsdc) limits.maxPositionUsdc = limits.capitalUsdc
    if (compiled.dailyLossLimitUsdc == null && limits.dailyLossLimitUsdc > limits.capitalUsdc) limits.dailyLossLimitUsdc = limits.capitalUsdc
  }
  if (compiled.minLiquidityUsd != null) limits.minLiquidityUsd = compiled.minLiquidityUsd
  const criteria = { ...strategy.criteria }
  if (compiled.entryStyle) criteria.entryStyle = compiled.entryStyle
  if (compiled.baseAssets) criteria.baseAssets = compiled.baseAssets
  if (compiled.stopLossPct != null) criteria.stopLossPct = compiled.stopLossPct
  if (compiled.takeProfitPct != null) criteria.takeProfitPct = compiled.takeProfitPct
  if (compiled.minVolume24hUsd != null) criteria.minVolume24hUsd = compiled.minVolume24hUsd
  if (compiled.minPullbackPct != null) criteria.minPullbackPct = compiled.minPullbackPct
  const risk = compiled.risk ?? strategy.risk
  // Risk changes the default exits/filters only when the user did not state them.
  if (compiled.risk && compiled.risk !== strategy.risk) {
    const defaults = RISK_CRITERIA[compiled.risk]
    if (compiled.stopLossPct == null) criteria.stopLossPct = defaults.stopLossPct
    if (compiled.takeProfitPct == null) criteria.takeProfitPct = defaults.takeProfitPct
    if (compiled.minVolume24hUsd == null) criteria.minVolume24hUsd = defaults.minVolume24hUsd
    criteria.minPoolAgeDays = defaults.minPoolAgeDays
  }
  const anyBase = criteria.baseAssets === "any"
  return {
    ...strategy,
    risk,
    limits,
    criteria,
    allowedAssets: anyBase ? ["USDC", "Any token in a USDC pair"] : ["USDC", ...(criteria.baseAssets as string[])],
    intent: { understood: compiled.understood, unsupported: compiled.unsupported },
  }
}

/** Applies a user-chosen supported alternative for an unsupported request. */
export function applyIntentPatch(strategy: Strategy, patch: IntentPatch): Strategy {
  const criteria = { ...strategy.criteria }
  if (patch.minPullbackPct != null) {
    criteria.minPullbackPct = patch.minPullbackPct
    criteria.entryStyle = "pullback"
  }
  if (patch.baseAssets?.length) criteria.baseAssets = patch.baseAssets
  return {
    ...strategy,
    criteria,
    allowedAssets: criteria.baseAssets === "any" ? strategy.allowedAssets : ["USDC", ...(criteria.baseAssets as string[])],
  }
}

export type ReviewRow = { key: string; label: string; value: string; fromWords: boolean }

const ENTRY_STYLE_TEXT: Record<EntryStyle, string> = {
  pullback: "Buys pullbacks: scores 24h dips with a 1h recovery",
  momentum: "Follows momentum: scores the weighted 1h, 6h and 24h price trend",
  stability: "Favors stable, low-volatility markets",
}
const MODE_AUTHORITY: Record<Strategy["mode"], string> = {
  observe: "Observe: monitors and records only. Never trades.",
  copilot: "Copilot: proposes trades. You approve each one.",
  autopilot: "Autopilot: acts within these limits once you activate it.",
}

const ENTRY_RULE_TEXT: Record<EntryStyle, string> = { pullback: "Buy pullbacks", momentum: "Follow momentum", stability: "Stability" }
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((item) => b.includes(item))

/**
 * Does an understood rule still describe the strategy's CURRENT value? A rule is evidence of what the words said when they
 * were read; once the value was changed by hand or by newer words it no longer is, and the review must not say "From your
 * words" for it. Compared in the compiler's own wording (derived rules carry a `(from "…")` suffix). Rules this module
 * can't compare keep their key-based provenance.
 */
export function ruleStillApplies(rule: IntentRule, strategy: Pick<Strategy, "risk" | "limits" | "criteria">): boolean {
  const { limits, criteria } = strategy
  const is = (text: string) => rule.value === text || rule.value.startsWith(`${text} (from`)
  switch (rule.key) {
    case "baseAssets": {
      if (criteria.baseAssets === "any") return rule.value === ALL_SUPPORTED_MARKETS || rule.value === LEGACY_ANY_MARKET
      const stated = rule.value.split(",").map((part) => part.trim().replace(/\/USDC$/i, ""))
      return sameSet(stated, criteria.baseAssets as string[])
    }
    case "entryStyle":
      return is(ENTRY_RULE_TEXT[criteria.entryStyle])
    case "risk":
      return is(RISK_LABEL[strategy.risk])
    case "maxPositionUsdc":
      return is(`${formatUsdc(limits.maxPositionUsdc)} per entry`)
    case "capitalUsdc":
      return is(formatUsdc(limits.capitalUsdc))
    case "dailyLossLimitUsdc":
      return is(formatUsdc(limits.dailyLossLimitUsdc))
    case "stopLossPct":
      return is(`${criteria.stopLossPct}%`)
    case "takeProfitPct":
      return is(`${criteria.takeProfitPct}%`)
    case "minVolume24hUsd":
      return is(usd(criteria.minVolume24hUsd))
    case "minLiquidityUsd":
      return is(usd(limits.minLiquidityUsd))
    case "minPullbackPct":
      return criteria.minPullbackPct != null && is(`24h price change at or below -${criteria.minPullbackPct}%`)
    case "maxTradesPerDay":
      return is(String(limits.maxTradesPerDay))
    case "maxOpenPositions":
      return is(String(limits.maxOpenPositions))
    case "minOpportunityScore":
      return is(String(limits.minOpportunityScore))
    case "maxSlippageBps":
      return is(formatBps(limits.maxSlippageBps))
    default:
      return true
  }
}

const sameGoal = (a: string, b: string) => normalize(a).replace(/\s+/g, " ").trim() === normalize(b).replace(/\s+/g, " ").trim()

/** What an edited Goal says, as field values. Only fields the words state; never mode (authority is never read from words here). */
export type GoalRederivation = {
  risk?: RiskLevel
  limits: Partial<StrategyLimits>
  criteria: Partial<Pick<StrategyCriteria, "entryStyle" | "baseAssets" | "stopLossPct" | "takeProfitPct" | "minVolume24hUsd" | "minPullbackPct">>
  /** Provenance after the edit: the new Goal's rules, plus earlier rules for fields the new Goal doesn't mention. */
  understood: IntentRule[]
  /** What the new Goal asked for that the engine can't do. Shown, never applied. */
  unsupported: UnsupportedIntent[]
  /** The new Goal's own rules that were applied (for the "Read from your Goal" note). */
  applied: IntentRule[]
}

/**
 * Re-read a Goal the user edited. Without this, an edit kept every field derived from the ORIGINAL words (e.g. markets
 * cirBTC/USDC) while the Goal said something else ("cirBTC and EURC"). Rules:
 *  - unchanged Goal (ignoring case/spacing) → null: nothing is re-derived;
 *  - a field the new Goal states replaces the saved value, unless the user set that field by hand in this editor (`manual`);
 *  - a field the new Goal doesn't mention keeps its saved value (a value the user set earlier is never reset);
 *  - Observe takes no trade limits; mode is never derived (gaining authority is always an explicit control).
 * Pure: the editor shows the result and the change list before anything is saved.
 */
export function rederiveFromGoal(strategy: Strategy, goal: string, manual: ReadonlySet<string>): GoalRederivation | null {
  if (sameGoal(goal, strategy.goal)) return null
  const compiled = compileIntent(goal)
  // Set by hand in this editor, or chosen by hand in an earlier version (e.g. the Entry style): words never overwrite it.
  const chosen = new Set(strategy.manualFields ?? [])
  const take = (key: string) => !manual.has(key) && !chosen.has(key)
  const observe = strategy.mode === "observe"
  const limits: Partial<StrategyLimits> = {}
  const tradeLimitKeys = ["capitalUsdc", "maxPositionUsdc", "maxOpenPositions", "maxTradesPerDay", "dailyLossLimitUsdc", "minOpportunityScore", "maxSlippageBps"] as const
  if (!observe) for (const key of tradeLimitKeys) if (compiled[key] != null && take(key)) limits[key] = compiled[key]
  if (compiled.minLiquidityUsd != null && take("minLiquidityUsd")) limits.minLiquidityUsd = compiled.minLiquidityUsd
  const criteria: GoalRederivation["criteria"] = {}
  if (compiled.entryStyle && take("entryStyle")) criteria.entryStyle = compiled.entryStyle
  if (compiled.baseAssets && take("baseAssets")) criteria.baseAssets = compiled.baseAssets
  for (const key of ["stopLossPct", "takeProfitPct", "minVolume24hUsd", "minPullbackPct"] as const) if (compiled[key] != null && take(key)) criteria[key] = compiled[key]
  const risk = compiled.risk && take("risk") ? compiled.risk : undefined
  const appliedKeys = new Set([...Object.keys(limits), ...Object.keys(criteria), ...(risk ? ["risk"] : [])])
  const applied = compiled.understood.filter((rule) => appliedKeys.has(rule.key))
  const restated = new Set(compiled.understood.map((rule) => rule.key))
  const earlier = (strategy.intent?.understood ?? []).filter((rule) => !restated.has(rule.key))
  return { risk, limits, criteria, understood: [...applied, ...earlier], unsupported: compiled.unsupported, applied }
}

/** "What exactly will this Strategy do", computed only from the structured Strategy. */
export function describeStrategy(strategy: Strategy): ReviewRow[] {
  // "From your words" only where a rule read from the words still describes the current value.
  const stated = new Set((strategy.intent?.understood ?? []).filter((rule) => ruleStillApplies(rule, strategy)).map((rule) => rule.key))
  const row = (key: string, label: string, value: string): ReviewRow => ({ key, label, value, fromWords: stated.has(key) })
  const { limits, criteria } = strategy
  const observe = strategy.mode === "observe"
  const markets =
    criteria.baseAssets === "any" ? `${ALL_SUPPORTED_MARKETS} (any token in a USDC pair on the execution venue)` : (criteria.baseAssets as string[]).map((symbol) => `${symbol}/USDC`).join(", ") || "No market selected"
  const rows: ReviewRow[] = [
    row("goal", "Goal", strategy.goal),
    row("baseAssets", "Markets", markets),
    row("mode", "Mode", MODE_AUTHORITY[strategy.mode]),
    row("risk", "Risk", RISK_LABEL[strategy.risk]),
  ]
  if (!observe) rows.push(row("capitalUsdc", "Strategy allocation", `${formatUsdc(limits.capitalUsdc)} claimed when you start`))
  rows.push(row("entryStyle", "Entry style", ENTRY_STYLE_TEXT[criteria.entryStyle]))
  // The entry rule the engine applies: the Pullback decline only for a Pullback strategy; the Momentum score (the required
  // strength of this style's signal score) for every style. Kept distinct from the opportunity score.
  rows.push(row("minPullbackPct", PULLBACK_FIELD_LABEL, pullbackRuleLabel(criteria.entryStyle, criteria.minPullbackPct)))
  rows.push(row("minimumMomentumScore", signalScoreLabel(criteria.entryStyle), minMomentumLabel(effectiveMomentumMinimum(criteria))))
  rows.push(row("minOpportunityScore", "Opportunity score", `${limits.minOpportunityScore} / 100${observe ? " (recorded, never traded)" : ""}`))
  rows.push(
    row(
      "marketFilters",
      "Market filters",
      `Liquidity ${formatCompactUsd(limits.minLiquidityUsd)}+ · 24h market volume ${formatCompactUsd(criteria.minVolume24hUsd)}+ · pool age ${criteria.minPoolAgeDays}+ days`
    )
  )
  if (observe) {
    rows.push(row("trading", "Trading", "None. Observe never opens positions."))
  } else {
    rows.push(row("maxPositionUsdc", "Position sizing", `Up to ${formatUsdc(limits.maxPositionUsdc)} per entry, scaled by score`))
    rows.push(
      row(
        "frequency",
        "Frequency limits",
        `${limits.maxTradesPerDay} trades/day · ${limits.maxOpenPositions} open positions · 24h trading limit ${formatUsdc(limits.volume24hLimitUsdc)}`
      )
    )
    rows.push(row("exits", "Exits", `Take-profit ${criteria.takeProfitPct}% · stop-loss ${criteria.stopLossPct}%`))
    rows.push(row("dailyLossLimitUsdc", "Daily loss limit", `${formatUsdc(limits.dailyLossLimitUsdc)} · slippage up to ${formatBps(limits.maxSlippageBps)}`))
  }
  return rows
}

export function unresolvedIntent(report: StrategyIntentReport | undefined) {
  return (report?.unsupported ?? []).filter((item) => !item.resolution)
}
