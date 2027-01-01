/**
 * Minimum momentum score: the per-strategy threshold of the entry signal, for every entry style.
 *
 * The shared evaluator (decision.ts) requires the score's "momentum" component (scoring.ts, 0–25, one decimal) for every
 * strategy, and the stored `minimumMomentumScore` is the points that component must earn before an entry:
 * - Momentum style ("Momentum"): the weighted 1h / 6h / 24h price trend.
 * - Pullback style ("Pullback setup"): 25 × (0.6 × dip-depth share + 0.4 × 1h-recovery share). Recovery semantics are
 *   unchanged: the depth check (an actual 24h dip, or the configured Minimum pullback as a hard depth) runs first, and the
 *   recovery can confirm a valid pullback, never replace it. Only the fixed 10 this setup score had to reach is now the
 *   strategy's own Minimum momentum score.
 * - Stability style ("Price stability"): 25 × (1 − |24h move| / stabilityZeroPct).
 *
 * Strategies saved before this setting existed have no value and keep the previous fixed requirement for every style:
 * 25 × SCORING.minEntrySignalShare = 10. An explicit 0 stays 0 (no falsy fallback).
 *
 * It is a different setting from the Opportunity score setting (0–100 overall market fit). Setting it to 0 removes only this
 * strength gate: filters, pullback depth, data quality, route, price impact, policy, authorization, allocation and limits still
 * apply, and a signal that can't be measured still blocks.
 * Pure: no server imports.
 */
import { SCORE_WEIGHTS, SCORING } from "@/lib/agent/engine/config"
import type { EntryStyle, StrategyCriteria } from "@/lib/agent/engine/types"

export const MOMENTUM_SCORE_MAX = SCORE_WEIGHTS.momentum
/** The fixed requirement every strategy used before the setting existed (10 of 25). */
export const DEFAULT_MINIMUM_MOMENTUM_SCORE = Math.round(SCORE_WEIGHTS.momentum * SCORING.minEntrySignalShare * 10) / 10

/** Valid stored value: a finite number from 0 to 25 with at most one decimal (the momentum score's own precision). */
export function isValidMomentumMinimum(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MOMENTUM_SCORE_MAX && Math.round(value * 10) / 10 === value
}

/** Parse what the user typed. Empty, malformed, out-of-range or over-precise input is an error, never a silent default. */
export function parseMomentumMinimum(raw: string): { value: number; error: null } | { value: null; error: string } {
  const text = raw.trim()
  const value = /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN
  if (!isValidMomentumMinimum(value)) return { value: null, error: `Use a score from 0 to ${MOMENTUM_SCORE_MAX}, with at most one decimal.` }
  return { value, error: null }
}

/**
 * The points a strategy's entry signal must earn, whatever its entry style: the strategy version's own
 * `minimumMomentumScore` when it has a valid one (an explicit 0 stays 0), else the previous default of 10.
 */
export function requiredSignalPoints(criteria: Pick<StrategyCriteria, "minimumMomentumScore">): number {
  return isValidMomentumMinimum(criteria.minimumMomentumScore) ? criteria.minimumMomentumScore : DEFAULT_MINIMUM_MOMENTUM_SCORE
}

/** The momentum threshold a strategy evaluates with (shown in summaries and details). */
export const effectiveMomentumMinimum = (criteria: Pick<StrategyCriteria, "minimumMomentumScore">) => requiredSignalPoints(criteria)

export const MOMENTUM_ZERO_WARNING = "No momentum strength is required. Market-quality, route and policy checks still apply."
/**
 * The 0 warning in the words of the score each entry style actually evaluates (scoring.ts momentumComponent). Same field and
 * threshold for every style; the editor labels the field by style too (entrySignal.signalScoreLabel).
 */
const SIGNAL_ZERO_WARNING: Record<EntryStyle, string> = {
  momentum: MOMENTUM_ZERO_WARNING,
  pullback: "No minimum Pullback setup score is required. Pullback depth, market-quality, route and policy checks still apply.",
  stability: "No minimum Price stability score is required. Market-quality, route and policy checks still apply.",
}
export const momentumZeroWarningFor = (entryStyle: EntryStyle | undefined) => SIGNAL_ZERO_WARNING[entryStyle ?? "momentum"] ?? MOMENTUM_ZERO_WARNING
