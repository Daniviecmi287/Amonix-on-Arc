/**
 * AMONIX Agent frontend domain model.
 *
 * These types describe what the Agent UI renders. They are deliberately
 * independent of any data source so the same components can render
 * development preview data today and a real Agent backend later.
 *
 * Nothing in this module executes trades, signs transactions, calls market
 * APIs, or calls an LLM.
 */

import type {
  DecisionKind,
  DecisionReasonCode,
  FilterCheck,
  OpportunityScore,
  StrategyCriteria,
} from "@/lib/agent/engine/types"

export type { StrategyCriteria } from "@/lib/agent/engine/types"

/** Overall Agent state shown in the header status pill. */
/**
 * Agent-wide state. `idle` = no strategy is configured Active (nothing is running, so nothing can be paused).
 * `paused` = at least one strategy is configured Active and the Agent-wide pause is on.
 */
export type AgentStatus = "not_configured" | "idle" | "practice" | "active" | "paused" | "attention" | "error"

/** How much the Agent may do on its own. */
export type AgentMode = "observe" | "copilot" | "autopilot"

/**
 * Where actions happen. Practice never moves funds. Live is reserved for future
 * execution through existing AMONIX transaction infrastructure and is not
 * available yet.
 */
export type ExecutionEnvironment = "practice" | "live"

export type RiskLevel = "conservative" | "medium" | "aggressive"

export type StrategyLimits = {
  /** Total capital the strategy may allocate, in USDC. */
  capitalUsdc: number
  /** Largest single position, in USDC. */
  maxPositionUsdc: number
  maxOpenPositions: number
  maxTradesPerDay: number
  /** Rolling 24h traded volume cap, in USDC. */
  volume24hLimitUsdc: number
  /** Minimum pool liquidity for a market to be eligible, in USD. */
  minLiquidityUsd: number
  /** Maximum accepted slippage, in basis points. */
  maxSlippageBps: number
  /** Daily realized + unrealized loss that auto-stops the strategy, in USDC. */
  dailyLossLimitUsdc: number
  /** Minimum opportunity score (0–100) before the Agent may propose an entry. */
  minOpportunityScore: number
}

/** One rule the compiler read from the user's words (or derived from them). */
export type IntentRule = {
  key: string
  label: string
  value: string
  source: "stated" | "derived"
}

/** A requested condition the deterministic Strategy engine cannot evaluate. */
export type UnsupportedIntent = {
  id: string
  requested: string
  reason: string
  /** A supported rule that approximates the request. Applying it needs the user's click. */
  alternative?: { label: string; patch: IntentPatch }
  resolution?: "alternative" | "ignored"
}

/** Supported rule changes an unsupported item can offer instead. */
export type IntentPatch = {
  minPullbackPct?: number
  baseAssets?: string[]
}

export type StrategyIntentReport = {
  understood: IntentRule[]
  unsupported: UnsupportedIntent[]
}

export type StrategyRunState = "draft" | "running" | "paused" | "stopped"

export type Strategy = {
  id: string
  /** Incremented on every confirmed change so decisions can cite the version they used. */
  version: number
  /** Market discovery, scoring style and exit rules. User-controlled. */
  criteria: StrategyCriteria
  name: string
  goal: string
  /** The user's original natural-language request, if any. */
  prompt?: string
  mode: AgentMode
  environment: ExecutionEnvironment
  risk: RiskLevel
  limits: StrategyLimits
  allowedAssets: string[]
  allowedActions: string[]
  disallowedActions: string[]
  runState: StrategyRunState
  /** Capital currently allocated to open positions, in USDC. */
  usedCapitalUsdc: number
  createdAt: string
  /** Set when the user archived a finished strategy. Organizational only; history is kept. */
  archivedAt?: string | null
  /** What the compiler understood from the prompt, and what it could not support. */
  intent?: StrategyIntentReport
  /**
   * Rules the user chose by hand (today: "entryStyle"). Words never overwrite them when a Goal is edited later; the user changes
   * them again explicitly. Not an executable rule (the rule itself is in `criteria`).
   */
  manualFields?: string[]
  /**
   * Marks the Arc Testnet smoke-test strategy (see execution/smoke.ts). The server never trusts this flag: it re-validates the
   * strategy against the fixed smoke bounds at authorization and at every cycle.
   */
  testnetSmoke?: true
}

