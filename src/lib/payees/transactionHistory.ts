import type { AppTransaction, AppTransactionType } from "@/lib/types/transactions"
import type { Payee } from "@/lib/types/wallet"

/** Peer transfer types shown on Payee detail — not DeFi / swap / self-ops. */
const PAYEE_HISTORY_TYPES = new Set<AppTransactionType>([
  "SEND",
  "RECEIVE",
  "PAYMENT_REQUEST",
  "SPLIT_BILL",
  "AMONIX_PAY",
  "NFT_SEND",
  "NFT_SENT",
  "NFT_RECEIVED",
])

function normalizeAddress(value?: string | null) {
  return value?.trim().toLowerCase() || null
}

function normalizeUsername(value?: string | null) {
  return value?.trim().replace(/^@+/, "").toLowerCase() || null
}

/**
 * Matches server-backed Activity rows to an owned Payee using canonical identity
 * (target user id, normalized username/email, normalized wallet address).
 * Display name is never used as a match key.
 */
export function transactionMatchesPayee(tx: AppTransaction, payee: Payee): boolean {
  if (!PAYEE_HISTORY_TYPES.has(tx.type)) return false

  if (payee.userId) {
    if (tx.recipientUserId === payee.userId) return true
    if (tx.metadata.payerUserId === payee.userId) return true
    if (tx.metadata.requesterUserId === payee.userId) return true
  }

  if (payee.type === "username") {
    const username = normalizeUsername(payee.value)
    if (username && normalizeUsername(tx.recipientUsername) === username) return true
  }

  // Email identifiers are not stored on AppTransaction rows — match via userId above.

  if (payee.type === "address") {
    const address = normalizeAddress(payee.value)
    if (!address) return false
    if (normalizeAddress(tx.toAddress) === address) return true
    if (normalizeAddress(tx.fromAddress) === address) return true
  }

  return false
}

export function filterPayeeTransactions(transactions: AppTransaction[], payee: Payee): AppTransaction[] {
  return transactions.filter((tx) => transactionMatchesPayee(tx, payee))
}
