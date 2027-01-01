import { formatUnits, parseUnits } from "viem"

/** Truncate (never round up) a decimal string to token precision. */
export function truncateToDecimals(value: string, decimals: number): string {
  const trimmed = value.trim()
  if (!trimmed || decimals < 0) return trimmed
  const negative = trimmed.startsWith("-")
  const unsigned = negative ? trimmed.slice(1) : trimmed
  const [wholePart, fracPart = ""] = unsigned.split(".")
  const whole = wholePart.replace(/^0+(?=\d)/, "") || "0"
  if (decimals === 0) return `${negative ? "-" : ""}${whole}`
  const frac = fracPart.slice(0, decimals).replace(/0+$/, "")
  const text = frac ? `${whole}.${frac}` : whole
  return `${negative ? "-" : ""}${text}`
}

/** Max fill string: exact available truncated to token decimals, never rounded up. */
export function maxAmountForDecimals(available: string, decimals: number): string {
  return truncateToDecimals(available, decimals)
}

function parseUnitsSafe(value: string, decimals: number): bigint {
  const truncated = truncateToDecimals(value, decimals)
  if (!truncated || truncated === "-" || truncated === ".") return BigInt(0)
  return parseUnits(truncated, decimals)
}

export function amountExceedsAvailable(value: string, available: string | null | undefined, decimals: number): boolean {
  if (available == null || available === "") return false
  try {
    return parseUnitsSafe(value, decimals) > parseUnitsSafe(String(available), decimals)
  } catch {
    return true
  }
}

export function countAmountDecimals(value: string): number {
  const frac = value.trim().split(".")[1]
  return frac ? frac.length : 0
}

/** Subtract human amounts in token units (floor at zero). */
export function subtractTokenAmounts(left: string, right: string, decimals: number): string {
  try {
    const raw = parseUnitsSafe(left, decimals) - parseUnitsSafe(right, decimals)
    return formatUnits(raw < BigInt(0) ? BigInt(0) : raw, decimals)
  } catch {
    return "0"
  }
}

/** Smaller of two human token amounts (exact units). */
export function minTokenAmounts(left: string, right: string, decimals: number): string {
  try {
    const a = parseUnitsSafe(left, decimals)
    const b = parseUnitsSafe(right, decimals)
    return formatUnits(a < b ? a : b, decimals)
  } catch {
    return "0"
  }
}

/**
 * Safely withdrawable collateral keeping HF at or above target after withdraw.
 * When provider HF is null (no debt), the full pledged amount is withdrawable.
 */
export function maxWithdrawableFromHealth(
  collateral: string,
  healthFactor: number | null | undefined,
  decimals: number,
  targetHealthFactor = 1.01
): string {
  if (!collateral || collateral === "0") return "0"
  if (healthFactor == null || !Number.isFinite(healthFactor)) {
    return truncateToDecimals(collateral, decimals)
  }
  if (healthFactor <= targetHealthFactor) return "0"
  const ratio = 1 - targetHealthFactor / healthFactor
  const ratioFp = BigInt(Math.max(0, Math.min(1e18, Math.floor(ratio * 1e18))))
  try {
    const raw = parseUnitsSafe(collateral, decimals)
    return formatUnits((raw * ratioFp) / BigInt(10) ** BigInt(18), decimals)
  } catch {
    return "0"
  }
}

export function balanceFromRaw(raw: bigint, decimals: number): string {
  return formatUnits(raw, decimals)
}
