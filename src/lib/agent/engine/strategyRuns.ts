import {
  acceptProposal,
  closePracticePosition,
  dismissProposal,
  effectiveStatus,
  emptyMemory,
  newPracticeBook,
  practiceMetrics,
  runPracticeCycle,
  type CycleEvaluation,
  type EngineMemory,
  type PracticeBook,
  type PracticeProposal,
} from "@/lib/agent/engine/practice"
import type { MarketDataSnapshot } from "@/lib/agent/market/types"
import { systemEvent } from "@/lib/agent/strategyDraft"
import type { AgentActivity, LimitChange, Strategy, StrategyRunState } from "@/lib/agent/types"

/**
 * Practice runs, one per strategy.
 *
 * Several strategies can be Active at the same time. Each has its own run:
 * its own status, simulated book (capital, positions, proposals, ledger) and
 * decision memory. Starting, pausing, resuming, stopping or editing one
 * strategy never changes another strategy's run.
 *
 * Pure functions: no React, no storage, no network. The controller persists
 * the returned account.
 */

export type StrategyRunStatus = "practice" | "paused" | "stopped"

export type StrategyRun = {
  strategyId: string
  status: StrategyRunStatus
  /** Simulated Practice book for this strategy only. */
  book: PracticeBook
  memory: EngineMemory
  startedAt: string
  updatedAt: string
}

export type PracticeAccount = {
  strategies: Strategy[]
  /** Keyed by strategy id. A strategy without a run is a draft that never started. */
  runs: Record<string, StrategyRun>
  /** Which strategy the Overview shows in detail. UI focus only, never run semantics. */
  focusStrategyId: string | null
  /**
   * Global Agent pause: the master safety switch. While set, no strategy takes
   * any automatic action. It never changes a strategy's own configured state,
   * so Resume Agent restores exactly the strategies that were Active.
   */
  agentPaused?: boolean
  agentPausedAt?: string | null
  /** Observe discoveries dismissed account-wide, by canonical pair → the score bucket they were dismissed at (see runPracticeCycle). */
  dismissedPairs?: Record<string, number>
  /** Simulated pool size. Defaults to PRACTICE_POOL_USDC; only tests and previews set it. */
  poolUsdc?: number
  activity: AgentActivity[]
  updatedAt: string
}

/**
 * Simulated Practice capital. A fixed, labelled product constant: Practice has
 * no wallet, so this is the pool strategies draw their allocation from. Accounts
 * created before allocation existed keep working: the pool grows to cover what
 * they already hold.
 */
export const PRACTICE_POOL_USDC = 1000

export type PracticeAllocation = {
  totalUsdc: number
  /** Held by strategies (Active, Paused or Stopped with committed capital). */
  allocatedUsdc: number
  unallocatedUsdc: number
}

/** Capital a run holds. Always equals its book's capital: allocation moves cash and capital together. */
const held = (run: StrategyRun) => Math.max(0, run.book.capitalUsdc)
const reservedIn = (run: StrategyRun) => run.book.proposals.reduce((sum, proposal) => sum + proposal.sizeUsdc, 0)
const investedIn = (run: StrategyRun) => run.book.positions.reduce((sum, position) => sum + position.investedUsdc, 0)
const round2 = (value: number) => Math.round(value * 100) / 100

export function practiceAllocation(account: Pick<PracticeAccount, "runs" | "poolUsdc">): PracticeAllocation {
  const allocated = round2(Object.values(account.runs).reduce((sum, run) => sum + held(run), 0))
  const total = Math.max(account.poolUsdc ?? PRACTICE_POOL_USDC, allocated)
  return { totalUsdc: total, allocatedUsdc: allocated, unallocatedUsdc: round2(total - allocated) }
}

/** What a strategy would hold while it runs. Observe never trades, so it holds nothing. */
export const wantedAllocation = (strategy: Pick<Strategy, "mode" | "limits">) => (strategy.mode === "observe" ? 0 : strategy.limits.capitalUsdc)

/** The part of a run's allocation that is free to move: not invested and not reserved by a pending proposal. */
export function freeInStrategy(run: StrategyRun) {
  return Math.max(0, round2(Math.min(run.book.cashUsdc - reservedIn(run), held(run) - investedIn(run) - reservedIn(run))))
}

const usdcText = (value: number) => `${value.toLocaleString("en-US", { maximumFractionDigits: 2 })} USDC`
function allocationShortfall(account: PracticeAccount, needed: number) {
  const pool = practiceAllocation(account)
  if (needed <= pool.unallocatedUsdc + 1e-9) return null
  return `Can't allocate ${usdcText(needed)}. Only ${usdcText(pool.unallocatedUsdc)} of Agent Capital is available to allocate (${usdcText(pool.allocatedUsdc)} is held by other strategies).`
}

export type RunOutcome = { ok: true; account: PracticeAccount; message?: string } | { ok: false; account: PracticeAccount; message: string }

export type ProposalView = PracticeProposal & { strategyId: string; strategyName: string }

export function emptyPracticeAccount(): PracticeAccount {
  return { strategies: [], runs: {}, focusStrategyId: null, agentPaused: false, agentPausedAt: null, activity: [], updatedAt: new Date(0).toISOString() }
}

