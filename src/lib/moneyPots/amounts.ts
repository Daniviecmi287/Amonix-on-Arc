/**
 * Money Pot amounts are USDC base units (6 decimals, the Arc USDC ERC-20 view) held as bigint. Never JS floats.
 * Decimal strings come in from forms; base-unit strings travel over JSON.
 */
export const USDC_DECIMALS = 6
const SCALE = BigInt(10) ** BigInt(USDC_DECIMALS)
/** One pot operation, goal, or schedule amount is capped. Testnet USDC; a guard against typos, not a policy limit. */
export const MAX_POT_AMOUNT_BASE = BigInt(1_000_000) * SCALE
/** Arc native USDC uses 18 decimals for the same pool of funds. */
export const NATIVE_TO_BASE = BigInt(10) ** BigInt(12)

const DECIMAL = /^(\d{1,9})(?:\.(\d{1,6}))?$/

/** "12.5" → 12500000n. Returns null for anything that isn't a positive amount with at most 6 decimals. */
export function parseUsdcAmount(input: string | null | undefined): bigint | null {
  const text = (input ?? "").trim().replace(/,/g, "")
  const match = DECIMAL.exec(text)
  if (!match) return null
  const whole = BigInt(match[1])
  const fraction = BigInt((match[2] ?? "").padEnd(USDC_DECIMALS, "0") || "0")
  const value = whole * SCALE + fraction
  if (value <= BigInt(0) || value > MAX_POT_AMOUNT_BASE) return null
  return value
}

/** Base-unit string ("12500000") → bigint. Rejects negatives and non-integers. */
export function baseFromString(value: string | number | bigint | null | undefined): bigint {
  if (typeof value === "bigint") return value
  const text = String(value ?? "0").trim()
  if (!/^-?\d+$/.test(text)) throw new Error("Invalid base-unit amount.")
  return BigInt(text)
}

/** Exact decimal string with trailing zeros removed: 12500000n → "12.5". */
export function baseToDecimal(base: bigint | string): string {
  const value = typeof base === "bigint" ? base : baseFromString(base)
  const negative = value < BigInt(0)
  const abs = negative ? -value : value
  const whole = abs / SCALE
  const fraction = (abs % SCALE).toString().padStart(USDC_DECIMALS, "0").replace(/0+$/, "")
  return `${negative ? "-" : ""}${whole.toString()}${fraction ? `.${fraction}` : ""}`
}

/** Display: at least 2 decimals, up to 6, grouped. "1,234.50". */
export function formatPotAmount(base: bigint | string, locale = "en-US"): string {
  const decimal = baseToDecimal(base)
  const [whole, fraction = ""] = decimal.replace("-", "").split(".")
  const grouped = BigInt(whole).toLocaleString(locale === "vi" ? "vi-VN" : "en-US")
  const frac = fraction.padEnd(2, "0")
  const separator = locale === "vi" ? "," : "."
  return `${decimal.startsWith("-") ? "-" : ""}${grouped}${separator}${frac}`
}

/**
 * USD estimate display from micro-USD: always 2 decimals ("$262.81"). Quantities keep their exact precision elsewhere;
 * only the USD estimate is rounded. "down" (toward zero) is for limits/allowances so we never overstate what's left.
 */
export function formatUsdMicro(micro: bigint | string, locale = "en-US", mode: "nearest" | "down" = "nearest"): string {
  const value = typeof micro === "bigint" ? micro : BigInt(micro)
  const negative = value < BigInt(0)
  const abs = negative ? -value : value
  const step = BigInt(10_000)
  const cents = mode === "down" ? abs / step : (abs + step / BigInt(2)) / step
  const grouped = (cents / BigInt(100)).toLocaleString(locale === "vi" ? "vi-VN" : "en-US")
  const frac = (cents % BigInt(100)).toString().padStart(2, "0")
  return `${negative && cents > BigInt(0) ? "-" : ""}$${grouped}${locale === "vi" ? "," : "."}${frac}`
}
export function minBase(a: bigint, b: bigint) {
  return a < b ? a : b
}

export function maxBase(a: bigint, b: bigint) {
  return a > b ? a : b
}

/** Progress in basis points (0–10000) toward a goal. Integer math. */
export function goalProgressBps(balance: bigint, goal: bigint | null): number | null {
  if (!goal || goal <= BigInt(0)) return null
  const bps = (balance * BigInt(10000)) / goal
  return Number(bps > BigInt(10000) ? BigInt(10000) : bps)
}
