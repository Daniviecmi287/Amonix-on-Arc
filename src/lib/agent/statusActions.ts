/**
 * Which Agent actions an evaluated market offers in Agent status, by strategy mode and what already exists for that
 * strategy + market. Pure; the UI only renders this.
 *
 * - Observe: analysis only, never an Agent action.
 * - Copilot: an existing proposal for this exact strategy + market id → View proposal (opened, never recreated). There is no
 *   "Create proposal" here: proposals are created only by the Live cycle (server-side, re-evaluated against policy, capital,
 *   route and limits, deduped by idempotency key), and Agent status evaluates Arc Mainnet discovery data.
 * - Autopilot: no manual Agent action ever (the Live runtime decides). Live positions carry no market id that could match a
 *   discovery market exactly, so Agent status never links one by pair name or symbol.
 * "Swap on Testnet" (Main Wallet, Arc Testnet) is independent of all of these and never Agent execution.
 */
import type { AgentMode } from "@/lib/agent/types"
export type StatusActionInput = {
  mode: AgentMode
  /** The focused strategy already has a proposal for this exact market id. */
  hasProposal: boolean
}
export type StatusActions = { viewProposal: boolean }
export function statusActions(input: StatusActionInput): StatusActions {
  return { viewProposal: input.mode === "copilot" && input.hasProposal }
}
