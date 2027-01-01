/**
 * AMONIX Agent authority: authorization status, policy validation, and
 * classification of policy changes.
 *
 * Pure and isomorphic. The server uses it to decide whether a change needs the
 * existing AMONIX Passkey authorization; the client uses the same functions to
 * show the user what changes and to bind the Passkey grant to the exact policy.
 *
 * Tightening (lower limits, narrower allowlists, earlier expiry) never needs a
 * Passkey. Anything that increases what the Agent may do does.
 */

import { POLICY_BOUNDS } from "@/lib/agent/execution/policy"
import type { AgentAuthorization, AgentExecutionPolicy, AuthorizationStatus, PolicyLimits } from "@/lib/agent/execution/types"

const DAY_MS = 24 * 60 * 60 * 1000
export const EXPIRING_WINDOW_MS = DAY_MS

export function authorizationStatus(policy: AgentExecutionPolicy | null, nowMs: number): AuthorizationStatus {
  if (!policy) return "not_authorized"
  if (policy.revokedAt && !policy.liveEnabled) return "revoked"
  if (!policy.liveEnabled || !policy.authorizedAt) return "not_authorized"
  const expires = Date.parse(policy.expiresAt)
  if (!(expires > nowMs)) return "expired"
  if (expires - nowMs <= EXPIRING_WINDOW_MS) return "expiring"
  return "active"
}

export function authorizationOf(policy: AgentExecutionPolicy | null, nowMs: number): AgentAuthorization {
  return {
    userId: policy?.userId ?? "",
    status: authorizationStatus(policy, nowMs),
    policyId: policy?.id ?? "",
    policyVersion: policy?.version ?? 0,
    authorizedAt: policy?.authorizedAt ?? "",
    expiresAt: policy?.expiresAt ?? new Date(0).toISOString(),
    revokedAt: policy?.revokedAt ?? null,
  }
}

export function pickLimits(policy: PolicyLimits): PolicyLimits {
  return {
    allocatedCapitalUsdc: policy.allocatedCapitalUsdc,
    maxPerActionUsdc: policy.maxPerActionUsdc,
    maxActionsPerDay: policy.maxActionsPerDay,
    maxActionsPerWeek: policy.maxActionsPerWeek,
    maxActionsPerMonth: policy.maxActionsPerMonth,
    maxOpenPositions: policy.maxOpenPositions,
    maxSlippageBps: policy.maxSlippageBps,
    dailyLossLimitUsdc: policy.dailyLossLimitUsdc,
    allowedQuoteAssets: [...policy.allowedQuoteAssets],
    allowedBaseAssets: policy.allowedBaseAssets === "any" ? "any" : [...policy.allowedBaseAssets],
    blockedAssets: [...policy.blockedAssets],
    allowedActions: [...policy.allowedActions],
    allowedNetworks: [...policy.allowedNetworks],
    allowedContracts: policy.allowedContracts ? [...policy.allowedContracts] : null,
    allowedDexIds: policy.allowedDexIds ? [...policy.allowedDexIds] : null,
    autoExecuteThresholdUsdc: policy.autoExecuteThresholdUsdc,
    approvalThresholdUsdc: policy.approvalThresholdUsdc,
    expiresAt: policy.expiresAt,
  }
}

const ADDRESS = /^0x[0-9a-fA-F]{40}$/

/** One validation problem and the editable fields it belongs to. The first field is the one the message is about. */
export type PolicyProblem = { message: string; fields: (keyof PolicyLimits)[] }

/** Server-side validation. Returns user-facing problems; empty means valid. */
export function validatePolicyLimits(limits: PolicyLimits, nowMs: number): string[] {
  return policyLimitProblems(limits, nowMs).map((problem) => problem.message)
}