/**
 * What a strategy can do right now, separate from its configured state.
 * - configured: the strategy's own lifecycle state (the user's choice for it).
 * - effective: whether it operates now. "suspended" = configured Active but the
 *   Agent is globally paused.
 */
export type EffectiveState = {
  configured: "draft" | "active" | "paused" | "stopped"
  archived: boolean
  effective: "draft" | "operating" | "suspended" | "paused" | "stopped"
  /** Short reason when the strategy can't open new positions. */
  reason: string | null
}

export function effectiveState(account: Pick<PracticeAccount, "runs" | "agentPaused">, strategy: Strategy): EffectiveState {
  const run = account.runs[strategy.id]
  const archived = Boolean(strategy.archivedAt)
  if (!run) return { configured: "draft", archived, effective: "draft", reason: "Not started" }
  if (run.status === "stopped") return { configured: "stopped", archived, effective: "stopped", reason: "Stopped by you. No new entries." }
  if (run.status === "paused") return { configured: "paused", archived, effective: "paused", reason: account.agentPaused ? "Paused by you. Agent is also paused." : "Paused by you. No new entries." }
  if (account.agentPaused) return { configured: "active", archived, effective: "suspended", reason: "Agent is paused. Resume Agent to continue." }
  return { configured: "active", archived, effective: "operating", reason: null }
}

/** Pause the whole Agent. Strategy states are untouched. */
export function pauseAgent(account: PracticeAccount, nowMs: number): RunOutcome {
  if (account.agentPaused) return { ok: true, account }
  const active = runningStrategies(account).length
  // Nothing is running, so there is nothing to pause. Never store a master pause for a future strategy to inherit.
  if (active === 0) return { ok: true, account, message: "No active strategies to pause." }
  const event = systemEvent(
    "Agent paused",
    `Paused by you. No strategy takes new actions until you resume the Agent.${active ? ` ${active === 1 ? "1 active strategy keeps" : `${active} active strategies keep`} its settings.` : ""} Simulated positions stay open.`,
    null,
    "PAUSED",
    undefined,
    new Date(nowMs)
  )
  return { ok: true, account: { ...account, agentPaused: true, agentPausedAt: iso(nowMs), activity: [event, ...account.activity] }, message: "Agent paused." }
}

/** Resume the whole Agent. Strategies you paused yourself stay paused. */
export function resumeAgent(account: PracticeAccount, nowMs: number): RunOutcome {
  if (!account.agentPaused) return { ok: true, account }
  const stillPaused = account.strategies.filter((strategy) => account.runs[strategy.id]?.status === "paused")
  const event = systemEvent(
    "Agent resumed",
    `Resumed by you. Active strategies continue.${stillPaused.length ? ` ${stillPaused.map((item) => item.name).join(", ")} ${stillPaused.length === 1 ? "stays" : "stay"} paused until you resume ${stillPaused.length === 1 ? "it" : "them"}.` : ""}`,
    null,
    "RESUMED",
    undefined,
    new Date(nowMs)
  )
  return { ok: true, account: { ...account, agentPaused: false, agentPausedAt: null, activity: [event, ...account.activity] }, message: "Agent resumed." }
}

const RUN_STATE: Record<StrategyRunStatus, StrategyRunState> = { practice: "running", paused: "paused", stopped: "stopped" }

/** Keeps each strategy's `runState` consistent with its run. */
/** True when the Agent-wide pause is on but no strategy is configured Active (the Agent is Idle). */
const hasStalePause = (account: Pick<PracticeAccount, "agentPaused" | "runs">) =>
  account.agentPaused === true && !Object.values(account.runs).some((run) => run.status === "practice")
export const clearStalePause = (account: PracticeAccount): PracticeAccount => (hasStalePause(account) ? { ...account, agentPaused: false, agentPausedAt: null } : account)

export function syncRunStates(input: PracticeAccount): PracticeAccount {
  // A stopped strategy with nothing invested or pending has no reason to keep an allocation.
  let changed = false
  const settled: Record<string, StrategyRun> = {}
  for (const [id, run] of Object.entries(input.runs)) {
    if (run.status === "stopped" && run.book.positions.length === 0 && run.book.proposals.length === 0) {
      const release = Math.max(0, round2(Math.min(run.book.cashUsdc, run.book.capitalUsdc)))
      if (release > 0) {
        changed = true
        settled[id] = { ...run, book: { ...run.book, cashUsdc: round2(run.book.cashUsdc - release), capitalUsdc: round2(run.book.capitalUsdc - release) } }
        continue
      }
    }
    settled[id] = run
  }
  const withSettled = changed ? { ...input, runs: settled } : input
  // The Agent-wide pause only means something while a strategy is configured Active. When the last Active
  // strategy is paused, stopped or archived the Agent is Idle, and a later strategy must not inherit an old pause.
  const account = clearStalePause(withSettled)
  const strategies = account.strategies.map((strategy) => {
    const run = account.runs[strategy.id]
    const runState: StrategyRunState = run ? RUN_STATE[run.status] : strategy.runState === "draft" ? "draft" : "stopped"
    const used = run ? run.book.positions.reduce((sum, position) => sum + position.investedUsdc, 0) : 0
    return strategy.runState === runState && strategy.usedCapitalUsdc === used ? strategy : { ...strategy, runState, usedCapitalUsdc: used }
  })
  return { ...account, strategies }
}

