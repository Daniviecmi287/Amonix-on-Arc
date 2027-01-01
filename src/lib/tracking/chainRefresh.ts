import { trackingNetworkById } from "./networks"
import { mergePortfolioChains } from "./normalize"
import type { TrackedChainPortfolio, TrackedPortfolio } from "./types"

export type ChainPhase = "pending" | "ok" | "failed"

export type ChainRefreshLedger = {
  generation: number
  requested: number[]
  phase: Map<number, ChainPhase>
  truncated: boolean
  updatedAt?: string
}

export type ChainApplyResult = {
  portfolio: TrackedPortfolio | null
  warning: boolean
  complete: boolean
  ignored: boolean
  preserved: boolean
}

export function beginChainRefresh(generation: number, chainIds: readonly number[]): ChainRefreshLedger {
  return {
    generation,
    requested: [...chainIds],
    phase: new Map(chainIds.map((chainId) => [chainId, "pending"])),
    truncated: false,
  }
}

function failedChain(chainId: number): TrackedChainPortfolio {
  return {
    chainId,
    name: trackingNetworkById(chainId)?.name ?? "Unsupported",
    status: "PROVIDER_UNAVAILABLE",
    balances: [],
    totalValueUsd: null,
    partialPricing: false,
  }
}

function unresolvedFailure(ledger: ChainRefreshLedger, prior: TrackedPortfolio | null) {
  return ledger.requested.some((chainId) => {
    const phase = ledger.phase.get(chainId)
    if (phase === "failed") return true
    if (phase !== "pending") return false
    const chain = prior?.chains.find((item) => item.chainId === chainId)
    return chain?.stale === true || (chain != null && chain.status !== "ok")
  })
}

function isComplete(ledger: ChainRefreshLedger) {
  return ledger.requested.every((chainId) => ledger.phase.get(chainId) === "ok")
}

/**
 * Record one chain for this refresh generation.
 * A later success does not erase an earlier failure, and an older generation is ignored.
 * Failed chains with a previous successful read keep those holdings and are marked stale.
 * A first-load failure is stored as unavailable, with no priced total.
 */
export function applyChainOutcome(
  ledger: ChainRefreshLedger,
  generation: number,
  prior: TrackedPortfolio | null,
  input: {
    chainId: number
    address: `0x${string}`
    failed?: boolean
    portfolio?: TrackedPortfolio | null
  },
): ChainApplyResult {
  if (generation !== ledger.generation || !ledger.requested.includes(input.chainId)) {
    return {
      portfolio: prior,
      warning: unresolvedFailure(ledger, prior),
      complete: isComplete(ledger),
      ignored: true,
      preserved: false,
    }
  }
  const incoming = input.portfolio?.chains.find((chain) => chain.chainId === input.chainId)
  const failed = input.failed === true || incoming == null || incoming.status !== "ok"
  ledger.phase.set(input.chainId, failed ? "failed" : "ok")
  if (input.portfolio?.truncated) ledger.truncated = true
  if (!failed && input.portfolio?.updatedAt) ledger.updatedAt = input.portfolio.updatedAt

  const previous = prior?.chains.find((chain) => chain.chainId === input.chainId)
  const preserved = failed && previous?.status === "ok"
  let chains: TrackedChainPortfolio[]
  if (!failed && incoming) {
    chains = mergePortfolioChains(prior?.chains ?? [], [{ ...incoming, stale: false }])
  } else if (preserved && previous) {
    chains = (prior?.chains ?? []).map((chain) => (chain.chainId === input.chainId ? { ...chain, stale: true } : chain))
  } else {
    const unavailable = incoming && incoming.status !== "ok" ? { ...incoming, totalValueUsd: null } : failedChain(input.chainId)
    chains = mergePortfolioChains(prior?.chains ?? [], [unavailable])
  }

  const complete = isComplete(ledger)
  return {
    portfolio: {
      address: prior?.address ?? input.portfolio?.address ?? input.address,
      scope: "Supported networks",
      chains,
      truncated: complete ? ledger.truncated : Boolean(prior?.truncated || ledger.truncated),
      updatedAt: complete ? (ledger.updatedAt ?? prior?.updatedAt) : prior?.updatedAt,
    },
    warning: unresolvedFailure(ledger, prior),
    complete,
    ignored: false,
    preserved,
  }
}
