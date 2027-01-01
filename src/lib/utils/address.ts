/**
 * Deterministic string hashing used to derive mock addresses and stable
 * "random-looking" values (swap fee/impact, 24h change) from a seed string,
 * so they never change on re-render but still look organic.
 */
function hashString(input: string): number {
  let hash = 0
  for (let i = 0; i < input.length; i++) {
    hash = (hash << 5) - hash + input.charCodeAt(i)
    hash |= 0
  }
  return Math.abs(hash)
}

/** Deterministic pseudo-random value in [0, 1) derived from a seed string. */
export function hashToUnit(seed: string): number {
  return (hashString(seed) % 100000) / 100000
}

const HEX_CHARS = "0123456789abcdef"

/**
 * Deterministic 0x-prefixed 40-hex-char mock EVM-style address from a seed.
 * Display / fixture only — not a provisioned Arc SCA and not an onchain wallet.
 */
export function generateMockAddress(seed: string): string {
  let state = 2166136261
  for (let i = 0; i < seed.length; i++) {
    state ^= seed.charCodeAt(i)
    state = Math.imul(state, 16777619)
  }
  if (state === 0) state = 1
  let hex = ""
  for (let i = 0; i < 40; i++) {
    state = Math.imul(state, 1664525) + 1013904223
    hex += HEX_CHARS[(state >>> 8) & 15]
  }
  return `0x${hex}`
}

/** Shortens a 0x address to e.g. "0x34A1...56C7". */
export function formatWalletAddress(address: string, chars = 4): string {
  if (address.length <= chars * 2 + 2) return address
  return `${address.slice(0, chars + 2)}...${address.slice(-chars)}`
}

export const ADDRESS_REGEX = /^0x[a-fA-F0-9]{6,40}$/

/** Fake, already-shortened transaction hash, e.g. "0x8f2a...9321". */
export function generateMockTxHash(seed: string): string {
  const full = generateMockAddress(`${seed}-${Date.now()}-${Math.random()}`)
  return `0x${full.slice(2, 6)}...${full.slice(-4)}`
}
