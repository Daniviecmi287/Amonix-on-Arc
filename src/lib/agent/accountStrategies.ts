/**
 * Account-persistent strategy definitions (Migration 32): the one canonical list of a user's strategies, so every browser and
 * device of the same account shows the same saved drafts, started strategies, versions and rules.
 *
 * What it is NOT: money or authority. A record never claims allocation (agent_strategy_allocations, claimed only by Start /
 * Start Live) and never makes anything executable (the authorized Live version is agent_live_strategy_runtimes, written only by
 * the Passkey-bound Live paths). Archive state stays in agent_strategy_archives.
 *
 * The list the API returns is the union of
 *   1. saved records (this table), and
 *   2. the authorized Live snapshot of every strategy that has been in Live but has no saved record yet (accounts from before
 *      Migration 32). That snapshot is the exact strategy JSON the user authorized: nothing is reconstructed from labels or audit
 *      text. Its run state is its Live state (active → running, paused, stopped).
 * A saved record always wins over a Live snapshot of the same id (it is the user's newer, saved configuration).
 *
 * Pure: no storage, no network. The server's pg store and the in-memory store below implement the same port.
 */
import type { Strategy, StrategyRunState } from "@/lib/agent/types"

export type AccountStrategyOrigin = "saved" | "legacy_local" | "live_snapshot"
export type AccountStrategy = {
  strategy: Strategy
  version: number
  runState: StrategyRunState
  origin: AccountStrategyOrigin
  draftSource: "ai" | "template" | null
  updatedAt: string
}
export type SaveStrategyResult = { ok: true; record: AccountStrategy } | { ok: false; reason: "VERSION_STALE"; current: AccountStrategy }
/** The storage port. All methods are scoped by the session user; nothing is ever shared between accounts. */
export type AccountStrategyStore = {
  /** Migration 32 is applied. Without it the API says so and browsers keep their previous local behaviour. */
  available(): Promise<boolean>
  list(userId: string): Promise<AccountStrategy[]>
  /**
   * Upsert one saved definition (an explicit Create / Done editing / Start / Pause / Resume / Stop / edit). Refused when the stored
   * version is newer (another browser saved later): the caller refreshes instead of overwriting. Saving a draft replaces the
   * user's previous draft (there is one proposal at a time). Never claims, releases or authorizes anything.
   */
  save(userId: string, input: { strategy: Strategy; runState: StrategyRunState; draftSource?: "ai" | "template" | null }, nowIso: string): Promise<SaveStrategyResult>
  /** One-time adoption of a browser's legacy local copies. Inserts only ids the account doesn't have yet; returns what was inserted. */
  importLegacy(userId: string, input: { strategy: Strategy; runState: StrategyRunState }[], nowIso: string): Promise<AccountStrategy[]>
  /** Discard the user's saved draft (only a draft: a started strategy is never deleted). */
  discardDraft(userId: string, strategyId: string): Promise<boolean>
}

export const RUN_STATES: readonly StrategyRunState[] = ["draft", "running", "paused", "stopped"]
const LIVE_TO_RUN: Record<"active" | "paused" | "stopped", StrategyRunState> = { active: "running", paused: "paused", stopped: "stopped" }

/** The account's strategy list: saved records first, plus the Live snapshot of any Live strategy that has no saved record. */
export function accountStrategyList(saved: AccountStrategy[], live: { strategyId: string; strategy: Strategy; status: "active" | "paused" | "stopped"; updatedAt: string }[]): AccountStrategy[] {
  const known = new Set(saved.map((item) => item.strategy.id))
  const adopted: AccountStrategy[] = live
    // TESTNET SMOKE strategies are created straight in Live by the validation page and were never in a strategy list: their Live
    // rows stay on the Live tab only. One Live row exists per strategy id (the authorized version), so no superseded version can
    // come back as a separate strategy.
    .filter((item) => !known.has(item.strategyId) && item.strategy?.id === item.strategyId && item.strategy.testnetSmoke !== true)
    .map((item) => ({
      strategy: { ...item.strategy, environment: "practice" },
      version: item.strategy.version,
      runState: LIVE_TO_RUN[item.status],
      origin: "live_snapshot",
      draftSource: null,
      updatedAt: item.updatedAt,
    }))
  return [...saved, ...adopted]
}

