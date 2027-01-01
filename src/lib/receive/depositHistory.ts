/** Confirmed Sepolia USDC deposit identity and paging. No database and no RPC. */

export const SOURCE_DEPOSIT_CONFIRMATIONS = 12
export const SOURCE_DEPOSIT_PREVIEW_LIMIT = 10
export const SOURCE_DEPOSIT_HISTORY_PAGE_SIZE = 20
const CONFIRMATION_AGE_MS = 180_000

export type DepositCoverage = "complete" | "partial" | "unavailable"

export function sourceDepositEventId(chainId: number, txHash: string, logIndex: number) {
  return `${chainId}:${txHash.toLowerCase()}:${logIndex}`
}

export function isConfirmedSourceDeposit(input: {
  blockNumber: number
  headBlock: number | null
  timestampMs: number | null
  now: number
}) {
  if (!Number.isInteger(input.blockNumber) || input.blockNumber < 0) return false
  if (input.headBlock != null && Number.isInteger(input.headBlock)) {
    return input.blockNumber <= input.headBlock - SOURCE_DEPOSIT_CONFIRMATIONS
  }
  if (input.timestampMs == null || !Number.isFinite(input.timestampMs)) return false
  return input.now - input.timestampMs >= CONFIRMATION_AGE_MS
}

/**
 * complete: indexer backfill finished.
 * unavailable: neither the indexer nor RPC reached, and backfill is unfinished.
 * partial: saved rows may exist, but older history is still incomplete.
 */
export function depositCoverage(input: {
  backfillComplete: boolean
  indexerReached: boolean
  rpcReached: boolean
}): DepositCoverage {
  if (input.backfillComplete) return "complete"
  if (!input.indexerReached && !input.rpcReached) return "unavailable"
  return "partial"
}

export function formatTokenUnits(raw: bigint, decimals: number) {
  const scale = Number.isInteger(decimals) && decimals >= 0 && decimals <= 18 ? decimals : 6
  const zero = BigInt(0)
  const negative = raw < zero
  const value = negative ? -raw : raw
  const divisor = BigInt(10) ** BigInt(scale)
  const whole = value / divisor
  const fraction = (value % divisor).toString().padStart(scale, "0").replace(/0+$/, "")
  const text = fraction ? `${whole.toString()}.${fraction}` : whole.toString()
  return negative ? `-${text}` : text
}

export function formatRawUsdc(raw: bigint) {
  return formatTokenUnits(raw, 6)
}

export function dedupeDepositEvents<T extends { id: string }>(rows: T[]): T[] {
  const seen = new Set<string>()
  const unique: T[] = []
  for (const row of rows) {
    if (seen.has(row.id)) continue
    seen.add(row.id)
    unique.push(row)
  }
  return unique
}

export type DepositCursor = { blockNumber: number; logIndex: number }

export function encodeDepositCursor(cursor: DepositCursor) {
  return `${cursor.blockNumber}:${cursor.logIndex}`
}

export function decodeDepositCursor(value: string | null): DepositCursor | null {
  if (!value || !/^\d+:\d+$/.test(value)) return null
  const [block, log] = value.split(":")
  const blockNumber = Number(block)
  const logIndex = Number(log)
  if (!Number.isSafeInteger(blockNumber) || !Number.isSafeInteger(logIndex)) return null
  return { blockNumber, logIndex }
}

export function paginateDeposits<T extends { blockNumber: number; logIndex: number }>(
  rows: T[],
  limit: number,
  cursor: DepositCursor | null
) {
  const sorted = [...rows].sort(
    (left, right) => right.blockNumber - left.blockNumber || right.logIndex - left.logIndex
  )
  const window = cursor
    ? sorted.filter(
        (row) =>
          row.blockNumber < cursor.blockNumber ||
          (row.blockNumber === cursor.blockNumber && row.logIndex < cursor.logIndex)
      )
    : sorted
  const page = window.slice(0, limit)
  const hasMore = window.length > limit
  const last = page[page.length - 1]
  return {
    page,
    hasMore,
    nextCursor: hasMore && last ? { blockNumber: last.blockNumber, logIndex: last.logIndex } : null,
  }
}
