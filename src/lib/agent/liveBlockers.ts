import { OPEN_STATES } from "@/lib/agent/execution/lifecycle"
import type { ExecutionState } from "@/lib/agent/execution/types"

/**
 * Live work that makes Archive unsafe for a strategy. Archive is organizational only: it must never hide
 * unresolved financial state. Pure and deterministic so it can be tested without the UI.
 */
export type LiveStrategyFacts = {
  /** Live status could still be loading. Until it is known, Archive is refused rather than guessed. */
  loading: boolean
  executions: { strategyId: string; state: ExecutionState }[]
  openPositions: { strategyId: string }[]
  strategies: { strategyId: string; reservedUsdc: number; investedUsdc: number; status?: "active" | "paused" | "stopped" }[]
}

export function liveBlockersFor(strategyId: string, facts: LiveStrategyFacts): { label: string }[] {
  const open = new Set<ExecutionState>(OPEN_STATES)
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`
  const executions = facts.executions.filter((item) => item.strategyId === strategyId && open.has(item.state)).length
  const positions = facts.openPositions.filter((item) => item.strategyId === strategyId).length
  const own = facts.strategies.find((item) => item.strategyId === strategyId)
  const out: { label: string }[] = []
  if (facts.loading && own) out.push({ label: "Live state is still loading" })
  // Stopped here but not in Live: Live would keep opening entries for an archived strategy. Stop it in Live first.
  if (own && own.status && own.status !== "stopped") out.push({ label: "Still running in Live" })
  if (executions) out.push({ label: `${plural(executions, "Live execution")} in progress` })
  if (positions) out.push({ label: `${plural(positions, "open Live position")}` })
  if (own && own.reservedUsdc > 0) out.push({ label: "Reserved Live capital pending settlement" })
  // Invested capital with no matching position in the list means the list is incomplete: still unresolved.
  if (own && own.investedUsdc > 0 && !positions) out.push({ label: "Invested Live capital not yet reconciled" })
  return out
}
