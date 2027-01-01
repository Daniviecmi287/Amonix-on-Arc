import type { MoneyPotSort, MoneyPotSummary } from "@/lib/moneyPots/types"

type Sortable = Pick<MoneyPotSummary, "id" | "name" | "createdAt" | "pinnedAt" | "lastActivityAt" | "valueState" | "valueMicro" | "balance">
/** Sortable USD value of a pot: complete or partial (a known minimum) valuations; null = no trusted value (sorted last). */
function sortValue(pot: Sortable): bigint | null {
  if (pot.valueState === "UNAVAILABLE") return null
  return BigInt(pot.valueMicro ?? pot.balance)
}
const desc = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0)
/**
 * Dashboard order: pinned pots first (most recently pinned first), then the rest by the chosen sort. Every comparison
 * ends on created_at DESC and the id, so equal values never shuffle between refreshes.
 */
export function orderPots<T extends Sortable>(pots: T[], sort: MoneyPotSort, locale: string) {
  const stable = (a: T, b: T) => desc(a.createdAt, b.createdAt) || desc(a.id, b.id)
  const pinned = pots.filter((pot) => pot.pinnedAt).sort((a, b) => desc(a.pinnedAt as string, b.pinnedAt as string) || stable(a, b))
  const collator = new Intl.Collator(locale === "vi" ? "vi" : "en", { sensitivity: "base", numeric: true })
  const rest = pots.filter((pot) => !pot.pinnedAt).sort((a, b) => {
    if (sort === "NAME") return collator.compare(a.name, b.name) || stable(a, b)
    if (sort === "ACTIVITY") {
      if (a.lastActivityAt && b.lastActivityAt) return desc(a.lastActivityAt, b.lastActivityAt) || stable(a, b)
      return a.lastActivityAt ? -1 : b.lastActivityAt ? 1 : stable(a, b)
    }
    if (sort === "BALANCE") {
      const va = sortValue(a), vb = sortValue(b)
      if (va != null && vb != null) return va > vb ? -1 : va < vb ? 1 : stable(a, b)
      return va != null ? -1 : vb != null ? 1 : stable(a, b)
    }
    return stable(a, b)
  })
  return [...pinned, ...rest]
}