export type PolicyCheck = {
  id: string
  label: string
  passed: boolean
  /** Observable values behind the check, e.g. "$8 ≤ $10 max position". */
  detail?: string
}

export type MarketSnapshot = {
  priceUsd: number
  change24hPct: number
  liquidityUsd: number
  volume24hUsd: number
  estSlippageBps: number
}

export type AgentEventKind =
  | "WAIT"
  | "PROPOSED"
  | "EXECUTED"
  | "BLOCKED"
  | "FAILED"
  | "EXITED"
  | "STRATEGY_UPDATED"
  | "PAUSED"
  | "RESUMED"
  | "SYSTEM"
  | "SCAN"
  | "SIGNAL"
  | "MARKET_REFRESH"
  | "SIMULATED_ENTRY"
  | "SIMULATED_EXIT"
  | "HOLD"
  | "DATA_STALE"
  | "PROVIDER_ERROR"

/** Market facts AMONIX observed when it made a decision. Missing stays null. */
export type MarketFacts = {
  priceUsd: number | null
  change: { m5: number | null; h1: number | null; h6: number | null; h24: number | null }
  liquidityUsd: number | null
  volume24hUsd: number | null
  txns24h: { buys: number | null; sells: number | null; total: number | null }
  poolCreatedAt: string | null
  fdvUsd: number | null
  marketCapUsd: number | null
}

/**
 * Everything needed to reconstruct a decision: what data AMONIX saw, what the
 * deterministic engine calculated, which policy applied, and the result.
 */
export type DecisionProvenance = {
  provider: string
  providerLabel: string
  observedAt: string
  network: string
  chainId: number
  marketId: string
  poolAddress: string
  dexName: string | null
  pair: string
  facts: MarketFacts
  score: OpportunityScore
  filters: FilterCheck[]
  decision: DecisionKind
  reasonCodes: DecisionReasonCode[]
  strategyId: string
  strategyVersion: number
  /** The strategy's mode when this decision was made (a snapshot: later edits to the strategy never rewrite it). Absent on older records. */
  strategyMode?: AgentMode
  proposedSizeUsdc: number | null
  estImpactBps: number | null
}

export type AgentActivityFilter = "all" | "decisions" | "trades" | "blocked" | "system"

export type TradeDetail = {
  side: "BUY" | "SELL"
  amountIn: number
  assetIn: string
  assetOut: string
  /** Amount of assetOut received. */
  amountOut: number
  priceUsd: number
  slippageBps: number
  network: string
  /** Realized PnL for exits, in USDC. */
  realizedPnlUsdc?: number
}

export type BlockDetail = {
  proposal: string
  policy: string
  allowed: string
  requested: string
  /** Defaults to "Allowed" / "Requested"; e.g. "Required" / "Liquidity" for liquidity blocks. */
  allowedLabel?: string
  requestedLabel?: string
}

/**
 * Execution metadata. `txHash` stays null for Practice and for any preview
 * data: AMONIX never fabricates transaction hashes or explorer links.
 */
export type ExecutionMetadata = {
  txHash: string | null
  network: string
  timestamp: string
  source: "agent" | "user"
}

/**
 * One entry in the Agent history. Decisions (including WAIT and BLOCKED) are
 * first-class records, not only trades.
 */
export type AgentActivity = {
  id: string
  kind: AgentEventKind
  at: string
  environment: ExecutionEnvironment
  /** Human-readable summary shown first. */
  title: string
  subtitle?: string
  strategyName?: string
  /** Strategy that produced this event. Present on Practice events recorded after multi-strategy support. */
  strategyId?: string
  pair?: string
  /** Opportunity score 0–100 at decision time. */
  score?: number
  previousScore?: number
  /** Concise user-facing rationale. Never raw model reasoning. */
  assessment?: string
  reasons?: string[]
  market?: MarketSnapshot
  /** Enforced by AMONIX against the user's limits, independent of the Agent. */
  policyChecks?: PolicyCheck[]
  /** Final outcome, e.g. "No action" or "No funds moved". */
  outcome?: string
  trade?: TradeDetail
  block?: BlockDetail
  failureReason?: string
  execution?: ExecutionMetadata
  /** Limit changes for STRATEGY_UPDATED events. */
  changes?: LimitChange[]
  /** Real-data provenance for market decisions (absent on preview and system events). */
  provenance?: DecisionProvenance
  /** Pending Copilot proposal this event created, if any. */
  proposalId?: string
  /** Practice position this entry opened or this exit closed, so realized PnL can be traced to its exit. */
  positionId?: string
}