const iso = (nowMs: number) => new Date(nowMs).toISOString()
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`

export function runningStrategies(account: PracticeAccount): Strategy[] {
  return account.strategies.filter((strategy) => account.runs[strategy.id]?.status === "practice")
}

/** Strategies that have a run (Active, Paused or Stopped), in list order. */
export function startedStrategies(account: PracticeAccount): Strategy[] {
  return account.strategies.filter((strategy) => account.runs[strategy.id])
}

/** Focused strategy for the Overview: the user's choice if it still has a run, else the first running one. */
export function focusStrategy(account: PracticeAccount): Strategy | null {
  const chosen = account.focusStrategyId ? account.strategies.find((item) => item.id === account.focusStrategyId && account.runs[item.id]) : undefined
  return chosen ?? runningStrategies(account)[0] ?? startedStrategies(account)[0] ?? null
}

function withRun(account: PracticeAccount, run: StrategyRun, events: AgentActivity[] = []): PracticeAccount {
  return syncRunStates({ ...account, runs: { ...account.runs, [run.strategyId]: run }, activity: [...events, ...account.activity] })
}

/**
 * Start a strategy in Practice. A new strategy gets its own fresh simulated
 * book. A stopped strategy restarts with its existing book and positions.
 * Other strategies' runs are not touched.
 */
export function startStrategy(rawAccount: PracticeAccount, input: Strategy, nowMs: number, options: { confirmedReactivation?: boolean } = {}): RunOutcome {
  // Reactivating a stopped strategy restores its DEFINITION only: it claims no allocation (the server claims it, atomically,
  // only when the user chooses Start Live). Its book keeps exactly what it still holds (e.g. an open position's cost).
  // A stale master pause (nothing was Active) must not be inherited by the strategy being started.
  const account = clearStalePause(rawAccount)
  const existing = account.runs[input.id]
  if (existing && existing.status !== "stopped") {
    return { ok: true, account: { ...account, focusStrategyId: input.id }, message: `${input.name} is already Active.` }
  }
  const stored = account.strategies.find((item) => item.id === input.id)
  if (stored?.archivedAt) return { ok: false, account, message: `${stored.name} is archived. Unarchive it before reactivating.` }
  // Stopped means ended on purpose: reactivation is a separate, reviewed decision, never a one-click resume.
  if (existing && !options.confirmedReactivation) {
    return { ok: false, account, message: `${input.name} is stopped. Review and confirm reactivation to start it again.` }
  }
  const strategy: Strategy = { ...input, environment: "practice", runState: "running" }
  // Allocation is claimed here, at activation, and re-checked against what is unallocated right now.
  const wanted = wantedAllocation(strategy)
  const claim = existing ? 0 : wanted
  const shortfall = allocationShortfall(account, claim)
  if (shortfall) return { ok: false, account, message: shortfall }
  const strategies = account.strategies.some((item) => item.id === strategy.id)
    ? account.strategies.map((item) => (item.id === strategy.id ? strategy : item))
    : [strategy, ...account.strategies]
  const others = runningStrategies(account).filter((item) => item.id !== strategy.id).length
  const alongside = others ? ` Runs alongside your ${others === 1 ? "other active strategy" : `${others} other active strategies`}.` : ""
  const run: StrategyRun = existing
    ? { ...existing, status: "practice", book: { ...existing.book, capitalUsdc: round2(existing.book.capitalUsdc + claim), cashUsdc: round2(existing.book.cashUsdc + claim) }, updatedAt: iso(nowMs) }
    : { strategyId: strategy.id, status: "practice", book: newPracticeBook(wanted, nowMs), memory: emptyMemory(), startedAt: iso(nowMs), updatedAt: iso(nowMs) }
  const event = existing
    ? systemEvent(`${strategy.name} reactivated`, `Restored by you after review, with its existing book and version ${strategy.version} rules.${alongside} No allocation was claimed and Live stays stopped until you start it there. No funds move.`, strategy, "RESUMED", { strategyId: strategy.id }, new Date(nowMs))
    : systemEvent(`${strategy.name} started`, `${wanted > 0 ? `Allocated ${usdcText(wanted)} of Agent Capital to this strategy.` : "Observe holds no capital."}${alongside} Evaluated on real Arc market data. No funds move.`, strategy, "SYSTEM", { strategyId: strategy.id }, new Date(nowMs))
  const note = account.agentPaused ? " Your Agent is paused, so it starts once you resume the Agent." : ""
  return { ok: true, account: withRun({ ...account, strategies, focusStrategyId: strategy.id }, run, [event]), message: note ? `${strategy.name} is Active.${note}` : undefined }
}

function target(account: PracticeAccount, strategyId: string) {
  const strategy = account.strategies.find((item) => item.id === strategyId) ?? null
  const run = account.runs[strategyId] ?? null
  return { strategy, run }
}

/** Pause one strategy. It stops evaluating; its simulated positions stay open. Others keep running. */
export function pauseStrategy(account: PracticeAccount, strategyId: string, nowMs: number): RunOutcome {
  const { strategy, run } = target(account, strategyId)
  if (!strategy || !run) return { ok: false, account, message: "This strategy isn't running." }
  if (run.status !== "practice") return { ok: true, account }
  const open = run.book.positions.length
  const event = systemEvent(
    `${strategy.name} paused`,
    `Paused by you. ${strategy.name} opens nothing new until you resume it.${open ? ` Its ${plural(open, "simulated position")} stay open and keep their take-profit and stop-loss.` : ""} Other strategies keep running.`,
    strategy,
    "PAUSED",
    { strategyId },
    new Date(nowMs)
  )
  return { ok: true, account: withRun(account, { ...run, status: "paused", updatedAt: iso(nowMs) }, [event]) }
}

export function resumeStrategy(account: PracticeAccount, strategyId: string, nowMs: number): RunOutcome {
  const { strategy, run } = target(account, strategyId)
  if (!strategy || !run) return { ok: false, account, message: "This strategy isn't running." }
  if (run.status !== "paused") return { ok: true, account }
  const event = systemEvent(`${strategy.name} resumed`, "Resumed by you. Evaluating the latest market data.", strategy, "RESUMED", { strategyId }, new Date(nowMs))
  return { ok: true, account: withRun(account, { ...run, status: "practice", updatedAt: iso(nowMs) }, [event]) }
}

/**
 * Stop one strategy: no new entries and pending proposals are withdrawn.
 * Stopping never sells. Open simulated positions stay open and keep their
 * exit rules; you can still close them yourself.
 */
export function stopStrategy(account: PracticeAccount, strategyId: string, nowMs: number): RunOutcome {
  const { strategy, run } = target(account, strategyId)
  if (!strategy || !run) return { ok: false, account, message: "This strategy isn't running." }
  if (run.status === "stopped") return { ok: true, account }
  const open = run.book.positions.length
  const withdrawn = run.book.proposals.length
  // Only safe, uncommitted capital returns to the pool. Invested capital, losses and history stay with the strategy.
  const cleared = { ...run.book, proposals: [] as typeof run.book.proposals }
  const release = Math.max(0, round2(Math.min(cleared.cashUsdc, cleared.capitalUsdc - investedIn({ ...run, book: cleared }))))
  const book = { ...cleared, cashUsdc: round2(cleared.cashUsdc - release), capitalUsdc: round2(cleared.capitalUsdc - release) }
  const event = systemEvent(
    `${strategy.name} stopped`,
    `Stopped by you. No new simulated entries.${withdrawn ? ` ${plural(withdrawn, "pending proposal")} withdrawn.` : ""}${open ? ` ${plural(open, "simulated position")} stay open with their take-profit and stop-loss. Nothing was sold.` : ""}${release > 0 ? ` ${usdcText(release)} returned to unallocated.` : ""}${open ? ` ${usdcText(investedIn({ ...run, book }))} stays allocated to this strategy.` : ""}`,
    strategy,
    "SYSTEM",
    { strategyId },
    new Date(nowMs)
  )
  return { ok: true, account: withRun(account, { ...run, status: "stopped", book, updatedAt: iso(nowMs) }, [event]) }
}

export type UnresolvedState = { label: string }

/** Operational state that must stay visible: archive is refused while any exists. */
export function unresolvedFor(account: PracticeAccount, strategyId: string, external: UnresolvedState[] = []): UnresolvedState[] {
  const run = account.runs[strategyId]
  const out: UnresolvedState[] = []
  if (run && run.status !== "stopped") out.push({ label: "Strategy isn't stopped" })
  if (run?.book.positions.length) out.push({ label: plural(run.book.positions.length, "open simulated position") })
  if (run?.book.proposals.length) out.push({ label: plural(run.book.proposals.length, "pending proposal") })
  return [...out, ...external]
}

/**
 * Archive is organizational only: it moves a finished strategy out of the main
 * list. History, decisions and accounting stay. Refused while anything is
 * unresolved (open positions, pending work, Live executions or settlements).
 */
export function archiveStrategy(account: PracticeAccount, strategyId: string, nowMs: number, external: UnresolvedState[] = []): RunOutcome {
  const strategy = account.strategies.find((item) => item.id === strategyId)
  if (!strategy) return { ok: false, account, message: "This strategy no longer exists." }
  if (strategy.archivedAt) return { ok: true, account }
  const blockers = unresolvedFor(account, strategyId, external)
  if (blockers.length) return { ok: false, account, message: `${strategy.name} can't be archived yet: ${blockers.map((item) => item.label).join(", ")}.` }
  const archived: Strategy = { ...strategy, archivedAt: iso(nowMs) }
  const event = systemEvent(`${strategy.name} archived`, "Archived by you. Its history and results stay in Activity.", strategy, "SYSTEM", { strategyId }, new Date(nowMs))
  return {
    ok: true,
    account: {
      ...account,
      strategies: account.strategies.map((item) => (item.id === strategyId ? archived : item)),
      focusStrategyId: account.focusStrategyId === strategyId ? null : account.focusStrategyId,
      activity: [event, ...account.activity],
    },
    message: `${strategy.name} archived.`,
  }
}

