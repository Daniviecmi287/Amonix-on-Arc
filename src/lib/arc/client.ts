import { createPublicClient, defineChain, http, type PublicClient } from "viem"
import { getActiveNetwork } from "./network"

const RPC_TIMEOUT_MS = 12_000

const network = getActiveNetwork()

/** Viem chain definition for the active Arc network. Read-only — no signer. */
export const arcChain = defineChain({
  id: network.chainId,
  name: network.displayName,
  nativeCurrency: network.nativeCurrency,
  rpcUrls: {
    default: {
      http: [network.rpcUrl],
      ...(network.wsUrl ? { webSocket: [network.wsUrl] } : {}),
    },
  },
  blockExplorers: {
    default: { name: `${network.displayName} Explorer`, url: network.explorerUrl },
  },
  testnet: network.id === "testnet",
})

let client: PublicClient | null = null

/**
 * Shared read-only public client for Arc Testnet.
 * No wallet client, private key, or transaction methods are exposed.
 */
export function getArcPublicClient(): PublicClient {
  if (!client) {
    client = createPublicClient({
      chain: arcChain,
      transport: http(network.rpcUrl, { timeout: RPC_TIMEOUT_MS }),
    })
  }
  return client
}
