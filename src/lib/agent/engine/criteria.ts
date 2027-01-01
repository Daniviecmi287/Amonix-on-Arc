import type { EntryStyle, StrategyCriteria } from "@/lib/agent/engine/types"
import type { RiskLevel } from "@/lib/agent/types"
import { DEFAULT_MINIMUM_MOMENTUM_SCORE } from "@/lib/agent/engine/momentum"

/** Risk-level defaults for discovery and exits. Every value is user-editable. */
export const RISK_CRITERIA: Record<
  RiskLevel,
  Pick<StrategyCriteria, "minVolume24hUsd" | "minPoolAgeDays" | "takeProfitPct" | "stopLossPct">
> = {
  conservative: { minVolume24hUsd: 50_000, minPoolAgeDays: 14, takeProfitPct: 4, stopLossPct: 2 },
  medium: { minVolume24hUsd: 10_000, minPoolAgeDays: 3, takeProfitPct: 6, stopLossPct: 3 },
  aggressive: { minVolume24hUsd: 5_000, minPoolAgeDays: 1, takeProfitPct: 10, stopLossPct: 5 },
}

export function defaultCriteria(
  risk: RiskLevel,
  entryStyle: EntryStyle,
  baseAssets: StrategyCriteria["baseAssets"],
  quoteAssets: string[] = ["USDC"]
): StrategyCriteria {
  return {
    quoteAssets,
    baseAssets,
    blockedAssets: [],
    allowedDexIds: null,
    maxPoolAgeDays: null,
    entryStyle,
    minPullbackPct: null,
    // New strategies of every style store the threshold explicitly (the same 10 older strategies use implicitly).
    minimumMomentumScore: DEFAULT_MINIMUM_MOMENTUM_SCORE,
    ...RISK_CRITERIA[risk],
  }
}
