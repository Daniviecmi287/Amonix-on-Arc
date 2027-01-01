import { getActiveNetwork } from "./network"

function explorerBase(): string {
  return getActiveNetwork().explorerUrl.replace(/\/$/, "")
}

export function explorerAddressUrl(address: string): string {
  return `${explorerBase()}/address/${address}`
}

export function explorerTxUrl(txHash: string): string {
  return `${explorerBase()}/tx/${txHash}`
}

export function explorerBlockUrl(blockNumber: bigint | number | string): string {
  return `${explorerBase()}/block/${blockNumber.toString()}`
}
