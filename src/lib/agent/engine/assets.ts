import type { MarketToken } from "@/lib/agent/market/types"

/**
 * Canonical assets the Agent can be restricted to, per chain.
 *
 * Symbols from market providers are untrusted and collide (two different
 * tokens can both call themselves "USDC"), so allow-lists match on chainId +
 * contract address. A token on one chain is never treated as the "same"
 * asset as a token on another chain because it shares a symbol.
 *
 * Arc Mainnet (5042): USDC 0x3600… matches `ARC_MAINNET.usdcErc20`; address(0)
 * is native USDC as used by Uniswap v4. The other addresses were observed from
 * the market provider together with their CoinGecko ids.
 * Arc Testnet (5042002): addresses from `ARC_TESTNET` and the verified pools.
 */
const ARC_MAINNET_CHAIN = 5042
const ARC_TESTNET_CHAIN = 5042002

export const CANONICAL_ASSETS_BY_CHAIN: Record<number, Record<string, { addresses: string[]; stable: boolean }>> = {
  [ARC_MAINNET_CHAIN]: {
    USDC: {
      addresses: ["0x3600000000000000000000000000000000000000", "0x0000000000000000000000000000000000000000"],
      stable: true,
    },
    EURC: { addresses: ["0xbef5f6d51cb62b58e6a8f77868681825c6fe21c1"], stable: true },
    cirBTC: { addresses: ["0x171a4217b86a807a64eb94757db6849fb4bdbaa0"], stable: false },
    WETH: { addresses: ["0x128cc466b61f542da60c70e3aa11c10e19b84edb"], stable: false },
  },
  [ARC_TESTNET_CHAIN]: {
    USDC: { addresses: ["0x3600000000000000000000000000000000000000"], stable: true },
    EURC: { addresses: ["0x89b50855aa3be2f677cd6303cec089b5f319d72a"], stable: true },
    cirBTC: { addresses: ["0xf0c4a4ce82a5746abaad9425360ab04fbba432bf"], stable: false },
  },
}

/** Arc Mainnet canonical assets (Practice market data). Kept for existing callers. */
export const CANONICAL_ASSETS = CANONICAL_ASSETS_BY_CHAIN[ARC_MAINNET_CHAIN]

export function canonicalSymbolFor(token: MarketToken, chainId: number = ARC_MAINNET_CHAIN): string | null {
  if (!token.address) return null
  const address = token.address.toLowerCase()
  for (const [symbol, asset] of Object.entries(CANONICAL_ASSETS_BY_CHAIN[chainId] ?? {})) {
    if (asset.addresses.includes(address)) return symbol
  }
  return null
}

/** True when the token *claims* a canonical symbol but its address is not that asset on this chain. */
export function isSymbolImpersonation(token: MarketToken, chainId: number = ARC_MAINNET_CHAIN) {
  const assets = CANONICAL_ASSETS_BY_CHAIN[chainId] ?? {}
  const claimed = Object.keys(assets).find((symbol) => symbol.toLowerCase() === token.symbol.toLowerCase())
  return claimed != null && canonicalSymbolFor(token, chainId) !== claimed
}

export function isStableAsset(symbol: string | null, chainId: number = ARC_MAINNET_CHAIN) {
  return symbol != null && CANONICAL_ASSETS_BY_CHAIN[chainId]?.[symbol]?.stable === true
}
