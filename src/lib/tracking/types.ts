export type TrackingErrorCode =
  | "INVALID_ADDRESS"
  | "TRACKED_WALLET_EXISTS"
  | "TRACKED_WALLET_NOT_FOUND"
  | "PROVIDER_NOT_CONFIGURED"
  | "PROVIDER_UNAVAILABLE"
  | "RATE_LIMITED"
  | "UNAUTHENTICATED"
  | "TRACKING_INTERNAL"

export type TrackingChainStatus = "ok" | "PROVIDER_NOT_CONFIGURED" | "PROVIDER_UNAVAILABLE" | "RATE_LIMITED"

export type TrackedTokenBalance = {
  chainId: number
  contractAddress: `0x${string}` | null
  symbol: string
  name: string
  /** Formatted balance. Real zero stays "0". */
  amount: string
  /** Integer raw units as a decimal string, when the provider supplied them. */
  rawBalance?: string | null
  priceUsd?: number | null
  valueUsd: number | null
  logoUrl?: string | null
  /** True only when the provider marked the asset as spam. */
  spam?: boolean | null
  /** Fungible unless a caller explicitly marks an NFT so the overview can exclude it. */
  standard?: "fungible" | "nft"
}

export type TrackedChainPortfolio = {
  chainId: number
  name: string
  status: TrackingChainStatus
  balances: TrackedTokenBalance[]
  /** Sum of assets that have a provider price. Null when nothing was priced. */
  totalValueUsd: number | null
  partialPricing?: boolean
  /** Last successful holdings kept after this chain failed in the current refresh. */
  stale?: boolean
}

export type TrackedPortfolio = {
  address: `0x${string}`
  scope: "Supported networks"
  chains: TrackedChainPortfolio[]
  /** True when a token page cursor remained after the bounded page limit. */
  truncated?: boolean
  /** When this portfolio response was assembled. */
  updatedAt?: string
}

export type TrackedActivityKind = "receive" | "send" | "contract" | "unknown"

export type TrackedActivityItem = {
  id: string
  chainId: number
  chainName: string
  hash: `0x${string}`
  timestamp: string | null
  from: `0x${string}`
  to: `0x${string}` | null
  tokenSymbol: string | null
  amount: string | null
  direction: "in" | "out" | "self"
  kind?: TrackedActivityKind
  status?: string | null
  explorerUrl?: string | null
}

export type TrackedChainWarning = {
  chainId: number
  code: Exclude<TrackingChainStatus, "ok">
}

export type TrackedActivityPage = {
  scope: "Supported networks"
  address: `0x${string}`
  items: TrackedActivityItem[]
  nextCursor: string | null
  warnings?: TrackedChainWarning[]
}

export type SavedTrackedWallet = {
  id: string
  address: `0x${string}`
  label: string
  createdAt: string
  updatedAt: string
}

export interface WalletTrackingProvider {
  getPortfolio(input: {
    address: `0x${string}`
    chainIds?: number[]
    signal?: AbortSignal
  }): Promise<TrackedPortfolio>

  getActivity(input: {
    address: `0x${string}`
    chainIds?: number[]
    cursor?: string | null
    limit: number
    signal?: AbortSignal
  }): Promise<TrackedActivityPage>
}
