/**
 * AMONIX Agent Phase 3: Execution types.
 *
 * These types describe the controlled live-execution architecture. The Agent
 * proposes, AMONIX authorizes, the policy engine constrains, and execution
 * infrastructure executes.
 *
 * The Agent/AI never receives wallet secrets, MPC shares, signing keys, OTP
 * values, or unrestricted execution capability. It cannot increase its own
 * limits or fund itself.
 */

import type { DecisionKind, OpportunityScore, FilterCheck } from "@/lib/agent/engine/types"
import type { MarketFacts, Strategy } from "@/lib/agent/types"

// ─────────────────────────────────────────────────────────────────────────────
// Agent Wallet
// ─────────────────────────────────────────────────────────────────────────────

export type AgentWalletStatus =
  | "not_configured"
  | "pending"
  | "ready"
  | "error"

export type AgentWallet = {
  id: string
  userId: string
  /** Circle Developer-Controlled Wallet ID. */
  circleWalletId: string | null
  address: `0x${string}` | null
  network: "arc-testnet"
  status: AgentWalletStatus
  createdAt: string
  updatedAt: string
}

// ─────────────────────────────────────────────────────────────────────────────
// Agent Capital
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Capital a single Strategy owns. Reserved and invested are derived from the
 * Strategy's own reservations and positions, so they can't drift from them.
 *   available = allocated − reserved − invested − other committed
 */
export type StrategyAllocation = {
  userId: string
  strategyId: string
  allocatedUsdc: number
  reservedUsdc: number
  investedUsdc: number
  availableUsdc: number
  updatedAt: string
}

export type AgentCapital = {
  userId: string
  /**
   * Policy ceiling: the most the user's policy allows the Agent to put to work
   * (invested + reserved). Not money, and not the same as Strategy allocation.
   */
  allocatedUsdc: number
  /** Sum of every Strategy allocation. Never above funded + invested. */
  strategyAllocatedUsdc: number
  /** USDC available for new positions (allocated - reserved - invested). */
  availableUsdc: number
  /** USDC reserved for pending executions. */
  reservedUsdc: number
  /** USDC value of open live positions. */
  investedUsdc: number
  /** Cumulative realized PnL. */
  realizedPnlUsdc: number
  /** Agent Capital: USDC held by the Agent Wallet at the last on-chain sync, minus the gas reserve. */
  fundedUsdc: number
  /** Raw USDC balance of the Agent Wallet at the last sync (gas reserve included). Null before the first sync. */
  walletBalanceUsdc: number | null
  lastSyncedAt: string | null
  updatedAt: string
}

// ─────────────────────────────────────────────────────────────────────────────
// Execution Policy
// ─────────────────────────────────────────────────────────────────────────────

/**
 * User-controlled policy that constrains Agent execution. The Agent cannot
 * modify this policy directly. Every limit increase requires explicit user
 * confirmation.
 */
export type AgentExecutionPolicy = {
  id: string
  userId: string
  version: number
  /** Total USDC the Agent may use. */
  allocatedCapitalUsdc: number
  /** Maximum USDC per single action. */
  maxPerActionUsdc: number
  /** Maximum trades per rolling 24h window. */
  maxActionsPerDay: number
  /** Maximum trades per rolling 7d window. */
  maxActionsPerWeek: number
  /** Maximum trades per rolling 30d window. */
  maxActionsPerMonth: number
  /** Maximum concurrent open positions. */
  maxOpenPositions: number
  /** Maximum slippage in basis points. */
  maxSlippageBps: number
  /** Rolling 24h loss that stops execution, in USDC. */
  dailyLossLimitUsdc: number
  /** Canonical asset symbols allowed as quote (e.g., ["USDC"]). */
  allowedQuoteAssets: string[]
  /** Canonical asset symbols allowed as base ("any" or specific). */
  allowedBaseAssets: "any" | string[]
  /** Canonical symbols or addresses that are never allowed. */
  blockedAssets: string[]
  /** Actions the Agent may perform. */
  allowedActions: AgentActionType[]
  /** Networks the Agent may transact on. */
  allowedNetworks: string[]
  /** Contract addresses the Agent may interact with (null = any on allowed DEXes). */
  allowedContracts: string[] | null
  /** DEX protocol identifiers the Agent may use. */
  allowedDexIds: string[] | null
  /** Actions below this USDC threshold execute automatically. */
  autoExecuteThresholdUsdc: number
  /** Actions between auto and block thresholds require user approval. */
  approvalThresholdUsdc: number
  /** When this authorization expires (ISO string). */
  expiresAt: string
  /** Whether the user has authorized live execution. */
  liveEnabled: boolean
  /** When the user granted the authorization this version carries. */
  authorizedAt: string | null
  /** When the user revoked authorization (this version and later stay revoked until re-granted). */
  revokedAt: string | null
  createdAt: string
  updatedAt: string
}

