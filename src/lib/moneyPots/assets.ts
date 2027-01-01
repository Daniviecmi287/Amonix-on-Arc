import { ARC_TESTNET_CHAIN_ID, CANONICAL_ASSETS, type CanonicalAssetKey } from "@/lib/portfolio/assetRegistry"
/**
 * Money Pot asset registry. One pot wallet holds every enabled asset (never a wallet per token).
 *
 * An asset is enabled only when all of these were verified (see docs/MONEY_POT.md → Multi-asset):
 * - canonical identity: AMONIX's canonical registry (chain id + contract), matching the Arc docs contract table;
 * - decimals and transfer behaviour: a standard ERC-20 Transfer event from that contract (USDC: Arc's native-USDC system
 *   emitter, which logs ERC-20 and native movements of the SAME balance once);
 * - custody: Circle developer-controlled wallets transfer it by token address on ARC-TESTNET;
 * - pricing: USDC is the $1 numeraire; others need a trusted live feed (Chainlink, server/pricing/feedRegistry.ts).
 * Anything else, including tokens that merely share a symbol, is unsupported and never counted.
 *
 * Amounts are integer base units of the asset's own decimals (bigint), never floats. Ledger columns are BIGINT, so an
 * asset is only enabled when its maximum pot balance fits (an 18-decimal asset needs a NUMERIC migration first).
 */
export type PotAssetKey = Extract<CanonicalAssetKey, "USDC" | "EURC" | "CIRBTC">
export type PotAsset = {
  key: PotAssetKey
  symbol: string
  name: string
  decimals: number
  /** Arc Testnet contract (USDC: the ERC-20 view of native USDC). */
  contract: `0x${string}`
  chainId: number
  /** "numeraire" = $1 by definition (USDC); "feed" = trusted live price required. */
  pricing: "numeraire" | "feed"
  /** Largest amount one operation / one pot may hold, in base units (typo guard, fits BIGINT). */
  maxBase: bigint
}
type Candidate = { key: string; enabled: boolean; reason?: string }
/**
 * Candidates reviewed for this batch. WETH stays disabled: AMONIX has no canonical Arc contract for it and no trusted price
 * feed, and its 18 decimals don't fit the BIGINT ledger columns.
 */
export const POT_ASSET_CANDIDATES: readonly Candidate[] = [
  { key: "USDC", enabled: true },
  { key: "EURC", enabled: true },
  { key: "CIRBTC", enabled: true },
  { key: "WETH", enabled: false, reason: "No canonical AMONIX contract or trusted price on Arc; 18 decimals need a NUMERIC ledger." },
]
const ten = (n: number) => BigInt(10) ** BigInt(n)
function build(key: PotAssetKey, maxWhole: bigint): PotAsset {
  const canonical = CANONICAL_ASSETS[key]
  const deployment = canonical.deployments[ARC_TESTNET_CHAIN_ID]
  return {
    key,
    symbol: canonical.symbol,
    name: canonical.name,
    decimals: deployment.decimals,
    contract: deployment.contract,
    chainId: ARC_TESTNET_CHAIN_ID,
    pricing: key === "USDC" ? "numeraire" : "feed",
    maxBase: maxWhole * ten(deployment.decimals),
  }
}
export const POT_ASSETS: Readonly<Record<PotAssetKey, PotAsset>> = Object.freeze({
  USDC: build("USDC", BigInt(1_000_000)),
  EURC: build("EURC", BigInt(1_000_000)),
  CIRBTC: build("CIRBTC", BigInt(100)),
})
/**
 * Ledger capacity: per-asset balances and amounts are BIGINT (USDC also keeps exact native wei in NUMERIC(78,0)). An
 * asset whose maximum pot balance doesn't fit is never enabled, even if marked enabled (fail closed). 18-decimal assets
 * (e.g. WETH: 9.22 tokens = 2^63 wei) need NUMERIC amount columns first — see docs/MONEY_POT.md → 18-decimal assets.
 */
export const LEDGER_BIGINT_MAX = BigInt("9223372036854775807")
export function ledgerFits(asset: Pick<PotAsset, "maxBase">) {
  return asset.maxBase > BigInt(0) && asset.maxBase <= LEDGER_BIGINT_MAX
}
/**
 * Real (Circle, Arc Testnet) transfer evidence per asset. Verified with real transactions between the designated QA
 * pot wallets: USDC (ERC-20 and native, incl. an exact-zero sweep) and EURC (partial, and from a wallet holding 0 USDC).
 * cirBTC has no real transfer evidence yet: with real custody, cirBTC that arrives is shown and counted and the owner
 * can withdraw it, but Deposit and Send of cirBTC stay off until it is verified.
 */
