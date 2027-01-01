import { ARC_TESTNET } from "@/lib/arc/network"

/**
 * Chain-aware token logo resolution.
 * Prefer (chainId + contract address). Never use user avatars / user initials.
 * Arc Testnet tokens reuse canonical mainnet brand marks for visuals only —
 * addresses stay the Arc Testnet contracts from network config.
 */

export type TokenLogoQuery = {
  chainId?: number | null
  address?: string | null
  symbol?: string | null
}

type AddressLogo = {
  chainId: number
  address: string
  symbol: string
  src: string
}

const NEUTRAL_TOKEN_LOGO = "/token-icons/generic.svg"
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000"

/** Official Arc Testnet cirBTC (docs.arc.io contract-addresses) — logo mapping only. */
const ARC_TESTNET_CIRBTC = "0xf0C4a4CE82A5746AbAAd9425360Ab04fbBA432BF"
/** Official Arc Mainnet cirBTC — logo mapping only; network config unchanged. */
const ARC_MAINNET_CIRBTC = "0x171A4217b86A807A64eB94757Db6849fb4bDbAA0"
/**
 * Kaleido Finance USD (kfUSD) on Ethereum Sepolia — verified explorer metadata.
 * Used only for logo identity when this contract appears; does not change Arc config.
 */
const SEPOLIA_KFUSD = "0x0A2c3bB26aB21A560eC789E531CdF35f3E5F60C9"
const SEPOLIA_CHAIN_ID = 11155111

/** Confirmed chain+address → canonical brand assets. */
const ADDRESS_LOGOS: AddressLogo[] = [
  {
    chainId: ARC_TESTNET.chainId,
    address: ARC_TESTNET.usdcErc20.address.toLowerCase(),
    symbol: "USDC",
    src: "/token-icons/usdc.png",
  },
  ...(ARC_TESTNET.eurc
    ? [
        {
          chainId: ARC_TESTNET.chainId,
          address: ARC_TESTNET.eurc.address.toLowerCase(),
          symbol: "EURC",
          src: "/token-icons/eurc.png",
        },
      ]
    : []),
  {
    chainId: ARC_TESTNET.chainId,
    address: ARC_TESTNET_CIRBTC.toLowerCase(),
    symbol: "cirBTC",
    src: "/token-icons/cirbtc.jpg",
  },
  {
    chainId: 5042,
    address: ARC_MAINNET_CIRBTC.toLowerCase(),
    symbol: "cirBTC",
    src: "/token-icons/cirbtc.jpg",
  },
  {
    chainId: SEPOLIA_CHAIN_ID,
    address: SEPOLIA_KFUSD.toLowerCase(),
    symbol: "kfUSD",
    src: "/token-icons/kfusd.svg",
  },
]

/**
 * Allowlisted local brand marks for catalog / symbol-only surfaces.
 * Never applied as a spoof for a known Arc asset at the wrong contract address.
 */
const CATALOG_SYMBOL_LOGOS: Record<string, string> = {
  USDC: "/token-icons/usdc.png",
  EURC: "/token-icons/eurc.png",
  WETH: "/token-icons/weth.svg",
  USDT: "/token-icons/usdt.svg",
  WBTC: "/token-icons/wbtc.svg",
  DAI: "/token-icons/dai.svg",
  LINK: "/token-icons/link.svg",
  UNI: "/token-icons/uni.svg",
  AAVE: "/token-icons/aave.svg",
  ARB: "/token-icons/arb.png",
  SOL: "/token-icons/sol.svg",
  MATIC: "/token-icons/matic.svg",
  cirBTC: "/token-icons/cirbtc.jpg",
  CIRBTC: "/token-icons/cirbtc.jpg",
  kfUSD: "/token-icons/kfusd.svg",
  KFUSD: "/token-icons/kfusd.svg",
}

/**
 * Symbols with verified Arc (or documented) contract addresses.
 * A non-matching non-zero address must not reuse the brand mark (anti-spoof).
 * kfUSD is catalog-branded; only the verified Sepolia address is address-bound via ADDRESS_LOGOS.
 */
const ADDRESS_BOUND_SYMBOLS = new Set(["USDC", "EURC", "cirBTC", "CIRBTC"])

function normalizeAddress(address?: string | null): string | null {
  if (!address) return null
  const trimmed = address.trim().toLowerCase()
  return /^0x[0-9a-f]{40}$/.test(trimmed) ? trimmed : null
}

function brandedCatalogLogo(symbol?: string | null): string | null {
  if (!symbol) return null
  const src = CATALOG_SYMBOL_LOGOS[symbol]
  if (!src || src === NEUTRAL_TOKEN_LOGO) return null
  return src
}

/** Resolve allowlisted local logo src for a token identity. */
export function resolveTokenLogoSrc(query: TokenLogoQuery): string {
  const chainId = query.chainId ?? ARC_TESTNET.chainId
  const address = normalizeAddress(query.address)
  const symbol = query.symbol?.trim() || null

  if (address && address !== ZERO_ADDRESS) {
    const byAddress = ADDRESS_LOGOS.find(
      (entry) => entry.chainId === chainId && entry.address === address
    )
    if (byAddress) return byAddress.src

    // Anti-spoof: known brand symbols must not render at an unverified contract.
    if (symbol && ADDRESS_BOUND_SYMBOLS.has(symbol)) {
      const knownElsewhere = ADDRESS_LOGOS.some((entry) => entry.address === address)
      if (!knownElsewhere) return NEUTRAL_TOKEN_LOGO
      // Address is known on another chain — still use that asset's logo.
      const anyChain = ADDRESS_LOGOS.find((entry) => entry.address === address)
      if (anyChain) return anyChain.src
      return NEUTRAL_TOKEN_LOGO
    }
  }

  const catalog = brandedCatalogLogo(symbol)
  if (catalog) return catalog

  return NEUTRAL_TOKEN_LOGO
}

export function neutralTokenLogoSrc() {
  return NEUTRAL_TOKEN_LOGO
}