export type AgentActionType = "swap"

/** The editable subset of a policy. Identity, versioning and authorization are server-owned. */
export type PolicyLimits = Pick<
  AgentExecutionPolicy,
  | "allocatedCapitalUsdc"
  | "maxPerActionUsdc"
  | "maxActionsPerDay"
  | "maxActionsPerWeek"
  | "maxActionsPerMonth"
  | "maxOpenPositions"
  | "maxSlippageBps"
  | "dailyLossLimitUsdc"
  | "allowedQuoteAssets"
  | "allowedBaseAssets"
  | "blockedAssets"
  | "allowedActions"
  | "allowedNetworks"
  | "allowedContracts"
  | "allowedDexIds"
  | "autoExecuteThresholdUsdc"
  | "approvalThresholdUsdc"
  | "expiresAt"
>

// ─────────────────────────────────────────────────────────────────────────────
// Live runtime (server-side; Practice stays in the browser)
// ─────────────────────────────────────────────────────────────────────────────

export type LiveRunStatus = "inactive" | "active" | "paused"

/** Agent-wide Live state: the master switch above every strategy, plus the user's cycle and submission leases. */
export type AgentLiveRuntime = {
  userId: string
  status: LiveRunStatus
  pausedReason: string | null
  lastCycleKey: string | null
  lastCycleAt: string | null
  cycleLockUntil: string | null
  updatedAt: string
}

/** Configured state of one strategy in Live. Independent of every other strategy. */
export type LiveStrategyStatus = "active" | "paused" | "stopped"
/**
 * One authorized strategy's Live runtime, keyed by stable `strategyId`. The
 * snapshot is what the user authorized; the runner never reads browser state.
 * Reservations, executions and positions attribute to the same `strategyId`.
 */
export type LiveStrategyRuntime = {
  userId: string
  strategyId: string
  strategy: Strategy
  status: LiveStrategyStatus
  pausedReason: string | null
  lastCycleAt: string | null
  updatedAt: string
}

// ─────────────────────────────────────────────────────────────────────────────
// Authorization
// ─────────────────────────────────────────────────────────────────────────────

export type AuthorizationStatus =
  | "not_authorized"
  | "active"
  | "expiring" // < 24h remaining
  | "expired"
  | "revoked"

export type AgentAuthorization = {
  userId: string
  status: AuthorizationStatus
  policyId: string
  policyVersion: number
  authorizedAt: string
  expiresAt: string
  revokedAt: string | null
}

// ─────────────────────────────────────────────────────────────────────────────
// Execution Disposition
// ─────────────────────────────────────────────────────────────────────────────

/** How a proposed action should be handled. */
export type ExecutionDisposition =
  | "AUTO" // Execute immediately within policy
  | "REQUIRE_APPROVAL" // Needs user confirmation
  | "BLOCK" // Fails policy, cannot execute

