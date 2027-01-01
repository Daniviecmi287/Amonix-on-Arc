import type { AgentCapital } from "@/lib/agent/execution/types"

/**
 * How much more can be allocated to strategies, split by what limits it. The authoritative claim (`setAllocation`) is one
 * atomic comparison:
 *
 *   Σ strategy allocations ≤ min(funded + invested, policy ceiling)
 *
 * so there are two independent limits, and `unallocated` is the smaller headroom:
 *   fundsRoom  = funded + invested − Σ allocations   (limited by Agent Capital in the Agent Wallet)
 *   policyRoom = policy ceiling    − Σ allocations   (limited by the Agent policy)
 *
 * The status view publishes all three from this one function, so the UI can say WHICH limit blocks a Start without redoing any
 * financial arithmetic of its own. The claim itself is unchanged and stays the only thing that grants an allocation.
 */
export function allocationRoom(capital: Pick<AgentCapital, "fundedUsdc" | "investedUsdc" | "allocatedUsdc" | "strategyAllocatedUsdc">) {
  // Rounded DOWN to the cent: the UI, Start eligibility and every "available" figure use these numbers, and a value rounded
  // up (e.g. 1.7546 → 1.76) would show capital the claim then refuses. A claim of the shown amount always fits.
  const floor2 = (value: number) => Math.floor(value * 100 + 1e-6) / 100
  const fundsRoomUsdc = floor2(Math.max(0, capital.fundedUsdc + capital.investedUsdc - capital.strategyAllocatedUsdc))
  const policyRoomUsdc = floor2(Math.max(0, capital.allocatedUsdc - capital.strategyAllocatedUsdc))
  return { fundsRoomUsdc, policyRoomUsdc, unallocatedUsdc: Math.min(fundsRoomUsdc, policyRoomUsdc) }
}
