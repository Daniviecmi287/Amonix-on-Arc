import { getArcPublicClient } from "./client"
import { ArcReadError, toArcReadError } from "./errors"
import { getActiveNetwork } from "./network"

export type ArcConnectionHealth = {
  ok: boolean
  displayName: string
  expectedChainId: number
  chainId: number | null
  blockNumber: bigint | null
  error?: { userMessage: string; technicalMessage: string; code: string }
}

export async function getArcConnectionHealth(): Promise<ArcConnectionHealth> {
  const network = getActiveNetwork()
  const base = {
    displayName: network.displayName,
    expectedChainId: network.chainId,
  }

  try {
    const client = getArcPublicClient()
    const [chainId, blockNumber] = await Promise.all([client.getChainId(), client.getBlockNumber()])
    const ok = chainId === network.chainId
    if (!ok) {
      const mismatch = new ArcReadError(
        "rpc_unavailable",
        `Connected to unexpected chain ${chainId}.`,
        `expected ${network.chainId}, got ${chainId}`
      )
      return {
        ...base,
        ok: false,
        chainId,
        blockNumber,
        error: {
          userMessage: mismatch.userMessage,
          technicalMessage: mismatch.technicalMessage,
          code: mismatch.code,
        },
      }
    }
    return { ...base, ok: true, chainId, blockNumber }
  } catch (error) {
    const mapped = toArcReadError(error, "rpc_unavailable")
    return {
      ...base,
      ok: false,
      chainId: null,
      blockNumber: null,
      error: {
        userMessage: mapped.userMessage,
        technicalMessage: mapped.technicalMessage,
        code: mapped.code,
      },
    }
  }
}