// ─────────────────────────────────────────────────────────────────────────────
// Execution Lifecycle
// ─────────────────────────────────────────────────────────────────────────────

export type ExecutionState =
  | "PROPOSED"
  | "POLICY_CHECKED"
  | "APPROVAL_REQUIRED"
  | "APPROVED" // User approved one specific action
  | "AUTO_APPROVED" // Within the user's auto-execute threshold
  | "RESERVED"
  | "QUOTING"
  | "QUOTED"
  | "SUBMITTING"
  | "SUBMITTED"
  | "CONFIRMED" // On-chain success; accounting not yet finalized
  | "RECONCILED" // Accounting finalized (reservation consumed, position opened)
  // Terminal/exception states
  | "BLOCKED"
  | "APPROVAL_DENIED"
  | "QUOTE_EXPIRED"
  | "QUOTE_REJECTED" // Quote violates policy
  | "FAILED_PRE_SUBMISSION" // Nothing reached the chain
  | "FAILED" // Submitted, then failed on-chain or was cancelled by the provider
  | "SETTLEMENT_UNKNOWN" // Submitted (or possibly submitted), outcome unknown. Never retried.
  | "CANCELLED"

export type ExecutionBlockReason =
  | "AGENT_NOT_ACTIVE"
  | "LIVE_NOT_ENABLED"
  | "AUTHORIZATION_INVALID"
  | "AUTHORIZATION_EXPIRED"
  | "AUTHORIZATION_REVOKED"
  | "WALLET_NOT_READY"
  | "INSUFFICIENT_CAPITAL"
  | "INSUFFICIENT_AVAILABLE"
  | "STRATEGY_ALLOCATION_EXCEEDED"
  | "ASSET_NOT_ALLOWED"
  | "ACTION_NOT_ALLOWED"
  | "NETWORK_NOT_ALLOWED"
  | "CONTRACT_NOT_ALLOWED"
  | "AMOUNT_EXCEEDS_MAX"
  | "DAILY_LIMIT_EXCEEDED"
  | "WEEKLY_LIMIT_EXCEEDED"
  | "MONTHLY_LIMIT_EXCEEDED"
  | "OPEN_POSITIONS_LIMIT"
  | "LOSS_LIMIT_EXCEEDED"
  | "MARKET_DATA_STALE"
  | "OPPORTUNITY_INVALID"
  | "QUOTE_STALE"
  | "SLIPPAGE_EXCEEDS_MAX"
  | "ROUTE_NOT_ALLOWED"
  | "DEX_NOT_ALLOWED"
  | "QUOTE_PRICE_DRIFT"
  | "QUOTE_AMOUNT_MISMATCH"
  /** An earlier submission has an unknown outcome. New submissions pause until reconciled. */
  | "SETTLEMENT_PENDING"
  | "EXECUTION_DISABLED"
  | "PERSISTENCE_UNAVAILABLE"
  | "APPROVAL_EXPIRED"
  | "STRATEGY_MODE"
  /** A stage reported a different chain or pool than the execution venue. */
  | "VENUE_MISMATCH"
  /** A stage reported a different token contract than the intent. */
  | "TOKEN_MISMATCH"
  /** Loss exposure can't be priced from same-venue data; new entries fail closed. */
  | "LOSS_DATA_UNAVAILABLE"
  /** Policy allocation (invested + reserved + new) would be exceeded. */
  | "ALLOCATION_EXCEEDED"
  /** Exit for a position that is closed, closing, or not owned. */
  | "POSITION_UNAVAILABLE"
  /** Entry proposed by a strategy (or strategy version) that is no longer the authorized Live strategy. */
  | "STRATEGY_CHANGED"
  /** An execution-validation action outside its fixed bounds (switch off, not Arc Testnet, not a verified pool, above 0.10 USDC). */
  | "VALIDATION_NOT_ALLOWED"
  /** The Strategy's own limit (max position, trades, open positions, 24h entry volume or loss) no longer allows this entry. */
  | "STRATEGY_LIMIT_EXCEEDED"
  /** User financial action without configured secure authorization. */
  | "SECURE_AUTHORIZATION_REQUIRED"

