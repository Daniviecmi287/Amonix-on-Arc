import type { TrackedPortfolio, TrackedTokenBalance } from "./types"

export type TrackedHolding = TrackedTokenBalance & { chainName: string }

export type HoldingSort = "value-desc" | "value-asc" | "name"

export type ChainAllocation = {
  chainId: number
  chainName: string
  valueUsd: number
  percent: number
}

export type TrackedHoldingSummary = {
  holdings: TrackedHolding[]
  top: TrackedHolding[]
  totalUsd: number | null
  holdingCount: number
  chainCount: number
  pricedCount: number
  unpricedCount: number
  chainAllocation: ChainAllocation[]
  partialPricing: boolean
  truncated: boolean
}

const TOP_HOLDINGS = 5
export const VISIBLE_HOLDING_CHUNK = 50

export function visibleHoldingWindow<T>(rows: readonly T[], count: number): T[] {
  const size = Number.isFinite(count) && count > 0 ? Math.floor(count) : VISIBLE_HOLDING_CHUNK
  return rows.slice(0, size)
}

export function isZeroBalance(balance: { amount: string; rawBalance?: string | null }) {
  if (balance.rawBalance != null && balance.rawBalance !== "") {
    try {
      return BigInt(balance.rawBalance) === BigInt(0)
    } catch {
      return false
    }
  }
  return /^0(?:\.0+)?$/.test(balance.amount.trim())
}

export function holdingIdentity(balance: { chainId: number; contractAddress: string | null }) {
  return `${balance.chainId}:${(balance.contractAddress ?? "native").toLowerCase()}`
}

export function visibleHoldings(portfolio: TrackedPortfolio): TrackedHolding[] {
  const seen = new Set<string>()
  const rows: TrackedHolding[] = []
  for (const chain of portfolio.chains) {
    if (chain.status !== "ok") continue
    for (const balance of chain.balances) {
      if (balance.spam === true || balance.standard === "nft" || isZeroBalance(balance)) continue
      const key = holdingIdentity(balance)
      if (seen.has(key)) continue
      seen.add(key)
      rows.push({ ...balance, chainName: chain.name })
    }
  }
  return rows
}

function addressKey(holding: TrackedHolding) {
  return (holding.contractAddress ?? "native").toLowerCase()
}

export function compareHoldings(left: TrackedHolding, right: TrackedHolding, sort: HoldingSort = "value-desc") {
  if (sort === "name") {
    const name = left.name.localeCompare(right.name, undefined, { sensitivity: "base" })
    if (name !== 0) return name
    const symbol = left.symbol.localeCompare(right.symbol, undefined, { sensitivity: "base" })
    if (symbol !== 0) return symbol
    if (left.chainId !== right.chainId) return left.chainId - right.chainId
    return addressKey(left).localeCompare(addressKey(right))
  }
  const leftPriced = left.valueUsd != null
  const rightPriced = right.valueUsd != null
  if (leftPriced && rightPriced && left.valueUsd !== right.valueUsd) {
    return sort === "value-asc" ? (left.valueUsd ?? 0) - (right.valueUsd ?? 0) : (right.valueUsd ?? 0) - (left.valueUsd ?? 0)
  }
  if (leftPriced !== rightPriced) return leftPriced ? -1 : 1
  if (!leftPriced && !rightPriced) {
    const symbol = left.symbol.localeCompare(right.symbol, undefined, { sensitivity: "base" })
    if (symbol !== 0) return symbol
    if (left.chainId !== right.chainId) return left.chainId - right.chainId
    return addressKey(left).localeCompare(addressKey(right))
  }
  if (left.chainId !== right.chainId) return left.chainId - right.chainId
  return addressKey(left).localeCompare(addressKey(right))
}

export function sortHoldings(holdings: TrackedHolding[], sort: HoldingSort = "value-desc") {
  return [...holdings].sort((left, right) => compareHoldings(left, right, sort))
}

const summaryCache = new WeakMap<TrackedPortfolio, Map<string, TrackedHoldingSummary>>()

export function summarizeHoldings(portfolio: TrackedPortfolio, chainId?: number | null): TrackedHoldingSummary {
  const cacheKey = chainId == null ? "*" : String(chainId)
  let cached = summaryCache.get(portfolio)
  const hit = cached?.get(cacheKey)
  if (hit) return hit
  const holdings = visibleHoldings(portfolio).filter((holding) => chainId == null || holding.chainId === chainId)
  const priced = holdings.filter((holding) => typeof holding.valueUsd === "number" && Number.isFinite(holding.valueUsd))
  const totalUsd = priced.length ? priced.reduce((sum, holding) => sum + (holding.valueUsd ?? 0), 0) : null
  const byChain = new Map<number, { chainName: string; valueUsd: number }>()
  for (const holding of priced) {
    const value = holding.valueUsd ?? 0
    const current = byChain.get(holding.chainId)
    if (current) current.valueUsd += value
    else byChain.set(holding.chainId, { chainName: holding.chainName, valueUsd: value })
  }
  const chainAllocation = [...byChain.entries()]
    .map(([chainId, row]) => ({
      chainId,
      chainName: row.chainName,
      valueUsd: row.valueUsd,
      percent: totalUsd && totalUsd > 0 ? (row.valueUsd / totalUsd) * 100 : 0,
    }))
    .sort((left, right) => right.valueUsd - left.valueUsd || left.chainId - right.chainId)
  const summary = {
    holdings,
    top: sortHoldings(priced, "value-desc").slice(0, TOP_HOLDINGS),
    totalUsd,
    holdingCount: holdings.length,
    chainCount: new Set(holdings.map((holding) => holding.chainId)).size,
    pricedCount: priced.length,
    unpricedCount: holdings.length - priced.length,
    chainAllocation,
    partialPricing: holdings.some((holding) => holding.valueUsd == null),
    truncated: portfolio.truncated === true,
  }
  if (!cached) {
    cached = new Map()
    summaryCache.set(portfolio, cached)
  }
  cached.set(cacheKey, summary)
  return summary
}

export function filterHoldings(
  holdings: TrackedHolding[],
  input: { query?: string; chainId?: number | null; sort?: HoldingSort }
) {
  const query = input.query?.trim().toLowerCase() ?? ""
  const scoped = holdings.filter((holding) => {
    if (input.chainId != null && holding.chainId !== input.chainId) return false
    if (!query) return true
    return holding.name.toLowerCase().includes(query) || holding.symbol.toLowerCase().includes(query)
  })
  return sortHoldings(scoped, input.sort ?? "value-desc")
}
