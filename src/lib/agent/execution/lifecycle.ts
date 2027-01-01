/**
 * AMONIX Agent Execution Lifecycle.
 *
 * State machine for execution records. Each transition is explicit and
 * validated. Persistence applies transitions with compare-and-set on the
 * previous state, so two workers can never both advance the same record.
 *
 * Happy path:
 *   PROPOSED → POLICY_CHECKED → (AUTO_APPROVED | APPROVAL_REQUIRED → APPROVED)
 *   → RESERVED → QUOTING → QUOTED → SUBMITTING → SUBMITTED → CONFIRMED → RECONCILED
 *
 * Unknown outcome:
 *   SUBMITTING | SUBMITTED → SETTLEMENT_UNKNOWN → (CONFIRMED | FAILED)   never retried
 */

import type { ExecutionState } from "@/lib/agent/execution/types"

const VALID_TRANSITIONS: Record<ExecutionState, ExecutionState[]> = {
  PROPOSED: ["POLICY_CHECKED", "BLOCKED"],
  POLICY_CHECKED: ["APPROVAL_REQUIRED", "AUTO_APPROVED", "BLOCKED"],
  APPROVAL_REQUIRED: ["APPROVED", "APPROVAL_DENIED", "CANCELLED"],
  // Policy is re-evaluated at approval/reservation time; it may have changed or expired.
  APPROVED: ["RESERVED", "BLOCKED", "CANCELLED"],
  AUTO_APPROVED: ["RESERVED", "BLOCKED", "CANCELLED"],
  RESERVED: ["QUOTING", "FAILED_PRE_SUBMISSION", "CANCELLED"],
  QUOTING: ["QUOTED", "QUOTE_REJECTED", "FAILED_PRE_SUBMISSION"],
  // BLOCKED from QUOTED = the pre-submission checkpoint failed.
  QUOTED: ["SUBMITTING", "QUOTE_EXPIRED", "QUOTE_REJECTED", "BLOCKED", "CANCELLED"],
  // FAILED_PRE_SUBMISSION only when the provider definitively rejected before accepting anything.
  SUBMITTING: ["SUBMITTED", "SETTLEMENT_UNKNOWN", "FAILED_PRE_SUBMISSION"],
  SUBMITTED: ["CONFIRMED", "FAILED", "SETTLEMENT_UNKNOWN"],
  SETTLEMENT_UNKNOWN: ["CONFIRMED", "FAILED"],
  CONFIRMED: ["RECONCILED"],
  RECONCILED: [],
  BLOCKED: [],
  APPROVAL_DENIED: [],
  QUOTE_EXPIRED: [],
  QUOTE_REJECTED: [],
  FAILED_PRE_SUBMISSION: [],
  FAILED: [],
  CANCELLED: [],
}

export const ALL_STATES = Object.keys(VALID_TRANSITIONS) as ExecutionState[]

/** States in which the reservation must stay held. */
const RESERVED_STATES: ReadonlySet<ExecutionState> = new Set([
  "RESERVED",
  "QUOTING",
  "QUOTED",
  "SUBMITTING",
  "SUBMITTED",
  "SETTLEMENT_UNKNOWN",
  "CONFIRMED",
])

const TERMINAL_STATES: ReadonlySet<ExecutionState> = new Set(
  ALL_STATES.filter((state) => VALID_TRANSITIONS[state].length === 0)
)

/** Ended without moving funds. Any reservation is released. */
const FAILURE_STATES: ReadonlySet<ExecutionState> = new Set([
  "BLOCKED",
  "APPROVAL_DENIED",
  "QUOTE_EXPIRED",
  "QUOTE_REJECTED",
  "FAILED_PRE_SUBMISSION",
  "FAILED",
  "CANCELLED",
])

/** Count toward trade limits: anything that may have reached the chain. */
export const COUNTED_STATES: readonly ExecutionState[] = [
  "SUBMITTING",
  "SUBMITTED",
  "SETTLEMENT_UNKNOWN",
  "CONFIRMED",
  "RECONCILED",
]

/** Non-terminal states. A market with one of these is "pending" and gets no new intent. */
export const OPEN_STATES: readonly ExecutionState[] = ALL_STATES.filter((state) => !TERMINAL_STATES.has(state))

export function isValidTransition(from: ExecutionState, to: ExecutionState): boolean {
  return VALID_TRANSITIONS[from]?.includes(to) ?? false
}

export function requiresReservedCapital(state: ExecutionState): boolean {
  return RESERVED_STATES.has(state)
}

export function isTerminalState(state: ExecutionState): boolean {
  return TERMINAL_STATES.has(state)
}

export function isFailureState(state: ExecutionState): boolean {
  return FAILURE_STATES.has(state)
}

/** Submitted (or possibly submitted) with no known outcome. Requires reconciliation; never retried. */
export function isUnknownSettlementState(state: ExecutionState): boolean {
  return state === "SETTLEMENT_UNKNOWN"
}

/** The user may cancel only before anything is sent to the provider. */
export function isCancellable(state: ExecutionState): boolean {
  return state === "APPROVAL_REQUIRED" || state === "APPROVED" || state === "AUTO_APPROVED" || state === "QUOTED"
}

export const STATE_LABEL: Record<ExecutionState, string> = {
  PROPOSED: "Proposed",
  POLICY_CHECKED: "Policy checked",
  APPROVAL_REQUIRED: "Approval required",
  APPROVED: "Approved",
  AUTO_APPROVED: "Auto-approved",
  RESERVED: "Capital reserved",
  QUOTING: "Getting quote",
  QUOTED: "Quoted",
  SUBMITTING: "Submitting",
  SUBMITTED: "Submitted",
  CONFIRMED: "Confirmed",
  RECONCILED: "Settled",
  BLOCKED: "Blocked",
  APPROVAL_DENIED: "Denied",
  QUOTE_EXPIRED: "Quote expired",
  QUOTE_REJECTED: "Quote rejected",
  FAILED_PRE_SUBMISSION: "Failed before submission",
  FAILED: "Failed",
  SETTLEMENT_UNKNOWN: "Settlement unknown",
  CANCELLED: "Cancelled",
}

export function stateLabel(state: ExecutionState): string {
  return STATE_LABEL[state] ?? state
}

/** Validate a transition; throws if invalid. */
export function transitionState(currentState: ExecutionState, targetState: ExecutionState): ExecutionState {
  if (!isValidTransition(currentState, targetState)) {
    throw new Error(
      `Invalid state transition: ${currentState} → ${targetState}. ` +
        `Valid transitions from ${currentState}: ${VALID_TRANSITIONS[currentState]?.join(", ") || "none"}`
    )
  }
  return targetState
}

export type StateAction =
  | "await_approval"
  | "reserve_capital"
  | "get_quote"
  | "execute"
  | "await_confirmation"
  | "reconcile"
  | "finalize"
  | "none"

/** What the runner does next for a record in this state. */
export function requiredAction(state: ExecutionState): StateAction {
  switch (state) {
    case "APPROVAL_REQUIRED":
      return "await_approval"
    case "APPROVED":
    case "AUTO_APPROVED":
      return "reserve_capital"
    case "RESERVED":
    case "QUOTING":
      return "get_quote"
    case "QUOTED":
    case "SUBMITTING":
      return "execute"
    case "SUBMITTED":
      return "await_confirmation"
    case "SETTLEMENT_UNKNOWN":
      return "reconcile"
    case "CONFIRMED":
      return "finalize"
    default:
      return "none"
  }
}