export type ExitReason = "manual" | "take_profit" | "stop_loss" | "invalidated"

/** Token reference used by Live stages: chain + contract is the identity. */
export type VenueTokenRef = {
  /** Lowercase 0x address. */
  address: string
  symbol: string
  decimals: number
}

// ─────────────────────────────────────────────────────────────────────────────
// Execution Intent
// ─────────────────────────────────────────────────────────────────────────────

/**
 * What the Agent wants to do. The intent is deterministically validated
 * against policy before any execution.
 */
export type AgentIntent = {
  id: string
  idempotencyKey: string
  userId: string
  strategyId: string
  strategyVersion: number
  policyId: string
  policyVersion: number
  action: AgentActionType
  /** Execution network (where the swap would settle). */
  network: string
  /** Venue chain. Market snapshot, quote and executor must report the same chain. */
  chainId: number
  /** Venue pool the decision was made on (lowercase). */
  poolAddress: string | null
  /** Token spent: USDC for BUY, the position asset for SELL. */
  tokenIn: VenueTokenRef
  /** Token received: the asset for BUY, USDC for SELL. */
  tokenOut: VenueTokenRef
  /** Exact amount of tokenIn to spend, in tokenIn units (decimal string). */
  amountIn: string
  /** DEX that produced the opportunity, when known. */
  dexId: string | null
  /** Market being traded (venue pool id). */
  marketId: string
  pair: string
  /** Display symbols. Never identity. */
  baseAsset: string
  quoteAsset: string
  /** BUY: USDC spent. SELL: USDC value of the position at decision time (estimate). */
  sizeUsdc: number
  /** Side of the trade. */
  side: "BUY" | "SELL"
  /** SELL only: the position being closed and why. */
  positionId: string | null
  exitReason: ExitReason | null
  /** Maximum slippage in basis points. */
  maxSlippageBps: number
  /** Market data at decision time. */
  marketFacts: MarketFacts
  /** Opportunity score at decision time. */
  score: OpportunityScore
  /** Filter results at decision time. */
  filters: FilterCheck[]
  /** Decision that produced this intent. */
  decision: DecisionKind
  /** When the market data was observed. */
  observedAt: string
  createdAt: string
}

// ─────────────────────────────────────────────────────────────────────────────
// Execution Record
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Full execution record. Includes policy checks, quotes, approval, and
 * settlement. Append-oriented for auditability.
 */
export type ExecutionRecord = {
  id: string
  userId: string
  intentId: string
  idempotencyKey: string
  state: ExecutionState
  disposition: ExecutionDisposition | null
  /** Policy checks performed. */
  policyChecks: PolicyCheckResult[]
  /** Why the execution was blocked, if blocked. */
  blockReason: ExecutionBlockReason | null
  /** Reservation ID if capital was reserved. */
  reservationId: string | null
  /** Quote from the execution provider. */
  quote: ExecutionQuote | null
  /** User approval record if required. */
  approval: ExecutionApproval | null
  submission: SubmissionProgress | null
  /** Provider operation ID after submission. */
  providerOperationId: string | null
  /** Transaction hash after on-chain submission. */
  txHash: string | null
  /** Settlement result after confirmation. */
  settlement: SettlementResult | null
  /** Error details if failed. */
  error: string | null
  errorCode: string | null
  createdAt: string
  updatedAt: string
}

export type PolicyCheckResult = {
  id: string
  label: string
  passed: boolean
  detail: string
  /** Policy value that was checked. */
  policyValue?: string
  /** Actual value being checked. */
  actualValue?: string
}

