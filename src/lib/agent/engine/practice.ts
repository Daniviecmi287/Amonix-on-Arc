import { FRESHNESS, PRACTICE } from "@/lib/agent/engine/config"
import { decide, estimateImpactBps, type DecisionContext } from "@/lib/agent/engine/decision"
import { decisionTag } from "@/lib/agent/engine/decisionTag"
import { applyHardFilters } from "@/lib/agent/engine/discovery"
import { scoreMarket } from "@/lib/agent/engine/scoring"
import type { EvaluatedMarket, MarketDecision, PolicyResult } from "@/lib/agent/engine/types"
import type { MarketDataSnapshot, MarketDataStatus, NormalizedMarket } from "@/lib/agent/market/types"
import { makeId } from "@/lib/agent/strategyDraft"
import { discoveryPairKey } from "@/lib/agent/discoveryFeed"
import type { AgentActivity, AgentMode, DecisionProvenance, MarketFacts, PolicyCheck, Strategy } from "@/lib/agent/types"

/**
 * Practice engine. Real Arc market data, simulated money.
 *
 * Nothing here constructs, signs or submits a transaction. Entries and exits
 * are bookkeeping on a simulated capital ledger, priced from observed market
 * data with an estimated price impact.
 */

export type ExitReason = "take_profit" | "stop_loss" | "invalidated" | "manual"

export type PracticePosition = {
  id: string
  marketId: string
  poolAddress: string
  pair: string
  baseSymbol: string
  quoteSymbol: string
  dexName: string | null
  openedAt: string
  /** Observed market price at entry. */
  marketPriceAtEntry: number
  /** Effective simulated entry price, including estimated impact. */
  entryPriceUsd: number
  quantity: number
  investedUsdc: number
  lastPriceUsd: number
  lastPriceAt: string
  /** Position value at the start of the current UTC day (for Today PnL). */
  dayStartValueUsdc: number | null
  takeProfitPct: number
  stopLossPct: number
  entryScore: number
  strategyId: string
  strategyVersion: number
}

export type ClosedPracticePosition = PracticePosition & {
  closedAt: string
  exitPriceUsd: number
  proceedsUsdc: number
  realizedPnlUsdc: number
  exitReason: ExitReason
}

export type PracticeProposal = {
  id: string
  marketId: string
  pair: string
  createdAt: string
  observedAt: string
  sizeUsdc: number
  priceUsd: number
  score: number
  estImpactBps: number | null
  eventId: string
  /** Strategy version that produced the proposal. A changed strategy invalidates it. */
  strategyVersion?: number
  /** The strategy's mode when the record was created (a snapshot). Absent on records created before it was stored. */
  strategyMode?: AgentMode
  /** Canonical chain + token identity of the pair (see discoveryPairKey): what Observe discoveries are grouped and dismissed by. */
  pairKey?: string
  poolAddress?: string
  dexName?: string | null
  liquidityUsd?: number | null
  /** Momentum / Pullback context shown next to the score (Observe). */
  context?: string | null
}

export type PracticeLedger = {
  /** UTC day, YYYY-MM-DD. */
  day: string
  entries: number
  volumeUsdc: number
  realizedPnlUsdc: number
}

export type PracticeBook = {
  capitalUsdc: number
  cashUsdc: number
  realizedPnlUsdc: number
  positions: PracticePosition[]
  closed: ClosedPracticePosition[]
  proposals: PracticeProposal[]
  ledger: PracticeLedger
}

export type EngineMemory = {
  /** Last recorded decision key per market, so unchanged decisions are not re-recorded. */
  decisionKeys: Record<string, string>
  dataStatus: MarketDataStatus | null
  refreshKey: string | null
  /** Last recorded HOLD bucket per position. */
  holdBuckets: Record<string, number>
  /**
   * Discoveries the user dismissed, by market: the score bucket (see decisionKey) they were dismissed at. A still-qualifying
   * market with the same bucket is not shown again on the next refresh; a material change (another bucket) or a market that
   * stopped qualifying clears it, so the market can surface again.
   */
  dismissed?: Record<string, number>
  /** Canonical pairs this strategy matched at its last fresh evaluation (including dismissed ones). Lets an account-wide dismissal end when no strategy matches the pair any more. */
  qualified?: string[]
}

export type FocusEntry = {
  marketId: string
  pair: string
  score: number
  decision: MarketDecision["kind"] | null
  /** Why the Agent did or didn't act, e.g. "Score passed · Momentum too weak". */
  reason?: string | null
}

