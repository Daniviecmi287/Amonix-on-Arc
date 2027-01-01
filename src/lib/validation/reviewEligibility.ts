import { normalizeDecimalAmount } from "@/lib/validation/decimalAmount"

/** True when the text is a finite amount greater than zero. */
export function parsePositiveAmount(amount: string): number | null {
  const value = normalizeDecimalAmount(amount)
  if (value == null) return null
  const numeric = Number(value)
  if (!Number.isFinite(numeric) || numeric <= 0) return null
  return numeric
}

/**
 * Review for a fungible send is enabled only from the current asset,
 * resolved recipient, and amount. A missing live balance stays disabled.
 */
export function canReviewTokenSend(input: {
  assetSelected: boolean
  recipientReady: boolean
  amount: string
  available: number | null
  exceedsBalance?: boolean
}): boolean {
  if (!input.assetSelected || !input.recipientReady) return false
  if (parsePositiveAmount(input.amount) == null) return false
  if (input.available == null || input.exceedsBalance) return false
  return true
}
