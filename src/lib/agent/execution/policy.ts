/**
 * AMONIX Agent Policy Engine.
 *
 * Deterministic server-side policy enforcement, independent of AI output.
 * Every execution intent is validated against the user's policy before any
 * transaction can be constructed or submitted.
 *
 * Entries (BUY) and exits (SELL) are evaluated differently:
 * - Entries must pass every limit: capital, allocation, trade counts, open
 *   positions, authoritative daily loss, freshness, assets, network, protocol.
 * - Exits reduce risk. Entry-only limits (daily loss, trade counts, open
 *   positions, allocation, blocked assets) never stop a close. Exits still
 *   require the execution switch, a ready wallet, the venue network, slippage
 *   within policy, and a position that is open and locked to this exit.
 *
 * The AI cannot modify policy. All limit increases require explicit user
 * confirmation through the existing AMONIX secure authorization.
 */

import type {
  AgentExecutionPolicy,
  AgentIntent,
  AgentCapital,
  ExecutionDisposition,
  ExecutionBlockReason,
  PolicyCheckResult,
  AgentAuthorization,
  AgentWallet,
  ExecutionQuote,
  PolicyLimits,
} from "@/lib/agent/execution/types"

/** Authoritative rolling loss exposure. `usedUsdc` null = cannot be priced → entries fail closed. */
export type LossExposure = {
  usedUsdc: number | null
  realizedUsdc: number
  unrealizedUsdc: number | null
  windowStart: string
  /** Open positions that couldn't be priced from same-venue data. */
  unpricedPositions: number
}

export type PolicyContext = {
  policy: AgentExecutionPolicy
  authorization: AgentAuthorization
  wallet: AgentWallet
  capital: AgentCapital
  /** Trades executed in rolling 24h window. */
  tradesLast24h: number
  /** Trades executed in rolling 7d window. */
  tradesLast7d: number
  /** Trades executed in rolling 30d window. */
  tradesLast30d: number
  /** Authoritative daily loss exposure. */
  loss: LossExposure
  /** Open positions + entries in flight. */
  openPositions: number
  /** Whether same-venue market data is fresh. */
  marketDataFresh: boolean
  /** Server-side master switch (AGENT_LIVE_EXECUTION_ENABLED). Off by default. */
  executionEnabled: boolean
  /** Live runtime is active (not paused / inactive). */
  agentActive: boolean
  /** Executions in SETTLEMENT_UNKNOWN. Any > 0 pauses new entries (duplicate-trade risk). */
  unresolvedSettlements: number
  /** Strategy mode. Copilot never auto-executes; Observe never proposes. */
  strategyMode: "observe" | "copilot" | "autopilot"
  /** SELL only: the position is open and locked to this exit (or not yet locked by anyone). */
  exitPositionAvailable?: boolean
  /** Current timestamp. */
  nowMs: number
}

export type PolicyResult = {
  disposition: ExecutionDisposition
  checks: PolicyCheckResult[]
  blockReason: ExecutionBlockReason | null
  /** Why approval is required (REQUIRE_APPROVAL only). */
  approvalReason: string | null
}

const check = (
  id: string,
  label: string,
  passed: boolean,
  detail: string,
  policyValue?: string,
  actualValue?: string
): PolicyCheckResult => ({ id, label, passed, detail, policyValue, actualValue })

const usdc = (value: number) => `${value.toLocaleString("en-US", { maximumFractionDigits: 2 })} USDC`

type Collector = { checks: PolicyCheckResult[]; blockReason: ExecutionBlockReason | null }

function gate(collector: Collector, item: PolicyCheckResult, reason: ExecutionBlockReason) {
  collector.checks.push(item)
  if (!item.passed) collector.blockReason ??= reason
}