export type CycleEvaluation = {
  observedAt: string | null
  status: MarketDataStatus
  providerLabel: string
  evaluated: number
  passedFilters: number
  candidates: number
  focus: FocusEntry[]
  items: EvaluatedMarket[]
  decisions: Record<string, MarketDecision>
}

const EXIT_LABEL: Record<ExitReason, string> = {
  take_profit: "Take-profit reached",
  stop_loss: "Stop-loss reached",
  invalidated: "Strategy invalidated",
  manual: "Closed by you",
}

export const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const round2 = (value: number) => Math.round(value * 100) / 100
const usdc = (value: number) => `${value.toLocaleString("en-US", { maximumFractionDigits: 2 })} USDC`
const signedUsd = (value: number) => `${value < 0 ? "-" : "+"}$${Math.abs(value).toFixed(2)}`

export function newPracticeBook(capitalUsdc: number, nowMs: number): PracticeBook {
  return {
    capitalUsdc,
    cashUsdc: capitalUsdc,
    realizedPnlUsdc: 0,
    positions: [],
    closed: [],
    proposals: [],
    ledger: { day: utcDay(nowMs), entries: 0, volumeUsdc: 0, realizedPnlUsdc: 0 },
  }
}

export function emptyMemory(): EngineMemory {
  return { decisionKeys: {}, dataStatus: null, refreshKey: null, holdBuckets: {} }
}

/** Effective data status at `nowMs`: fresh data ages into stale. */
export function effectiveStatus(snapshot: MarketDataSnapshot, nowMs: number): MarketDataStatus {
  if (snapshot.status === "unavailable" || !snapshot.observedAt) return "unavailable"
  const age = nowMs - Date.parse(snapshot.observedAt)
  if (snapshot.status === "stale" || age > FRESHNESS.staleAfterMs) return "stale"
  return "fresh"
}

/** Starts a new UTC day: resets the daily ledger and marks positions for Today PnL. */
function rollDay(book: PracticeBook, nowMs: number): PracticeBook {
  const day = utcDay(nowMs)
  if (book.ledger.day === day) return book
  return {
    ...book,
    ledger: { day, entries: 0, volumeUsdc: 0, realizedPnlUsdc: 0 },
    positions: book.positions.map((position) => ({ ...position, dayStartValueUsdc: position.quantity * position.lastPriceUsd })),
  }
}

export function markValue(position: PracticePosition) {
  return position.quantity * position.lastPriceUsd
}

export type PracticeMetrics = {
  equityUsdc: number
  cashUsdc: number
  totalPnlUsdc: number
  todayPnlUsdc: number
  unrealizedPnlUsdc: number
  tradesToday: number
  openPositions: number
}

export function practiceMetrics(book: PracticeBook): PracticeMetrics {
  const marked = book.positions.reduce((sum, position) => sum + markValue(position), 0)
  const unrealized = book.positions.reduce((sum, position) => sum + markValue(position) - position.investedUsdc, 0)
  const today =
    book.ledger.realizedPnlUsdc +
    book.positions.reduce((sum, position) => sum + markValue(position) - (position.dayStartValueUsdc ?? position.investedUsdc), 0)
  const equity = book.cashUsdc + marked
  return {
    equityUsdc: round2(equity),
    cashUsdc: round2(book.cashUsdc),
    totalPnlUsdc: round2(equity - book.capitalUsdc),
    todayPnlUsdc: round2(today),
    unrealizedPnlUsdc: round2(unrealized),
    tradesToday: book.ledger.entries,
    openPositions: book.positions.length,
  }
}

export function evaluateMarkets(strategy: Strategy, markets: NormalizedMarket[], nowMs: number, stale: boolean): EvaluatedMarket[] {
  return markets.map((market) => {
    const filters = applyHardFilters(market, strategy.criteria, strategy.limits.minLiquidityUsd, nowMs)
    return {
      market,
      filters,
      passed: filters.every((check) => check.passed),
      score: scoreMarket(market, {
        minLiquidityUsd: strategy.limits.minLiquidityUsd,
        entryStyle: strategy.criteria.entryStyle,
        nowMs,
        stale,
      }),
    }
  })
}

export function marketFacts(market: NormalizedMarket): MarketFacts {
  return {
    priceUsd: market.priceUsd,
    change: { ...market.change },
    liquidityUsd: market.liquidityUsd,
    volume24hUsd: market.volume24hUsd,
    txns24h: { ...market.txns24h },
    poolCreatedAt: market.poolCreatedAt,
    fdvUsd: market.fdvUsd,
    marketCapUsd: market.marketCapUsd,
  }
}

