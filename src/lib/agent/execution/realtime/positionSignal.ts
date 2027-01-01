/**
 * Cross-process position-change signal (an INVALIDATION hint, never state).
 *
 * The execution path (serverless requests) and the realtime worker (a separate long-running process) share no memory. After a
 * position's durable state changes in Neon, the producer publishes `{type:"position_changed", positionId}` to a queue; the worker
 * consumes it, RELOADS the authoritative position from Neon, and updates its in-memory index. The message carries no balance,
 * authorization, transaction or TP/SL data: nothing in it can be trusted or acted on.
 *
 * Delivery is at-least-once and unordered, and publishing is advisory: a lost, duplicated or reordered signal only delays or repeats a
 * harmless state refresh. The worker's startup load, periodic reconcile and the 5-minute poll remain the safety nets, and every exit
 * still goes through Neon + the idempotent exit path. Pure: the queue itself is behind the two small interfaces below.
 */

export const POSITION_SIGNAL_TOPIC = "agent-position-monitor-events"
export const POSITION_SIGNAL_GROUP = "realtime-position-monitor"

/** The only message shape. */
export type PositionSignal = { type: "position_changed"; positionId: string }

/** Why the position changed (only used to derive the idempotency key; never sent as data). */
export type PositionTransition = "opened" | "closed" | "authorization"

const POSITION_ID = /^[A-Za-z0-9_.:-]{1,128}$/

/** Strict validation of an untrusted queue payload: exactly the two known fields. Null = malformed (dropped, never acted on). */
export function parsePositionSignal(value: unknown): PositionSignal | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length !== 2 || record.type !== "position_changed" || typeof record.positionId !== "string") return null
  return POSITION_ID.test(record.positionId) ? { type: "position_changed", positionId: record.positionId } : null
}

/**
 * Stable idempotency key of one position state transition: a producer retry of the same transition is deduplicated by the queue.
 * `nonce` distinguishes repeatable transitions (an authorization change carries its own timestamp). Allowed characters only, ≤ 256.
 */
export function positionSignalKey(positionId: string, transition: PositionTransition, nonce?: string): string {
  const raw = `position-${positionId}-${transition}${nonce ? `-${nonce}` : ""}`
  return raw.replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 256)
}

/** Publishes one signal. May throw (queue unavailable); callers go through `publishPositionSignal`. */
export type PositionSignalPublisher = { publish(signal: PositionSignal, idempotencyKey: string): Promise<void> }

/**
 * Receives up to a batch of signals and calls `handle` for each. A handler that throws leaves its message un-acknowledged
 * (redelivered later); a malformed message is dropped by the adapter. Resolves with the number of valid signals handled; throws when the
 * queue (or a handler) failed.
 */
export type PositionSignalConsumer = { poll(handle: (signal: PositionSignal) => Promise<void>): Promise<number> }

export const PUBLISH_TIMEOUT_MS = 2_000

/**
 * Bounded, awaited, never-throwing publish. Called AFTER the durable state change committed; whatever happens here (timeout, outage,
 * auth error) is logged and swallowed: it must never fail or undo the financial operation that already succeeded.
 * Not fire-and-forget: a serverless function may be frozen the moment its response is sent, so the request waits (≤ timeout).
 */
export async function publishPositionSignal(
  publisher: PositionSignalPublisher | undefined,
  positionId: string,
  transition: PositionTransition,
  options: { nonce?: string; timeoutMs?: number; log?: (message: string, details: Record<string, unknown>) => void } = {}
): Promise<boolean> {
  if (!publisher) return false
  const log = options.log ?? ((message, details) => console.warn("[position-signal]", message, details))
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      publisher.publish({ type: "position_changed", positionId }, positionSignalKey(positionId, transition, options.nonce)),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("publish timed out")), options.timeoutMs ?? PUBLISH_TIMEOUT_MS)
      }),
    ])
    return true
  } catch (error) {
    log("publish failed; reconcile and the 5-minute monitor remain the fallback", { transition, error: error instanceof Error ? error.message : "unknown" })
    return false
  } finally {
    if (timer) clearTimeout(timer)
  }
}
