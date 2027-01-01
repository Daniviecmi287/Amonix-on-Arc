/**
 * The Discovery opportunities feed: presentation aggregation only (never execution, never the evaluator).
 *
 * Every record in the feed is a browser-side Arc MAINNET Practice record (`book.proposals`). Live (Arc Testnet) Copilot /
 * Autopilot proposals are server executions shown in the Live tab ("Awaiting your approval"); they are never in this feed.
 * They are all informational (Observe discoveries: size 0; Copilot Mainnet analysis: an indicative size that cannot execute from
 * here), so ONE canonical pair is ONE opportunity card whatever produced it. A real Live action is never part of this feed.
 *
 * Pure: no React, no server imports.
 */
import type { AgentMode } from "@/lib/agent/types"
import { canonicalSymbolFor } from "@/lib/agent/engine/assets"

export type DiscoveryRecord = {
  id: string
  pair: string
  sizeUsdc: number
  score: number
  createdAt: string
  observedAt?: string
  eventId?: string
  strategyId?: string
  strategyName?: string
  /** Strategy version that produced the record (the saved version evaluated in this browser). */
  strategyVersion?: number
  /** The strategy's mode WHEN the record was created. Absent on records created before it was stored. */
  strategyMode?: AgentMode
  /** Canonical chain + token identity of the pair (see discoveryPairKey). Absent on older records. */
  pairKey?: string
  marketId?: string
  poolAddress?: string
  dexName?: string | null
  liquidityUsd?: number | null
  /** Momentum / Pullback context shown with the score (Observe). */
  context?: string | null
}

/** The canonical identity of a pair: chain + canonical token identity, never the ticker text alone. */
export function discoveryPairKey(market: { chainId: number; base: { address: string | null; symbol: string }; quote: { address: string | null; symbol: string } }): string {
  const part = (token: { address: string | null; symbol: string }) => {
    const canonical = canonicalSymbolFor({ ...token, name: null }, market.chainId)
    // A canonical asset is identified by its registry identity; anything else by its contract address. A token that only
    // claims a canonical ticker (wrong contract) is never canonical, so it never groups with the real asset.
    return canonical ? `canonical:${canonical}` : `address:${(token.address ?? "none").toLowerCase()}`
  }
  return `${market.chainId}|${part(market.base)}|${part(market.quote)}`
}

/**
 * The mode that created a record. A stored mode always wins. Records created before the mode was stored: only a Copilot ever
 * created a record with an indicative size (Observe records are size 0 and always carry their mode; Autopilot creates none),
 * so a sized record is Copilot by construction. Anything else is unknown. The strategy's NAME or CURRENT mode is never used.
 */
export function recordSourceMode(record: Pick<DiscoveryRecord, "strategyMode" | "sizeUsdc">): AgentMode | null {
  if (record.strategyMode) return record.strategyMode
  return record.sizeUsdc > 0 ? "copilot" : null
}

export const SOURCE_MODE_LABEL: Record<AgentMode, string> = { observe: "Observe", copilot: "Copilot", autopilot: "Autopilot" }
export const SOURCE_UNAVAILABLE = "Source unavailable"

/** "Risk Watch · Observe · v3". With an unknown mode: "Risk Watch · Source unavailable". `versionPrefix` is "v" or "Live v". */
export function sourceLabel(input: { name?: string | null; mode: AgentMode | null; version?: number | null }, versionPrefix = "v"): string {
  const parts = [input.name?.trim() || null, input.mode ? SOURCE_MODE_LABEL[input.mode] : SOURCE_UNAVAILABLE, input.mode && input.version != null ? `${versionPrefix}${input.version}` : null]
  return parts.filter(Boolean).join(" · ")
}
export const recordSourceLabel = (record: DiscoveryRecord) => sourceLabel({ name: record.strategyName, mode: recordSourceMode(record), version: record.strategyVersion })

