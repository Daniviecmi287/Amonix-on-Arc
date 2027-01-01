import type { NormalizedMarket } from "@/lib/agent/market/types"
import { canonicalSymbolFor, isSymbolImpersonation } from "@/lib/agent/engine/assets"
import type { FilterCheck, StrategyCriteria } from "@/lib/agent/engine/types"

/**
 * Deterministic hard filters. A market must pass every check to become a
 * candidate. Trending / boosted status is never a positive signal.
 */

const DAY_MS = 86_400_000

function compactUsd(value: number) {
  return `$${value.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 })}`
}

export function poolAgeDays(market: NormalizedMarket, nowMs: number): number | null {
  if (!market.poolCreatedAt) return null
  const created = Date.parse(market.poolCreatedAt)
  return Number.isFinite(created) ? Math.max(0, (nowMs - created) / DAY_MS) : null
}

function isBlocked(market: NormalizedMarket, criteria: StrategyCriteria) {
  const blocked = criteria.blockedAssets.map((item) => item.toLowerCase())
  const sides = [market.base, market.quote]
  return sides.some((token) => {
    const canonical = canonicalSymbolFor(token, market.chainId)
    return (
      (token.address != null && blocked.includes(token.address.toLowerCase())) ||
      (canonical != null && blocked.includes(canonical.toLowerCase()))
    )
  })
}

export function applyHardFilters(
  market: NormalizedMarket,
  criteria: StrategyCriteria,
  minLiquidityUsd: number,
  nowMs: number
): FilterCheck[] {
  const checks: FilterCheck[] = []
  // Identity is chain + contract: a Testnet token is checked against Testnet assets only.
  const quoteSymbol = canonicalSymbolFor(market.quote, market.chainId)
  const baseSymbol = canonicalSymbolFor(market.base, market.chainId)
  // Allowlists match case-insensitively, exactly like Live policy enforcement and the effective limits the UI shows.
  const listed = (list: readonly string[], value: string | null) => value != null && list.some((item) => item.toLowerCase() === value.toLowerCase())

  if (isSymbolImpersonation(market.base, market.chainId) || isSymbolImpersonation(market.quote, market.chainId)) {
    checks.push({
      code: "SYMBOL_UNVERIFIED",
      label: "Verified assets",
      passed: false,
      detail: "A token uses a well-known symbol but not that asset's contract address.",
    })
  }

  checks.push({
    code: "QUOTE_NOT_ALLOWED",
    label: "Quote asset",
    passed: listed(criteria.quoteAssets, quoteSymbol),
    detail: quoteSymbol
      ? `${quoteSymbol} ${listed(criteria.quoteAssets, quoteSymbol) ? "is" : "is not"} an allowed quote asset`
      : `${market.quote.symbol} is not a verified quote asset`,
  })

  if (criteria.baseAssets !== "any") {
    const allowed = listed(criteria.baseAssets, baseSymbol)
    checks.push({
      code: "BASE_NOT_ALLOWED",
      label: "Allowed asset",
      passed: allowed,
      detail: allowed ? `${baseSymbol} is on the allowed list` : `${market.base.symbol} is not on the allowed list`,
    })
  }

  if (isBlocked(market, criteria)) {
    checks.push({ code: "ASSET_BLOCKED", label: "Blocked assets", passed: false, detail: "This pool contains an asset you blocked." })
  }

  if (market.base.address && market.base.address === market.quote.address) {
    checks.push({ code: "SAME_ASSET", label: "Distinct assets", passed: false, detail: "Base and quote are the same asset." })
  }

  if (criteria.allowedDexIds) {
    const ok = listed(criteria.allowedDexIds, market.dexId)
    checks.push({
      code: "DEX_NOT_ALLOWED",
      label: "Allowed DEX",
      passed: ok,
      detail: ok ? `${market.dexName ?? market.dexId} is allowed` : `${market.dexName ?? "This DEX"} is not on the allowed list`,
    })
  }

  checks.push({
    code: "PRICE_MISSING",
    label: "Price data",
    passed: market.priceUsd != null && market.priceUsd > 0,
    detail: market.priceUsd != null && market.priceUsd > 0 ? "Price available" : "No reliable price reported",
  })

  if (market.liquidityUsd == null) {
    checks.push({ code: "LIQUIDITY_MISSING", label: "Liquidity", passed: false, detail: "Liquidity not reported" })
  } else {
    const ok = market.liquidityUsd >= minLiquidityUsd
    checks.push({
      code: "LIQUIDITY_BELOW_MIN",
      label: "Liquidity",
      passed: ok,
      detail: `${compactUsd(market.liquidityUsd)} ${ok ? "≥" : "<"} ${compactUsd(minLiquidityUsd)} minimum`,
    })
  }

  // A minimum of 0 means "no minimum": the criterion is off, so a venue that doesn't report the value can't block the market.
  // A positive minimum needs a reported value (never treated as 0): missing data fails closed. The detail says which it is.
  const volume = market.volume24hUsd
  const minVolume = criteria.minVolume24hUsd
  if (!(minVolume > 0)) {
    checks.push({ code: "VOLUME_BELOW_MIN", label: "24h volume", passed: true, detail: volume == null ? "No minimum set · 24h volume not reported" : `${compactUsd(volume)} · no minimum set` })
  } else {
    checks.push({
      code: "VOLUME_BELOW_MIN",
      label: "24h volume",
      passed: volume != null && volume >= minVolume,
      detail: volume == null ? "24h volume not reported" : `${compactUsd(volume)} ${volume >= minVolume ? "≥" : "<"} ${compactUsd(minVolume)} minimum`,
    })
  }

  const age = poolAgeDays(market, nowMs)
  const minAge = criteria.minPoolAgeDays
  if (age == null) {
    // Unknown age only blocks when an age is actually required: a positive minimum, or a maximum pool age.
    if (minAge > 0 || criteria.maxPoolAgeDays != null) {
      checks.push({ code: "POOL_AGE_UNKNOWN", label: "Pool age", passed: false, detail: "Pool creation date not reported" })
    } else {
      checks.push({ code: "POOL_TOO_NEW", label: "Pool age", passed: true, detail: "No minimum set · pool creation date not reported" })
    }
  } else {
    const days = age < 1 ? `${Math.round(age * 24)}h` : `${Math.floor(age)}d`
    checks.push({
      code: "POOL_TOO_NEW",
      label: "Pool age",
      passed: !(minAge > 0) || age >= minAge,
      detail: minAge > 0 ? `${days} old · minimum ${minAge}d` : `${days} old · no minimum set`,
    })
    if (criteria.maxPoolAgeDays != null) {
      checks.push({
        code: "POOL_TOO_OLD",
        label: "Maximum pool age",
        passed: age <= criteria.maxPoolAgeDays,
        detail: `${days} old · maximum ${criteria.maxPoolAgeDays}d`,
      })
    }
  }

  return checks
}

/** Merge discovery lists, de-duplicating by pool identity. Sources are unioned. */
export function mergeMarkets(lists: NormalizedMarket[][]): NormalizedMarket[] {
  const byId = new Map<string, NormalizedMarket>()
  for (const list of lists) {
    for (const market of list) {
      const existing = byId.get(market.id)
      if (!existing) {
        byId.set(market.id, { ...market, sources: [...market.sources] })
        continue
      }
      for (const source of market.sources) {
        if (!existing.sources.includes(source)) existing.sources.push(source)
      }
    }
  }
  return [...byId.values()]
}