/**
 * Mirror the server-persisted archive (migration 31) into this browser's copy, so every browser shows the same state:
 * archived on the server → archived here (with the server's time); restored on the server → not archived here. A strategy
 * the server has no archive record of keeps its local flag (archived in this browser before server archive existed).
 * Returns the same account object when nothing differs.
 */
export function syncArchiveState(account: PracticeAccount, server: { archived: ReadonlyMap<string, string>; restored: ReadonlySet<string> }): PracticeAccount {
  let changed = false
  const strategies = account.strategies.map((strategy) => {
    const archivedAt = server.archived.get(strategy.id)
    if (archivedAt && strategy.archivedAt !== archivedAt) {
      changed = true
      return { ...strategy, archivedAt }
    }
    if (!archivedAt && strategy.archivedAt && server.restored.has(strategy.id)) {
      changed = true
      return { ...strategy, archivedAt: null }
    }
    return strategy
  })
  if (!changed) return account
  const focusArchived = account.focusStrategyId != null && server.archived.has(account.focusStrategyId)
  return { ...account, strategies, focusStrategyId: focusArchived ? null : account.focusStrategyId }
}

export function unarchiveStrategy(account: PracticeAccount, strategyId: string, nowMs: number): RunOutcome {
  const strategy = account.strategies.find((item) => item.id === strategyId)
  if (!strategy?.archivedAt) return { ok: true, account }
  const event = systemEvent(`${strategy.name} restored`, "Moved back to your strategies. It stays stopped.", strategy, "SYSTEM", { strategyId }, new Date(nowMs))
  return {
    ok: true,
    account: { ...account, strategies: account.strategies.map((item) => (item.id === strategyId ? { ...strategy, archivedAt: null } : item)), activity: [event, ...account.activity] },
  }
}

