import { isHash, type Hash, type Transaction, type TransactionReceipt } from "viem"
import { getArcPublicClient } from "./client"
import { ArcReadError, toArcReadError } from "./errors"

/**
 * Real Arc receipt / transaction fields available from public RPC
 * (`eth_getTransactionByHash`, `eth_getTransactionReceipt`):
 *
 * Transaction
 * - hash, from, to, value (native USDC, 18 decimals), nonce
 * - input, gas, maxFeePerGas, maxPriorityFeePerGas, gasPrice
 * - blockNumber, blockHash (null while pending)
 *
 * Receipt
 * - status: 1 success / 0 revert. On Arc this is final — no confirmation window.
 * - transactionHash, from, to, contractAddress (contract creates)
 * - blockNumber, blockHash, transactionIndex
 * - gasUsed, effectiveGasPrice, cumulativeGasUsed
 * - logs / logsBloom — USDC ERC-20 transfer() emits both a 6-dec ERC-20
 *   Transfer and an 18-dec system-emitter Transfer. Do not double-count.
 * - Gas deductions do not emit Transfer events.
 *
 * Not present onchain: AMONIX Reference, purpose, Split Bill title, payee nickname.
 * Do not wire this into mock receipts yet.
 *
 * Lookup is by transaction hash only. This helper does not filter by wallet
 * and must not be given a mock display address. When a caller later checks
 * from/to, that address has to be the session Arc SCA.
 */
export type ArcTransactionLookup = {
  hash: Hash
  transaction: Transaction | null
  receipt: TransactionReceipt | null
}

export async function getArcTransaction(txHash: string): Promise<ArcTransactionLookup> {
  if (!isHash(txHash)) {
    throw new ArcReadError("invalid_address", "Enter a valid transaction hash.", `not a hash: ${txHash}`)
  }

  try {
    const client = getArcPublicClient()
    const [transaction, receipt] = await Promise.all([
      client.getTransaction({ hash: txHash }).catch(() => null),
      client.getTransactionReceipt({ hash: txHash }).catch(() => null),
    ])

    if (!transaction && !receipt) {
      throw new ArcReadError("not_found", "No transaction found for this hash.", txHash)
    }

    return { hash: txHash, transaction, receipt }
  } catch (error) {
    throw toArcReadError(error, "not_found")
  }
}