function commonChecks(intent: AgentIntent, ctx: PolicyContext, collector: Collector) {
  gate(
    collector,
    check("EXECUTION_ENABLED", "Live execution switched on", ctx.executionEnabled, ctx.executionEnabled ? "Server-side Live execution switch is on." : "Live execution is switched off on this server.", "on", ctx.executionEnabled ? "on" : "off"),
    "EXECUTION_DISABLED"
  )
  const walletReady = ctx.wallet.status === "ready" && ctx.wallet.address != null
  gate(
    collector,
    check("WALLET_READY", "Agent Wallet ready", walletReady, walletReady ? `Wallet ${ctx.wallet.address} is ready.` : `Wallet status: ${ctx.wallet.status}.`, "ready", ctx.wallet.status),
    "WALLET_NOT_READY"
  )
  const networkAllowed = ctx.policy.allowedNetworks.includes(intent.network) && ctx.wallet.network === intent.network
  gate(
    collector,
    check("NETWORK_ALLOWED", "Network allowed", networkAllowed, networkAllowed ? `${intent.network} (chain ${intent.chainId}) is allowed.` : `${intent.network} is not an allowed network for this Agent Wallet.`, ctx.policy.allowedNetworks.join(", "), intent.network),
    "NETWORK_NOT_ALLOWED"
  )
  const actionAllowed = ctx.policy.allowedActions.includes(intent.action)
  gate(
    collector,
    check("ACTION_ALLOWED", "Action allowed", actionAllowed, actionAllowed ? `${intent.action} is allowed.` : `${intent.action} is not in allowed actions.`, ctx.policy.allowedActions.join(", "), intent.action),
    "ACTION_NOT_ALLOWED"
  )
  const slippageOk = intent.maxSlippageBps <= ctx.policy.maxSlippageBps
  gate(
    collector,
    check("SLIPPAGE_OK", "Slippage within policy", slippageOk, slippageOk ? `${intent.maxSlippageBps} bps ≤ ${ctx.policy.maxSlippageBps} bps max.` : `${intent.maxSlippageBps} bps > ${ctx.policy.maxSlippageBps} bps max.`, `${ctx.policy.maxSlippageBps} bps`, `${intent.maxSlippageBps} bps`),
    "SLIPPAGE_EXCEEDS_MAX"
  )
}

/**
 * `requireRunning` is true for NEW entries: a paused or stopped strategy, or a paused Agent, opens nothing.
 * Risk-reducing exits of positions that already exist pass `false`: pausing never abandons an open position,
 * so protective exits keep working while only authorization (not run state) is required.
 */
function authorizationChecks(ctx: PolicyContext, collector: Collector, requireRunning = true) {
  if (requireRunning) {
    gate(
      collector,
      check("AGENT_ACTIVE", "Agent running", ctx.agentActive, ctx.agentActive ? "Live Agent is running." : "Live Agent is paused or inactive.", "active", ctx.agentActive ? "active" : "paused"),
      "AGENT_NOT_ACTIVE"
    )
  }
  gate(
    collector,
    check("LIVE_ENABLED", "Live execution enabled", ctx.policy.liveEnabled, ctx.policy.liveEnabled ? "Live execution is enabled." : "Live execution is not enabled.", "enabled", ctx.policy.liveEnabled ? "enabled" : "disabled"),
    "LIVE_NOT_ENABLED"
  )
  const status = ctx.authorization.status
  const authValid = status === "active" || status === "expiring"
  gate(
    collector,
    check("AUTHORIZATION_VALID", "Authorization valid", authValid, `Authorization is ${status}.`, "active", status),
    status === "expired" ? "AUTHORIZATION_EXPIRED" : status === "revoked" ? "AUTHORIZATION_REVOKED" : "AUTHORIZATION_INVALID"
  )
  const notExpired = Date.parse(ctx.authorization.expiresAt) > ctx.nowMs
  gate(
    collector,
    check("AUTHORIZATION_NOT_EXPIRED", "Authorization not expired", notExpired, notExpired ? `Expires ${new Date(ctx.authorization.expiresAt).toISOString()}.` : `Expired at ${new Date(ctx.authorization.expiresAt).toISOString()}.`, "future", notExpired ? "future" : "past"),
    "AUTHORIZATION_EXPIRED"
  )
}

