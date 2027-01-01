/** How many open Live positions the Live tab shows before "Show N more". */
export const POSITIONS_SHOWN = 5

function openedAtMs(iso: string): number {
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : 0
}

/**
 * Display order for open Live positions: newest `openedAt` first, then `id` so equal timestamps never swap between renders.
 * Uses only fields the server already returns. PnL never reorders the list, so rows don't jump while prices move.
 */
export function orderOpenPositions<T extends { id: string; openedAt: string }>(positions: readonly T[]): T[] {
  return [...positions].sort((a, b) => openedAtMs(b.openedAt) - openedAtMs(a.openedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

/** How many recently closed Live positions the Live tab previews. The full history is Activity → Live. */
export const CLOSED_SHOWN = 5
/** The server returns at most this many closed positions (engine.listMarkedPositions), so a full page is shown as "N+". */
export const CLOSED_LOADED_LIMIT = 20

/**
 * Display order for closed Live positions: newest `closedAt` first, then `id` descending, the same tie-break as Live history
 * (ORDER BY created_at DESC, id DESC). A position without a close time sorts last.
 */
export function orderClosedPositions<T extends { id: string; closedAt: string | null }>(positions: readonly T[]): T[] {
  const at = (value: string | null) => {
    const ms = value ? Date.parse(value) : Number.NaN
    return Number.isFinite(ms) ? ms : -Infinity
  }
  return [...positions].sort((a, b) => {
    const diff = at(b.closedAt) - at(a.closedAt)
    if (diff !== 0 && Number.isFinite(diff)) return diff
    if (at(a.closedAt) !== at(b.closedAt)) return at(a.closedAt) === -Infinity ? 1 : -1
    return a.id < b.id ? 1 : a.id > b.id ? -1 : 0
  })
}