/** A started strategy's configured lifecycle → its local run status. */
const RUN_STATUS_OF: Record<Exclude<StrategyRunState, "draft">, StrategyRunStatus> = { running: "practice", paused: "paused", stopped: "stopped" }
/** The fields that are the user's configuration (not this browser's bookkeeping). Used to tell whether two copies differ. */
export function definitionKey(strategy: Strategy, runState: StrategyRunState = strategy.runState): string {
  const definition: Record<string, unknown> = { ...strategy }
  for (const field of ["usedCapitalUsdc", "archivedAt", "environment", "runState"]) delete definition[field]
  // Key order doesn't matter (a copy read back from the server may order keys differently).
  const stable = (value: unknown): unknown =>
    Array.isArray(value) ? value.map(stable) : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable((value as Record<string, unknown>)[key])])) : value
  return `${runState}|${JSON.stringify(stable(definition))}`
}
/**
 * Adopt the ACCOUNT's strategy definitions (server, Migration 32) into this browser's copy. The server is canonical: a
 * started strategy it knows replaces this browser's definition and lifecycle; one this browser has never seen gets a run here
 * in its saved state. Nothing is claimed, released, started in Live or authorized: `heldUsdc` is the allocation the server
 * already holds for the strategy (0 when none), mirrored into the local book so the ledger matches the server.
 * Drafts are not runs (they are the session proposal), so they are skipped here. Archive flags are kept (syncArchiveState).
 * Returns the same account object when nothing differs.
 */
export function adoptAccountStrategies(
  account: PracticeAccount,
  records: readonly { strategy: Strategy; runState: StrategyRunState }[],
  heldUsdc: (strategyId: string) => number,
  nowMs: number,
  /** The server's archive time for a strategy (Migration 31), so an archived strategy is never listed as current, not even briefly. */
  archivedAtOf: (strategyId: string) => string | null = () => null
): PracticeAccount {
  let strategies = account.strategies
  let runs = account.runs
  let changed = false
  for (const record of records) {
    if (record.runState === "draft") continue
    const id = record.strategy.id
    const local = strategies.find((item) => item.id === id) ?? null
    const run = runs[id] ?? null
    const status = RUN_STATUS_OF[record.runState]
    const same = local != null && run != null && run.status === status && definitionKey(local, local.runState) === definitionKey(record.strategy, record.runState)
    if (same) continue
    changed = true
    const strategy: Strategy = { ...record.strategy, environment: "practice", runState: record.runState, archivedAt: local?.archivedAt ?? archivedAtOf(id) ?? null, usedCapitalUsdc: local?.usedCapitalUsdc ?? 0 }
    strategies = local ? strategies.map((item) => (item.id === id ? strategy : item)) : [...strategies, strategy]
    const held = Math.max(0, heldUsdc(id))
    runs = {
      ...runs,
      [id]: run
        ? { ...run, status, updatedAt: iso(nowMs) }
        : { strategyId: id, status, book: newPracticeBook(held, nowMs), memory: emptyMemory(), startedAt: iso(nowMs), updatedAt: iso(nowMs) },
    }
  }
  return changed ? syncRunStates({ ...account, strategies, runs }) : account
}

/**
 * Persist a confirmed edit to one strategy. A real change bumps the version,
 * so decisions cite the version they used and pending proposals from the old
 * version are revalidated before they can be accepted.
 */
