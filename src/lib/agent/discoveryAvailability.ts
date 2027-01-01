/**
 * Discovery candidates are analysis only. The Agent's market evaluation in this browser reads Arc Mainnet discovery data
 * (read-only, `network: "arc"`); Live executes only Arc Testnet venue pools, and a real Live proposal is created only by the
 * server's Live cycle and approved in Live → Awaiting your approval. So a candidate here is never an executable proposal,
 * whatever its checks say. Pure.
 */
import type { MarketNetworkId } from "@/lib/agent/market/types"

export type ExecutionAvailability = { executable: false; badge: string; execution: string; route: string; readiness: string }

export const DISCOVERY_ONLY_BADGE = "Discovery only · Arc Mainnet"
export const NOT_EXECUTABLE = "Not executable by the Agent on this network"

export function executionAvailability(network: MarketNetworkId | string | undefined): ExecutionAvailability {
  if (network === "arc-testnet") {
    return {
      executable: false,
      badge: "Analysis only · Arc Testnet",
      execution: "Not executable from this analysis",
      route: "Live checks the route when its own cycle proposes this market",
      readiness: "Analysis only. Live proposals for Arc Testnet pools appear in Live → Awaiting your approval, with their own policy, route and execution checks.",
    }
  }
  return {
    executable: false,
    badge: DISCOVERY_ONLY_BADGE,
    execution: NOT_EXECUTABLE,
    route: "No Agent route or adapter on Arc Mainnet",
    readiness: "Found in Arc Mainnet discovery, so it never executes. Live trades only Arc Testnet pools; a Live proposal appears in Live → Awaiting your approval.",
  }
}
