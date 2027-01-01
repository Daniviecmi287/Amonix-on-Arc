import { erc20Abi, formatUnits, getAddress, isAddress, type Address } from "viem"
import { getArcPublicClient } from "./client"
import { ArcReadError, toArcReadError } from "./errors"
import { getActiveNetwork } from "./network"

/** EIP-7528 native-asset sentinel — not a token contract on Arc. */
const EIP7528_SENTINEL = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"

export type Erc20Metadata = {
  address: Address
  name: string
  symbol: string
  decimals: number
}

export type Erc20TokenRead = Erc20Metadata & {
  balanceRaw?: bigint
  balanceFormatted?: string
}

function assertEvmAddress(value: string): Address {
  if (!isAddress(value)) {
    throw new ArcReadError("invalid_address", "Enter a valid EVM contract address.", `not an address: ${value}`)
  }
  if (value.toLowerCase() === EIP7528_SENTINEL) {
    throw new ArcReadError(
      "invalid_contract",
      "This address is not a token contract on Arc.",
      "EIP-7528 native-asset sentinel"
    )
  }
  return getAddress(value)
}

async function requireContract(address: Address): Promise<void> {
  const code = await getArcPublicClient().getCode({ address })
  if (!code || code === "0x") {
    throw new ArcReadError("invalid_contract", "No contract found at this address.", `empty bytecode at ${address}`)
  }
}

async function readString(address: Address, functionName: "name" | "symbol"): Promise<string> {
  const value = await getArcPublicClient().readContract({
    address,
    abi: erc20Abi,
    functionName,
  })
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${functionName} returned empty`)
  }
  return value.trim()
}

export async function readErc20Metadata(contractAddress: string): Promise<Erc20Metadata> {
  const address = assertEvmAddress(contractAddress)
  try {
    await requireContract(address)
    const [name, symbol, decimals] = await Promise.all([
      readString(address, "name"),
      readString(address, "symbol"),
      getArcPublicClient().readContract({ address, abi: erc20Abi, functionName: "decimals" }),
    ])
    return { address, name, symbol, decimals: Number(decimals) }
  } catch (error) {
    if (error instanceof ArcReadError) throw error
    throw new ArcReadError(
      "not_erc20",
      "This contract isn't a readable ERC-20 token.",
      error instanceof Error ? error.message : String(error)
    )
  }
}

export async function getErc20Balance(contractAddress: string, walletAddress: string): Promise<bigint> {
  const token = assertEvmAddress(contractAddress)
  if (!isAddress(walletAddress)) {
    throw new ArcReadError("invalid_address", "Enter a valid wallet address.", `not an address: ${walletAddress}`)
  }
  try {
    return await getArcPublicClient().readContract({
      address: token,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [walletAddress],
    })
  } catch (error) {
    throw toArcReadError(error, "not_erc20")
  }
}

/**
 * Read ERC-20 metadata and, when a real Arc SCA is provided, balanceOf.
 * Omit the wallet when it is not ACTIVE — do not pass a mock display address.
 * Official guidance: use decimals() and prefer the ERC-20 interface for
 * application-level USDC (6 decimals). Native USDC is 18 decimals.
 */
export async function readErc20Token(
  contractAddress: string,
  walletAddress?: string
): Promise<Erc20TokenRead> {
  const metadata = await readErc20Metadata(contractAddress)
  if (!walletAddress || !isAddress(walletAddress)) return metadata

  try {
    const balanceRaw = await getErc20Balance(metadata.address, walletAddress)
    return {
      ...metadata,
      balanceRaw,
      balanceFormatted: formatUnits(balanceRaw, metadata.decimals),
    }
  } catch (error) {
    if (error instanceof ArcReadError && error.code === "timeout") throw error
    return metadata
  }
}

export function isKnownSeededStablecoin(contractAddress: string, symbols: string[]): boolean {
  const network = getActiveNetwork()
  return (
    contractAddress.toLowerCase() === network.usdcErc20.address.toLowerCase() && symbols.includes("USDC")
  )
}