function provenanceFor(
  item: EvaluatedMarket,
  decision: MarketDecision,
  snapshot: MarketDataSnapshot,
  strategy: Strategy
): DecisionProvenance {
  return {
    provider: snapshot.provider,
    providerLabel: snapshot.providerLabel,
    observedAt: snapshot.observedAt ?? new Date(0).toISOString(),
    network: "Arc",
    chainId: item.market.chainId,
    marketId: item.market.id,
    poolAddress: item.market.poolAddress,
    dexName: item.market.dexName,
    pair: item.market.pair,
    facts: marketFacts(item.market),
    score: decision.score,
    filters: item.filters,
    decision: decision.kind,
    reasonCodes: decision.reasonCodes,
    strategyId: strategy.id,
    strategyVersion: strategy.version,
    strategyMode: strategy.mode,
    proposedSizeUsdc: decision.proposedSizeUsdc,
    estImpactBps: decision.estImpactBps,
  }
}

const toChecks = (checks: PolicyResult[]): PolicyCheck[] =>
  checks.map((check) => ({ id: check.id, label: check.label, passed: check.passed, detail: check.detail }))

function decisionEvent(
  item: EvaluatedMarket,
  decision: MarketDecision,
  snapshot: MarketDataSnapshot,
  strategy: Strategy,
  at: Date,
  extra?: Partial<AgentActivity>
): AgentActivity {
  const failed = decision.policyChecks.find((check) => !check.passed)
  const base = {
    id: makeId("event"),
    at: at.toISOString(),
    environment: "practice" as const,
    strategyName: strategy.name,
    strategyId: strategy.id,
    pair: item.market.pair,
    score: decision.score.total,
    assessment: decision.assessment,
    policyChecks: toChecks(decision.policyChecks),
    provenance: provenanceFor(item, decision, snapshot, strategy),
  }
  if (decision.kind === "WAIT") {
    return { ...base, kind: "WAIT", title: item.market.pair, subtitle: decision.rationale, outcome: "No action", ...extra }
  }
  if (decision.kind === "BLOCK") {
    return {
      ...base,
      kind: "BLOCKED",
      title: item.market.pair,
      subtitle: decision.rationale,
      outcome: "No funds moved.",
      block: failed
        ? {
            proposal:
              decision.proposedSizeUsdc != null
                ? `Simulated buy of ${usdc(decision.proposedSizeUsdc)} in ${item.market.base.symbol}`
                : `Entry into ${item.market.pair}`,
            policy: failed.label,
            allowed: failed.detail,
            allowedLabel: "Policy result",
            requested: "",
          }
        : undefined,
      ...extra,
    }
  }
  // Arc Mainnet analysis, never a Live trade: the wording says which mode would have acted. Live proposals are Arc Testnet
  // executions shown in the Live tab ("Live trade proposed" / "Autopilot trade awaiting approval").
  const title =
    strategy.mode === "autopilot"
      ? `Mainnet analysis · Autopilot would act on ${item.market.base.symbol}`
      : strategy.mode === "copilot"
        ? `Mainnet analysis · Copilot would propose ${item.market.base.symbol}`
        : `Mainnet opportunity · ${item.market.base.symbol}`
  return {
    ...base,
    kind: "PROPOSED",
    title,
    subtitle: `${usdc(decision.proposedSizeUsdc ?? 0)} indicative · ${decision.rationale}`,
    outcome: "Analysis only. Nothing executes from here; Live proposals appear in the Live tab.",
    ...extra,
  }
}

function enterPosition(
  book: PracticeBook,
  item: EvaluatedMarket,
  decision: MarketDecision,
  snapshot: MarketDataSnapshot,
  strategy: Strategy,
  at: Date,
  source: "agent" | "user"
): { book: PracticeBook; event: AgentActivity } | null {
  const price = item.market.priceUsd
  const size = decision.proposedSizeUsdc
  if (price == null || price <= 0 || size == null || size <= 0 || size > book.cashUsdc) return null
  const impact = decision.estImpactBps ?? 0
  const entryPrice = price * (1 + impact / 10_000)
  const quantity = size / entryPrice
  const position: PracticePosition = {
    id: makeId("position"),
    marketId: item.market.id,
    poolAddress: item.market.poolAddress,
    pair: item.market.pair,
    baseSymbol: item.market.base.symbol,
    quoteSymbol: item.market.quote.symbol,
    dexName: item.market.dexName,
    openedAt: at.toISOString(),
    marketPriceAtEntry: price,
    entryPriceUsd: entryPrice,
    quantity,
    investedUsdc: size,
    lastPriceUsd: price,
    lastPriceAt: snapshot.observedAt ?? at.toISOString(),
    dayStartValueUsdc: null,
    takeProfitPct: strategy.criteria.takeProfitPct,
    stopLossPct: strategy.criteria.stopLossPct,
    entryScore: decision.score.total,
    strategyId: strategy.id,
    strategyVersion: strategy.version,
  }
  const next: PracticeBook = {
    ...book,
    cashUsdc: round2(book.cashUsdc - size),
    positions: [...book.positions, position],
    ledger: { ...book.ledger, entries: book.ledger.entries + 1, volumeUsdc: round2(book.ledger.volumeUsdc + size) },
  }
  const event: AgentActivity = {
    ...decisionEvent(item, decision, snapshot, strategy, at),
    kind: "SIMULATED_ENTRY",
    positionId: position.id,
    title: `Simulated buy · ${item.market.base.symbol}`,
    subtitle: `${usdc(size)} → ${quantity.toLocaleString("en-US", { maximumSignificantDigits: 6 })} ${item.market.base.symbol}`,
    outcome: "Simulated — no funds moved.",
    trade: {
      side: "BUY",
      amountIn: size,
      assetIn: item.market.quote.symbol,
      assetOut: item.market.base.symbol,
      amountOut: quantity,
      priceUsd: entryPrice,
      slippageBps: impact,
      network: "Arc",
    },
    execution: { txHash: null, network: "Arc", timestamp: at.toISOString(), source },
  }
  return { book: next, event }
}

