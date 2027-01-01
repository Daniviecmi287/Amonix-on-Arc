/**
 * User-facing send preparation failures. No Circle calls and no payment records.
 * A provider outage is recoverable. An unknown failure stays generic.
 */

export const GENERIC_ESTIMATE_FAILURE = "Couldn't estimate this transfer."

const RECOVERABLE_ESTIMATE_FAILURES = [
  "Circle is unavailable. Try again shortly.",
  "Circle is rate limiting requests right now. Wait a moment and try again.",
] as const

export function isRecoverableEstimateFailure(message: string): boolean {
  return (RECOVERABLE_ESTIMATE_FAILURES as readonly string[]).includes(message)
}

export function estimateFailureMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : ""
  const lower = raw.toLowerCase()
  if (lower.includes("insufficient")) return "Not enough balance for this transfer."
  if (lower.includes("expired") || lower.includes("user token") || lower.includes("unauthorized")) {
    return "Your wallet session expired."
  }
  if (isRecoverableEstimateFailure(raw)) return raw
  return GENERIC_ESTIMATE_FAILURE
}

/** A preparation error with no transaction and no recorded submission can be tried again. */
export function unsubmittedPrepFailure(input: {
  status: string
  hasTransaction: boolean
  submissionRecorded: boolean
}): boolean {
  if (input.hasTransaction || input.submissionRecorded) return false
  return input.status === "error"
}
