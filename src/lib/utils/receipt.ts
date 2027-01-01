import { getActiveNetwork } from "@/lib/arc"
import { hashToUnit } from "./address"

/** Display name of the active Arc network. AMONIX is the app name, not the network. */
export const NETWORK_LABEL = getActiveNetwork().displayName

export function formatNetworkLabel(network?: string): string {
  if (!network || network === "Arc" || network === "AMONIX Network") return NETWORK_LABEL
  return network
}

/** Deterministic mock network fee, mirroring the swap fee range so receipts stay consistent. */
export function getMockFeeUsd(seed: string): number {
  const fee = 0.01 + hashToUnit(`${seed}-fee`) * (0.05 - 0.01)
  return Math.round(fee * 100) / 100
}

/** A short, stable "AMONIX reference" derived from a record id — for receipt display only. */
export function formatReference(id: string): string {
  const compact = id.replace(/[^a-zA-Z0-9]/g, "").toUpperCase()
  return `AMX-${compact.slice(-8).padStart(8, "0")}`
}