/** Why one route provider's quote wasn't used. */
export type RouteRejectionCode = "UNAVAILABLE" | "IDENTITY" | "STALE" | "SLIPPAGE" | "NO_OUTPUT" | "CONTRACT" | "CALL"
/** How the Agent router chose this quote: every Agent-executable provider asked, why the others were rejected, the slippage limit. */
export type RoutingProvenance = {
  considered: string[]
  selected: string
  rejected: { providerId: string; code: RouteRejectionCode; reason: string }[]
  slippageBps: number
}

export type ExecutionQuote = {
  providerId: string
  providerLabel: string
  quotedAt: string
  expiresAt: string
  /** Chain the quote was computed on. Must equal the venue. */
  chainId: number
  /** Contract addresses (lowercase). Identity for validation. */
  tokenInAddress: string
  tokenOutAddress: string
  poolAddress: string | null
  /** Display symbols. */
  tokenIn: string
  tokenOut: string
  amountIn: string
  expectedAmountOut: string
  minAmountOut: string
  slippageBps: number
  /** Route contracts involved. */
  route: string[]
  /** Estimated gas cost in USDC. */
  estimatedGasUsdc: string | null
  /** How the router selected this provider (absent on quotes from before the router). */
  routing?: RoutingProvenance
  /** Calls needed to execute this quote (server-built; never from the client). */
  calls?: {
    approval: { tokenAddress: string; spender: string; amountBase: string } | null
    swap: { contractAddress: string; callData: `0x${string}` }
  }
}

export type ExecutionApproval = {
  required: boolean
  requestedAt: string
  /** After this time the request can no longer be approved. */
  expiresAt: string
  /** Which policy rule made approval necessary. */
  reason: string
  decidedAt: string | null
  approved: boolean | null
  /** Passkey credential used for approval (null when the account has no Passkey). */
  credentialId: string | null
}

/** Submission bookkeeping so a crash mid-submission can never cause a blind retry. */
export type SubmissionProgress = {
  approvalOperationId: string | null
  /** Set immediately before the swap request is sent. */
  swapRequestedAt: string | null
}

export type SettlementResult = {
  confirmed: boolean
  /** On-chain block number. */
  blockNumber: number | null
  /**
   * Authoritative amounts from the transaction receipt (token Transfer logs to/from
   * the Agent Wallet). Null until read; accounting waits for them.
   */
  amountIn: string | null
  /** Actual amount received. */
  amountOut: string | null
  /** Actual slippage in basis points. */
  actualSlippageBps: number | null
  /** Gas used in USDC. */
  gasUsedUsdc: string | null
  settledAt: string
}

// ─────────────────────────────────────────────────────────────────────────────
// Capital Reservation
// ─────────────────────────────────────────────────────────────────────────────

export type ReservationStatus =
  | "pending" // Reserved for execution
  | "consumed" // Used in confirmed execution
  | "released" // Released after failure/cancellation

export type CapitalReservation = {
  id: string
  userId: string
  executionId: string
  /** Strategy whose allocation this reservation draws from. Null for legacy reservations. */
  strategyId: string | null
  amountUsdc: number
  status: ReservationStatus
  createdAt: string
  releasedAt: string | null
}

// ─────────────────────────────────────────────────────────────────────────────
// Live Position
// ─────────────────────────────────────────────────────────────────────────────

export type PositionStatus = "open" | "closing" | "closed"

/**
 * Live position. Quantity and invested amounts come from settled receipts,
 * never from quote estimates.
 */
