export const SCAN_PAY_INTENT_STATUSES = [
  "CREATED",
  "QUOTED",
  "PROCESSING",
  "PAID",
  "FAILED",
  "EXPIRED",
] as const

export type ScanPayIntentStatus = (typeof SCAN_PAY_INTENT_STATUSES)[number]

const EXPIRED = "This QR code has expired."
const PAID = "This payment has already been paid."
const IN_PROGRESS = "This payment is already in progress."
const UNAVAILABLE = "This payment can't be completed."

export function scanIntentExpired(expiresAt: string | null | undefined, now = Date.now()) {
  return Boolean(expiresAt && Date.parse(expiresAt) <= now)
}

/** Status that blocks a new scan or quote. CREATED and QUOTED stay payable. */
export function scanIntentResolveError(
  status: ScanPayIntentStatus,
  expiresAt: string | null | undefined,
  now = Date.now()
) {
  if (status === "EXPIRED" || scanIntentExpired(expiresAt, now)) return EXPIRED
  if (status === "PAID") return PAID
  if (status === "PROCESSING") return IN_PROGRESS
  if (status === "FAILED") return UNAVAILABLE
  if (status !== "CREATED" && status !== "QUOTED") return UNAVAILABLE
  return null
}

/** Execution can retry PROCESSING for the same quote. A paid intent cannot. */
export function scanIntentExecuteError(
  status: ScanPayIntentStatus,
  expiresAt: string | null | undefined,
  now = Date.now()
) {
  if (status === "EXPIRED" || scanIntentExpired(expiresAt, now)) return EXPIRED
  if (status === "PAID") return PAID
  if (status === "FAILED") return UNAVAILABLE
  if (status !== "QUOTED" && status !== "PROCESSING") return UNAVAILABLE
  return null
}