function evaluateEntry(intent: AgentIntent, ctx: PolicyContext): PolicyResult {
  const collector: Collector = { checks: [], blockReason: null }
  commonChecks(intent, ctx, collector)
  authorizationChecks(ctx, collector)

  const settlementsClear = ctx.unresolvedSettlements === 0
  gate(
    collector,
    check("NO_UNKNOWN_SETTLEMENT", "No unresolved settlement", settlementsClear, settlementsClear ? "No earlier submission has an unknown outcome." : `${ctx.unresolvedSettlements} earlier submission(s) have an unknown outcome. New entries pause until reconciled.`, "0", String(ctx.unresolvedSettlements)),
    "SETTLEMENT_PENDING"
  )

  const available = ctx.capital.availableUsdc
  const sufficientAvailable = available + 1e-9 >= intent.sizeUsdc && intent.sizeUsdc > 0
  gate(
    collector,
    check("SUFFICIENT_AVAILABLE", "Funded capital available", sufficientAvailable, sufficientAvailable ? `Available ${usdc(available)} ≥ ${usdc(intent.sizeUsdc)}.` : `Available ${usdc(available)} < ${usdc(intent.sizeUsdc)}. Only funded USDC can be spent.`, usdc(available), usdc(intent.sizeUsdc)),
    "INSUFFICIENT_AVAILABLE"
  )
  const allocationUsed = ctx.capital.investedUsdc + ctx.capital.reservedUsdc
  const withinAllocation = allocationUsed + intent.sizeUsdc <= ctx.policy.allocatedCapitalUsdc + 1e-9
  gate(
    collector,
    check("WITHIN_ALLOCATION", "Within Policy ceiling", withinAllocation, `${usdc(allocationUsed)} in use + ${usdc(intent.sizeUsdc)} ${withinAllocation ? "≤" : ">"} ${usdc(ctx.policy.allocatedCapitalUsdc)} Policy ceiling.`, usdc(ctx.policy.allocatedCapitalUsdc), usdc(allocationUsed + intent.sizeUsdc)),
    "ALLOCATION_EXCEEDED"
  )

  const quoteAllowed = ctx.policy.allowedQuoteAssets.map((s) => s.toUpperCase()).includes(intent.quoteAsset.toUpperCase())
  gate(collector, check("QUOTE_ASSET_ALLOWED", "Quote asset allowed", quoteAllowed, quoteAllowed ? `${intent.quoteAsset} is allowed.` : `${intent.quoteAsset} is not an allowed quote asset.`, ctx.policy.allowedQuoteAssets.join(", "), intent.quoteAsset), "ASSET_NOT_ALLOWED")
  const baseAllowed = ctx.policy.allowedBaseAssets === "any" || ctx.policy.allowedBaseAssets.map((s) => s.toUpperCase()).includes(intent.baseAsset.toUpperCase())
  gate(collector, check("BASE_ASSET_ALLOWED", "Asset allowed", baseAllowed, baseAllowed ? `${intent.baseAsset} is allowed.` : `${intent.baseAsset} is not in allowed assets.`, ctx.policy.allowedBaseAssets === "any" ? "any" : ctx.policy.allowedBaseAssets.join(", "), intent.baseAsset), "ASSET_NOT_ALLOWED")
  const blocked = ctx.policy.blockedAssets.map((s) => s.toLowerCase())
  const notBlocked = ![intent.baseAsset, intent.quoteAsset, intent.tokenOut.address, intent.tokenIn.address].some((value) => blocked.includes(value.toLowerCase()))
  gate(collector, check("ASSET_NOT_BLOCKED", "Asset not blocked", notBlocked, notBlocked ? "Neither asset is blocked." : "One or both assets are blocked.", "not blocked", notBlocked ? "not blocked" : "blocked"), "ASSET_NOT_ALLOWED")

  const dexAllowed = ctx.policy.allowedDexIds == null || (intent.dexId != null && ctx.policy.allowedDexIds.map((id) => id.toLowerCase()).includes(intent.dexId.toLowerCase()))
  gate(collector, check("DEX_ALLOWED", "Protocol allowed", dexAllowed, dexAllowed ? (ctx.policy.allowedDexIds == null ? "No protocol restriction." : `${intent.dexId} is allowed.`) : `${intent.dexId ?? "Unknown protocol"} is not in allowed protocols.`, ctx.policy.allowedDexIds == null ? "any" : ctx.policy.allowedDexIds.join(", "), intent.dexId ?? "unknown"), "DEX_NOT_ALLOWED")

  const withinMax = intent.sizeUsdc <= ctx.policy.maxPerActionUsdc
  gate(collector, check("WITHIN_MAX_ACTION", "Within max per action", withinMax, `${usdc(intent.sizeUsdc)} ${withinMax ? "≤" : ">"} ${usdc(ctx.policy.maxPerActionUsdc)} max.`, usdc(ctx.policy.maxPerActionUsdc), usdc(intent.sizeUsdc)), "AMOUNT_EXCEEDS_MAX")
  const daily = ctx.tradesLast24h < ctx.policy.maxActionsPerDay
  gate(collector, check("DAILY_LIMIT_OK", "Daily trade limit", daily, `${ctx.tradesLast24h} trades in 24h, limit ${ctx.policy.maxActionsPerDay}.`, String(ctx.policy.maxActionsPerDay), String(ctx.tradesLast24h)), "DAILY_LIMIT_EXCEEDED")
  const weekly = ctx.tradesLast7d < ctx.policy.maxActionsPerWeek
  gate(collector, check("WEEKLY_LIMIT_OK", "Weekly trade limit", weekly, `${ctx.tradesLast7d} trades in 7d, limit ${ctx.policy.maxActionsPerWeek}.`, String(ctx.policy.maxActionsPerWeek), String(ctx.tradesLast7d)), "WEEKLY_LIMIT_EXCEEDED")
  const monthly = ctx.tradesLast30d < ctx.policy.maxActionsPerMonth
  gate(collector, check("MONTHLY_LIMIT_OK", "Monthly trade limit", monthly, `${ctx.tradesLast30d} trades in 30d, limit ${ctx.policy.maxActionsPerMonth}.`, String(ctx.policy.maxActionsPerMonth), String(ctx.tradesLast30d)), "MONTHLY_LIMIT_EXCEEDED")
  const positions = ctx.openPositions < ctx.policy.maxOpenPositions
  gate(collector, check("POSITIONS_LIMIT_OK", "Open positions limit", positions, `${ctx.openPositions} open, limit ${ctx.policy.maxOpenPositions}.`, String(ctx.policy.maxOpenPositions), String(ctx.openPositions)), "OPEN_POSITIONS_LIMIT")

  // Authoritative daily loss: settled realized losses + same-venue unrealized losses.
  const loss = ctx.loss
  if (loss.usedUsdc == null) {
    gate(
      collector,
      check("LOSS_LIMIT_OK", "Daily loss limit", false, `Loss exposure can't be priced: ${loss.unpricedPositions} open position(s) have no fresh same-venue price. New entries are blocked until they can be priced. Window since ${loss.windowStart}.`, usdc(ctx.policy.dailyLossLimitUsdc), "unknown"),
      "LOSS_DATA_UNAVAILABLE"
    )
  } else {
    const lossOk = loss.usedUsdc < ctx.policy.dailyLossLimitUsdc
    gate(
      collector,
      check("LOSS_LIMIT_OK", "Daily loss limit", lossOk, `${usdc(loss.usedUsdc)} used (realized ${usdc(loss.realizedUsdc)}, unrealized ${usdc(loss.unrealizedUsdc ?? 0)}) of ${usdc(ctx.policy.dailyLossLimitUsdc)} since ${loss.windowStart}.`, usdc(ctx.policy.dailyLossLimitUsdc), usdc(loss.usedUsdc)),
      "LOSS_LIMIT_EXCEEDED"
    )
  }

  gate(collector, check("MARKET_DATA_FRESH", "Market data fresh", ctx.marketDataFresh, ctx.marketDataFresh ? "Same-venue market data is fresh." : "Same-venue market data is stale.", "fresh", ctx.marketDataFresh ? "fresh" : "stale"), "MARKET_DATA_STALE")

  if (ctx.strategyMode === "observe") collector.blockReason ??= "STRATEGY_MODE"
  if (collector.blockReason) return { disposition: "BLOCK", checks: collector.checks, blockReason: collector.blockReason, approvalReason: null }

  if (intent.sizeUsdc > ctx.policy.approvalThresholdUsdc) {
    collector.checks.push(check("APPROVAL_THRESHOLD", "Within approval threshold", false, `${usdc(intent.sizeUsdc)} is above the ${usdc(ctx.policy.approvalThresholdUsdc)} approval threshold.`, usdc(ctx.policy.approvalThresholdUsdc), usdc(intent.sizeUsdc)))
    return { disposition: "BLOCK", checks: collector.checks, blockReason: "AMOUNT_EXCEEDS_MAX", approvalReason: null }
  }
  const withinAuto = intent.sizeUsdc <= ctx.policy.autoExecuteThresholdUsdc
  if (withinAuto && ctx.strategyMode === "autopilot") return { disposition: "AUTO", checks: collector.checks, blockReason: null, approvalReason: null }
  const approvalReason = !withinAuto
    ? `${usdc(intent.sizeUsdc)} is above your ${usdc(ctx.policy.autoExecuteThresholdUsdc)} auto-execute threshold.`
    : "This strategy runs in Copilot mode, so every Live action needs your approval."
  return { disposition: "REQUIRE_APPROVAL", checks: collector.checks, blockReason: null, approvalReason }
}

