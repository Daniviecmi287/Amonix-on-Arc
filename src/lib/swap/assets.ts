/**
 * Canonical Swap asset identity (client + server).
 *
 * An ERC-20 is identified by chainId + contract address. Symbol and name are
 * display metadata only: two contracts may share a symbol, and an imported
 * token may impersonate a trusted one. Nothing here ever resolves a token by
 * symbol.
 *
 * On Arc, USDC is the native gas asset and is also exposed through the
 * official ERC-20 interface at 0x3600…; Swap uses that canonical ERC-20
 * representation (the same representation the existing Swap already used).
 */

import { ARC_TESTNET } from "@/lib/arc/network"

export type SwapAssetRef = {
  chainId: number
  /** Contract address (any case on input; compared lowercase). */
  address: string
  /** Display only. Never used to find a contract. */
  symbol?: string
  decimals?: number
  name?: string
}

export type TrustedSwapAsset = {
  /** Provider routing key used by the existing trusted providers (USDC / EURC / CIRBTC). */
  providerKey: "USDC" | "EURC" | "CIRBTC"
  symbol: string
  name: string
  chainId: number
  /** Checksummed as configured. */
  address: `0x${string}`
  decimals: number
}

/** Assets the existing trusted Arc Testnet Swap providers can quote. Matched by chainId + address only. */
export const TRUSTED_SWAP_ASSETS: readonly TrustedSwapAsset[] = [
  { providerKey: "USDC", symbol: "USDC", name: "USD Coin", chainId: ARC_TESTNET.chainId, address: ARC_TESTNET.usdcErc20.address, decimals: ARC_TESTNET.usdcErc20.decimals },
  {
    providerKey: "EURC",
    symbol: "EURC",
    name: "Euro Coin",
    chainId: ARC_TESTNET.chainId,
    address: ARC_TESTNET.eurc?.address ?? "0x89B50855Aa3bE2F677cD6303Cec089B5F319D72a",
    decimals: ARC_TESTNET.eurc?.decimals ?? 6,
  },
  { providerKey: "CIRBTC", symbol: "cirBTC", name: "Circle Wrapped BTC", chainId: ARC_TESTNET.chainId, address: "0xf0C4a4CE82A5746AbAAd9425360Ab04fbBA432BF", decimals: 8 },
]

export const SWAP_ASSET_UNSUPPORTED_MESSAGE = "Swap not supported for this asset"

const isHexAddress = (value: string) => /^0x[0-9a-fA-F]{40}$/.test(value)

/** Canonical key: `${chainId}:${lowercase address}`. */
export function swapAssetKey(ref: Pick<SwapAssetRef, "chainId" | "address">) {
  return `${ref.chainId}:${ref.address.toLowerCase()}`
}

/**
 * The trusted entry for exactly this chainId + contract, or null. A token with
 * a trusted symbol but a different contract is NOT trusted.
 */
export function trustedSwapAsset(ref: Pick<SwapAssetRef, "chainId" | "address"> | null | undefined): TrustedSwapAsset | null {
  if (!ref || !Number.isInteger(ref.chainId) || typeof ref.address !== "string" || !isHexAddress(ref.address)) return null
  const key = swapAssetKey(ref)
  return TRUSTED_SWAP_ASSETS.find((asset) => swapAssetKey(asset) === key) ?? null
}

/** Whether the existing trusted providers can quote this canonical asset. */
export function swapSupported(ref: Pick<SwapAssetRef, "chainId" | "address"> | null | undefined) {
  return trustedSwapAsset(ref) != null
}