/**
 * One-time legacy adoption: this browser's local strategies (from before Migration 32) that the ACCOUNT doesn't have yet.
 * A local copy is offered only when no saved record exists for its id, and never when the account's authorized Live snapshot
 * is a newer version (the server's copy wins). The server inserts only missing ids, so offering one twice changes nothing.
 */
export function legacyImportsFor(local: readonly Strategy[], server: readonly AccountStrategy[]): { strategy: Strategy; runState: StrategyRunState }[] {
  const byId = new Map(server.map((item) => [item.strategy.id, item]))
  return local
    .filter((strategy) => {
      const known = byId.get(strategy.id)
      if (!known) return true
      return known.origin === "live_snapshot" && strategy.version >= known.version
    })
    .map((strategy) => ({ strategy, runState: strategy.runState }))
}

/** The canonical list after an adoption: what was just imported replaces the Live snapshot of the same id. */
export function withImported(server: readonly AccountStrategy[], imported: readonly AccountStrategy[]): AccountStrategy[] {
  const ids = new Set(imported.map((item) => item.strategy.id))
  return [...server.filter((item) => !ids.has(item.strategy.id)), ...imported]
}

/** The strategy as it is stored: its definition with the lifecycle the user set. Archive state lives in its own table. */
export function storedStrategy(strategy: Strategy, runState: StrategyRunState): Strategy {
  return { ...strategy, runState, archivedAt: null }
}

/** In-memory store with the same rules as the pg store (tests, and the server when Migration 32 isn't applied: unavailable). */
export function createMemoryAccountStrategyStore(options: { available?: boolean } = {}): AccountStrategyStore & { rows: Map<string, AccountStrategy & { userId: string }> } {
  const rows = new Map<string, AccountStrategy & { userId: string }>()
  const key = (userId: string, strategyId: string) => `${userId}\u0000${strategyId}`
  const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
  const strip = (row: AccountStrategy & { userId: string }): AccountStrategy => {
    const record: Partial<AccountStrategy & { userId: string }> = clone(row)
    delete record.userId
    return record as AccountStrategy
  }
  return {
    rows,
    async available() {
      return options.available !== false
    },
    async list(userId) {
      return [...rows.values()].filter((row) => row.userId === userId).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)).map(strip)
    },
    async save(userId, input, nowIso) {
      const id = input.strategy.id
      const current = rows.get(key(userId, id))
      if (current && current.version > input.strategy.version) return { ok: false, reason: "VERSION_STALE", current: strip(current) }
      if (input.runState === "draft") {
        for (const [rowKey, row] of rows) if (row.userId === userId && row.runState === "draft" && row.strategy.id !== id) rows.delete(rowKey)
      }
      const record = {
        userId,
        strategy: clone(storedStrategy(input.strategy, input.runState)),
        version: input.strategy.version,
        runState: input.runState,
        origin: current?.origin ?? "saved",
        draftSource: input.runState === "draft" ? (input.draftSource ?? current?.draftSource ?? null) : null,
        updatedAt: nowIso,
      } satisfies AccountStrategy & { userId: string }
      rows.set(key(userId, id), record)
      return { ok: true, record: strip(record) }
    },
    async importLegacy(userId, input, nowIso) {
      const inserted: AccountStrategy[] = []
      for (const item of input) {
        if (rows.has(key(userId, item.strategy.id))) continue
        // A legacy draft never displaces a draft the account already has.
        if (item.runState === "draft" && [...rows.values()].some((row) => row.userId === userId && row.runState === "draft")) continue
        const record = { userId, strategy: clone(storedStrategy(item.strategy, item.runState)), version: item.strategy.version, runState: item.runState, origin: "legacy_local" as const, draftSource: null, updatedAt: nowIso }
        rows.set(key(userId, item.strategy.id), record)
        inserted.push(strip(record))
      }
      return inserted
    },
    async discardDraft(userId, strategyId) {
      const row = rows.get(key(userId, strategyId))
      if (!row || row.runState !== "draft") return false
      rows.delete(key(userId, strategyId))
      return true
    },
  }
}
