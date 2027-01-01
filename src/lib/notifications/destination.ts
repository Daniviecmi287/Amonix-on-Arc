import type { Notification, NotificationType } from "@/lib/types/notifications"

export type NotificationDestinationContext = {
  /** Known AppTransaction rows used to map DefiOperation IDs → receipt IDs. */
  transactions?: Array<{ id: string; operationId?: string | null }>
}

const ACTIONABLE_TYPES = new Set<NotificationType>([
  "payment_request_received",
  "payment_request_reminded",
  "split_bill_received",
  "split_bill_reminded",
  "money_pot_invite",
  "money_pot_join_request",
  "money_pot_reminder",
  "money_pot_shortfall",
])

function safeAppHref(value: unknown): string | null {
  if (typeof value !== "string") return null
  const href = value.trim()
  if (!href.startsWith("/app/")) return null
  if (href.includes("://") || href.includes("..")) return null
  return href
}

function featureFallback(type: NotificationType): string {
  switch (type) {
    case "earn_deposit":
    case "earn_withdraw":
      return "/app/defi/earn"
    case "borrow_opened":
    case "borrow_increased":
    case "borrow_repaid":
    case "collateral_added":
    case "collateral_withdrawn":
    case "loan_closed":
      return "/app/defi/borrow"
    case "liquidity_added":
    case "liquidity_removed":
      return "/app/defi/liquidity"
    case "payment_request_received":
    case "payment_request_paid":
    case "payment_request_rejected":
    case "payment_request_cancelled":
    case "payment_request_reminded":
      return "/app/payment-requests"
    case "split_bill_received":
    case "split_participant_paid":
    case "split_participant_rejected":
    case "split_bill_cancelled":
    case "split_bill_reminded":
      return "/app/split-bills"
    case "pay_received":
    case "bank_pay_completed":
    case "bank_pay_failed":
      return "/app/pay"
    case "cross_chain_deposit":
      return "/app/receive"
    case "bridge_completed":
      return "/app/bridge"
    case "shield_completed":
    case "private_transfer_sent":
    case "private_transfer_received":
    case "unshield_completed":
      return "/app/privacy"
    case "token_sent":
      return "/app/send"
    case "token_received":
      return "/app/activity"
    case "money_pot_invite":
      return "/app/money-pots/invitations"
    case "money_pot_invite_accepted":
    case "money_pot_invite_declined":
    case "money_pot_join_request":
    case "money_pot_join_approved":
    case "money_pot_join_declined":
    case "money_pot_member_left":
    case "money_pot_removed":
    case "money_pot_role_changed":
    case "money_pot_contribution":
    case "money_pot_withdrawal":
    case "money_pot_send":
    case "money_pot_shared_enabled":
    case "money_pot_closed":
    case "money_pot_reminder":
    case "money_pot_shortfall":
    case "money_pot_external_deposit":
    case "money_pot_archived_deposit":
    case "money_pot_fee_charged":
      return "/app/money-pots"
    default:
      return "/app/activity"
  }
}

function resolveTransactionId(
  notification: Notification,
  transactions: Array<{ id: string; operationId?: string | null }> | undefined
): string | null {
  const related = notification.relatedEntityId?.trim() || ""
  const metaTransactionId =
    typeof notification.metadata?.transactionId === "string"
      ? notification.metadata.transactionId.trim()
      : ""
  const metaOperationId =
    typeof notification.metadata?.operationId === "string"
      ? notification.metadata.operationId.trim()
      : ""
  const dedupe =
    typeof notification.metadata?.dedupeKey === "string" ? notification.metadata.dedupeKey : ""
  const entityFromDedupe = dedupe.includes(":") ? dedupe.slice(dedupe.indexOf(":") + 1).trim() : ""

  // Explicit AppTransaction IDs authored into notice payloads are trusted.
  if (metaTransactionId) return metaTransactionId

  if (!transactions?.length) return null

  const byId = new Map(transactions.map((row) => [row.id, row]))
  const byOperation = new Map(
    transactions
      .filter((row) => row.operationId)
      .map((row) => [row.operationId as string, row])
  )

  for (const candidate of [related, metaOperationId, entityFromDedupe].filter(Boolean)) {
    const direct = byId.get(candidate)
    if (direct) return direct.id
    const viaOperation = byOperation.get(candidate)
    if (viaOperation) return viaOperation.id
  }
  return null
}

/**
 * Shared notification destination resolver for dropdown, full page, and other surfaces.
 * Prefer a real AppTransaction receipt when identity resolves. Never invent activity IDs.
 * Fall back to the semantic product page when only a DefiOperation ID (or no ID) is available.
 */
export function resolveNotificationDestination(
  notification: Notification,
  context: NotificationDestinationContext = {}
): string {
  const type = notification.type
  const relatedId = notification.relatedEntityId?.trim() || ""
  const metaHref = safeAppHref(notification.metadata?.href)

  if (notification.relatedEntityType === "payment_request" || type.startsWith("payment_request_")) {
    if (relatedId) return `/app/payment-requests/${relatedId}`
    return featureFallback(type)
  }

  if (notification.relatedEntityType === "split_bill" || type.startsWith("split_")) {
    if (relatedId) return `/app/split-bills/${relatedId}`
    return featureFallback(type)
  }

  // Money Pot notices carry their own in-app href (pot, members, receipt or invitations); never an Activity receipt.
  if (notification.relatedEntityType === "money_pot" || type.startsWith("money_pot_")) {
    return metaHref ?? featureFallback(type)
  }

  if (ACTIONABLE_TYPES.has(type)) {
    return featureFallback(type)
  }

  if (notification.relatedEntityType === "privacy" || type.includes("shield") || type.includes("private_")) {
    const transactionId = resolveTransactionId(notification, context.transactions)
    if (transactionId) return `/app/activity/${transactionId}`
    return metaHref ?? featureFallback(type)
  }

  const transactionId = resolveTransactionId(notification, context.transactions)
  if (transactionId) return `/app/activity/${transactionId}`

  // Historical DeFi notices often stored DefiOperation IDs as relatedEntityId.
  // Prefer the product page over a broken receipt.
  if (metaHref) return metaHref
  return featureFallback(type)
}

/** @deprecated Prefer resolveNotificationDestination with transaction context. */
export function resolveNotificationHref(notification: Notification): string {
  return resolveNotificationDestination(notification)
}