export function editStrategy(account: PracticeAccount, next: Strategy, changes: LimitChange[], nowMs: number): RunOutcome {
  const current = account.strategies.find((item) => item.id === next.id)
  if (!current) return { ok: false, account, message: "This strategy no longer exists." }
  const updated: Strategy = { ...next, runState: current.runState, version: changes.length ? current.version + 1 : current.version }
  const run = account.runs[next.id]
  // Allocation follows the strategy while it is Active or Paused. A Stopped strategy claims nothing here or on reactivation;
  // Start Live claims on the server.
  let allocationNote = ""
  let book = run?.book
  if (run && run.status !== "stopped") {
    const delta = round2(wantedAllocation(updated) - held(run))
    if (delta > 0) {
      const shortfall = allocationShortfall(account, delta)
      if (shortfall) return { ok: false, account, message: `${shortfall} Lower the allocation or free capital from another strategy.` }
      book = { ...run.book, capitalUsdc: round2(run.book.capitalUsdc + delta), cashUsdc: round2(run.book.cashUsdc + delta) }
      allocationNote = ` Allocation increased by ${usdcText(delta)}.`
    } else if (delta < 0) {
      const free = freeInStrategy(run)
      if (-delta > free + 1e-9) {
        const committed = round2(held(run) - free)
        return { ok: false, account, message: `Allocation can't go below ${usdcText(committed)}: that capital is invested, reserved or lost in this strategy. At most ${usdcText(free)} can be taken back.` }
      }
      book = { ...run.book, capitalUsdc: round2(run.book.capitalUsdc + delta), cashUsdc: round2(run.book.cashUsdc + delta) }
      allocationNote = ` ${usdcText(-delta)} returned to unallocated.`
    }
  }
  const runs = run && (changes.length || book !== run.book)
    ? { ...account.runs, [next.id]: { ...run, book: book ?? run.book, memory: changes.length ? { ...run.memory, decisionKeys: {}, refreshKey: null, dismissed: {} } : run.memory, updatedAt: iso(nowMs) } }
    : account.runs
  const events = changes.length
    ? [systemEvent(`${updated.name} updated`, `Confirmed by you · ${plural(changes.length, "change")} · version ${updated.version}.${allocationNote}`, updated, "STRATEGY_UPDATED", { changes, strategyId: updated.id }, new Date(nowMs))]
    : []
  return {
    ok: true,
    account: syncRunStates({
      ...account,
      strategies: account.strategies.map((item) => (item.id === updated.id ? updated : item)),
      runs,
      // A real change to a strategy's configuration lets dismissed opportunities be shown again.
      dismissedPairs: changes.length ? {} : account.dismissedPairs,
      activity: [...events, ...account.activity],
    }),
  }
}

export function cycleKey(snapshot: MarketDataSnapshot, strategy: Strategy, run: StrategyRun) {
  return `${snapshot.observedAt}|${snapshot.status}|${strategy.id}:${strategy.version}|${run.status}`
}

/**
 * One deterministic cycle for every strategy that should evaluate this
 * observation: Active strategies fully; Paused and Stopped strategies only to
 * manage positions they already hold (marks, take-profit, stop-loss) — never
 * new entries or proposals. Each strategy uses its own rules and book.
 * While the Agent is globally paused nothing automatic happens at all.
 */
export function runStrategyCycles(
  account: PracticeAccount,
  snapshot: MarketDataSnapshot,
  nowMs: number,
  seenKeys: Record<string, string> = {},
  options: { simulateFills?: boolean } = {}
): { account: PracticeAccount; evaluations: Record<string, CycleEvaluation>; keys: Record<string, string> } {
  const evaluations: Record<string, CycleEvaluation> = {}
  const keys = { ...seenKeys }
  let runs = account.runs
  let events: AgentActivity[] = []
  for (const strategy of account.strategies) {
    const run = runs[strategy.id]
    if (!run) continue
    // Pause (the strategy's or the Agent's) and Stop block NEW entries. Existing positions keep their
    // take-profit, stop-loss and invalidation exits, so pausing never strands risk.
    const exitsOnly = account.agentPaused === true || run.status !== "practice"
    if (exitsOnly && !run.book.positions.length) continue
    const key = cycleKey(snapshot, strategy, run)
    if (keys[strategy.id] === key) continue
    keys[strategy.id] = key
    const result = runPracticeCycle({ strategy, book: run.book, memory: run.memory ?? emptyMemory(), snapshot, nowMs, exitsOnly, simulateFills: options.simulateFills, dismissedPairs: account.dismissedPairs })
    if (!exitsOnly) evaluations[strategy.id] = result.evaluation
    runs = { ...runs, [strategy.id]: { ...run, book: result.book, memory: result.memory, updatedAt: iso(nowMs) } }
    events = [...result.events, ...events]
  }
  // An account-wide dismissal ends once no running strategy matches its pair at a fresh evaluation (never on stale data).
  let dismissedPairs = account.dismissedPairs
  if (dismissedPairs && Object.keys(dismissedPairs).length && effectiveStatus(snapshot, nowMs) === "fresh") {
    const stillQualifying = new Set(Object.values(runs).filter((run) => run.status === "practice").flatMap((run) => run.memory?.qualified ?? []))
    const kept = Object.fromEntries(Object.entries(dismissedPairs).filter(([key]) => stillQualifying.has(key)))
    if (Object.keys(kept).length !== Object.keys(dismissedPairs).length) dismissedPairs = kept
  }
  return { account: syncRunStates({ ...account, runs, dismissedPairs, activity: [...events, ...account.activity] }), evaluations, keys }
}

export function proposalViews(account: PracticeAccount): ProposalView[] {
  return account.strategies.flatMap((strategy) =>
    (account.runs[strategy.id]?.book.proposals ?? []).map((proposal) => ({ ...proposal, strategyId: strategy.id, strategyName: strategy.name }))
  )
}