function exitPosition(
  book: PracticeBook,
  position: PracticePosition,
  market: NormalizedMarket,
  reason: ExitReason,
  strategy: Strategy,
  snapshot: MarketDataSnapshot,
  at: Date
): { book: PracticeBook; event: AgentActivity } | null {
  const price = market.priceUsd
  if (price == null || price <= 0) return null
  const impact = estimateImpactBps(position.quantity * price, market.liquidityUsd, market.feeBps) ?? 0
  const exitPrice = price * (1 - impact / 10_000)
  const proceeds = round2(position.quantity * exitPrice)
  const realized = round2(proceeds - position.investedUsdc)
  const closed: ClosedPracticePosition = {
    ...position,
    lastPriceUsd: price,
    lastPriceAt: snapshot.observedAt ?? at.toISOString(),
    closedAt: at.toISOString(),
    exitPriceUsd: exitPrice,
    proceedsUsdc: proceeds,
    realizedPnlUsdc: realized,
    exitReason: reason,
  }
  const next: PracticeBook = {
    ...book,
    cashUsdc: round2(book.cashUsdc + proceeds),
    realizedPnlUsdc: round2(book.realizedPnlUsdc + realized),
    positions: book.positions.filter((item) => item.id !== position.id),
    closed: [closed, ...book.closed].slice(0, 50),
    ledger: { ...book.ledger, realizedPnlUsdc: round2(book.ledger.realizedPnlUsdc + realized) },
  }
  const event: AgentActivity = {
    id: makeId("event"),
    kind: "SIMULATED_EXIT",
    positionId: position.id,
    at: at.toISOString(),
    environment: "practice",
    strategyName: strategy.name,
    strategyId: strategy.id,
    pair: position.pair,
    title: `Simulated sell · ${position.baseSymbol}`,
    subtitle: `${EXIT_LABEL[reason]} · ${signedUsd(realized)}`,
    assessment:
      reason === "manual"
        ? "Closed by you at the latest observed market price."
        : reason === "invalidated"
          ? "The market no longer meets the strategy's hard filters, so the simulated position was closed."
          : `${EXIT_LABEL[reason]} (${((price / position.entryPriceUsd - 1) * 100).toFixed(2)}% from simulated entry).`,
    outcome: "Simulated — no funds moved.",
    trade: {
      side: "SELL",
      amountIn: position.quantity,
      assetIn: position.baseSymbol,
      assetOut: position.quoteSymbol,
      amountOut: proceeds,
      priceUsd: exitPrice,
      slippageBps: impact,
      network: "Arc",
      realizedPnlUsdc: realized,
    },
    execution: { txHash: null, network: "Arc", timestamp: at.toISOString(), source: reason === "manual" ? "user" : "agent" },
  }
  return { book: next, event }
}

function contextFor(strategy: Strategy, book: PracticeBook, stale: boolean, nowMs: number): DecisionContext {
  const metrics = practiceMetrics(book)
  const reserved = book.proposals.reduce((sum, proposal) => sum + proposal.sizeUsdc, 0)
  return {
    mode: strategy.mode,
    limits: strategy.limits,
    criteria: strategy.criteria,
    stale,
    holdingMarketIds: new Set(book.positions.map((position) => position.marketId)),
    pendingMarketIds: new Set(),
    cooldownMarketIds: new Set(
      book.closed
        .filter((position) => nowMs - Date.parse(position.closedAt) < PRACTICE.reentryCooldownMs)
        .map((position) => position.marketId)
    ),
    openPositions: book.positions.length + book.proposals.length,
    cashUsdc: Math.max(0, book.cashUsdc - reserved),
    tradesToday: book.ledger.entries,
    volumeTodayUsdc: book.ledger.volumeUsdc,
    lossTodayUsdc: Math.max(0, -metrics.todayPnlUsdc),
  }
}

