/**
 * Canonical portfolio asset identity. One place that says which token contract, on which wallet network, IS which
 * canonical asset. Symbols are display metadata only: two tokens called "USDC" are the same asset only when chain id +
 * contract say so, and a Testnet token is never the Mainnet one because they share a symbol.
 *
 * Valuation (accounting) uses the canonical asset key (`USDC`, `EURC`, `CIRBTC`). How each key is priced on a given wallet
 * network is the pricing profile's job (server: pricing/feedRegistry.ts), not this file's, so moving the wallet from Arc
 * Testnet to Arc Mainnet is a configuration change here, never a new PnL / Net flow formula.
 *
 * Imported / unsupported tokens have no canonical key: they are identified by `tokenIdentity(chainId, contract)`.
 */
export const ARC_TESTNET_CHAIN_ID = 5042002
export const ARC_MAINNET_CHAIN_ID = 5042

export type CanonicalAssetKey = "USDC" | "EURC" | "CIRBTC"

export type CanonicalAsset = {
  key: CanonicalAssetKey
  /** Display symbol (metadata only). */
  symbol: string
  name: string
  /** Extra display symbols that mean this asset in catalog / provider data (never used to identify a contract). */
  symbolAliases: readonly string[]
  /** Deployments by wallet network (chain id). */
  deployments: Readonly<Record<number, { contract: `0x${string}`; decimals: number; note?: string }>>
}

export const CANONICAL_ASSETS: Readonly<Record<CanonicalAssetKey, CanonicalAsset>> = Object.freeze({
  USDC: {
    key: "USDC",
    symbol: "USDC",
    name: "USD Coin",
    symbolAliases: [],
    deployments: {
      // The ERC-20 view of Arc's native USDC (6 decimals), the same predeploy on every Arc network.
      [ARC_TESTNET_CHAIN_ID]: { contract: "0x3600000000000000000000000000000000000000", decimals: 6 },
      [ARC_MAINNET_CHAIN_ID]: { contract: "0x3600000000000000000000000000000000000000", decimals: 6 },
    },
  },
  EURC: {
    key: "EURC",
    symbol: "EURC",
    name: "Euro Coin",
    symbolAliases: [],
    deployments: {
      [ARC_TESTNET_CHAIN_ID]: { contract: "0x89B50855Aa3bE2F677cD6303Cec089B5F319D72a", decimals: 6 },
      [ARC_MAINNET_CHAIN_ID]: { contract: "0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1", decimals: 6 },
    },
  },
  CIRBTC: {
    key: "CIRBTC",
    symbol: "cirBTC",
    name: "Circle Wrapped BTC",
    // The catalog's WBTC mark is the legacy cirBTC mark; WBTC is not a cirBTC contract anywhere.
    symbolAliases: ["WBTC"],
    deployments: {
      [ARC_TESTNET_CHAIN_ID]: { contract: "0xf0C4a4CE82A5746AbAAd9425360Ab04fbBA432BF", decimals: 8 },
      [ARC_MAINNET_CHAIN_ID]: {
        contract: "0x171a4217b86a807a64eb94757db6849fb4bdbaa0",
        decimals: 8,
        note: "From the Agent's Arc Mainnet asset registry; re-verify before Arc Mainnet wallet assets are valued.",
      },
    },
  },
})

export const CANONICAL_ASSET_KEYS = Object.keys(CANONICAL_ASSETS) as CanonicalAssetKey[]

/** Network-qualified identity of any token: `<chainId>:<contract lower case>`. */
export function tokenIdentity(chainId: number, contract: string) {
  return `${chainId}:${contract.trim().toLowerCase()}`
}

/** Native-USDC sentinels Activity rows may carry for the native view of USDC. */
const NATIVE_SENTINEL = /^(native|0x0{40}|0xe{40})$/i

/** The canonical asset this contract is on this wallet network, or null (imported / unsupported / another network). */
export function canonicalAssetFor(chainId: number, contract: string | null | undefined): CanonicalAssetKey | null {
  if (!contract) return null
  const address = contract.trim().toLowerCase()
  if (NATIVE_SENTINEL.test(address)) return "USDC"
  for (const asset of Object.values(CANONICAL_ASSETS)) {
    const deployment = asset.deployments[chainId]
    if (deployment && deployment.contract.toLowerCase() === address) return asset.key
  }
  return null
}

/** Canonical asset deployments of one wallet network (what the server reads balances of). */
export function walletAssets(chainId: number) {
  return Object.values(CANONICAL_ASSETS).flatMap((asset) => {
    const deployment = asset.deployments[chainId]
    return deployment ? [{ key: asset.key, symbol: asset.symbol, ...deployment }] : []
  })
}

/** Display symbol (case-insensitive, aliases included) → canonical key, for legacy catalog marks and display only. */
export function canonicalKeyForSymbol(symbol: string): CanonicalAssetKey | null {
  const upper = symbol.toUpperCase()
  for (const asset of Object.values(CANONICAL_ASSETS)) {
    if (asset.key === upper || asset.symbol.toUpperCase() === upper || asset.symbolAliases.includes(upper)) return asset.key
  }
  return null
}