/** The same validation as validatePolicyLimits, with each problem tied to the field(s) the user has to change. */
export function policyLimitProblems(limits: PolicyLimits, nowMs: number): PolicyProblem[] {
  const problems: PolicyProblem[] = []
  const add = (message: string, ...fields: (keyof PolicyLimits)[]) => problems.push({ message, fields })
  const positive = (value: number, label: string, field: keyof PolicyLimits) => {
    if (!Number.isFinite(value) || value < 0) add(`${label} must be zero or more.`, field)
  }
  positive(limits.allocatedCapitalUsdc, "Policy ceiling", "allocatedCapitalUsdc")
  positive(limits.maxPerActionUsdc, "Max per action", "maxPerActionUsdc")
  positive(limits.autoExecuteThresholdUsdc, "Auto-execute up to", "autoExecuteThresholdUsdc")
  positive(limits.approvalThresholdUsdc, "Ask me up to", "approvalThresholdUsdc")
  if (!(limits.dailyLossLimitUsdc > 0)) add("Daily loss limit must be above zero.", "dailyLossLimitUsdc")
  if (limits.maxPerActionUsdc > POLICY_BOUNDS.maxPerActionUsdc) add(`Max per action can't exceed ${POLICY_BOUNDS.maxPerActionUsdc} USDC.`, "maxPerActionUsdc")
  if (limits.maxPerActionUsdc > limits.allocatedCapitalUsdc && limits.allocatedCapitalUsdc > 0) {
    add("Max per action can't exceed the Policy ceiling.", "maxPerActionUsdc", "allocatedCapitalUsdc")
  }
  // Equal is valid (auto-execute everything you'd otherwise be asked about); 0 / 0 means every action is asked for and none above 0.
  if (limits.autoExecuteThresholdUsdc > limits.approvalThresholdUsdc) {
    add("Ask me up to must be equal to or higher than Auto-execute up to.", "approvalThresholdUsdc", "autoExecuteThresholdUsdc")
  }
  if (limits.approvalThresholdUsdc > limits.maxPerActionUsdc) add("Ask me up to can't be higher than Max per action.", "approvalThresholdUsdc", "maxPerActionUsdc")
  for (const [value, label, field] of [
    [limits.maxActionsPerDay, "Daily trade limit", "maxActionsPerDay"],
    [limits.maxActionsPerWeek, "Weekly trade limit", "maxActionsPerWeek"],
    [limits.maxActionsPerMonth, "Monthly trade limit", "maxActionsPerMonth"],
    [limits.maxOpenPositions, "Max open positions", "maxOpenPositions"],
  ] as const) {
    if (!Number.isInteger(value) || value < 0) add(`${label} must be a whole number.`, field)
  }
  if (limits.maxActionsPerDay > POLICY_BOUNDS.maxActionsPerDay) add(`Daily trade limit can't exceed ${POLICY_BOUNDS.maxActionsPerDay}.`, "maxActionsPerDay")
  if (limits.maxOpenPositions > POLICY_BOUNDS.maxOpenPositions) add(`Max open positions can't exceed ${POLICY_BOUNDS.maxOpenPositions}.`, "maxOpenPositions")
  if (limits.maxActionsPerDay > limits.maxActionsPerWeek || limits.maxActionsPerWeek > limits.maxActionsPerMonth) {
    add("Trade limits must satisfy daily ≤ weekly ≤ monthly.", "maxActionsPerDay", "maxActionsPerWeek", "maxActionsPerMonth")
  }
  if (!Number.isInteger(limits.maxSlippageBps) || limits.maxSlippageBps < 1 || limits.maxSlippageBps > POLICY_BOUNDS.maxSlippageBps) {
    add(`Max slippage must be between 1 and ${POLICY_BOUNDS.maxSlippageBps} bps.`, "maxSlippageBps")
  }
  if (!limits.allowedQuoteAssets.length || limits.allowedQuoteAssets.some((asset) => !(POLICY_BOUNDS.quoteAssets as readonly string[]).includes(asset))) {
    add("Only USDC can be used as the quote asset.", "allowedQuoteAssets")
  }
  if (!limits.allowedActions.length || limits.allowedActions.some((action) => !(POLICY_BOUNDS.actions as readonly string[]).includes(action))) {
    add("Only swaps are supported.", "allowedActions")
  }
  if (!limits.allowedNetworks.length || limits.allowedNetworks.some((network) => !(POLICY_BOUNDS.networks as readonly string[]).includes(network))) {
    add("Only Arc Testnet is supported for Live execution.", "allowedNetworks")
  }
  if (limits.allowedContracts && limits.allowedContracts.some((address) => !ADDRESS.test(address))) {
    add("Allowed contracts must be 0x addresses.", "allowedContracts")
  }
  if (limits.allowedContracts && limits.allowedContracts.length === 0) add("An empty contract allowlist would block every route. Use “any approved route” instead.", "allowedContracts")
  if (limits.allowedBaseAssets !== "any" && limits.allowedBaseAssets.length === 0) add("Choose at least one asset, or allow any asset.", "allowedBaseAssets")
  const expires = Date.parse(limits.expiresAt)
  if (!Number.isFinite(expires) || expires <= nowMs) add("Authorization expiry must be in the future.", "expiresAt")
  else if (expires - nowMs > POLICY_BOUNDS.maxAuthorizationDays * DAY_MS + 60_000) {
    add(`Authorization can last at most ${POLICY_BOUNDS.maxAuthorizationDays} days.`, "expiresAt")
  }
  return problems
}