const decisionKey = (decision: MarketDecision) =>
  `${decision.kind}|${decision.reasonCodes.join(",")}|${Math.floor(decision.score.total / 5)}`

export type CycleInput = {
  strategy: Strategy
  book: PracticeBook
  memory: EngineMemory
  snapshot: MarketDataSnapshot
  nowMs: number
  /**
   * Paused and stopped strategies keep managing the simulated positions they
   * already hold (marking, take-profit, stop-loss) but never open new ones.
   */
  exitsOnly?: boolean
  /**
   * False in the product: decisions are evaluated and recorded, but no simulated fill is ever booked, so
   * nothing masquerades as a real execution. Defaults to true for the engine's own tests and legacy use.
   */
  simulateFills?: boolean
  /**
   * Observe discoveries the user dismissed account-wide, by canonical pair: the score bucket they were dismissed at. A strategy
   * whose match for that pair is unchanged (same bucket) does not recreate the card; another bucket surfaces it again.
   */
  dismissedPairs?: Record<string, number>
}
export type CycleResult = {
  book: PracticeBook
  memory: EngineMemory
  /** Newest first. Only meaningful changes — unchanged decisions are not re-recorded. */
  events: AgentActivity[]
  evaluation: CycleEvaluation
}

/**
 * One deterministic evaluation over the latest market snapshot:
 * mark positions → exits → discovery → score → decide → (simulated) act.
 */