/** One Mainnet opportunity: every informational record of one canonical pair, from any Observe or Copilot strategy and any pool. */
export type DiscoveryGroup = {
  kind: "group"
  /** The representative record's id (stable while it stays the representative). */
  id: string
  key: string
  pair: string
  representative: DiscoveryRecord
  members: DiscoveryRecord[]
  /** Distinct pools among the members. */
  pools: number
  /** Distinct source strategies (by id), with the mode and version stored when each record was created. */
  strategies: { id: string; name: string; mode: AgentMode | null; version: number | null; indicativeUsdc: number }[]
  score: number
  /** Momentum / Pullback context of the representative (or, when it has none, the strongest member that does). */
  context: string | null
  /** The latest time any member was last checked: one timestamp for the whole opportunity. */
  updatedAt: string
  /** The earliest time the opportunity was found. */
  foundAt: string
}
export type DiscoveryFeed = { groups: DiscoveryGroup[]; cards: DiscoveryGroup[] }

/**
 * Deterministic representative: highest Opportunity score; then stronger liquidity; then pool identity; then record id.
 * Presentation only: the evaluator's own ranking is untouched.
 */
export function pickRepresentative(members: readonly DiscoveryRecord[]): DiscoveryRecord {
  return [...members].sort(
    (a, b) =>
      b.score - a.score ||
      (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1) ||
      (a.poolAddress ?? a.marketId ?? "").localeCompare(b.poolAddress ?? b.marketId ?? "") ||
      a.id.localeCompare(b.id)
  )[0]
}

/**
 * One card per canonical pair, whatever produced it. Every record here is an informational Arc MAINNET record, so Observe
 * discoveries and Copilot Mainnet analysis of the same pair are ONE opportunity. A record without a canonical key (created
 * before it was stored) is grouped only with records of its own pool: never by ticker, never guessed. The underlying records
 * stay intact (`members`); this is aggregation only.
 */
export function buildDiscoveryFeed(records: readonly DiscoveryRecord[]): DiscoveryFeed {
  const byKey = new Map<string, DiscoveryRecord[]>()
  for (const record of records) {
    const key = record.pairKey ?? `pool|${record.marketId ?? record.id}`
    byKey.set(key, [...(byKey.get(key) ?? []), record])
  }
  const groups = [...byKey.entries()]
    .map(([key, members]): DiscoveryGroup => {
      const representative = pickRepresentative(members)
      const ordered = [...members].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
      const strategies = new Map<string, DiscoveryGroup["strategies"][number]>()
      for (const member of ordered) {
        const id = member.strategyId ?? `unknown:${member.id}`
        const previous = strategies.get(id)
        strategies.set(id, {
          id,
          name: member.strategyName ?? SOURCE_UNAVAILABLE,
          mode: recordSourceMode(member),
          version: member.strategyVersion ?? null,
          indicativeUsdc: Math.max(previous?.indicativeUsdc ?? 0, member.sizeUsdc),
        })
      }
      return {
        kind: "group",
        id: representative.id,
        key,
        pair: representative.pair,
        representative,
        members: ordered,
        pools: new Set(members.map((member) => member.poolAddress ?? member.marketId ?? member.id)).size,
        strategies: [...strategies.values()],
        score: representative.score,
        context: representative.context ?? ordered.find((member) => member.context)?.context ?? null,
        updatedAt: members.map((member) => member.observedAt ?? member.createdAt).sort().at(-1)!,
        foundAt: members.map((member) => member.createdAt).sort()[0],
      }
    })
    .sort((a, b) => b.score - a.score || a.pair.localeCompare(b.pair) || a.id.localeCompare(b.id))
  return { groups, cards: groups }
}

/** Every record id behind one grouped card (what Dismiss acts on). */
export const groupRecordIds = (group: DiscoveryGroup) => group.members.map((member) => member.id)

/** The group that contains this record. */
export function groupOfRecord(feed: DiscoveryFeed, recordId: string): DiscoveryGroup | null {
  return feed.groups.find((group) => group.members.some((member) => member.id === recordId)) ?? null
}
