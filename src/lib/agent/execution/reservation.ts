/**
 * AMONIX Agent Capital Reservation.
 *
 * Atomic capital reservation prevents concurrent executions from seeing the
 * same available capital. Reservations are created before execution and
 * released on failure or consumed on success.
 */

import { generateId } from "@/lib/utils/id"
import type {
  CapitalReservation,
  ReservationStatus,
  AgentCapital,
} from "@/lib/agent/execution/types"

/**
 * Attempt to reserve capital for an execution. Returns the reservation if
 * successful, null if insufficient available capital.
 *
 * This is a pure function for testability. Actual persistence uses the
 * atomic database operation in the server module.
 */
export function attemptReservation(
  capital: AgentCapital,
  amountUsdc: number,
  executionId: string,
  nowMs: number
): { capital: AgentCapital; reservation: CapitalReservation } | null {
  // Same guards as the stores: spendable USDC, and the policy allocation caps invested + reserved.
  if (capital.availableUsdc < amountUsdc) return null
  if (capital.investedUsdc + capital.reservedUsdc + amountUsdc > capital.allocatedUsdc + 1e-9) return null

  const reservation: CapitalReservation = {
    id: generateId("rsv"),
    userId: capital.userId,
    executionId,
    strategyId: null,
    amountUsdc,
    status: "pending",
    createdAt: new Date(nowMs).toISOString(),
    releasedAt: null,
  }

  const updatedCapital: AgentCapital = {
    ...capital,
    availableUsdc: capital.availableUsdc - amountUsdc,
    reservedUsdc: capital.reservedUsdc + amountUsdc,
    updatedAt: new Date(nowMs).toISOString(),
  }

  return { capital: updatedCapital, reservation }
}

/**
 * Release a reservation (failure/cancellation path).
 */
export function releaseReservation(
  capital: AgentCapital,
  reservation: CapitalReservation,
  nowMs: number
): { capital: AgentCapital; reservation: CapitalReservation } {
  const updatedReservation: CapitalReservation = {
    ...reservation,
    status: "released" as ReservationStatus,
    releasedAt: new Date(nowMs).toISOString(),
  }

  const updatedCapital: AgentCapital = {
    ...capital,
    availableUsdc: capital.availableUsdc + reservation.amountUsdc,
    reservedUsdc: Math.max(0, capital.reservedUsdc - reservation.amountUsdc),
    updatedAt: new Date(nowMs).toISOString(),
  }

  return { capital: updatedCapital, reservation: updatedReservation }
}

/**
 * Consume a reservation with the SETTLED spend. The USDC left the wallet, so
 * funded drops by the actual spend; any unspent part of the reservation
 * becomes available again. Invested grows by the actual spend.
 */
export function consumeReservation(
  capital: AgentCapital,
  reservation: CapitalReservation,
  actualAmountUsdc: number,
  nowMs: number
): { capital: AgentCapital; reservation: CapitalReservation } {
  const updatedReservation: CapitalReservation = {
    ...reservation,
    status: "consumed" as ReservationStatus,
    releasedAt: new Date(nowMs).toISOString(),
  }

  const fundedUsdc = Math.max(0, capital.fundedUsdc - actualAmountUsdc)
  const reservedUsdc = Math.max(0, capital.reservedUsdc - reservation.amountUsdc)
  const updatedCapital: AgentCapital = {
    ...capital,
    fundedUsdc,
    availableUsdc: Math.max(0, fundedUsdc - reservedUsdc),
    reservedUsdc,
    investedUsdc: capital.investedUsdc + actualAmountUsdc,
    updatedAt: new Date(nowMs).toISOString(),
  }

  return { capital: updatedCapital, reservation: updatedReservation }
}

/**
 * Calculate capital state from an empty capital and a list of reservations.
 * Used for consistency checks.
 */
export function recomputeCapital(
  userId: string,
  allocatedUsdc: number,
  reservations: CapitalReservation[],
  investedUsdc: number,
  realizedPnlUsdc: number,
  nowMs: number,
  /** On-chain USDC in the Agent Wallet. Defaults to the allocation. */
  fundedUsdc: number = allocatedUsdc
): AgentCapital {
  const pendingReserved = reservations
    .filter((r) => r.status === "pending")
    .reduce((sum, r) => sum + r.amountUsdc, 0)

  // Same formula the stores use: available = USDC held − reserved. The allocation caps reservations, not withdrawals.
  const availableUsdc = Math.max(0, fundedUsdc - pendingReserved)

  return {
    userId,
    allocatedUsdc,
    strategyAllocatedUsdc: 0,
    availableUsdc,
    reservedUsdc: pendingReserved,
    investedUsdc,
    realizedPnlUsdc,
    fundedUsdc,
    walletBalanceUsdc: null,
    lastSyncedAt: null,
    updatedAt: new Date(nowMs).toISOString(),
  }
}