export function runPracticeCycle(input: CycleInput): CycleResult {
  const { strategy, snapshot, nowMs } = input
  const at = new Date(nowMs)
  const status = effectiveStatus(snapshot, nowMs)
  const stale = status !== "fresh"
  const events: AgentActivity[] = []
  let book = rollDay(input.book, nowMs)
  const memory: EngineMemory = {
    ...input.memory,
    decisionKeys: { ...input.memory.decisionKeys },
    holdBuckets: { ...input.memory.holdBuckets },
    dismissed: { ...input.memory.dismissed },
  }

  // Data status transitions are recorded once, not on every refresh.
  if (status !== memory.dataStatus) {
    if (status === "unavailable") {
      events.push(eventOf("PROVIDER_ERROR", "Market data unavailable", snapshot.error ?? "The market data provider could not be reached. No decisions were made.", strategy, at))
    } else if (status === "stale") {
      events.push(eventOf("DATA_STALE", "Market data stale", "New entries are paused until fresh market data arrives.", strategy, at))
    }
    memory.dataStatus = status
  }

  const emptyEvaluation: CycleEvaluation = {
    observedAt: snapshot.observedAt,
    status,
    providerLabel: snapshot.providerLabel,
    evaluated: 0,
    passedFilters: 0,
    candidates: 0,
    focus: [],
    items: [],
    decisions: {},
  }
  if (status === "unavailable") return { book, memory, events, evaluation: emptyEvaluation }

  const items = evaluateMarkets(strategy, snapshot.markets, nowMs, stale)
  const byId = new Map(items.map((item) => [item.market.id, item]))

  // 1) Mark open positions and evaluate exits (exits need fresh prices).
  for (const position of [...book.positions]) {
    const item = byId.get(position.marketId)
    const price = item?.market.priceUsd
    if (!item || price == null || price <= 0 || stale) continue
    book = {
      ...book,
      positions: book.positions.map((entry) =>
        entry.id === position.id ? { ...entry, lastPriceUsd: price, lastPriceAt: snapshot.observedAt ?? at.toISOString() } : entry
      ),
    }
    const changePct = (price / position.entryPriceUsd - 1) * 100
    const invalidated = item.filters.some(
      (check) => !check.passed && (check.code === "LIQUIDITY_BELOW_MIN" || check.code === "LIQUIDITY_MISSING" || check.code === "SYMBOL_UNVERIFIED")
    )
    const reason: ExitReason | null =
      changePct >= position.takeProfitPct ? "take_profit" : changePct <= -position.stopLossPct ? "stop_loss" : invalidated ? "invalidated" : null
    if (reason) {
      const exited = exitPosition(book, position, item.market, reason, strategy, snapshot, at)
      if (exited) {
        book = exited.book
        events.push(exited.event)
        delete memory.holdBuckets[position.id]
      }
      continue
    }
    const bucket = Math.trunc(changePct / PRACTICE.holdBucketPct)
    if (memory.holdBuckets[position.id] !== bucket) {
      memory.holdBuckets[position.id] = bucket
      events.push({
        id: makeId("event"),
        kind: "HOLD",
        at: at.toISOString(),
        environment: "practice",
        strategyName: strategy.name,
        strategyId: strategy.id,
        pair: position.pair,
        title: `Holding ${position.baseSymbol}`,
        subtitle: `${changePct >= 0 ? "+" : ""}${changePct.toFixed(2)}% from simulated entry · exits at +${position.takeProfitPct}% / -${position.stopLossPct}%`,
        assessment: "Exit conditions have not been reached.",
        outcome: "Hold",
      })
    }
  }

  // Paused / stopped strategy: positions were managed above. No new entries or
  // proposals; existing proposals are left as they are (acceptance re-checks state).
  if (input.exitsOnly) {
    return { book, memory, events: events.reverse(), evaluation: { ...emptyEvaluation, evaluated: items.length } }
  }

  // 2) Re-validate pending proposals against the new data; decisions below replace stale ones.
  const decisions: Record<string, MarketDecision> = {}
  const pendingByMarket = new Map(book.proposals.map((proposal) => [proposal.marketId, proposal]))
  book = { ...book, proposals: [] }

  // 3) Decide, highest score first, updating the policy context as simulated entries happen.
  const ordered = [...items].sort((a, b) => b.score.total - a.score.total)
  let entriesThisCycle = 0
  let waitsRecorded = 0
  let filterBlocksRecorded = 0
  // Markets that qualify as a Discovery this cycle. A dismissal is forgotten once its market stops qualifying (or changes materially).
  const qualifying = new Set<string>()
  const qualifiedPairs = new Set<string>()
  for (const item of ordered) {
    const ctx = contextFor(strategy, book, stale, nowMs)
    let decision = decide(item, ctx)
    if (!decision) continue

    const pending = pendingByMarket.get(item.market.id)
    const bucket = Math.floor(decision.score.total / 5)
    // Observe radar: a market that clears the filters and the score threshold is a Discovery (Momentum / Pullback are context).
    if (strategy.mode === "observe" && decision.reasonCodes[0] === "OBSERVE_MATCH") {
      decisions[item.market.id] = decision
      qualifying.add(item.market.id)
      const pairKey = discoveryPairKey(item.market)
      qualifiedPairs.add(pairKey)
      if (memory.dismissed?.[item.market.id] === bucket) continue // dismissed at this level: not shown again until it changes
      if (memory.dismissed && item.market.id in memory.dismissed) delete memory.dismissed[item.market.id]
      // Dismissed account-wide (another strategy's card for the same canonical pair, or another pool): same level = still dismissed.
      if (input.dismissedPairs?.[pairKey] === bucket) continue
      const context = [decision.policyChecks.find((check) => check.id === "signal"), decision.policyChecks.find((check) => check.id === "pullback")]
        .filter((check): check is PolicyResult => check != null)
        .map((check) => check.detail.split(" · ")[0])
        .join("; ")
      const proposal: PracticeProposal = {
        id: pending?.id ?? makeId("proposal"),
        marketId: item.market.id,
        pair: item.market.pair,
        createdAt: pending?.createdAt ?? at.toISOString(),
        observedAt: snapshot.observedAt ?? at.toISOString(),
        sizeUsdc: 0,
        priceUsd: item.market.priceUsd ?? 0,
        score: decision.score.total,
        estImpactBps: null,
        eventId: pending?.eventId ?? "",
        strategyVersion: strategy.version,
        strategyMode: strategy.mode,
        pairKey,
        poolAddress: item.market.poolAddress,
        dexName: item.market.dexName,
        liquidityUsd: item.market.liquidityUsd,
        context: context || null,
      }
      if (!pending) {
        const event: AgentActivity = {
          ...decisionEvent(item, decision, snapshot, strategy, at, { proposalId: proposal.id }),
          kind: "PROPOSED",
          title: `Mainnet opportunity discovered · ${item.market.pair}`,
          subtitle: decision.rationale,
          outcome: "Discovery only. Never executes. Nothing to approve.",
        }
        proposal.eventId = event.id
        events.push(event)
      }
      book = { ...book, proposals: [...book.proposals, proposal] }
      memory.decisionKeys[item.market.id] = decisionKey(decision)
      continue
    }
    if (decision.kind === "PROPOSE" && strategy.mode === "autopilot" && entriesThisCycle >= PRACTICE.maxEntriesPerCycle) {
      decision = {
        ...decision,
        kind: "WAIT",
        reasonCodes: ["ENTRY_PACING"],
        rationale: "One simulated entry per evaluation. This market will be re-evaluated on the next refresh.",
        proposedSizeUsdc: null,
      }
    }
    decisions[item.market.id] = decision

    if (decision.kind === "PROPOSE") {
      if (strategy.mode === "autopilot" && input.simulateFills === false) {
        // The conditions passed, but nothing executes until Live is set up and authorized. Record the decision, not a fill.
        if (memory.decisionKeys[item.market.id] !== decisionKey(decision)) {
          events.push({
            ...decisionEvent(item, decision, snapshot, strategy, at),
            outcome: "No order was placed. Execution needs Live setup, Agent Capital and your authorization.",
          })
          memory.decisionKeys[item.market.id] = decisionKey(decision)
        }
        continue
      }
      if (strategy.mode === "autopilot") {
        const entered = enterPosition(book, item, decision, snapshot, strategy, at, "agent")
        if (entered) {
          book = entered.book
          events.push(entered.event)
          entriesThisCycle += 1
          memory.decisionKeys[item.market.id] = decisionKey(decision)
        }
        continue
      }
      // Copilot: keep or create a pending proposal. A still-valid proposal is not re-announced.
      qualifying.add(item.market.id)
      const copilotPair = discoveryPairKey(item.market)
      qualifiedPairs.add(copilotPair)
      if (memory.dismissed?.[item.market.id] === bucket) continue // dismissed at this level: not shown again until it changes
      if (memory.dismissed && item.market.id in memory.dismissed) delete memory.dismissed[item.market.id]
      // The same Mainnet opportunity dismissed as a group (any source): unchanged = still dismissed.
      if (input.dismissedPairs?.[copilotPair] === bucket) continue
      const proposal: PracticeProposal = {
        id: pending?.id ?? makeId("proposal"),
        marketId: item.market.id,
        pair: item.market.pair,
        createdAt: pending?.createdAt ?? at.toISOString(),
        observedAt: snapshot.observedAt ?? at.toISOString(),
        sizeUsdc: decision.proposedSizeUsdc ?? 0,
        priceUsd: item.market.priceUsd ?? 0,
        score: decision.score.total,
        estImpactBps: decision.estImpactBps,
        eventId: pending?.eventId ?? "",
        strategyVersion: strategy.version,
        strategyMode: strategy.mode,
        pairKey: copilotPair,
        poolAddress: item.market.poolAddress,
        dexName: item.market.dexName,
        liquidityUsd: item.market.liquidityUsd,
      }
      if (!pending) {
        const event = decisionEvent(item, decision, snapshot, strategy, at, { proposalId: proposal.id })
        proposal.eventId = event.id
        events.push(event)
      }
      book = { ...book, proposals: [...book.proposals, proposal] }
      memory.decisionKeys[item.market.id] = decisionKey(decision)
      continue
    }

    const key = decisionKey(decision)
    if (memory.decisionKeys[item.market.id] === key) continue
    memory.decisionKeys[item.market.id] = key
    const quiet = decision.reasonCodes.includes("ALREADY_HOLDING")
    if (quiet) continue
    if (decision.kind === "WAIT") {
      if (!item.passed || waitsRecorded >= PRACTICE.waitRecordsPerCycle) continue
      waitsRecorded += 1
    }
    if (decision.kind === "BLOCK" && !item.passed) {
      if (filterBlocksRecorded >= PRACTICE.waitRecordsPerCycle) continue
      filterBlocksRecorded += 1
    }
    events.push(decisionEvent(item, decision, snapshot, strategy, at))
  }

  // A dismissal ends once its market no longer qualifies (never while the data is stale: nothing was really re-evaluated).
  if (!stale && memory.dismissed) for (const id of Object.keys(memory.dismissed)) if (!qualifying.has(id)) delete memory.dismissed[id]
  // The canonical pairs this strategy matches now (an account-wide dismissal ends when no strategy matches its pair any more).
  if (!stale) memory.qualified = [...qualifiedPairs]

  const passed = items.filter((item) => item.passed)
  const candidates = passed.filter((item) => item.score.total >= strategy.limits.minOpportunityScore)
  const focus: FocusEntry[] = [...passed]
    .sort((a, b) => b.score.total - a.score.total)
    .slice(0, 5)
    .map((item) => ({
      marketId: item.market.id,
      pair: item.market.pair,
      score: item.score.total,
      decision: decisions[item.market.id]?.kind ?? null,
      reason: decisionTag(decisions[item.market.id], strategy.limits.minOpportunityScore),
    }))

  // A refresh is only recorded when the picture materially changes.
  const refreshKey = `${items.length}|${passed.length}|${candidates.length}|${focus.slice(0, 3).map((entry) => entry.marketId).join(",")}`
  if (refreshKey !== memory.refreshKey) {
    memory.refreshKey = refreshKey
    events.push({
      ...eventOf(
        "MARKET_REFRESH",
        `Evaluated ${items.length} discovered pools`,
        `${passed.length} passed hard filters · ${candidates.length} candidate${candidates.length === 1 ? "" : "s"}`,
        strategy,
        at
      ),
    })
  }

  return {
    book,
    memory,
    events: events.reverse(),
    evaluation: {
      observedAt: snapshot.observedAt,
      status,
      providerLabel: snapshot.providerLabel,
      evaluated: items.length,
      passedFilters: passed.length,
      candidates: candidates.length,
      focus,
      items,
      decisions,
    },
  }
}