export type PositionDecision = "HOLD" | "TRIM" | "EXIT_PLANNED"

export type AgentPosition = {
  id: string
  pair: string
  baseAsset: string
  quoteAsset: string
  environment: ExecutionEnvironment
  entryPriceUsd: number
  currentPriceUsd: number
  investedUsdc: number
  valueUsdc: number
  quantity: number
  decision: PositionDecision
  reason: string
  openedAt: string
  strategyName: string
  /** Strategy that owns this position. Same-asset positions from different strategies stay separate. */
  strategyId?: string
}

export type AgentMetrics = {
  capitalUsdc: number
  availableUsdc: number
  totalPnlUsdc: number
  todayPnlUsdc: number
  openPositions: number
  tradesToday: number
  maxTradesPerDay: number
}

export type AgentPhase =
  | "monitoring"
  | "evaluating"
  | "waiting_engine"
  | "waiting_market"
  | "data_stale"
  | "data_unavailable"
  | "paused"
  | "stopped"

export type OpportunityFocus = {
  pair: string
  score: number
  /** Present for real market data; opens the candidate detail. */
  marketId?: string
  decision?: DecisionKind
  /** Why the Agent did or didn't act on it, e.g. "Score passed · Momentum too weak". */
  reason?: string | null
}

export type AgentLiveStatus = {
  phase: AgentPhase
  /** Discovered pools evaluated in the latest cycle. */
  marketsScanned: number
  /** Pools that passed every hard filter. */
  passedFilters?: number
  /** Pools that passed filters and met the entry threshold. */
  candidates?: number
  network: string
  /** When the market data behind this evaluation was observed. */
  lastEvaluationAt: string | null
  focus: OpportunityFocus[]
  providerLabel?: string
  /** Earliest time a manual refresh can reach the provider. */
  nextRefreshAt?: string | null
  /** User-facing data problem, if any. */
  dataNote?: string | null
  /**
   * Why the shown strategy isn't evaluating, when it isn't. Derived from the
   * Agent-wide pause and the strategy's own configured state; never persisted.
   */
  suspension?: {
    kind: "idle" | "agent" | "agent_active" | "strategy_paused" | "strategy_stopped"
    strategyName: string
    /** Other strategies that are Active and not suspended by the Agent pause. */
    othersRunning: number
  }
}

/** Status wording for a suspension: heading + sentence, always naming the real source. */
export function suspensionCopy(suspension: NonNullable<AgentLiveStatus["suspension"]>) {
  const { kind, strategyName: name, othersRunning } = suspension
  switch (kind) {
    case "idle":
      return { label: "Idle", line: "No strategy is Active. Start or resume a strategy to begin." }
    case "agent":
      return { label: "Agent paused", line: "New Agent activity is paused across all strategies." }
    case "agent_active":
      return { label: "Active · Agent paused", line: `${name} remains configured Active but is temporarily suspended by the Agent-wide pause.` }
    case "strategy_paused":
      return { label: "Strategy paused", line: `${name} is paused. ${othersRunning ? "Other Active strategies can continue." : "No other strategy is Active right now."}` }
    case "strategy_stopped":
      return { label: "Strategy stopped", line: `${name} is stopped and opens nothing new. ${othersRunning ? "Other Active strategies can continue." : ""}`.trim() }
  }
}

/** Phase 3 preparation: what Live execution will require. Display only. */
export type LiveReadiness = {
  liveExecution: "not_enabled"
  agentCapital: "not_funded"
  executionAuthorization: "not_configured"
}

export type AgentNotice = {
  title: string
  detail: string
}

