/**
 * Swap page preselection from the URL. Pure.
 *
 * Two contracts, never mixed:
 *
 *  - Exact (`fromAsset` / `toAsset`): a canonical asset key `<chainId>:<contract>` (swapAssetKey). The page selects ONLY the
 *    wallet token whose contract is that trusted Arc Testnet Swap asset. A key that isn't a trusted Swap asset, or a token that
 *    isn't in the list, selects nothing: there is no fallback to a symbol or to the legacy parameters. Used by the Agent
 *    manual-test action so a same-symbol imported or look-alike token can never be preselected.
 *  - Legacy (`from` / `to`): the existing links. A token id, or a bare symbol that only preselects a non-imported asset.
 *    Unchanged.
 *
 * Preselection only picks tokens. It never sets an amount and never submits anything.
 */
import { swapAssetKey, trustedSwapAsset, type TrustedSwapAsset } from "@/lib/swap/assets"

export const SWAP_FROM_ASSET_PARAM = "fromAsset"
export const SWAP_TO_ASSET_PARAM = "toAsset"

type PreselectToken = { id: string; symbol: string; imported?: boolean; contractAddress?: string | null }
export type SwapPreselectParams = { from: string | null; to: string | null; fromAsset: string | null; toAsset: string | null }

/** The URL value for an exact trusted asset: its canonical key. */
export const trustedAssetParam = (asset: Pick<TrustedSwapAsset, "chainId" | "address">) => swapAssetKey(asset)

/** The trusted Swap asset a canonical key names, or null (malformed, another chain, or not a trusted Swap asset). */
export function parseTrustedAssetParam(value: string | null | undefined): TrustedSwapAsset | null {
  const match = typeof value === "string" ? /^(\d+):(0x[0-9a-fA-F]{40})$/.exec(value) : null
  return match ? trustedSwapAsset({ chainId: Number(match[1]), address: match[2] }) : null
}

function exact<T extends PreselectToken>(tokens: readonly T[], value: string | null): T | undefined {
  const trusted = parseTrustedAssetParam(value)
  if (!trusted) return undefined
  return tokens.find((token) => token.contractAddress != null && swapAssetKey({ chainId: trusted.chainId, address: token.contractAddress }) === swapAssetKey(trusted))
}

function legacy<T extends PreselectToken>(tokens: readonly T[], value: string | null): T | undefined {
  return value ? tokens.find((token) => token.id === value) ?? tokens.find((token) => !token.imported && token.symbol === value) : undefined
}

/** The tokens the URL asks to preselect. Exact parameters win outright: when either is present the legacy ones are ignored. */
export function resolveSwapPreselect<T extends PreselectToken>(params: SwapPreselectParams, tokens: readonly T[]): { from: T | undefined; to: T | undefined } {
  if (params.fromAsset || params.toAsset) return { from: exact(tokens, params.fromAsset), to: exact(tokens, params.toAsset) }
  return { from: legacy(tokens, params.from), to: legacy(tokens, params.to) }
}