function eventOf(kind: AgentActivity["kind"], title: string, subtitle: string, strategy: Strategy, at: Date): AgentActivity {
  return { id: makeId("event"), kind, at: at.toISOString(), environment: "practice", strategyName: strategy.name, strategyId: strategy.id, title, subtitle }
}

export type ActionResult =
  | { ok: true; book: PracticeBook; event: AgentActivity }
  | { ok: false; reason: string }

/** Copilot approval: re-checks the proposal against current data before a simulated entry. */
export function acceptProposal(input: {
  strategy: Strategy
  book: PracticeBook
  proposalId: string
  snapshot: MarketDataSnapshot
  nowMs: number
}): ActionResult {
  const { strategy, snapshot, nowMs } = input
  const proposal = input.book.proposals.find((item) => item.id === input.proposalId)
  if (!proposal) return { ok: false, reason: "This proposal is no longer active." }
  if (strategy.runState === "paused") return { ok: false, reason: `${strategy.name} is paused. Resume it to act on this proposal.` }
  if (strategy.runState === "stopped") return { ok: false, reason: `${strategy.name} is stopped, so it doesn't open new positions.` }
  if (proposal.strategyVersion != null && proposal.strategyVersion !== strategy.version) {
    return { ok: false, reason: `${strategy.name} changed since this proposal (version ${proposal.strategyVersion} → ${strategy.version}). It will be re-evaluated on the next refresh.` }
  }
  const status = effectiveStatus(snapshot, nowMs)
  if (status !== "fresh") return { ok: false, reason: "Market data is stale. Refresh before simulating an entry." }
  const market = snapshot.markets.find((item) => item.id === proposal.marketId)
  if (!market) return { ok: false, reason: "This market is no longer in the latest discovery results." }
  const book = rollDay({ ...input.book, proposals: input.book.proposals.filter((item) => item.id !== proposal.id) }, nowMs)
  const [item] = evaluateMarkets(strategy, [market], nowMs, false)
  const decision = decide(item, contextFor(strategy, book, false, nowMs))
  if (!decision || decision.kind !== "PROPOSE") {
    return { ok: false, reason: decision?.rationale ?? "The market no longer meets your strategy criteria." }
  }
  const entered = enterPosition(book, item, decision, snapshot, strategy, new Date(nowMs), "user")
  return entered ? { ok: true, book: entered.book, event: entered.event } : { ok: false, reason: "The simulated entry could not be priced." }
}

export function dismissProposal(book: PracticeBook, proposalId: string): PracticeBook {
  return { ...book, proposals: book.proposals.filter((item) => item.id !== proposalId) }
}

/** Manual simulated close at the latest fresh market price. */
export function closePracticePosition(input: {
  strategy: Strategy
  book: PracticeBook
  positionId: string
  snapshot: MarketDataSnapshot
  nowMs: number
}): ActionResult {
  const position = input.book.positions.find((item) => item.id === input.positionId)
  if (!position) return { ok: false, reason: "This position is already closed." }
  if (effectiveStatus(input.snapshot, input.nowMs) !== "fresh") {
    return { ok: false, reason: "Market data is stale, so a simulated exit price isn't available. Refresh and try again." }
  }
  const market = input.snapshot.markets.find((item) => item.id === position.marketId)
  if (!market || market.priceUsd == null) {
    return { ok: false, reason: "No current price for this market, so a simulated exit price isn't available." }
  }
  const book = rollDay(input.book, input.nowMs)
  const exited = exitPosition(book, position, market, "manual", input.strategy, input.snapshot, new Date(input.nowMs))
  return exited ? { ok: true, book: exited.book, event: exited.event } : { ok: false, reason: "The simulated exit could not be priced." }
}