function evaluateExit(intent: AgentIntent, ctx: PolicyContext): PolicyResult {
  const collector: Collector = { checks: [], blockReason: null }
  commonChecks(intent, ctx, collector)
  const userInitiated = intent.exitReason === "manual"
  const available = ctx.exitPositionAvailable !== false
  gate(collector, check("POSITION_AVAILABLE", "Position open", available, available ? "The position is open and not being closed by another action." : "The position is already closed or another close is in progress.", "open", available ? "open" : "unavailable"), "POSITION_UNAVAILABLE")
  if (!userInitiated) {
    // Autonomous exits need valid authorization and the data the decision was based on. Not a running strategy.
    authorizationChecks(ctx, collector, false)
    gate(collector, check("MARKET_DATA_FRESH", "Market data fresh", ctx.marketDataFresh, ctx.marketDataFresh ? "Same-venue market data is fresh." : "Same-venue market data is stale.", "fresh", ctx.marketDataFresh ? "fresh" : "stale"), "MARKET_DATA_STALE")
    if (ctx.strategyMode === "observe") collector.blockReason ??= "STRATEGY_MODE"
  }
  collector.checks.push(check("RISK_REDUCING", "Risk-reducing exit", true, "Exits are not limited by the daily loss limit, trade counts or open-position limits."))
  if (collector.blockReason) return { disposition: "BLOCK", checks: collector.checks, blockReason: collector.blockReason, approvalReason: null }
  if (userInitiated || ctx.strategyMode === "autopilot") return { disposition: "AUTO", checks: collector.checks, blockReason: null, approvalReason: null }
  return { disposition: "REQUIRE_APPROVAL", checks: collector.checks, blockReason: null, approvalReason: "This strategy runs in Copilot mode, so exits also need your approval." }
}

