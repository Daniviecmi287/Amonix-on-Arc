import { ARC_TESTNET } from "../arc/network"

export type TrackingNetwork = {
  chainId: number
  name: string
  /** Alchemy Portfolio network slug. Null for chains read elsewhere. */
  alchemyNetwork: string | null
  explorerUrl: string
  provider: "alchemy" | "blockscout"
}

/**
 * Networks whose Portfolio token endpoint and Transfers By Wallet endpoint
 * both document support. Polygon uses Alchemy's `matic-mainnet` slug.
 * BNB, Avalanche, and other chains are omitted until both endpoints list them.
 */
export const TRACKING_NETWORKS: TrackingNetwork[] = [
  { chainId: 1, name: "Ethereum", alchemyNetwork: "eth-mainnet", explorerUrl: "https://etherscan.io", provider: "alchemy" },
  { chainId: 8453, name: "Base", alchemyNetwork: "base-mainnet", explorerUrl: "https://basescan.org", provider: "alchemy" },
  { chainId: 42161, name: "Arbitrum", alchemyNetwork: "arb-mainnet", explorerUrl: "https://arbiscan.io", provider: "alchemy" },
  { chainId: 10, name: "Optimism", alchemyNetwork: "opt-mainnet", explorerUrl: "https://optimistic.etherscan.io", provider: "alchemy" },
  { chainId: 137, name: "Polygon", alchemyNetwork: "matic-mainnet", explorerUrl: "https://polygonscan.com", provider: "alchemy" },
  {
    chainId: ARC_TESTNET.chainId,
    name: ARC_TESTNET.displayName,
    alchemyNetwork: null,
    explorerUrl: ARC_TESTNET.explorerUrl,
    provider: "blockscout",
  },
]

export const ALCHEMY_MAINNETS = TRACKING_NETWORKS.filter((network) => network.provider === "alchemy")

export function trackingNetworkById(chainId: number) {
  return TRACKING_NETWORKS.find((network) => network.chainId === chainId) ?? null
}

export function trackingNetworkByAlchemy(slug: string) {
  return ALCHEMY_MAINNETS.find((network) => network.alchemyNetwork === slug) ?? null
}

/** Empty means every supported network. Unknown ids stay in `unsupported`. */
export function selectTrackingNetworks(chainIds?: number[]) {
  if (!chainIds?.length) {
    return { selected: TRACKING_NETWORKS, unsupported: [] as number[] }
  }
  const selected = TRACKING_NETWORKS.filter((network) => chainIds.includes(network.chainId))
  const unsupported = chainIds.filter((chainId) => !trackingNetworkById(chainId))
  return { selected, unsupported }
}
