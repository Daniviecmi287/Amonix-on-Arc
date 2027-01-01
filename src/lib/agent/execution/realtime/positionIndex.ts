/**
 * Hot, in-memory index of the monitored positions: canonical market key → positions. RAM only; Neon stays the durable truth, so
 * an entry here is a HINT (the exit path always re-reads the position before acting). Pure.
 *
 * One index entry per canonical market (chain + venue pool id + token contract), shared by every user and strategy holding it,
 * so there is one subscription per pool however many positions it has.
 */
import { monitorMarketKey, monitorPoolAddress, type MonitoredPosition } from "@/lib/agent/execution/positionTriggers"

export type PoolChange = { added: string[]; removed: string[] }

const monitorable = (position: MonitoredPosition) => position.status === "open" && (position.takeProfitPct != null || position.stopLossPct != null)

export class PositionIndex {
  private readonly byId = new Map<string, MonitoredPosition>()
  private byMarket = new Map<string, MonitoredPosition[]>()
  private poolByMarket = new Map<string, string>()

  get size() {
    return this.byId.size
  }
  has(positionId: string) {
    return this.byId.has(positionId)
  }
  /** Distinct pools with at least one monitored position (the subscriptions that must exist). */
  pools(): string[] {
    return [...new Set(this.poolByMarket.values())]
  }
  marketKeys(): string[] {
    return [...this.byMarket.keys()]
  }
  positionsFor(marketKey: string): readonly MonitoredPosition[] {
    return this.byMarket.get(marketKey) ?? []
  }
  marketKeysForPool(pool: string): string[] {
    const wanted = pool.toLowerCase()
    return [...this.poolByMarket].filter(([, value]) => value === wanted).map(([key]) => key)
  }

  /** Replace the whole index with a fresh Neon read. Returns the pools that appeared / disappeared. */
  replaceAll(positions: readonly MonitoredPosition[]): PoolChange {
    const before = new Set(this.pools())
    this.byId.clear()
    for (const position of positions) if (monitorable(position)) this.byId.set(position.id, position)
    return this.rebuild(before)
  }
  /** Add or update one position (a closed / unarmed one is removed). */
  upsert(position: MonitoredPosition): PoolChange {
    const before = new Set(this.pools())
    if (monitorable(position)) this.byId.set(position.id, position)
    else this.byId.delete(position.id)
    return this.rebuild(before)
  }
  remove(positionId: string): PoolChange {
    const before = new Set(this.pools())
    this.byId.delete(positionId)
    return this.rebuild(before)
  }

  private rebuild(before: Set<string>): PoolChange {
    const byMarket = new Map<string, MonitoredPosition[]>()
    const poolByMarket = new Map<string, string>()
    for (const position of this.byId.values()) {
      const key = monitorMarketKey(position)
      byMarket.set(key, [...(byMarket.get(key) ?? []), position])
      poolByMarket.set(key, monitorPoolAddress(position))
    }
    this.byMarket = byMarket
    this.poolByMarket = poolByMarket
    const after = new Set(this.pools())
    return { added: [...after].filter((pool) => !before.has(pool)), removed: [...before].filter((pool) => !after.has(pool)) }
  }
}
