/** Canonical Borrow health bands. Prefer provider band when present; classify from HF otherwise. */

export const HEALTH_BANDS = ["SAFE", "WARN", "URGENT", "IMMINENT", "LIQUIDATABLE"] as const

export type HealthBand = (typeof HEALTH_BANDS)[number]

/** SAFE ≥ 1.20 · WARN ≥ 1.10 · URGENT ≥ 1.05 · IMMINENT ≥ 1.00 · else LIQUIDATABLE */
export function classifyHealthBand(healthFactor: number | null | undefined): HealthBand | null {
  if (healthFactor == null || !Number.isFinite(healthFactor)) return null
  if (healthFactor >= 1.2) return "SAFE"
  if (healthFactor >= 1.1) return "WARN"
  if (healthFactor >= 1.05) return "URGENT"
  if (healthFactor >= 1) return "IMMINENT"
  return "LIQUIDATABLE"
}

export function resolveHealthBand(
  healthFactor: number | null | undefined,
  providerBand?: string | null
): HealthBand | null {
  if (providerBand && (HEALTH_BANDS as readonly string[]).includes(providerBand)) {
    return providerBand as HealthBand
  }
  return classifyHealthBand(healthFactor)
}

/** Compact user-facing Health Factor. Extreme safe values show as >100. */
export function formatHealthFactor(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—"
  if (value >= 100) return ">100"
  return value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export type HealthMeterLabel = "CRITICAL" | "AT_RISK" | "CAUTION" | "MODERATE" | "SAFE" | "VERY_SAFE"

/**
 * Presentation label for the health meter. Protocol SAFE (>= 1.20) stays
 * unchanged for eligibility. This scale is visual only.
 */
export function classifyHealthMeterLabel(healthFactor: number | null | undefined): HealthMeterLabel | null {
  if (healthFactor == null || !Number.isFinite(healthFactor)) return null
  if (healthFactor < 1) return "CRITICAL"
  if (healthFactor < 1.1) return "AT_RISK"
  if (healthFactor < 1.3) return "CAUTION"
  if (healthFactor < 1.7) return "MODERATE"
  if (healthFactor < 2.5) return "SAFE"
  return "VERY_SAFE"
}

function lerp(start: number, end: number, t: number) {
  return start + (end - start) * t
}

/**
 * Continuous 0..1 marker position from the real health factor.
 * Caps very large HF so the knob stays inside the green end.
 */
export function healthMeterPosition(healthFactor: number | null | undefined): number {
  if (healthFactor == null || !Number.isFinite(healthFactor)) return 0
  const hf = healthFactor
  if (hf <= 0.85) return 0.03
  if (hf <= 1) return lerp(0.03, 0.12, (hf - 0.85) / 0.15)
  if (hf <= 1.1) return lerp(0.12, 0.26, (hf - 1) / 0.1)
  if (hf <= 1.3) return lerp(0.26, 0.48, (hf - 1.1) / 0.2)
  if (hf <= 1.7) return lerp(0.48, 0.68, (hf - 1.3) / 0.4)
  if (hf <= 2.5) return lerp(0.68, 0.9, (hf - 1.7) / 0.8)
  if (hf >= 4) return 0.97
  return lerp(0.9, 0.97, (hf - 2.5) / 1.5)
}

/**
 * Bounded risk fill from the real health factor (not band midpoints).
 */
export function healthRiskFill(healthFactor: number | null | undefined): number {
  return healthMeterPosition(healthFactor)
}

export function healthBandTone(band: HealthBand | null | undefined): "success" | "warning" | "urgent" | "danger" | "neutral" {
  switch (band) {
    case "SAFE":
      return "success"
    case "WARN":
      return "warning"
    case "URGENT":
      return "urgent"
    case "IMMINENT":
      return "danger"
    case "LIQUIDATABLE":
      return "danger"
    default:
      return "neutral"
  }
}

export function healthSegmentClass(band: HealthBand, active: HealthBand | null | undefined): string {
  const activeIndex = active ? HEALTH_BANDS.indexOf(active) : -1
  const index = HEALTH_BANDS.indexOf(band)
  if (activeIndex < 0 || index > activeIndex) return "bg-amonix-border"
  if (band === "SAFE") return "bg-amonix-success"
  if (band === "WARN") return "bg-amonix-warning"
  if (band === "URGENT") return "bg-amonix-warning"
  if (band === "IMMINENT") return "bg-amonix-error"
  return "bg-amonix-error"
}