export type PolicyChange = {
  key: keyof PolicyLimits
  label: string
  from: string
  to: string
  /** True when this change increases what the Agent may do. */
  broadens: boolean
}

const LABEL: Record<keyof PolicyLimits, string> = {
  allocatedCapitalUsdc: "Policy ceiling",
  maxPerActionUsdc: "Max per action",
  maxActionsPerDay: "Daily trade limit",
  maxActionsPerWeek: "Weekly trade limit",
  maxActionsPerMonth: "Monthly trade limit",
  maxOpenPositions: "Max open positions",
  maxSlippageBps: "Max slippage",
  dailyLossLimitUsdc: "Daily loss limit",
  allowedQuoteAssets: "Quote assets",
  allowedBaseAssets: "Allowed assets",
  blockedAssets: "Blocked assets",
  allowedActions: "Allowed actions",
  allowedNetworks: "Network",
  allowedContracts: "Allowed contracts",
  allowedDexIds: "Allowed protocols",
  autoExecuteThresholdUsdc: "Auto-execute threshold",
  approvalThresholdUsdc: "Approval threshold",
  expiresAt: "Authorization expiry",
}

const NUMERIC_KEYS = [
  "allocatedCapitalUsdc",
  "maxPerActionUsdc",
  "maxActionsPerDay",
  "maxActionsPerWeek",
  "maxActionsPerMonth",
  "maxOpenPositions",
  "maxSlippageBps",
  "dailyLossLimitUsdc",
  "autoExecuteThresholdUsdc",
  "approvalThresholdUsdc",
] as const

const norm = (list: string[]) => [...new Set(list.map((item) => item.toLowerCase()))].sort()
const showList = (list: string[] | "any" | null) => (list == null || list === "any" ? "Any" : list.length ? list.join(", ") : "None")

/** `null` / "any" = unrestricted. Broadens when the next set allows something the previous did not. */
function allowlistBroadens(prev: string[] | "any" | null, next: string[] | "any" | null) {
  const prevAny = prev == null || prev === "any"
  const nextAny = next == null || next === "any"
  if (nextAny) return !prevAny
  if (prevAny) return false
  const previous = new Set(norm(prev as string[]))
  return norm(next as string[]).some((item) => !previous.has(item))
}

function sameList(a: string[] | "any" | null, b: string[] | "any" | null) {
  if (a == null || a === "any" || b == null || b === "any") return (a ?? "any") === (b ?? "any")
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b))
}

