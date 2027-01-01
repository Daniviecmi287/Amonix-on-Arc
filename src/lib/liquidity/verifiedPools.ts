/**
 * Verified Arc Testnet liquidity pools for the AMONIX UI.
 * Only add entries with real, verified factory / router / pair contracts.
 */

export type VerifiedLiquidityPool = {
  id: string
  label: string
  token0Symbol: string
  token1Symbol: string
  pairAddress: `0x${string}`
  routerAddress: `0x${string}`
  factoryAddress: `0x${string}`
  provider: string
  providerLabel: string
  network: "Arc Testnet"
  disclaimer: "community"
}

export const VERIFIED_LIQUIDITY_POOLS: readonly VerifiedLiquidityPool[] = [
  {
    id: "usdc-eurc-v2",
    label: "USDC / EURC",
    token0Symbol: "USDC",
    token1Symbol: "EURC",
    pairAddress: "0xb3685D16AAa06361ED28377b1319136650Fa9A13",
    routerAddress: "0xe27d5d256b370604f1ff060fb489c6a8e3f8a6d9",
    factoryAddress: "0x7483847d46db2920dd64efa676cf72dcf765814f",
    provider: "uniswap-v2-community",
    providerLabel: "Community Uniswap V2 style",
    network: "Arc Testnet",
    disclaimer: "community",
  },
  {
    id: "usdc-cirbtc-v2",
    label: "USDC / cirBTC",
    token0Symbol: "USDC",
    token1Symbol: "cirBTC",
    pairAddress: "0x3A393047298AB65a7425119750b6d1DEb9618Ed0",
    routerAddress: "0xe27d5d256b370604f1ff060fb489c6a8e3f8a6d9",
    factoryAddress: "0x7483847d46db2920dd64efa676cf72dcf765814f",
    provider: "uniswap-v2-community",
    providerLabel: "Community Uniswap V2 style",
    network: "Arc Testnet",
    disclaimer: "community",
  },
  {
    id: "eurc-cirbtc-v2",
    label: "EURC / cirBTC",
    token0Symbol: "EURC",
    token1Symbol: "cirBTC",
    pairAddress: "0x8710A0128E51E4302cFb343DF904b4a88D482552",
    routerAddress: "0xe27d5d256b370604f1ff060fb489c6a8e3f8a6d9",
    factoryAddress: "0x7483847d46db2920dd64efa676cf72dcf765814f",
    provider: "uniswap-v2-community",
    providerLabel: "Community Uniswap V2 style",
    network: "Arc Testnet",
    disclaimer: "community",
  },
] as const

export function verifiedPoolById(poolId: string): VerifiedLiquidityPool | undefined {
  return VERIFIED_LIQUIDITY_POOLS.find((pool) => pool.id === poolId)
}

export function defaultVerifiedPoolId() {
  return VERIFIED_LIQUIDITY_POOLS[0]?.id ?? ""
}
