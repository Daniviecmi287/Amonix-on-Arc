/**
 * The entry signal: ONE stored rule (`criteria.entryStyle`) decides which signal a strategy requires, and every surface (the
 * editor, the strategy details, the review and the engine in decision.ts) reads that same field.
 *
 * - Momentum: the momentum score (weighted 1h / 6h / 24h price trend, 0–25) must reach the strategy's Momentum score.
 *   The Pullback field is NOT used (kept as typed, ignored by the engine).
 * - Pullback: the 24h price change must be a decline: at least the Pullback value when set, any actual decline when unset.
 *   Then the Pullback setup score (dip depth + 1h recovery, 0–25) must reach the strategy's Momentum score, as it always has.
 * - Price stability: only strategies drafted as stablecoin balance use it; it stays selectable for them, never offered to others.
 *
 * Pullback values: unset (null) = any actual 24h decline qualifies; 0 is not a valid value (the shared validator rejects it,
 * "leave it empty" is the way to ask for no minimum); a positive value below 100 = that minimum decline.
 *
 * The low-threshold advice below is UI guidance only: it never blocks saving, never changes a value and is not used by the
 * engine. Pure: no React, no server imports.
 */
import { DEFAULT_MINIMUM_MOMENTUM_SCORE, MOMENTUM_SCORE_MAX, momentumZeroWarningFor, parseMomentumMinimum } from "@/lib/agent/engine/momentum"
import type { EntryStyle } from "@/lib/agent/engine/types"

export const ENTRY_STYLE_LABEL: Record<EntryStyle, string> = { momentum: "Momentum", pullback: "Pullback", stability: "Price stability" }

/** The styles the editor offers. Price stability only for a strategy that already uses it (its stored rule is never hidden). */
export function entryStyleChoices(current: EntryStyle): EntryStyle[] {
  return current === "stability" ? ["momentum", "pullback", "stability"] : ["momentum", "pullback"]
}

/** Only a Pullback strategy has a depth requirement (decision.ts pullbackDepthCheck reads the same rule). */
export const pullbackApplies = (entryStyle: EntryStyle | undefined) => entryStyle === "pullback"

/** Visible field labels. The stored fields keep their names (minPullbackPct, minimumMomentumScore). */
export const PULLBACK_FIELD_LABEL = "Pullback (24h decline)"
export const MOMENTUM_FIELD_LABEL = "Momentum score"
/**
 * The score field's visible label follows the Entry style, because the same stored threshold (`minimumMomentumScore`) is
 * compared with that style's own signal score (scoring.ts): the price trend for Momentum, the combined Pullback setup score
 * (dip depth + 1h recovery) for Pullback, the Price stability score for Stability. Copy only: field and semantics unchanged.
 */
const SIGNAL_SCORE_LABEL: Record<EntryStyle, string> = { momentum: MOMENTUM_FIELD_LABEL, pullback: "Pullback setup score", stability: "Price stability score" }
export const signalScoreLabel = (entryStyle: EntryStyle | undefined) => SIGNAL_SCORE_LABEL[entryStyle ?? "momentum"] ?? MOMENTUM_FIELD_LABEL

/** Compact editor tooltips: what the field is, nothing more (the helper lines under the fields say the rest). */
export const PULLBACK_TIP = "How far price must fall over 24h to count as a pullback. Leave empty to accept any actual decline."
const SCORE_TIP: Record<EntryStyle, string> = {
  momentum: "Measures the strength of the recent price trend. A higher score requires stronger upward momentum before entry.",
  pullback: "Measures the quality of a pullback setup using the dip and subsequent recovery. A higher score requires a stronger setup before entry.",
  stability: "Measures how steady the price has been. A higher score requires a calmer market before entry.",
}
export const signalScoreTip = (entryStyle: EntryStyle | undefined) => SCORE_TIP[entryStyle ?? "momentum"] ?? SCORE_TIP.momentum

/** UI-only recommendations (not execution rules). Momentum reuses the engine's long-standing default of 10 / 25. */
export const RECOMMENDED_MOMENTUM_SCORE = DEFAULT_MINIMUM_MOMENTUM_SCORE
/** Declines below 1% in 24h are within normal market noise on these pools. Guidance only; any valid value can be saved. */
export const RECOMMENDED_MIN_PULLBACK_PCT = 1

export const LOW_PULLBACK_ADVICE = "Low threshold — normal market noise may qualify."
export const UNSET_PULLBACK_ADVICE = "No minimum depth — any 24h decline qualifies."
export const PULLBACK_UNUSED_NOTE = "Not used: Entry style is Momentum."
const LOW_SIGNAL_ADVICE: Record<EntryStyle, string> = {
  momentum: "Low threshold — weak momentum may qualify.",
  pullback: "Low threshold — weak pullback setups may qualify.",
  stability: "Low threshold — unstable prices may qualify.",
}

/**
 * - invalid: the shared validator shows the error (red); no advice.
 * - unset / zero / low: valid but permissive (amber). Unset and zero are reported separately because they mean different
 *   things (Momentum: blank is invalid, 0 = no strength required; Pullback: blank = any decline, 0 is invalid).
 * - unused: the value is not part of this strategy's entry rule (muted).
 * - normal: nothing to say.
 */
export type ThresholdAdvice = { kind: "invalid" | "unset" | "zero" | "low" | "unused" | "normal"; message: string | null }

/** Momentum score as typed. Applies to every entry style (it is the required strength of that style's signal score). */
export function momentumAdvice(raw: string, entryStyle: EntryStyle): ThresholdAdvice {
  const parsed = parseMomentumMinimum(raw)
  if (parsed.value == null) return { kind: "invalid", message: null }
  if (parsed.value === 0) return { kind: "zero", message: momentumZeroWarningFor(entryStyle) }
  if (parsed.value < RECOMMENDED_MOMENTUM_SCORE) return { kind: "low", message: LOW_SIGNAL_ADVICE[entryStyle] }
  return { kind: "normal", message: null }
}

/** Pullback (24h decline) as typed. Only meaningful for a Pullback strategy. */
export function pullbackAdvice(raw: string, entryStyle: EntryStyle): ThresholdAdvice {
  if (!pullbackApplies(entryStyle)) return { kind: "unused", message: entryStyle === "momentum" ? PULLBACK_UNUSED_NOTE : `Not used: Entry style is ${ENTRY_STYLE_LABEL[entryStyle]}.` }
  const text = raw.trim()
  if (text === "") return { kind: "unset", message: UNSET_PULLBACK_ADVICE }
  const value = /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN
  if (value === 0) return { kind: "zero", message: null }
  if (!Number.isFinite(value) || value <= 0 || value >= 100) return { kind: "invalid", message: null }
  if (value < RECOMMENDED_MIN_PULLBACK_PCT) return { kind: "low", message: LOW_PULLBACK_ADVICE }
  return { kind: "normal", message: null }
}

/** The Pullback value as the details and review show it: the decline it requires, or that it isn't part of the rule. */
export function pullbackRuleLabel(entryStyle: EntryStyle, minPullbackPct: number | null | undefined) {
  if (!pullbackApplies(entryStyle)) return `Not used (Entry style is ${ENTRY_STYLE_LABEL[entryStyle]})`
  return minPullbackPct != null && minPullbackPct > 0 ? `At least −${minPullbackPct}% in 24h` : "Any 24h decline (no minimum)"
}

export const momentumRange = `0–${MOMENTUM_SCORE_MAX}`
