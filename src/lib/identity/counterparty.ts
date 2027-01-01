import type { Payee } from "@/lib/types/wallet"

/** What a screen knows about a counterparty (an AMONIX user, or an external wallet). */
export type CounterpartyInput = {
  userId?: string | null
  /** Current AMONIX profile display name (from the API), if any. */
  name?: string | null
  username?: string | null
  address?: string | null
  /** Profile photo already delivered with the data (e.g. Money Pot people). */
  avatarImage?: string | null
}
export type ResolvedCounterparty = {
  /** What to show: the viewer's own Payee alias, else profile name, else @username, else a short address. */
  name: string
  /** The account's own name (profile / username / address) for Review screens next to an alias. */
  profileName: string
  /** True when `name` is the viewer's private Payee alias. */
  alias: boolean
  avatarImage?: string
  initials: string
}

export function shortAddress(address: string) {
  return address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address
}
/** "Anh Bảo" → "AB", "Dani" → "DA". Derived from the resolved display name only. */
export function initialsOf(name: string) {
  // Letters and digits only: "Dũng (gym)" → "DG", never "D(".
  const words = name.replace(/^@/, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const clean = words.join("")
  const letters = words.length > 1 ? `${[...words[0]][0]}${[...words[words.length - 1]][0]}` : [...clean].slice(0, 2).join("")
  return letters.toUpperCase() || "?"
}
/**
 * The viewer's saved Payee for this counterparty. Canonical AMONIX user id first; an address Payee only matches an
 * external wallet (no user id) with the same address. Never by display name or initials.
 */
export function matchPayee(input: CounterpartyInput, payees: readonly Payee[]): Payee | undefined {
  if (input.userId) return payees.find((payee) => payee.userId === input.userId)
  const address = input.address?.trim().toLowerCase()
  if (!address) return undefined
  return payees.find((payee) => !payee.userId && payee.type === "address" && payee.value.trim().toLowerCase() === address)
}
export function resolveCounterparty(input: CounterpartyInput, payees: readonly Payee[], avatars?: Readonly<Record<string, string | null>>): ResolvedCounterparty {
  const payee = matchPayee(input, payees)
  const profileName =
    input.name?.trim() || (input.username?.trim() ? `@${input.username.trim().replace(/^@/, "")}` : "") || (input.address?.trim() ? shortAddress(input.address.trim()) : "")
  const aliasName = payee?.name.trim() ?? ""
  const name = aliasName || profileName || "—"
  const avatarImage = input.avatarImage || (input.userId ? avatars?.[input.userId] ?? undefined : undefined) || undefined
  return { name, profileName: profileName || name, alias: Boolean(aliasName) && aliasName !== profileName, avatarImage, initials: initialsOf(name) }
}