function runWithProposal(account: PracticeAccount, proposalId: string) {
  const run = Object.values(account.runs).find((item) => item.book.proposals.some((proposal) => proposal.id === proposalId)) ?? null
  const strategy = run ? account.strategies.find((item) => item.id === run.strategyId) ?? null : null
  return { run, strategy }
}

/** Accept a Copilot proposal for the strategy that made it, after revalidating it. */
export function acceptStrategyProposal(account: PracticeAccount, proposalId: string, snapshot: MarketDataSnapshot, nowMs: number): RunOutcome {
  const { run, strategy } = runWithProposal(account, proposalId)
  if (!run || !strategy) return { ok: false, account, message: "This proposal is no longer active." }
  if (account.agentPaused) return { ok: false, account, message: "Your Agent is paused. Resume the Agent to act on this proposal." }
  const result = acceptProposal({ strategy, book: run.book, proposalId, snapshot, nowMs })
  if (!result.ok) return { ok: false, account, message: result.reason }
  return { ok: true, account: withRun(account, { ...run, book: result.book, updatedAt: iso(nowMs) }, [result.event]), message: "Simulated entry recorded. No funds moved." }
}

export function dismissStrategyProposal(account: PracticeAccount, proposalId: string, nowMs: number): RunOutcome {
  const { run } = runWithProposal(account, proposalId)
  if (!run) return { ok: true, account }
  // Remember the dismissal at the score level it was made: the next refresh doesn't re-announce the same market unchanged.
  const proposal = run.book.proposals.find((item) => item.id === proposalId)
  const memory = proposal ? { ...(run.memory ?? emptyMemory()), dismissed: { ...run.memory?.dismissed, [proposal.marketId]: Math.floor(proposal.score / 5) } } : run.memory
  return { ok: true, account: withRun(account, { ...run, book: dismissProposal(run.book, proposalId), memory, updatedAt: iso(nowMs) }), message: "Proposal dismissed." }
}

/**
 * Dismiss one grouped Mainnet opportunity (every member record behind its card, from any Observe or Copilot analysis source). Each member's own strategy remembers it, and the
 * canonical pair is dismissed account-wide at the group's score level, so another Observe strategy matching the same unchanged
 * pair (or another pool or source of it) can't instantly recreate the same visible opportunity. Only Practice records change: a Live
 * proposal is a server execution with its own approval / denial and is never touched here.
 */
export function dismissStrategyProposals(account: PracticeAccount, proposalIds: readonly string[], nowMs: number): RunOutcome {
  const views = proposalViews(account).filter((view) => proposalIds.includes(view.id))
  let next = account
  for (const id of proposalIds) next = dismissStrategyProposal(next, id, nowMs).account
  const pairs: Record<string, number> = { ...account.dismissedPairs }
  for (const view of views) {
    if (view.pairKey) pairs[view.pairKey] = Math.floor(Math.max(...views.filter((other) => other.pairKey === view.pairKey).map((other) => other.score)) / 5)
  }
  return { ok: true, account: Object.keys(pairs).length ? { ...next, dismissedPairs: pairs } : next, message: "Discovery dismissed." }
}

/** Manual close of one simulated position, priced for the strategy that owns it. */
export function closeStrategyPosition(account: PracticeAccount, positionId: string, snapshot: MarketDataSnapshot, nowMs: number): RunOutcome {
  const run = Object.values(account.runs).find((item) => item.book.positions.some((position) => position.id === positionId)) ?? null
  const strategy = run ? account.strategies.find((item) => item.id === run.strategyId) ?? null : null
  if (!run || !strategy) return { ok: false, account, message: "This position is already closed." }
  const result = closePracticePosition({ strategy, book: run.book, positionId, snapshot, nowMs })
  if (!result.ok) return { ok: false, account, message: result.reason }
  return { ok: true, account: withRun(account, { ...run, book: result.book, updatedAt: iso(nowMs) }, [result.event]), message: "Simulated position closed. No funds moved." }
}

export type RunSummary = {
  strategy: Strategy
  status: StrategyRunStatus
  /** Allocated capital this strategy holds (what the old UI called its capital limit). */
  capitalUsdc: number
  allocationUsdc: number
  reservedUsdc: number
  cashUsdc: number
  availableUsdc: number
  investedUsdc: number
  totalPnlUsdc: number
  todayPnlUsdc: number
  openPositions: number
  closedPositions: number
  tradesToday: number
  pendingProposals: number
  /** Share of this strategy's own daily loss limit used today (0–1+). */
  lossShare: number
}

export function runSummary(account: PracticeAccount, strategy: Strategy): RunSummary | null {
  const run = account.runs[strategy.id]
  if (!run) return null
  const metrics = practiceMetrics(run.book)
  const reserved = run.book.proposals.reduce((sum, proposal) => sum + proposal.sizeUsdc, 0)
  return {
    strategy,
    status: run.status,
    capitalUsdc: run.book.capitalUsdc,
    allocationUsdc: held(run),
    reservedUsdc: reserved,
    cashUsdc: metrics.cashUsdc,
    availableUsdc: Math.max(0, metrics.cashUsdc - reserved),
    investedUsdc: run.book.positions.reduce((sum, position) => sum + position.investedUsdc, 0),
    totalPnlUsdc: metrics.totalPnlUsdc,
    todayPnlUsdc: metrics.todayPnlUsdc,
    openPositions: metrics.openPositions,
    closedPositions: run.book.closed.length,
    tradesToday: metrics.tradesToday,
    pendingProposals: run.book.proposals.length,
    lossShare: strategy.limits.dailyLossLimitUsdc > 0 ? Math.max(0, -metrics.todayPnlUsdc) / strategy.limits.dailyLossLimitUsdc : 0,
  }
}

