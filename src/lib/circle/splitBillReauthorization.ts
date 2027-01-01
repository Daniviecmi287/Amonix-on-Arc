/**
 * Split Bill reauthorization decisions. No Circle calls and no payment records.
 * An empty transfer list is not an input: absence of rows is not proof.
 */

export const TERMINAL_UNSUBMITTED_CHALLENGE = ["EXPIRED", "FAILED", "DENIED", "CANCELLED"] as const

export type SplitReauthDecision = "track" | "replace" | "unknown"

export function decideSplitBillReauthorization(input: {
  hasSubmission: boolean
  /** Null when this attempt never stored a Circle challenge id. */
  challengeStatus: string | null
  /** "none" means there is no challenge to ask Circle about. "error" means the lookup did not succeed. */
  challengeLookup: "none" | "ok" | "error"
}): SplitReauthDecision {
  if (input.hasSubmission) return "track"
  if (input.challengeLookup === "error") return "unknown"
  if (input.challengeStatus == null && input.challengeLookup === "none") return "replace"
  const status = (input.challengeStatus ?? "").trim().toUpperCase()
  if ((TERMINAL_UNSUBMITTED_CHALLENGE as readonly string[]).includes(status)) return "replace"
  return "unknown"
}