export type LivePosition = {
  id: string
  userId: string
  strategyId: string
  executionId: string
  marketId: string
  pair: string
  baseAsset: string
  quoteAsset: string
  chainId: number
  poolAddress: string | null
  /** Asset contract held (lowercase). */
  tokenAddress: string
  tokenDecimals: number
  /** Average entry price, USDC per unit (invested / quantity). */
  entryPriceUsdc: number
  /** Provider-reported hash. Null if the provider confirmed without one; never fabricated. */
  entryTxHash: string | null
  /** Settled quantity received (display / math). */
  quantity: number
  /** Settled quantity as the exact decimal string from the receipt. Used to close the full position. */
  quantityExact: string
  /** Settled USDC spent. */
  investedUsdc: number
  status: PositionStatus
  /** Execution currently closing this position (SELL), if any. */
  exitExecutionId: string | null
  /** Strategy exit levels captured at entry. */
  takeProfitPct: number | null
  stopLossPct: number | null
  openedAt: string
  closedAt: string | null
  exitReason: ExitReason | null
  /** Settled USDC received on close. */
  exitProceedsUsdc: number | null
  exitTxHash: string | null
  realizedPnlUsdc: number | null
}

/** Position marked with a same-venue price. Prices from another chain are never used. */
export type MarkedPosition = LivePosition & {
  currentPriceUsdc: number | null
  currentValueUsdc: number | null
  unrealizedPnlUsdc: number | null
  pricedAt: string | null
}

// ─────────────────────────────────────────────────────────────────────────────
// Audit Journal
// ─────────────────────────────────────────────────────────────────────────────

export type AuditEventType =
  | "STATE_CHANGED"
  | "INTENT_CREATED"
  | "POLICY_CHECKED"
  | "DISPOSITION_DETERMINED"
  | "APPROVAL_REQUESTED"
  | "APPROVAL_GRANTED"
  | "APPROVAL_DENIED"
  | "CAPITAL_RESERVED"
  | "CAPITAL_RELEASED"
  | "QUOTE_OBTAINED"
  | "QUOTE_EXPIRED"
  | "QUOTE_REJECTED"
  | "EXECUTION_SUBMITTED"
  | "EXECUTION_CONFIRMED"
  | "EXECUTION_FAILED"
  | "SETTLEMENT_UNKNOWN"
  | "SETTLEMENT_RECONCILED"
  | "POSITION_OPENED"
  | "POSITION_CLOSED"
  | "EXIT_PROPOSED"
  | "POSITION_CLOSE_REQUESTED"
  | "SETTLEMENT_AMOUNTS_RECORDED"
  | "POLICY_CHANGED"
  | "AUTHORIZATION_GRANTED"
  /** One strategy started in Live, or a new version of it applied, under the existing authorization (expiry unchanged). */
  | "STRATEGY_LIVE_APPLIED"
  | "AUTHORIZATION_EXPIRED"
  | "AUTHORIZATION_REVOKED"
  | "CAPITAL_SYNCED"
  | "CAPITAL_WITHDRAWAL_REQUESTED"
  | "CAPITAL_WITHDRAWN"
  | "CAPITAL_WITHDRAWAL_FAILED"
  | "CAPITAL_WITHDRAWAL_UNKNOWN"
  | "WALLET_CREATED"
  | "AGENT_PAUSED"
  | "AGENT_RESUMED"
  | "CYCLE_COMPLETED"
  /** Organizational only (migration 31): nothing is deleted and no accounting changes. */
  | "STRATEGY_ARCHIVED"
  | "STRATEGY_RESTORED"

export type AuditEntry = {
  id: string
  userId: string
  eventType: AuditEventType
  /** Related entity ID (execution, policy, etc.). */
  entityId: string | null
  entityType: string | null
  /** Observable facts, never raw model reasoning. */
  details: Record<string, unknown>
  /** Policy version at event time. */
  policyVersion: number | null
  /** Strategy version at event time. */
  strategyVersion: number | null
  createdAt: string
}

// ─────────────────────────────────────────────────────────────────────────────
// Runner
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Execution runner cycle input. The runner performs one deterministic cycle:
 * load → evaluate → policy → quote → disposition → reserve → execute → persist.
 */
export type RunnerCycleInput = {
  userId: string
  strategyId: string
  nowMs: number
}

export type RunnerCycleResult = {
  evaluated: number
  proposed: number
  autoExecuted: number
  awaitingApproval: number
  blocked: number
  errors: string[]
}
