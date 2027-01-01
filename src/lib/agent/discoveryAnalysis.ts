import type { ProposalView } from "@/lib/agent/engine/strategyRuns"
import type { AgentActivity } from "@/lib/agent/types"

/**
 * The stored analysis behind one Discovery card. Resolved only by the proposal's own id and the decision event id it
 * recorded when it was created (`proposal.eventId`), never by pair, market, position or display text: two cirBTC / USDC
 * cards (two pools or two strategies) each open their own record.
 *
 * - "available": the PROPOSED decision event that created this proposal is still in the account's activity record, and it
 *   describes the same market. Its provenance (facts, score, filters, policy checks) is the analysis.
 * - "expired": the proposal is still listed, but its decision event is no longer retained (the activity record keeps the
 *   newest entries only) or doesn't match it. Nothing is reconstructed or invented.
 * - "missing": no proposal with that id (dismissed or replaced meanwhile).
 *
 * Read-only: resolving never changes the account, the focus strategy, a policy or Live.
 */
export type DiscoveryAnalysis =
  | { status: "available"; proposal: ProposalView; event: AgentActivity }
  | { status: "expired"; proposal: ProposalView }
  | { status: "missing" }

export const DISCOVERY_ANALYSIS_EXPIRED = "Analysis is no longer available for this discovery opportunity."

export function resolveDiscoveryAnalysis(
  proposals: readonly ProposalView[],
  activity: readonly AgentActivity[],
  proposalId: string | null
): DiscoveryAnalysis | null {
  if (!proposalId) return null
  const proposal = proposals.find((item) => item.id === proposalId)
  if (!proposal) return { status: "missing" }
  const event = proposal.eventId ? activity.find((item) => item.id === proposal.eventId) : undefined
  const sameRecord =
    event != null
    && event.kind === "PROPOSED"
    && (event.provenance?.marketId == null || event.provenance.marketId === proposal.marketId)
    && (event.strategyId == null || event.strategyId === proposal.strategyId)
  return sameRecord ? { status: "available", proposal, event } : { status: "expired", proposal }
}