/**
 * Practice performance of one strategy, read from its own simulated book.
 * Nothing here is recomputed from other state: total is the book's equity minus
 * its capital, realized is the book's realized PnL, unrealized comes only from
 * its open positions. Live accounting is never involved.
 */
export type StrategyPerformance = {
  strategyId: string
  /** False until the strategy has opened at least one simulated position. Nothing is shown as zero history before that. */
  hasTraded: boolean
  realizedPnlUsdc: number
  unrealizedPnlUsdc: number
  totalPnlUsdc: number
  todayPnlUsdc: number
  openPositions: number
  /** Closed positions kept in the book (the book keeps the latest 50). */
  closedPositions: number
  closedCapped: boolean
  /** Newest realized exit, with the Activity event that recorded it (when still in history). */
  latestExit: { at: string; pair: string; realizedPnlUsdc: number; positionId: string; eventId: string | null } | null
}

export function strategyPerformance(account: PracticeAccount, strategyId: string): StrategyPerformance | null {
  const run = account.runs[strategyId]
  if (!run) return null
  const metrics = practiceMetrics(run.book)
  const newest = run.book.closed[0] ?? null
  const event = newest
    ? account.activity.find((item) => item.kind === "SIMULATED_EXIT" && item.strategyId === strategyId && (item.positionId ? item.positionId === newest.id : item.at === newest.closedAt))
    : null
  return {
    strategyId,
    hasTraded: run.book.closed.length > 0 || run.book.positions.length > 0 || run.book.realizedPnlUsdc !== 0,
    realizedPnlUsdc: round2(run.book.realizedPnlUsdc),
    unrealizedPnlUsdc: metrics.unrealizedPnlUsdc,
    totalPnlUsdc: metrics.totalPnlUsdc,
    todayPnlUsdc: metrics.todayPnlUsdc,
    openPositions: metrics.openPositions,
    closedPositions: run.book.closed.length,
    closedCapped: run.book.closed.length >= 50,
    latestExit: newest ? { at: newest.closedAt, pair: newest.pair, realizedPnlUsdc: newest.realizedPnlUsdc, positionId: newest.id, eventId: event?.id ?? null } : null,
  }
}

/** One row per started strategy. The Overview total is the sum of these rows. */
export function performanceRows(account: PracticeAccount): (StrategyPerformance & { name: string; status: StrategyRunStatus })[] {
  return startedStrategies(account).flatMap((strategy) => {
    const performance = strategyPerformance(account, strategy.id)
    return performance ? [{ ...performance, name: strategy.name, status: account.runs[strategy.id].status }] : []
  })
}

export function runSummaries(account: PracticeAccount): RunSummary[] {
  return startedStrategies(account)
    .map((strategy) => runSummary(account, strategy))
    .filter((item): item is RunSummary => item != null)
}

type LegacyAccount = {
  strategies?: Strategy[]
  activeStrategyId?: string | null
  runStatus?: "practice" | "paused" | null
  book?: PracticeBook | null
  memory?: EngineMemory | null
  activity?: AgentActivity[]
  updatedAt?: string
  runs?: Record<string, StrategyRun>
  focusStrategyId?: string | null
  agentPaused?: boolean
  agentPausedAt?: string | null
}

/**
 * v2 (single active strategy) → v3 (one run per strategy). The previously
 * active strategy keeps its book, memory and status. Other strategies had no
 * book in v2 (they were stopped), so they stay stopped without a run.
 */
export function migrateLegacyAccount(value: LegacyAccount): PracticeAccount {
  const strategies = value.strategies ?? []
  if (value.runs) {
    return syncRunStates({
      strategies,
      runs: value.runs,
      focusStrategyId: value.focusStrategyId ?? null,
      agentPaused: value.agentPaused === true,
      agentPausedAt: value.agentPausedAt ?? null,
      activity: value.activity ?? [],
      updatedAt: value.updatedAt ?? new Date(0).toISOString(),
    })
  }
  const runs: Record<string, StrategyRun> = {}
  const activeId = value.activeStrategyId ?? null
  if (activeId && value.runStatus && value.book && strategies.some((item) => item.id === activeId)) {
    const at = value.updatedAt ?? new Date(0).toISOString()
    runs[activeId] = { strategyId: activeId, status: value.runStatus, book: value.book, memory: value.memory ?? emptyMemory(), startedAt: at, updatedAt: at }
  }
  return syncRunStates({
    strategies: strategies.map((item) => (runs[item.id] || item.runState === "draft" ? item : { ...item, runState: "stopped" as const })),
    runs,
    focusStrategyId: activeId && runs[activeId] ? activeId : null,
    activity: value.activity ?? [],
    updatedAt: value.updatedAt ?? new Date(0).toISOString(),
  })
}
