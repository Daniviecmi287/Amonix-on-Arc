const USERNAME_PATTERN = /^[a-z0-9_]{3,24}$/
const ADDRESS_PATTERN = /^0x[a-fA-F0-9]{40}$/
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export type CanonicalIdentityInput = {
  displayName?: string | null
  username?: string | null
  email?: string | null
  address?: string | null
  userId?: string | null
  /** False means the user row could not be resolved. Omit it for older records. */
  resolved?: boolean | null
  method?: string | null
}

export type CanonicalIdentityLabels = {
  externalWallet: string
  unavailable: string
  external: string
}

export type CanonicalIdentityView = {
  primary: string
  secondary: string | null
  verified: boolean
}

/** A stored username, never one inferred from a name, email, or address. */
export function canonicalUsername(value: string | null | undefined): string | null {
  if (!value) return null
  const bare = value.trim().replace(/^@+/, "").toLowerCase()
  if (!USERNAME_PATTERN.test(bare)) return null
  return bare
}

function shortenedAddress(value: string | null | undefined): string | null {
  const address = value?.trim() ?? ""
  if (!ADDRESS_PATTERN.test(address)) return null
  return `${address.slice(0, 6)}...${address.slice(-4)}`
}

function emailAddress(value: string | null | undefined): string | null {
  const email = value?.trim() ?? ""
  if (!EMAIL_PATTERN.test(email)) return null
  return email
}

/**
 * Read-only identity lines. A missing username stays missing.
 * Unresolved history keeps its stored label and is not shown as a verified account.
 */
export function presentCanonicalIdentity(
  input: CanonicalIdentityInput,
  labels: CanonicalIdentityLabels
): CanonicalIdentityView {
  const username = canonicalUsername(input.username)
  const displayName = input.displayName?.trim() ?? ""
  const email = emailAddress(input.email)
  const address = shortenedAddress(input.address)
  const resolved = input.resolved === true || (input.resolved !== false && Boolean(input.userId))

  if (username && resolved) {
    const sameAsUsername =
      displayName.toLowerCase() === username || displayName.toLowerCase() === `@${username}`
    if (displayName && !sameAsUsername) {
      return { primary: displayName, secondary: `@${username}`, verified: true }
    }
    return { primary: `@${username}`, secondary: null, verified: true }
  }

  if (email && !username) {
    if (displayName && resolved && displayName.toLowerCase() !== email.toLowerCase()) {
      return { primary: displayName, secondary: email, verified: true }
    }
    return { primary: email, secondary: null, verified: resolved || input.method === "email" }
  }

  if (address && (input.method === "address" || (!resolved && !displayName))) {
    return { primary: labels.externalWallet, secondary: address, verified: false }
  }

  if (resolved && displayName) return { primary: displayName, secondary: null, verified: true }

  if (displayName) {
    return { primary: displayName, secondary: address ?? labels.unavailable, verified: false }
  }
  if (address) return { primary: labels.externalWallet, secondary: address, verified: false }
  return { primary: labels.unavailable, secondary: labels.external, verified: false }
}
