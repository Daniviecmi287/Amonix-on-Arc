/**
 * "Swap on Testnet": the user trades from their Main Wallet through the existing Swap flow. Never an Agent action: it does not
 * use Agent Capital, a strategy allocation, a proposal or any Agent execution, and it never submits anything by itself
 * (Swap's own Review / authorization / confirmation still apply). Pure.
 *
 * The Swap flow is Arc Testnet. Agent discovery is Arc Mainnet. For a Mainnet market the action is an explicit network
 * translation for manual testing, resolved in three deterministic steps and never by symbol or by searching:
 *
 *   Mainnet chainId + contract  ->  canonical AMONIX asset (portfolio/assetRegistry, confirmed by the Agent's own registry,
 *   engine/assets)  ->  that asset's Arc Testnet deployment (same registry)  ->  trusted Swap asset (swap/assets: the contracts
 *   the Swap providers quote).
 *
 * Both sides must resolve, to two different assets. Anything else (WETH has no trusted Swap asset, an unknown token, a token
 * that only shares a symbol) has no route. The Discovery data itself stays Arc Mainnet: only this action maps to Testnet.
 */
import { swapAssetKey, trustedSwapAsset, type TrustedSwapAsset } from "@/lib/swap/assets"
import { SWAP_FROM_ASSET_PARAM, SWAP_TO_ASSET_PARAM, trustedAssetParam } from "@/lib/swap/preselect"
import { ARC_MAINNET_CHAIN_ID, ARC_TESTNET_CHAIN_ID, CANONICAL_ASSETS, canonicalAssetFor } from "@/lib/portfolio/assetRegistry"
import { canonicalSymbolFor } from "@/lib/agent/engine/assets"
import type { NormalizedMarket } from "@/lib/agent/market/types"

export const MANUAL_SWAP_LABEL = "Swap on Testnet"
export const MANUAL_SWAP_UNSUPPORTED = "No supported Arc Testnet equivalent is available for this market yet."
/** Shown beside an available action on an Arc Mainnet market. */
export const MANUAL_SWAP_NOTE = "Uses the Arc Testnet equivalent of this Mainnet market, from your Main Wallet. The Agent does not execute this market."
/** Shown beside an available action on a market that is already on Arc Testnet. */
export const MANUAL_SWAP_NOTE_TESTNET = "Opens Arc Testnet Swap from your Main Wallet."
export type ManualSwapRoute =
  | {
      supported: true
      href: string
      /** Arc Testnet Swap symbols (display, from the trusted Swap assets). */
      from: string
      to: string
      /** The exact trusted Arc Testnet contracts. */
      fromAddress: string
      toAddress: string
      /** True when the market is on Arc Mainnet and the action uses its Arc Testnet equivalent. */
      translated: boolean
    }
  | { supported: false; reason: string }
type MarketRef = Pick<NormalizedMarket, "network" | "chainId" | "base" | "quote">

export const manualSwapNote = (route: ManualSwapRoute) => (route.supported ? (route.translated ? MANUAL_SWAP_NOTE : MANUAL_SWAP_NOTE_TESTNET) : route.reason)

/**
 * The trusted Arc Testnet Swap asset that is the same canonical asset as this token, or null.
 * Arc Testnet tokens resolve to themselves (by chainId + contract). Arc Mainnet tokens resolve through the canonical registry.
 */
export function testnetEquivalent(chainId: number, address: string | null | undefined): TrustedSwapAsset | null {
  if (!address) return null
  if (chainId === ARC_TESTNET_CHAIN_ID) return trustedSwapAsset({ chainId, address })
  if (chainId !== ARC_MAINNET_CHAIN_ID) return null
  const key = canonicalAssetFor(chainId, address)
  if (!key) return null
  const asset = CANONICAL_ASSETS[key]
  // The Agent's own registry must name the same asset for this contract: two independent sources agree, or there is no mapping.
  const agentSymbol = canonicalSymbolFor({ address, symbol: "", name: null }, chainId)
  if (agentSymbol == null || agentSymbol.toLowerCase() !== asset.symbol.toLowerCase()) return null
  const deployment = asset.deployments[ARC_TESTNET_CHAIN_ID]
  if (!deployment) return null
  const trusted = trustedSwapAsset({ chainId: ARC_TESTNET_CHAIN_ID, address: deployment.contract })
  // The Swap's trusted asset must be this same canonical asset, not merely a neighbouring one.
  return trusted && trusted.providerKey === key ? trusted : null
}

export function manualSwapRoute(market: MarketRef | null | undefined): ManualSwapRoute {
  const none: ManualSwapRoute = { supported: false, reason: MANUAL_SWAP_UNSUPPORTED }
  if (!market) return none
  // Network and chain must agree: "arc" is Mainnet (5042), "arc-testnet" is Testnet (5042002). Anything else has no route.
  const translated = market.network === "arc" && market.chainId === ARC_MAINNET_CHAIN_ID
  const direct = market.network === "arc-testnet" && market.chainId === ARC_TESTNET_CHAIN_ID
  if (!translated && !direct) return none
  const base = testnetEquivalent(market.chainId, market.base.address)
  const quote = testnetEquivalent(market.chainId, market.quote.address)
  // Both sides trusted by the Swap providers, and two different assets (the Swap quotes any such pair).
  if (!base || !quote || swapAssetKey(base) === swapAssetKey(quote)) return none
  // Direction: the action is a BUY of the discovered base asset with its quote asset, so Swap opens quote -> base
  // (cirBTC / USDC opens USDC -> cirBTC, EURC / USDC opens USDC -> EURC). It follows the market's base / quote, never a symbol.
  // The URL carries the exact trusted Testnet asset keys (chainId:contract), so Swap selects those contracts and nothing that
  // merely shares a symbol. Tokens only: no amount, nothing submitted.
  return {
    supported: true,
    href: `/app/swap?${SWAP_FROM_ASSET_PARAM}=${encodeURIComponent(trustedAssetParam(quote))}&${SWAP_TO_ASSET_PARAM}=${encodeURIComponent(trustedAssetParam(base))}`,
    from: quote.symbol,
    to: base.symbol,
    fromAddress: quote.address,
    toAddress: base.address,
    translated,
  }
}
