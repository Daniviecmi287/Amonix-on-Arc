/**
 * Central Arc network configuration.
 * Values are taken from official Arc Docs (RPC endpoints + Connect to Arc +
 * contract addresses). Do not copy chain IDs or RPCs from model memory.
 *
 * Active target: Arc Testnet. Mainnet is documented only — do not activate it
 * without an explicit product decision.
 */

export type ArcNetworkId = "testnet" | "mainnet"

export type ArcNativeCurrency = {
  name: string
  symbol: string
  decimals: number
}

export type ArcTokenRef = {
  address: `0x${string}`
  decimals: number
}

export type ArcNetwork = {
  id: ArcNetworkId
  displayName: string
  appKitChain: "Arc_Testnet" | "Arc"
  chainId: number
  rpcUrl: string
  wsUrl?: string
  explorerUrl: string
  nativeCurrency: ArcNativeCurrency
  usdcErc20: ArcTokenRef
  eurc?: ArcTokenRef
  faucetUrl?: string
}

/** Official Arc Testnet parameters. */
export const ARC_TESTNET: ArcNetwork = {
  id: "testnet",
  displayName: "Arc Testnet",
  appKitChain: "Arc_Testnet",
  chainId: 5042002,
  rpcUrl: "https://rpc.testnet.arc.io",
  wsUrl: "wss://rpc.testnet.arc.io",
  explorerUrl: "https://explorer.testnet.arc.io",
  nativeCurrency: {
    name: "USDC",
    symbol: "USDC",
    decimals: 18,
  },
  usdcErc20: {
    address: "0x3600000000000000000000000000000000000000",
    decimals: 6,
  },
  eurc: {
    address: "0x89B50855Aa3bE2F677cD6303Cec089B5F319D72a",
    decimals: 6,
  },
  faucetUrl: "https://faucet.circle.com",
}

/** Official Arc Mainnet parameters — not the active AMONIX network. */
export const ARC_MAINNET: ArcNetwork = {
  id: "mainnet",
  displayName: "Arc",
  appKitChain: "Arc",
  chainId: 5042,
  rpcUrl: "https://rpc.mainnet.arc.io",
  explorerUrl: "https://explorer.arc.io",
  nativeCurrency: {
    name: "USDC",
    symbol: "USDC",
    decimals: 18,
  },
  usdcErc20: {
    address: "0x3600000000000000000000000000000000000000",
    decimals: 6,
  },
}

export function getActiveNetwork(): ArcNetwork {
  return ARC_TESTNET
}

export function isOfficialUsdcErc20(address: string): boolean {
  return address.toLowerCase() === getActiveNetwork().usdcErc20.address.toLowerCase()
}

export function isOfficialEurc(address: string): boolean {
  const eurc = getActiveNetwork().eurc
  return Boolean(eurc && address.toLowerCase() === eurc.address.toLowerCase())
}
