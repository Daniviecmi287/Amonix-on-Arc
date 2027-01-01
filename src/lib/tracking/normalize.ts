import { formatUnits, getAddress, isAddress } from "viem"
import { ALCHEMY_MAINNETS, TRACKING_NETWORKS, trackingNetworkByAlchemy } from "./networks"
import type {
  TrackedActivityItem,
  TrackedActivityKind,
  TrackedChainPortfolio,
  TrackedChainWarning,
  TrackedTokenBalance,
  TrackingChainStatus,
} from "@/lib/tracking/types"

const PRICE_SCALE = 8

export function parseRawUnits(value: string | null | undefined): bigint | null {
  if (value == null) return null
  const trimmed = value.trim()
  if (/^0x[0-9a-fA-F]+$/.test(trimmed)) return BigInt(trimmed)
  if (/^\d+$/.test(trimmed)) return BigInt(trimmed)
  return null
}

export function formatRawUnits(raw: bigint, decimals: number): string {
  const safeDecimals = Number.isInteger(decimals) && decimals >= 0 && decimals <= 36 ? decimals : 0
  const formatted = formatUnits(raw, safeDecimals)
  return formatted.replace(/(\.\d*?)0+$/, "$1").replace(/\.0+$/, "").replace(/\.$/, "") || "0"
}

/** Integer scaling. Missing or non-numeric prices stay null. A supplied 0 stays 0. */
export function pricedValue(raw: bigint, decimals: number, price: string | null | undefined): { priceUsd: number | null; valueUsd: number | null } {
  if (price == null || price.trim() === "" || !/^\d+(\.\d+)?$/.test(price.trim())) {
    return { priceUsd: null, valueUsd: null }
  }
  const text = price.trim()
  const [whole, frac = ""] = text.split(".")
  const digits = (frac + "0".repeat(PRICE_SCALE)).slice(0, PRICE_SCALE)
  const ten = BigInt(10)
  const zero = BigInt(0)
  const priceScaled = BigInt(whole) * ten ** BigInt(PRICE_SCALE) + BigInt(digits || "0")
  const scale = ten ** BigInt(Number.isInteger(decimals) && decimals >= 0 ? decimals : 0)
  const valueScaled = scale === zero ? zero : (raw * priceScaled) / scale
  return {
    priceUsd: Number(priceScaled) / 10 ** PRICE_SCALE,
    valueUsd: Number(valueScaled) / 10 ** PRICE_SCALE,
  }
}

