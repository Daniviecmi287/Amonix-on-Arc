/**
 * Provider-independent market model for AMONIX Agent intelligence.
 *
 * The scoring and decision engines only ever see these shapes, never a
 * third-party response. Missing values stay `null`; nothing is invented.
 */

/** "arc" = Arc Mainnet (Practice). "arc-testnet" = Arc Testnet (Live execution venue). */
export type MarketNetworkId = "arc" | "arc-testnet"

/** Arc Mainnet (read-only market data for Practice simulation). Never used by Live. */
export const ARC_MARKET_NETWORK = {
  id: "arc" as MarketNetworkId,
  label: "Arc",
  chainId: 5042,
}

/** Arc Testnet on-chain pool state: the Live execution venue's market source. */
export const ARC_TESTNET_MARKET_NETWORK = {
  id: "arc-testnet" as MarketNetworkId,
  label: "Arc Testnet",
  chainId: 5042002,
}

export type MarketSource = "top" | "trending" | "new"

export type MarketToken = {
  address: string | null
  /** Sanitized display symbol (untrusted provider metadata). */
  symbol: string
  name: string | null
}

export type PriceChanges = {
  m5: number | null
  h1: number | null
  h6: number | null
  h24: number | null
}

export type TradeCounts = {
  buys: number | null
  sells: number | null
  total: number | null
}

export type NormalizedMarket = {
  /** Stable pool identity: `${network}:${poolAddress}` (lowercase). */
  id: string
  network: MarketNetworkId
  chainId: number
  dexId: string | null
  dexName: string | null
  poolAddress: string
  /** "cirBTC / USDC" — built from sanitized symbols. */
  pair: string
  /** Pool fee tier parsed from the provider pool name, when present. */
  feeBps: number | null
  base: MarketToken
  quote: MarketToken
  /** Base token price in USD. */
  priceUsd: number | null
  change: PriceChanges
  liquidityUsd: number | null
  volume24hUsd: number | null
  volume1hUsd: number | null
  txns24h: TradeCounts
  txns1h: TradeCounts
  poolCreatedAt: string | null
  marketCapUsd: number | null
  fdvUsd: number | null
  /** Which discovery lists returned this pool. Not used as a scoring signal. */
  sources: MarketSource[]
  provider: string
  /**
   * Live venue markets only: where the measured on-chain history stands and the data-quality facts it gives. Absent for
   * discovery (Practice) markets, whose provider computes its own figures.
   */
  history?: MarketHistory
}

export type MarketHistory = {
  /** ready / stale (last full read, refreshing) / warming (first backfill running) / unavailable / failed. */
  state: "ready" | "stale" | "warming" | "unavailable" | "failed"
  /** When the history was last fully read (ISO), or null. */
  updatedAt: string | null
  /** Swaps in the fully read 24h window, or null when not known. */
  tradeCount24h: number | null
  /** Distinct swap recipients in the fully read 24h window, or null when not known. */
  distinctTraders24h: number | null
  /** The pool and its protocol come from AMONIX's trusted, verified pool definitions. */
  protocolVerified: boolean
}

export type MarketDataStatus = "fresh" | "stale" | "unavailable"

export type MarketDataSnapshot = {
  network: MarketNetworkId
  chainId: number
  provider: string
  providerLabel: string
  /** When AMONIX fetched this data from the provider. Null when never fetched. */
  observedAt: string | null
  status: MarketDataStatus
  markets: NormalizedMarket[]
  /** Pools returned per discovery list before de-duplication. */
  sourceCounts: Record<MarketSource, number>
  /** Lists that failed on the last attempt. */
  failedSources: MarketSource[]
  /** User-facing reason when stale or unavailable. */
  error: string | null
  /** Earliest time a refresh can reach the provider again. */
  nextRefreshAt: string | null
}

/** What a market data provider must return for one discovery list. */
export type ProviderListResult = {
  source: MarketSource
  markets: NormalizedMarket[]
}

export class MarketProviderError extends Error {
  readonly kind: "rate_limited" | "timeout" | "http" | "invalid_response" | "network"
  readonly retryAfterMs: number | null

  constructor(kind: MarketProviderError["kind"], message: string, retryAfterMs: number | null = null) {
    super(message)
    this.name = "MarketProviderError"
    this.kind = kind
    this.retryAfterMs = retryAfterMs
  }
}

/**
 * Data source abstraction. GeckoTerminal is the first implementation; the
 * engines never depend on which provider produced the markets.
 */
export interface MarketDataProvider {
  readonly id: string
  readonly label: string
  fetchList(source: MarketSource, signal?: AbortSignal): Promise<ProviderListResult>
}
