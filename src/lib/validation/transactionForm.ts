import { normalizeDecimalAmount } from "@/lib/validation/decimalAmount"
import { parsePositiveAmount } from "@/lib/validation/reviewEligibility"

/** Field-level amount messages for transaction forms (presentation only). */
export type AmountFieldIssue = "empty" | "invalid" | "zero" | "exceeds" | null

export function classifyAmountInput(
  amount: string,
  options?: { exceedsBalance?: boolean }
): AmountFieldIssue {
  const trimmed = amount.trim()
  if (!trimmed) return "empty"
  const normalized = normalizeDecimalAmount(trimmed)
  if (normalized == null) return "invalid"
  const parsed = parsePositiveAmount(normalized)
  if (parsed == null) {
    if (Number(normalized) === 0) return "zero"
    return "invalid"
  }
  if (options?.exceedsBalance) return "exceeds"
  return null
}

export function amountIssueMessage(
  issue: AmountFieldIssue,
  copy: {
    empty: string
    invalid: string
    zero: string
    exceeds: string
  }
): string | null {
  if (!issue) return null
  return copy[issue]
}