export const REAL_TRANSFER_VERIFIED: Readonly<Record<PotAssetKey, boolean>> = Object.freeze({ USDC: true, EURC: true, CIRBTC: false })
/** Display order: USDC first (it also pays any unsponsored gas). */
export const POT_ASSET_KEYS = (POT_ASSET_CANDIDATES.filter((c) => c.enabled).map((c) => c.key) as PotAssetKey[]).filter((key) => key in POT_ASSETS && ledgerFits(POT_ASSETS[key]))
export function isPotAssetKey(value: unknown): value is PotAssetKey {
  return typeof value === "string" && (POT_ASSET_KEYS as string[]).includes(value)
}
export function potAsset(key: PotAssetKey): PotAsset {
  return POT_ASSETS[key]
}
/** The enabled asset this exact contract IS on Arc Testnet, or null. Symbols never identify an asset. */
export function potAssetByContract(contract: string | null | undefined): PotAsset | null {
  const address = (contract ?? "").trim().toLowerCase()
  return POT_ASSET_KEYS.map((key) => POT_ASSETS[key]).find((asset) => asset.contract.toLowerCase() === address) ?? null
}
/** "1.5" → base units of this asset; null for anything not a positive amount within the asset's precision and cap. */
export function parseAssetAmount(input: string | null | undefined, asset: Pick<PotAsset, "decimals" | "maxBase">): bigint | null {
  const text = (input ?? "").trim().replace(/,/g, "")
  const match = new RegExp(`^(\\d{1,12})(?:\\.(\\d{1,${asset.decimals}}))?$`).exec(text)
  if (!match) return null
  const value = BigInt(match[1]) * ten(asset.decimals) + BigInt((match[2] ?? "").padEnd(asset.decimals, "0") || "0")
  return value > BigInt(0) && value <= asset.maxBase ? value : null
}
/** Exact decimal string (trailing zeros removed). */
export function assetToDecimal(base: bigint | string, decimals: number): string {
  const value = typeof base === "bigint" ? base : BigInt(base)
  const negative = value < BigInt(0)
  const abs = negative ? -value : value
  const whole = abs / ten(decimals)
  const fraction = (abs % ten(decimals)).toString().padStart(decimals, "0").replace(/0+$/, "")
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`
}
/**
 * Display a quantity: grouped, at least 2 decimals, up to the asset's precision. A non-zero amount too small for the
 * display is shown as "< 0.00000001"-style, never as 0 (dust stays visible).
 */
export function formatAssetAmount(base: bigint | string, decimals: number, locale = "en"): string {
  const value = typeof base === "bigint" ? base : BigInt(base)
  const decimal = assetToDecimal(value < BigInt(0) ? -value : value, decimals)
  const [whole, fraction = ""] = decimal.split(".")
  const sep = locale === "vi" ? "," : "."
  const grouped = BigInt(whole).toLocaleString(locale === "vi" ? "vi-VN" : "en-US")
  return `${value < BigInt(0) ? "-" : ""}${grouped}${sep}${fraction.padEnd(2, "0")}`
}
/**
 * USD value in micro-USD (6 decimals, the same unit as USDC base units and the spending limit) of `amountBase` at an
 * integer price with 8 decimals (Chainlink's unit). `round` = "up" for anything that CONSUMES authority (a spend can
 * never be valued below its true value, so many small transfers can't slip under a limit), "down" for display/goals.
 */
export function valueMicroUsd(amountBase: bigint, decimals: number, priceE8: bigint, round: "up" | "down"): bigint {
  if (amountBase <= BigInt(0) || priceE8 <= BigInt(0)) return BigInt(0)
  const numerator = amountBase * priceE8 * ten(6)
  const denominator = ten(decimals) * ten(8)
  const q = numerator / denominator
  return round === "up" && numerator % denominator !== BigInt(0) ? q + BigInt(1) : q
}
/** USDC is $1: its base units ARE micro-USD. */
export const USDC_PRICE_E8 = ten(8)

/** The pickers identify an asset by its SYMBOL ("cirBTC"); the app's key is "CIRBTC". Always convert at the boundary. */
export function assetKeyOfSymbol(symbol: string): PotAssetKey | null {
  return POT_ASSET_KEYS.find((key) => potAsset(key).symbol === symbol) ?? null
}