/** Every change between two policies, and whether any of them broadens authority. */
export function classifyPolicyChange(prev: PolicyLimits | null, next: PolicyLimits): { changes: PolicyChange[]; broadens: boolean } {
  if (!prev) {
    // A first policy grants authority by definition.
    return { changes: [], broadens: true }
  }
  const changes: PolicyChange[] = []
  for (const key of NUMERIC_KEYS) {
    if (prev[key] === next[key]) continue
    // Higher is broader for every numeric limit (more capital, trades, slippage, loss, thresholds).
    changes.push({ key, label: LABEL[key], from: String(prev[key]), to: String(next[key]), broadens: next[key] > prev[key] })
  }
  for (const key of ["allowedQuoteAssets", "allowedBaseAssets", "allowedActions", "allowedNetworks", "allowedContracts", "allowedDexIds"] as const) {
    if (sameList(prev[key], next[key])) continue
    changes.push({ key, label: LABEL[key], from: showList(prev[key]), to: showList(next[key]), broadens: allowlistBroadens(prev[key], next[key]) })
  }
  if (!sameList(prev.blockedAssets, next.blockedAssets)) {
    const nextSet = new Set(norm(next.blockedAssets))
    const unblocks = norm(prev.blockedAssets).some((item) => !nextSet.has(item))
    changes.push({ key: "blockedAssets", label: LABEL.blockedAssets, from: showList(prev.blockedAssets), to: showList(next.blockedAssets), broadens: unblocks })
  }
  if (Date.parse(prev.expiresAt) !== Date.parse(next.expiresAt)) {
    changes.push({
      key: "expiresAt",
      label: LABEL.expiresAt,
      from: prev.expiresAt,
      to: next.expiresAt,
      broadens: Date.parse(next.expiresAt) > Date.parse(prev.expiresAt),
    })
  }
  return { changes, broadens: changes.some((change) => change.broadens) }
}

/** Canonical JSON for a policy: sorted keys, normalized lists. */
export function canonicalLimits(limits: PolicyLimits): string {
  const value = pickLimits(limits)
  const sortList = (list: string[] | null) => (list ? [...list].map((item) => item.toLowerCase()).sort() : null)
  const canonical = {
    ...value,
    allowedQuoteAssets: sortList(value.allowedQuoteAssets),
    allowedBaseAssets: value.allowedBaseAssets === "any" ? "any" : sortList(value.allowedBaseAssets),
    blockedAssets: sortList(value.blockedAssets),
    allowedActions: sortList(value.allowedActions),
    allowedNetworks: sortList(value.allowedNetworks),
    allowedContracts: sortList(value.allowedContracts),
    allowedDexIds: sortList(value.allowedDexIds),
    expiresAt: new Date(value.expiresAt).toISOString(),
  }
  return JSON.stringify(canonical, Object.keys(canonical).sort())
}

/**
 * Deterministic 64-bit FNV-1a digest (hex). Binds a Passkey grant to the exact
 * policy content. Not a security primitive on its own: the grant itself is the
 * server-verified WebAuthn assertion; the digest only prevents reusing a grant
 * for different limits.
 */
export function policyDigest(limits: PolicyLimits): string {
  return digestText(canonicalLimits(limits))
}

/** JSON with object keys sorted at every level, so equal content always gives the same text. */
export function canonicalJson(value: unknown): string {
  const sort = (item: unknown): unknown =>
    Array.isArray(item)
      ? item.map(sort)
      : item && typeof item === "object"
        ? Object.fromEntries(Object.keys(item as Record<string, unknown>).sort().map((key) => [key, sort((item as Record<string, unknown>)[key])]))
        : item
  return JSON.stringify(sort(value)) ?? "null"
}

/** The digest behind policyDigest, for any canonical text (e.g. a Strategy's executable configuration). */
export function digestText(text: string): string {
  // Two independent 32-bit FNV-1a lanes (different offsets) → 64 bits of output.
  let a = 0x811c9dc5
  let b = 0x050c5d1f
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    a = Math.imul(a ^ code, 0x01000193) >>> 0
    b = Math.imul(b ^ ((code * 31 + index) & 0xffff), 0x01000193) >>> 0
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0")
}

/** Passkey binding operation id for a policy change on top of `currentVersion`. */
export function policyOperationId(currentVersion: number, limits: PolicyLimits) {
  return `agent-policy:v${currentVersion}:${policyDigest(limits)}`
}