function httpsUrl(value: unknown): string | null {
  if (typeof value !== "string" || !/^https:\/\//i.test(value)) return null
  return value
}

function spamFlag(value: unknown): boolean | null {
  if (value === true) return true
  if (value === false) return false
  return null
}

type AlchemyToken = {
  network?: string
  tokenAddress?: string | null
  tokenBalance?: string | null
  tokenMetadata?: { decimals?: number | null; logo?: string | null; name?: string | null; symbol?: string | null; isSpam?: boolean | null }
  tokenPrices?: Array<{ currency?: string; value?: string | null }>
  error?: string | null
  isSpam?: boolean | null
}

type AlchemyPortfolioBody = {
  data?: { tokens?: AlchemyToken[] }
  error?: { partialErrors?: Array<{ network?: string }> }
}

export function normalizeAlchemyPortfolio(body: AlchemyPortfolioBody): {
  chains: TrackedChainPortfolio[]
  warnings: TrackedChainWarning[]
} {
  const failed = new Set(
    (body.error?.partialErrors ?? [])
      .map((item) => item.network)
      .filter((network): network is string => Boolean(network))
  )
  const grouped = new Map<number, TrackedTokenBalance[]>()
  const seen = new Set<string>()
  for (const token of body.data?.tokens ?? []) {
    const tokenKey = `${token.network ?? ""}:${(token.tokenAddress ?? "native").toLowerCase()}`
    if (seen.has(tokenKey)) continue
    seen.add(tokenKey)
    const network = token.network ? trackingNetworkByAlchemy(token.network) : null
    if (!network) continue
    const raw = parseRawUnits(token.tokenBalance)
    const decimals = token.tokenMetadata?.decimals
    if (raw == null || !Number.isInteger(decimals)) continue
    const spam = spamFlag(token.isSpam) ?? spamFlag(token.tokenMetadata?.isSpam)
    if (spam === true) continue
    const amount = formatRawUnits(raw, decimals as number)
    const usdPrice = token.tokenPrices?.find((price) => price.currency?.toLowerCase() === "usd")?.value
    const priced = token.error ? { priceUsd: null, valueUsd: null } : pricedValue(raw, decimals as number, usdPrice)
    const contract = token.tokenAddress && isAddress(token.tokenAddress) ? getAddress(token.tokenAddress) : null
    const rows = grouped.get(network.chainId) ?? []
    rows.push({
      chainId: network.chainId,
      contractAddress: contract,
      symbol: token.tokenMetadata?.symbol?.trim() || network.name,
      name: token.tokenMetadata?.name?.trim() || network.name,
      amount,
      rawBalance: raw.toString(),
      priceUsd: priced.priceUsd,
      valueUsd: priced.valueUsd,
      logoUrl: httpsUrl(token.tokenMetadata?.logo),
      spam,
    })
    grouped.set(network.chainId, rows)
  }

  const chains: TrackedChainPortfolio[] = ALCHEMY_MAINNETS.map((network) => {
    if (failed.has(network.alchemyNetwork ?? "")) {
      return {
        chainId: network.chainId,
        name: network.name,
        status: "PROVIDER_UNAVAILABLE" as TrackingChainStatus,
        balances: [],
        totalValueUsd: null,
        partialPricing: false,
      }
    }
    const balances = grouped.get(network.chainId) ?? []
    const priced = balances.filter((balance) => balance.valueUsd != null)
    return {
      chainId: network.chainId,
      name: network.name,
      status: "ok",
      balances,
      totalValueUsd: priced.length ? priced.reduce((sum, balance) => sum + (balance.valueUsd ?? 0), 0) : null,
      partialPricing: balances.length > 0 && priced.length < balances.length,
    }
  })
  const warnings = chains
    .filter((chain) => chain.status !== "ok")
    .map((chain) => ({ chainId: chain.chainId, code: chain.status as TrackedChainWarning["code"] }))
  return { chains, warnings }
}

type AlchemyTransfer = {
  network?: string
  blockTimestamp?: string
  category?: string
  hash?: string
  from?: string
  to?: string | null
  uniqueId?: string
  contractAddress?: string
  fungible?: { rawValue?: string | null; decimals?: number | null; asset?: string | null }
}

export function classifyTransfer(input: {
  category?: string
  direction: "in" | "out" | "self"
  raw: bigint | null
}): TrackedActivityKind {
  const zero = BigInt(0)
  if (input.category === "external" && input.raw === zero) return "contract"
  if (input.direction === "in" && input.raw != null && input.raw > zero) return "receive"
  if (input.direction === "out" && input.raw != null && input.raw > zero) return "send"
  if (input.direction === "in") return "receive"
  if (input.direction === "out") return "send"
  return "unknown"
}

function activityTimestamp(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null
  return Number.isFinite(Date.parse(value)) ? value : null
}

export function normalizeAlchemyTransfers(input: {
  transfers?: AlchemyTransfer[]
  partialNetworks?: string[]
  address: `0x${string}`
}): { items: TrackedActivityItem[]; warnings: TrackedChainWarning[] } {
  const self = input.address.toLowerCase()
  const items: TrackedActivityItem[] = []
  const transfers = Array.isArray(input.transfers) ? input.transfers : []
  for (const transfer of transfers) {
    const network = transfer.network ? trackingNetworkByAlchemy(transfer.network) : null
    const hash = transfer.hash
    const from = transfer.from && isAddress(transfer.from) ? getAddress(transfer.from) : null
    if (!network || !hash || !/^0x[a-fA-F0-9]{64}$/.test(hash) || !from) continue
    const to = transfer.to && isAddress(transfer.to) ? getAddress(transfer.to) : null
    const direction = from.toLowerCase() === self && to?.toLowerCase() === self
      ? "self"
      : from.toLowerCase() === self
        ? "out"
        : "in"
    const raw = parseRawUnits(transfer.fungible?.rawValue)
    const decimals = typeof transfer.fungible?.decimals === "number" ? transfer.fungible.decimals : null
    const amount = raw != null && decimals != null && Number.isInteger(decimals) ? formatRawUnits(raw, decimals) : null
    items.push({
      id: transfer.uniqueId || `${network.chainId}:${hash}:${transfer.category ?? "unknown"}:${from}:${to ?? ""}`,
      chainId: network.chainId,
      chainName: network.name,
      hash: hash as `0x${string}`,
      timestamp: activityTimestamp(transfer.blockTimestamp),
      from,
      to,
      tokenSymbol: transfer.fungible?.asset ?? null,
      amount,
      direction,
      kind: classifyTransfer({ category: transfer.category, direction, raw }),
      status: null,
      explorerUrl: `${network.explorerUrl}/tx/${hash}`,
    })
  }
  const warnings = (input.partialNetworks ?? []).flatMap((slug) => {
    const network = trackingNetworkByAlchemy(slug)
    return network ? [{ chainId: network.chainId, code: "PROVIDER_UNAVAILABLE" as const }] : []
  })
  return { items: sortActivity(dedupeActivity(items)), warnings }
}

export function dedupeActivity(items: TrackedActivityItem[]): TrackedActivityItem[] {
  const seen = new Set<string>()
  const unique: TrackedActivityItem[] = []
  for (const item of items) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    unique.push(item)
  }
  return unique
}

