export type ArcReadErrorCode =
  | "invalid_address"
  | "invalid_contract"
  | "not_erc20"
  | "metadata_unavailable"
  | "timeout"
  | "rpc_unavailable"
  | "not_found"
  | "unknown"

export class ArcReadError extends Error {
  readonly code: ArcReadErrorCode
  readonly userMessage: string
  readonly technicalMessage: string

  constructor(code: ArcReadErrorCode, userMessage: string, technicalMessage: string) {
    super(userMessage)
    this.name = "ArcReadError"
    this.code = code
    this.userMessage = userMessage
    this.technicalMessage = technicalMessage
  }
}

export function toArcReadError(error: unknown, fallback: ArcReadErrorCode = "unknown"): ArcReadError {
  if (error instanceof ArcReadError) return error

  const technical = error instanceof Error ? error.message : String(error)
  const lower = technical.toLowerCase()

  if (lower.includes("aborted") || lower.includes("timeout") || lower.includes("timed out")) {
    return new ArcReadError("timeout", "Arc Testnet timed out. Try again.", technical)
  }
  if (
    lower.includes("failed to fetch") ||
    lower.includes("network") ||
    lower.includes("econnrefused") ||
    lower.includes("enotfound")
  ) {
    return new ArcReadError("rpc_unavailable", "Couldn't reach Arc Testnet.", technical)
  }

  return new ArcReadError(fallback, "Couldn't read from Arc Testnet.", technical)
}
