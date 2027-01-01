/**
 * Take-profit / stop-loss trigger logic for an open Live position. Pure: no store, no network, no clock.
 *
 * Shared by the full Live cycle and the Position Monitor, and shaped so a later event feed (WebSocket / on-chain events) can
 * call the same functions with its own `PriceTick`.
 *
 * LEVEL semantics: an open position is "triggered" whenever the price is AT or BEYOND its level. Nothing needs the exact
 * crossing tick, so a restart, a delayed poll, a gap or a first observation that is already beyond the level all trigger.
 * Re-firing is prevented by the exit's idempotency (key + position lock), never by edge detection.
 */
import type { ExitReason, LivePosition } from "@/lib/agent/execution/types"
import type { AgentMode } from "@/lib/agent/types"

/** The only position fields trigger detection needs. A store returns exactly these for the monitor. */
export type MonitoredPosition = Pick<LivePosition, "id" | "userId" | "strategyId" | "status" | "marketId" | "chainId" | "poolAddress" | "tokenAddress" | "entryPriceUsdc" | "takeProfitPct" | "stopLossPct">

/** One observed price of one market. Phase 1 source is "poll"; an event stream would use "websocket" / "event". */
export type PriceTick = {
  /** monitorMarketKey of the market. Never a ticker. */
  marketKey: string
  priceUsd: number
  observedAt: string
  source: "poll" | "websocket" | "event"
}

/** Canonical market identity: chain + the venue pool id (the engine's own marketId) + the token contract. */
export const monitorMarketKey = (position: Pick<LivePosition, "chainId" | "marketId" | "tokenAddress">) => `${position.chainId}:${position.marketId.toLowerCase()}:${position.tokenAddress.toLowerCase()}`

/** The venue pool a monitored position trades in (its own pool, else the pool id inside its market id). */
export const monitorPoolAddress = (position: Pick<MonitoredPosition, "poolAddress" | "marketId">) => (position.poolAddress ?? position.marketId.split(":").pop() ?? "").toLowerCase()

/** Relative tolerance of the level comparison: binary floats can't hold 110 = 100 × 1.10 exactly, and "exactly at the level" must count. */
const LEVEL_EPSILON = 1e-9
const usable = (value: number) => value > 0 && Number.isFinite(value)

/**
 * TP is checked before SL (they can't both hold). The level is the entry price moved by the percentage; AT the level counts.
 * An untrustworthy entry or current price never triggers.
 */
export function exitTriggerFor(position: Pick<LivePosition, "entryPriceUsdc" | "takeProfitPct" | "stopLossPct">, priceUsd: number): Extract<ExitReason, "take_profit" | "stop_loss"> | null {
  const entry = position.entryPriceUsdc
  if (!usable(entry) || !usable(priceUsd)) return null
  if (position.takeProfitPct != null && priceUsd >= entry * (1 + position.takeProfitPct / 100) * (1 - LEVEL_EPSILON)) return "take_profit"
  if (position.stopLossPct != null && priceUsd <= entry * (1 - position.stopLossPct / 100) * (1 + LEVEL_EPSILON)) return "stop_loss"
  return null
}

/** Trigger check of one position against one tick. Only an OPEN position of that market can trigger. */
export function evaluatePositionTrigger(position: MonitoredPosition, tick: Pick<PriceTick, "marketKey" | "priceUsd">) {
  if (position.status !== "open") return null
  if (monitorMarketKey(position) !== tick.marketKey) return null
  return exitTriggerFor(position, tick.priceUsd)
}

/**
 * How long one logical exit attempt stays one logical action, by the strategy's mode.
 * - Copilot: an approval request lives for the approval TTL (15 min, = APPROVAL_TTL_MS in engine.ts, asserted by the tests), so
 *   one approval is never re-asked inside it.
 * - Autopilot: nothing waits for the user, so a pre-submission failure may be retried quickly; 2 minutes bounds the writes a
 *   fast monitor can make for a position that stays beyond its level.
 * A submitted or unknown swap is never resent regardless (position lock + submission marker + provider refId).
 */
export const EXIT_RETRY_MS: Record<"copilot" | "autopilot", number> = { copilot: 15 * 60_000, autopilot: 2 * 60_000 }

/**
 * Deterministic key of one exit attempt, shared by the full Live cycle and the Position Monitor: any two callers in the same
 * retry window collide on the store's unique (user, key) constraint, atomically. Observe (and any other mode) uses the longer window.
 */
export function exitIdempotencyKey(positionId: string, reason: ExitReason, mode: AgentMode, nowMs: number) {
  const windowMs = mode === "autopilot" ? EXIT_RETRY_MS.autopilot : EXIT_RETRY_MS.copilot
  return `exit:${positionId}:${reason}:w${Math.floor(nowMs / windowMs)}`
}