/** Everything the Agent page renders for one account. */
export type AgentSnapshot = {
  status: AgentStatus
  /**
   * Strategy the Overview is focused on (UI focus only). Several strategies can
   * run at the same time; this never decides which one runs. Null when not configured.
   */
  focusStrategyId: string | null
  strategies: Strategy[]
  metrics: AgentMetrics | null
  live: AgentLiveStatus | null
  positions: AgentPosition[]
  activity: AgentActivity[]
  attention?: AgentNotice
  error?: AgentNotice
  /** True when the snapshot is development sample data, not the user's account. */
  isSample: boolean
}

export type LimitKey =
  | keyof StrategyLimits
  | "risk"
  | "mode"
  | "minVolume24hUsd"
  | "minPoolAgeDays"
  | "takeProfitPct"
  | "stopLossPct"
  | "minPullbackPct"
  | "minimumMomentumScore"
  | "baseAssets"
  | "entryStyle"
  | "blockedAssets"
  | "name"
  | "goal"

export type LimitChange = {
  key: LimitKey
  label: string
  from: string
  to: string
}

/** A change the Agent proposes. Only the user can apply it. */
export type ProposedStrategyChange = {
  strategyId: string
  summary: string
  nextRisk: RiskLevel
  nextLimits: StrategyLimits
  /** Criteria changes ride along with limit changes (e.g. pool age, exits). */
  nextCriteria?: StrategyCriteria
  changes: LimitChange[]
}

/**
 * Phase 3 preparation only. Future Agent execution authority, always capped by
 * the user and never increasable by the Agent. Nothing creates this yet.
 */
export type AgentExecutionAuthority = {
  allocatedCapitalUsdc: number
  maxPerActionUsdc: number
  maxActionsPerDay: number
  allowedAssets: string[]
  allowedActions: string[]
  dailyLossLimitUsdc: number
  expiresAt: string
  revocable: true
}

export type AskLink =
  | { kind: "decision"; id: string; label: string }
  | { kind: "position"; id: string; label: string }
  | { kind: "strategy"; label: string; strategyId?: string }
  | { kind: "activity"; label: string }
  | { kind: "live"; label: string }

/** What a follow-up asks about. Lets suggestions in one set cover different directions. */
export type AskSuggestionKind = "explain" | "compare" | "consequence" | "state" | "risk" | "next"
/**
 * One follow-up suggestion. `intent` is a short, language-neutral key for what it asks (the same for the same question in any
 * language); it is never shown. It lets near-duplicates and translations be recognised.
 */
export type AskSuggestion = { text: string; intent: string; kind?: AskSuggestionKind }
export type AskMessage = {
  id: string
  role: "user" | "agent"
  text: string
  change?: ProposedStrategyChange
  /** Why the proposal was made (model or rule), shown under Before → After. */
  changeReason?: string | null
  /** Facts read from Agent state by the app (never generated by the model). */
  evidence?: { label: string; value: string }[]
  /** Open existing AMONIX detail views. */
  links?: AskLink[]
  /**
   * Internal only (tests, diagnostics): "ai" = model explanation grounded in
   * Agent data; "data" = deterministic answer from Agent data. Never shown.
   */
  source?: "data" | "ai"
  /** Answer topic, used to pick follow-ups. */
  topic?: string
  /** Pair, position, decision or strategy the answer was about, for follow-up references. */
  entity?: AskEntity | null
  /** streaming = text still arriving; error = recoverable failure (Retry). */
  status?: "pending" | "streaming" | "done" | "error"
  /**
   * The follow-ups offered after this agent turn, decided once when the turn settled. Also the record of what was shown, so the
   * next turn doesn't repeat it. An empty list means "nothing useful to suggest". Absent on older messages.
   */
  suggestions?: AskSuggestion[]
  /** Observable application work in progress (e.g. "Checking the latest market snapshot…"). */
  progress?: string | null
  /** For error messages: the question to retry (also marks the turn as retryable). */
  retryQuestion?: string
  /** Agent turns: the user message this answers. Retry regenerates this turn; it never re-sends the question. */
  replyTo?: string
  /** Why an agent turn didn't complete: the explanation failed, or it was stopped on purpose. */
  failure?: "provider" | "stopped"
  /** When the message was added (ISO). */
  at?: string
}

/** What an answer referred to, so follow-ups ("what needs to change?") resolve by id. */
export type AskEntity = { pair?: string; positionId?: string; decisionId?: string; strategyId?: string; productTopic?: string }
