/**
 * Shared Activity + Notification classification:
 * specific AMONIX feature > generic blockchain SEND/RECEIVE.
 * Primary reconciliation key: exact txHash (case-insensitive).
 */

export const FEATURE_ACTIVITY_TYPES = new Set<string>([
  "SEND",
  "SWAP",
  "PAYMENT_REQUEST",
  "SPLIT_BILL",
  "AMONIX_PAY",
  "NFT_SEND",
  "NFT_SENT",
  "NFT_RECEIVED",
  "EARN_DEPOSIT",
  "EARN_WITHDRAW",
  "BORROW_OPEN",
  "BORROW_REPAY",
  "COLLATERAL_ADDED",
  "COLLATERAL_WITHDRAWN",
  "BORROW_INCREASED",
  "LOAN_CLOSED",
  "LIQUIDITY_ADD",
  "LIQUIDITY_REMOVE",
  "CROSS_CHAIN_DEPOSIT",
  "BRIDGE",
])

/** DeFi / product ops that must never be collapsed into an inferred Swap. */
export const DEFI_ACTIVITY_TYPES = new Set<string>([
  "EARN_DEPOSIT",
  "EARN_WITHDRAW",
  "BORROW_OPEN",
  "BORROW_REPAY",
  "COLLATERAL_ADDED",
  "COLLATERAL_WITHDRAWN",
  "BORROW_INCREASED",
  "LOAN_CLOSED",
  "LIQUIDITY_ADD",
  "LIQUIDITY_REMOVE",
])

export type ActivityLike = {
  id?: string
  type: string
  source?: string | null
  txHash?: string | null
  tx_hash?: string | null
  operationId?: string | null
  operation_id?: string | null
}

export function txHashOf(row: ActivityLike): string | null {
  const raw = row.txHash ?? row.tx_hash
  if (!raw) return null
  return raw.toLowerCase()
}

export function isGenericChainActivity(row: ActivityLike): boolean {
  const source = row.source ?? null
  return source === "CHAIN_SYNC" && (row.type === "SEND" || row.type === "RECEIVE")
}

export function isFeatureActivity(row: ActivityLike): boolean {
  if (!FEATURE_ACTIVITY_TYPES.has(row.type)) return false
  // App-authored SEND wins over chain SEND/RECEIVE.
  if (row.type === "SEND" || row.type === "RECEIVE") return (row.source ?? "AMONIX") !== "CHAIN_SYNC"
  return true
}

export function isDefiActivity(row: ActivityLike): boolean {
  return DEFI_ACTIVITY_TYPES.has(row.type)
}

/** Feature hashes that suppress generic chain rows / Payment received. */
export function featureTxHashes(rows: ActivityLike[]): Set<string> {
  const hashes = new Set<string>()
  for (const row of rows) {
    if (!isFeatureActivity(row)) continue
    const hash = txHashOf(row)
    if (hash) hashes.add(hash)
  }
  return hashes
}

/**
 * Hide generic SEND/RECEIVE when a feature row owns the same txHash.
 * Also hide inferred SWAP legs when a DeFi feature already owns that hash
 * (e.g. close-loan misclassified as swap from Circle CONTRACT_EXECUTION).
 */
export function suppressGenericDuplicates<T extends ActivityLike>(rows: T[]): T[] {
  const featureHashes = featureTxHashes(rows)
  const defiHashes = new Set<string>()
  for (const row of rows) {
    if (!isDefiActivity(row)) continue
    const hash = txHashOf(row)
    if (hash) defiHashes.add(hash)
  }

  return rows.filter((row) => {
    const hash = txHashOf(row)
    if (!hash) return true
    if (isGenericChainActivity(row) && featureHashes.has(hash)) return false
    if (row.type === "SWAP" && defiHashes.has(hash)) return false
    return true
  })
}

export const GENERIC_RECEIVE_NOTICE_TYPES = new Set(["token_received"])

export type NoticeLike = {
  type: string
  relatedEntityId?: string | null
  metadata?: Record<string, unknown> | null
}

/**
 * Suppress generic Payment received when the notice points at a txHash / row
 * already covered by a feature activity.
 */
export function suppressGenericNotices<T extends NoticeLike>(
  notices: T[],
  activities: ActivityLike[]
): T[] {
  const featureHashes = featureTxHashes(activities)
  const byId = new Map(activities.map((row) => [row.id ?? "", row]))

  return notices.filter((notice) => {
    if (!GENERIC_RECEIVE_NOTICE_TYPES.has(notice.type)) return true
    const related = (notice.relatedEntityId ?? "").toLowerCase()
    if (related && featureHashes.has(related)) return false
    const metaHash =
      typeof notice.metadata?.txHash === "string" ? notice.metadata.txHash.toLowerCase() : ""
    if (metaHash && featureHashes.has(metaHash)) return false
    const row = notice.relatedEntityId ? byId.get(notice.relatedEntityId) : undefined
    const hash = row ? txHashOf(row) : null
    if (hash && featureHashes.has(hash)) return false
    // dedupeKey is `${type}:${entityId}` and entityId for token_received is the txHash.
    const dedupe = typeof notice.metadata?.dedupeKey === "string" ? notice.metadata.dedupeKey : ""
    const entityFromKey = dedupe.includes(":") ? dedupe.slice(dedupe.indexOf(":") + 1).toLowerCase() : ""
    if (entityFromKey && featureHashes.has(entityFromKey)) return false
    return true
  })
}
