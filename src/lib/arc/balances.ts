import { formatUnits, isAddress, type Address } from "viem"
import { getArcPublicClient } from "./client"
import { ArcReadError, toArcReadError } from "./errors"
import { getActiveNetwork } from "./network"

export type ArcNativeBalance = {
  address: Address
  wei: bigint
  formatted: string
  decimals: number
  symbol: string
}

export async function getNativeBalance(address: string): Promise<ArcNativeBalance> {
  if (!isAddress(address)) {
    throw new ArcReadError("invalid_address", "Enter a valid wallet address.", `not an address: ${address}`)
  }

  const network = getActiveNetwork()
  try {
    const wei = await getArcPublicClient().getBalance({ address })
    return {
      address,
      wei,
      formatted: formatUnits(wei, network.nativeCurrency.decimals),
      decimals: network.nativeCurrency.decimals,
      symbol: network.nativeCurrency.symbol,
    }
  } catch (error) {
    throw toArcReadError(error)
  }
}
