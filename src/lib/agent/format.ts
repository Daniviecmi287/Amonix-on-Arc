import type { AgentActivityFilter, AgentEventKind, AgentMode, AgentStatus, RiskLevel } from "@/lib/agent/types"
import { MOMENTUM_SCORE_MAX } from "@/lib/agent/engine/momentum"

const LOCALE = "en-US"

/** "$8.34". Negative values keep a visible minus sign. */
export function formatUsd(value: number, opts?: { signed?: boolean; decimals?: number }) {
  const decimals = opts?.decimals ?? 2
  const abs = Math.abs(value).toLocaleString(LOCALE, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
  if (value < 0) return `-$${abs}`
  if (opts?.signed && value > 0) return `+$${abs}`
  return `$${abs}`
}

/** "100 USDC" / "8.5 USDC" — trims trailing zeros. */
export function formatUsdc(value: number) {
  return `${value.toLocaleString(LOCALE, { maximumFractionDigits: 2 })} USDC`
}

/**
 * Capital that is AVAILABLE (to allocate, within a strategy, to withdraw): "1.75 USDC". Rounded down to the cent, never up,
 * so a figure on screen is always something the server would accept (1.7546 → 1.75, 1.759 → 1.75, never 1.76).
 */
export function formatAvailableUsdc(value: number) {
  return formatUsdc(Math.floor(Math.max(0, value) * 100 + 1e-6) / 100)
}

/**
 * PnL in dollars. Concise to the cent, with only as many more decimals as a small non-zero result needs to stay non-zero:
 * 0 → "$0.00", -0.0046 → "-$0.0046", 0.0046 → "+$0.0046", -1.25 → "-$1.25", 1.25 → "+$1.25". Never "-$0.00" or "+$0.00" for a
 * real result, and never scientific notation (below a micro-dollar it reads "-<$0.000001").
 */
export function formatPnlUsd(value: number) {
  if (!Number.isFinite(value) || value === 0) return "$0.00"
  const sign = value < 0 ? "-" : "+"
  const abs = Math.abs(value)
  if (abs < 0.000001) return `${sign}<$0.000001`
  const text =
    abs >= 0.005
      ? abs.toLocaleString(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : abs.toLocaleString(LOCALE, { maximumSignificantDigits: 2 })
  return `${sign}$${text}`
}

/** "+4.21%" / "-0.60%". */
export function formatPct(value: number, opts?: { signed?: boolean }) {
  const abs = Math.abs(value).toLocaleString(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (value < 0) return `-${abs}%`
  if (opts?.signed && value > 0) return `+${abs}%`
  return `${abs}%`
}

/** "$100K", "$2.4M". */
export function formatCompactUsd(value: number) {
  return `$${value.toLocaleString(LOCALE, { notation: "compact", maximumFractionDigits: 1 })}`
}

/** "$92,840" for prices above $1, more precision below. */
export function formatPrice(value: number) {
  const decimals = value >= 1000 ? 0 : value >= 1 ? 4 : 6
  return `$${value.toLocaleString(LOCALE, { maximumFractionDigits: decimals })}`
}

export function formatBps(bps: number) {
  return `${(bps / 100).toLocaleString(LOCALE, { maximumFractionDigits: 2 })}%`
}

export function formatQuantity(value: number, symbol: string) {
  return `${value.toLocaleString(LOCALE, { maximumFractionDigits: 8 })} ${symbol}`
}

export function formatClock(iso: string, opts?: { seconds?: boolean }) {
  return new Date(iso).toLocaleTimeString(LOCALE, {
    hour: "2-digit",
    minute: "2-digit",
    second: opts?.seconds ? "2-digit" : undefined,
    hour12: false,
  })
}

export function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString(LOCALE, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  })
}

/** Static relative time. Rendered once; the page does not run a ticking timer. */
export function formatRelative(iso: string, now = Date.now()) {
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (seconds < 60) return `${seconds} second${seconds === 1 ? "" : "s"} ago`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`
  const hours = Math.round(minutes / 60)
  return `${hours} hour${hours === 1 ? "" : "s"} ago`
}

/**
 * Compact relative time for dense status metrics only ("29s ago", "4m ago", "1h ago", "2d ago"). Detail surfaces keep
 * formatRelative and full timestamps. Same rounding as formatRelative; static, no ticking timer.
 */
export function formatRelativeCompact(iso: string, now = Date.now()) {
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (!Number.isFinite(seconds)) return "—"
  if (seconds < 60) return `${seconds}s ago`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.round(hours / 24)}d ago`
}

export const STATUS_LABEL: Record<AgentStatus, string> = {
  not_configured: "Not configured",
  idle: "Idle",
  practice: "Active",
  active: "Active",
  paused: "Paused",
  attention: "Attention required",
  error: "Error",
}

export const MODE_LABEL: Record<AgentMode, string> = {
  observe: "Observe",
  copilot: "Copilot",
  autopilot: "Autopilot",
}

export const RISK_LABEL: Record<RiskLevel, string> = {
  conservative: "Conservative",
  medium: "Medium",
  aggressive: "Aggressive",
}

export const EVENT_LABEL: Record<AgentEventKind, string> = {
  WAIT: "Wait",
  PROPOSED: "Proposed",
  EXECUTED: "Executed",
  BLOCKED: "Blocked",
  FAILED: "Failed",
  EXITED: "Exited",
  STRATEGY_UPDATED: "Strategy updated",
  PAUSED: "Paused",
  RESUMED: "Resumed",
  SYSTEM: "System",
  SCAN: "Scan",
  SIGNAL: "Signal",
  MARKET_REFRESH: "Market refresh",
  SIMULATED_ENTRY: "Simulated entry",
  SIMULATED_EXIT: "Simulated exit",
  HOLD: "Hold",
  DATA_STALE: "Data stale",
  PROVIDER_ERROR: "Data unavailable",
}

const FILTER_KINDS: Record<Exclude<AgentActivityFilter, "all">, AgentEventKind[]> = {
  decisions: ["WAIT", "PROPOSED", "SIGNAL", "HOLD"],
  trades: ["EXECUTED", "EXITED", "FAILED", "SIMULATED_ENTRY", "SIMULATED_EXIT"],
  blocked: ["BLOCKED"],
  system: ["SYSTEM", "SCAN", "PAUSED", "RESUMED", "STRATEGY_UPDATED", "MARKET_REFRESH", "DATA_STALE", "PROVIDER_ERROR"],
}

export function matchesActivityFilter(kind: AgentEventKind, filter: AgentActivityFilter) {
  if (filter === "all") return true
  return FILTER_KINDS[filter].includes(kind)
}

/** Events with enough detail to open the decision drawer. */
export function isOpenableEvent(kind: AgentEventKind) {
  return kind !== "SCAN" && kind !== "MARKET_REFRESH"
}

/** "42 seconds ago" style age for market data, or null. */
export function formatAge(iso: string | null | undefined, now = Date.now()) {
  return iso ? formatRelative(iso, now) : null
}

/** "Minimum pullback" value: the configured hard minimum 24h decline, or "Not set" (no hard minimum). */
export const minPullbackLabel = (value: number | null | undefined) => (value != null && value > 0 ? `${value}%` : "Not set")

/** "Minimum momentum score" value as evaluated, out of the 25 the entry signal can earn (distinct from the opportunity score / 100). */
export const minMomentumLabel = (value: number) => `${value} / ${MOMENTUM_SCORE_MAX}`
