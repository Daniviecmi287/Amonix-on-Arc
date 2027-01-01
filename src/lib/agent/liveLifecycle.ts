/**
 * One lifecycle, two stores. A strategy's own lifecycle (Active / Paused / Stopped / Archived) and its rules live in this
 * browser's Agent account; what Live EXECUTES is the server's Live row for it (status + the authorized strategy version).
 * The Live runner, manual Check now and the scheduler only ever read the server row, so every user lifecycle action that
 * reduces what a strategy may do (Stop, Pause) is applied to the server row first, and increasing it again (Resume, a new
 * version) goes through the server's own Passkey-protected path. These helpers are pure so that mapping can be tested.
 */

/** What the server says about one strategy in Live (from the Live status view). */
export type LiveStrategyFact = { strategyId: string; allocationUsdc: number; status: "active" | "paused" | "stopped"; version: number }

export type LocalLifecycle = { configured: "draft" | "active" | "paused" | "stopped"; archived: boolean; version: number }

/**
 * The version line on a strategy card: the version saved here and the version Live executes (the server row, which Check now,
 * the scheduler and every Live entry use). "Active" here and "running in Live" are different facts, so a strategy that is
 * Active here without a Live row says "Not in Live". Null fields mean nothing to add (no Live storage, or a plain draft).
 */
export function liveVersionLabel(
  local: LocalLifecycle,
  live: Pick<LiveStrategyFact, "status" | "version"> | null | undefined,
  liveAvailable: boolean
): { text: string; title: string } {
  const plain = { text: `v${local.version}`, title: `Saved version ${local.version}.` }
  if (live && live.status !== "stopped") {
    const paused = live.status === "paused" ? " (paused)" : ""
    return live.version === local.version
      ? { text: `v${local.version} · Live v${live.version}${paused}`, title: `Live executes this saved version (${local.version}).` }
      : { text: `Saved v${local.version} · Live v${live.version}${paused}`, title: `Version ${local.version} is saved here. Live executes version ${live.version} until you apply the saved one with your Passkey.` }
  }
  if (!liveAvailable || local.archived || (local.configured !== "active" && local.configured !== "paused")) return plain
  return {
    text: `v${local.version} · Not in Live`,
    title: "Runs here only. Live never executes it, so editing it needs no Passkey. Use Start Live to run it in Live.",
  }
}

/** The server step a local lifecycle action needs first, or null when the strategy has no Live row that it would change. */
export function liveStepFor(action: "stop" | "pause" | "resume", live: Pick<LiveStrategyFact, "status"> | null | undefined): "stop" | "pause" | "resume" | null {
  if (!live || live.status === "stopped") return null
  if (action === "stop") return "stop"
  if (action === "pause") return live.status === "active" ? "pause" : null
  return live.status === "paused" ? "resume" : null
}

/**
 * Where Live and this strategy disagree, in order of importance. Never resolved silently: each kind names the explicit action
 * that brings Live in line (Stop in Live and Pause only reduce authority; Apply to Live needs the Passkey).
 *  - stop_pending: Stopped or Archived here, but Live still runs it (new Live entries would continue).
 *  - version_pending: a newer version is saved here; Live still evaluates the version that was authorized.
 *  - pause_pending: Paused here, but Live still runs it.
 */
export type LiveDrift =
  | { kind: "stop_pending"; liveStatus: "active" | "paused" }
  | { kind: "version_pending"; savedVersion: number; liveVersion: number }
  | { kind: "pause_pending" }
  /**
   * Restored (Reactivated) or resumed here, but its Live row is stopped: nothing runs in Live and no allocation was claimed.
   * The one way back is Start Live (Passkey), which claims the allocation and activates it in ONE server write.
   */
  | { kind: "live_stopped" }

export function liveDriftFor(local: LocalLifecycle, live: LiveStrategyFact | null | undefined): LiveDrift | null {
  if (!live) return null
  if (live.status === "stopped") return !local.archived && (local.configured === "active" || local.configured === "paused") ? { kind: "live_stopped" } : null
  if (local.archived || local.configured === "stopped") return { kind: "stop_pending", liveStatus: live.status }
  if (local.version > live.version) return { kind: "version_pending", savedVersion: local.version, liveVersion: live.version }
  if (local.configured === "paused" && live.status === "active") return { kind: "pause_pending" }
  return null
}

/**
 * Strategy actions the user takes on a strategy card. Every one keeps the user where they started (the tab, its scroll,
 * expanded cards and filters): none of them navigates. A successful action confirms itself with one compact toast.
 */
export type StrategyAction = "pause" | "resume" | "stop" | "reactivate" | "archive" | "restore"

const ACTION_DONE: Record<StrategyAction, string> = {
  pause: "paused",
  resume: "resumed",
  stop: "stopped",
  reactivate: "reactivated",
  archive: "archived",
  restore: "restored",
}

export const strategyActionMessage = (action: StrategyAction, name: string) => `${name} ${ACTION_DONE[action]}.`

/** A successful outcome without its own message gets the compact confirmation; failures and existing messages are kept. */
export function withActionMessage<T extends { ok: boolean; message?: string }>(outcome: T, message: string): T {
  return outcome.ok && !outcome.message ? { ...outcome, message } : outcome
}

/** Archive is server-persisted (migration 31). Without that storage it is refused, never kept in one browser only. */
export const ARCHIVE_UNAVAILABLE_MESSAGE = "Archive storage isn't set up on this server yet (migration 31). Nothing was archived."
