import { getAddress, isAddress } from "viem"
import type { WalletProvisioningStatus } from "@/lib/types/identity"

/**
 * Address used for Arc reads. Only an ACTIVE persisted SCA counts.
 * Mock display addresses must never be passed here as a fallback.
 */
export function activeArcScaAddress(
  status: WalletProvisioningStatus | null | undefined,
  address: string | null | undefined
): `0x${string}` | null {
  if (status !== "ACTIVE" || !address || !isAddress(address)) return null
  return getAddress(address)
}