export function compareActivity(left: TrackedActivityItem, right: TrackedActivityItem) {
  const leftParsed = left.timestamp ? Date.parse(left.timestamp) : Number.NaN
  const rightParsed = right.timestamp ? Date.parse(right.timestamp) : Number.NaN
  const leftTime = Number.isFinite(leftParsed) ? leftParsed : 0
  const rightTime = Number.isFinite(rightParsed) ? rightParsed : 0
  if (rightTime !== leftTime) return rightTime - leftTime
  if (left.id < right.id) return -1
  if (left.id > right.id) return 1
  return 0
}

export function sortActivity(items: TrackedActivityItem[]) {
  return [...items].sort(compareActivity)
}

export function mergePortfolioChains(previous: TrackedChainPortfolio[], incoming: TrackedChainPortfolio[]): TrackedChainPortfolio[] {
  const merged = new Map(previous.map((chain) => [chain.chainId, chain]))
  for (const chain of incoming) {
    const prior = merged.get(chain.chainId)
    if (chain.status !== "ok" && prior?.status === "ok") {
      merged.set(chain.chainId, prior)
      continue
    }
    merged.set(chain.chainId, chain)
  }
  return TRACKING_ORDER(merged)
}

function TRACKING_ORDER(merged: Map<number, TrackedChainPortfolio>) {
  const ordered: TrackedChainPortfolio[] = []
  for (const network of TRACKING_NETWORKS) {
    const chain = merged.get(network.chainId)
    if (chain) ordered.push(chain)
  }
  for (const chain of merged.values()) {
    if (!ordered.some((item) => item.chainId === chain.chainId)) ordered.push(chain)
  }
  return ordered
}

export function unconfiguredAlchemyChains(): TrackedChainPortfolio[] {
  return ALCHEMY_MAINNETS.map((network) => ({
    chainId: network.chainId,
    name: network.name,
    status: "PROVIDER_NOT_CONFIGURED",
    balances: [],
    totalValueUsd: null,
    partialPricing: false,
  }))
}

export function failedAlchemyChains(status: Exclude<TrackingChainStatus, "ok">): TrackedChainPortfolio[] {
  return ALCHEMY_MAINNETS.map((network) => ({
    chainId: network.chainId,
    name: network.name,
    status,
    balances: [],
    totalValueUsd: null,
    partialPricing: false,
  }))
}