/**
 * Evaluate an intent. Returns AUTO / REQUIRE_APPROVAL / BLOCK with every check.
 */
export function evaluatePolicy(intent: AgentIntent, ctx: PolicyContext): PolicyResult {
  return intent.side === "SELL" ? evaluateExit(intent, ctx) : evaluateEntry(intent, ctx)
}

export type QuoteValidation = { valid: true; reason: null } | { valid: false; reason: ExecutionBlockReason; detail: string }

/**
 * Validate a freshly refreshed quote against policy and the original intent.
 * Identity is chainId + contract address; symbols are never compared.
 * `referencePriceUsdc` is the same-venue market price (USDC per base unit).
 */
export function validateQuote(
  quote: Pick<ExecutionQuote, "chainId" | "tokenInAddress" | "tokenOutAddress" | "poolAddress" | "slippageBps" | "route" | "amountIn" | "expectedAmountOut" | "minAmountOut" | "expiresAt" | "providerId" | "calls">,
  policy: AgentExecutionPolicy,
  intent: AgentIntent,
  nowMs: number,
  referencePriceUsdc: number | null = null
): QuoteValidation {
  if (quote.chainId !== intent.chainId) {
    return { valid: false, reason: "VENUE_MISMATCH", detail: `Quote is on chain ${quote.chainId}, intent on ${intent.chainId}.` }
  }
  if (quote.tokenInAddress.toLowerCase() !== intent.tokenIn.address.toLowerCase() || quote.tokenOutAddress.toLowerCase() !== intent.tokenOut.address.toLowerCase()) {
    return { valid: false, reason: "TOKEN_MISMATCH", detail: "Quote token contracts don't match the intent." }
  }
  if (intent.poolAddress && quote.poolAddress && quote.poolAddress.toLowerCase() !== intent.poolAddress.toLowerCase()) {
    return { valid: false, reason: "VENUE_MISMATCH", detail: "Quote routes through a different pool." }
  }
  if (!(Date.parse(quote.expiresAt) > nowMs)) {
    return { valid: false, reason: "QUOTE_STALE", detail: "The quote expired before execution." }
  }
  if (quote.slippageBps > policy.maxSlippageBps || quote.slippageBps > intent.maxSlippageBps) {
    return { valid: false, reason: "SLIPPAGE_EXCEEDS_MAX", detail: `Quote slippage ${quote.slippageBps} bps is above the ${Math.min(policy.maxSlippageBps, intent.maxSlippageBps)} bps maximum.` }
  }
  // The protocol that EXECUTES is checked against the allowed protocols too, not only the market's pool protocol.
  if (policy.allowedDexIds != null && !policy.allowedDexIds.some((id) => id.toLowerCase() === quote.providerId.toLowerCase())) {
    return { valid: false, reason: "DEX_NOT_ALLOWED", detail: `The route provider ${quote.providerId} isn't one of your allowed protocols.` }
  }
  // What is executed is what was validated: the swap target and the approval spender must be contracts the route declares
  // (the same list the contract allowlist checks), and only the input token may be approved.
  if (quote.calls) {
    const route = new Set(quote.route.map((address) => address.toLowerCase()))
    const { approval, swap } = quote.calls
    if (!route.has(swap.contractAddress.toLowerCase()) || (approval && (!route.has(approval.spender.toLowerCase()) || approval.tokenAddress.toLowerCase() !== intent.tokenIn.address.toLowerCase()))) {
      return { valid: false, reason: "ROUTE_NOT_ALLOWED", detail: "The quote's calls don't match the route it declares." }
    }
  }
  if (policy.allowedContracts != null) {
    const allowed = new Set(policy.allowedContracts.map((c) => c.toLowerCase()))
    if (!quote.route.length || !quote.route.every((addr) => allowed.has(addr.toLowerCase()))) {
      return { valid: false, reason: "CONTRACT_NOT_ALLOWED", detail: "The route uses a contract outside your allowlist." }
    }
  }
  const amountIn = Number(quote.amountIn)
  const intended = Number(intent.amountIn)
  if (!Number.isFinite(amountIn) || amountIn <= 0 || !(intended > 0) || amountIn > intended * (1 + 1e-9)) {
    return { valid: false, reason: "QUOTE_AMOUNT_MISMATCH", detail: `Quote spends ${quote.amountIn}, intent allows ${intent.amountIn}.` }
  }
  const expectedOut = Number(quote.expectedAmountOut)
  const minOut = Number(quote.minAmountOut)
  if (!(expectedOut > 0) || !(minOut > 0) || minOut > expectedOut) {
    return { valid: false, reason: "QUOTE_AMOUNT_MISMATCH", detail: "The quote has no usable output amount." }
  }
  // Max slippage is enforced on the amounts the swap will actually be bound to, not only on the declared setting:
  // a minimum output rounded to whole token units can sit further below the expected output than the policy allows.
  const toleranceBps = Math.min(policy.maxSlippageBps, intent.maxSlippageBps)
  const realizedBps = ((expectedOut - minOut) / expectedOut) * 10_000
  if (realizedBps > toleranceBps + 0.01) {
    return { valid: false, reason: "SLIPPAGE_EXCEEDS_MAX", detail: `The quote's minimum output is ${Math.round(realizedBps)} bps below its expected output, above the ${toleranceBps} bps maximum.` }
  }
  // Price drift against the SAME-VENUE observed price (USDC per base unit).
  const reference = referencePriceUsdc ?? intent.marketFacts.priceUsd
  if (reference != null && reference > 0) {
    const executable = intent.side === "SELL" ? expectedOut / amountIn : amountIn / expectedOut
    const driftBps = (Math.abs(executable - reference) / reference) * 10_000
    const tolerance = Math.max(policy.maxSlippageBps * 2, 100)
    if (driftBps > tolerance) {
      return { valid: false, reason: "QUOTE_PRICE_DRIFT", detail: `Executable price differs from the same-venue observed price by ${Math.round(driftBps)} bps (tolerance ${tolerance} bps).` }
    }
  }
  return { valid: true, reason: null }
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Hard ceilings the server enforces regardless of what the user submits. */
export const POLICY_BOUNDS = {
  maxSlippageBps: 300,
  maxAuthorizationDays: 30,
  maxPerActionUsdc: 10_000,
  maxActionsPerDay: 100,
  maxOpenPositions: 20,
  /** Execution networks the server can submit to. Mainnet is not wired. */
  networks: ["arc-testnet"] as const,
  actions: ["swap"] as const,
  quoteAssets: ["USDC"] as const,
}

/** Conservative defaults. Live is disabled and unauthorized. */
export function defaultPolicyLimits(nowMs: number): PolicyLimits {
  return {
    allocatedCapitalUsdc: 0,
    maxPerActionUsdc: 10,
    maxActionsPerDay: 5,
    maxActionsPerWeek: 20,
    maxActionsPerMonth: 50,
    maxOpenPositions: 3,
    maxSlippageBps: 50,
    dailyLossLimitUsdc: 10,
    allowedQuoteAssets: ["USDC"],
    allowedBaseAssets: "any",
    blockedAssets: [],
    allowedActions: ["swap"],
    allowedNetworks: ["arc-testnet"],
    allowedContracts: null,
    allowedDexIds: null,
    autoExecuteThresholdUsdc: 2,
    approvalThresholdUsdc: 10,
    expiresAt: new Date(nowMs + 7 * DAY_MS).toISOString(),
  }
}

/** What the Testnet venue can actually trade. Only the venue's own tokens and protocols; nothing arbitrary. */
export type PolicyVenueScope = { quoteToken: string; tokens: readonly { address: string; symbol: string }[]; dexIds: readonly string[] }

/**
 * Suggested values for a first Testnet Live policy: a small ceiling, small actions, every action asked for,
 * and scope limited to what the venue supports. A starting point the user reviews; nothing is saved by this.
 * Daily USDC exposure is bounded by max per action × trades per day (2 × 2 = 4 USDC of new entries per 24h).
 */
export function recommendedTestnetPolicyLimits(nowMs: number, venue: PolicyVenueScope): PolicyLimits {
  const quote = venue.quoteToken.toLowerCase()
  return {
    ...defaultPolicyLimits(nowMs),
    allocatedCapitalUsdc: 10,
    maxPerActionUsdc: 2,
    maxActionsPerDay: 2,
    maxActionsPerWeek: 10,
    maxActionsPerMonth: 30,
    maxOpenPositions: 2,
    // The smallest slippage the Testnet smoke path accepts (smoke.ts SMOKE_MIN_POLICY_SLIPPAGE_BPS = 100).
    maxSlippageBps: 100,
    dailyLossLimitUsdc: 2,
    autoExecuteThresholdUsdc: 0,
    approvalThresholdUsdc: 2,
    allowedBaseAssets: venue.tokens.filter((token) => token.address.toLowerCase() !== quote).map((token) => token.symbol),
    allowedDexIds: [...venue.dexIds],
  }
}

export function defaultPolicy(userId: string, nowMs: number = Date.now()): Omit<AgentExecutionPolicy, "id" | "createdAt" | "updatedAt"> {
  return {
    userId,
    version: 1,
    ...defaultPolicyLimits(nowMs),
    liveEnabled: false,
    authorizedAt: null,
    revokedAt: null,
  }
}

/**
 * Effective next-action spending capacity. A strategy limit is never spendable
 * by itself: capacity is bounded by funded available USDC, the policy
 * allocation, max per action, the approval ("ask me up to") threshold, the
 * Strategy's own remaining allocation, and remaining trade counts.
 */
export function effectiveSpendingCapacity(ctx: Pick<PolicyContext, "policy" | "capital" | "tradesLast24h" | "tradesLast7d" | "tradesLast30d" | "loss">, strategyAvailableUsdc: number | null = null) {
  const { policy, capital } = ctx
  const allocationRemaining = Math.max(0, policy.allocatedCapitalUsdc - capital.investedUsdc - capital.reservedUsdc)
  const tradesLeft =
    ctx.tradesLast24h < policy.maxActionsPerDay && ctx.tradesLast7d < policy.maxActionsPerWeek && ctx.tradesLast30d < policy.maxActionsPerMonth
  const lossOk = ctx.loss.usedUsdc != null && ctx.loss.usedUsdc < policy.dailyLossLimitUsdc
  if (!tradesLeft || !lossOk) return 0
  // An entry above the Policy's "ask me up to" threshold is blocked, never asked, so it is never sized above it either.
  // This is the same per-action value the Live policy shows as effective (effectiveLimits: min(max per action, ask me)).
  const bounds = [capital.availableUsdc, allocationRemaining, policy.maxPerActionUsdc, policy.approvalThresholdUsdc]
  // The Strategy can only spend what is left of its own allocation (allocated − reserved − invested).
  if (strategyAvailableUsdc != null) bounds.push(Math.max(0, strategyAvailableUsdc))
  return Math.max(0, Math.floor(Math.min(...bounds) * 100) / 100)
}
