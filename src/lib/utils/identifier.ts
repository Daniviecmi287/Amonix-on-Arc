import { z } from "zod"
import { ADDRESS_REGEX } from "@/lib/utils/address"
import type { PayeeType } from "@/lib/types/wallet"

const emailSchema = z.email()
const USERNAME_REGEX = /^[a-z0-9_]{3,24}$/i

export type ClassifiedIdentifier =
  | { kind: "empty" }
  | { kind: "incomplete" }
  | { kind: "invalid_wallet" }
  | { kind: "invalid_email" }
  | { kind: "invalid_username" }
  | { kind: PayeeType; value: string }

export function sanitizeUsername(input: string): string {
  return input.trim().replace(/^@+/, "").toLowerCase()
}

/** Detects username / email / wallet from a single identifier field. */
export function classifyIdentifier(raw: string): ClassifiedIdentifier {
  const trimmed = raw.trim()
  if (!trimmed) return { kind: "empty" }

  if (trimmed.startsWith("0x") || trimmed.startsWith("0X")) {
    if (ADDRESS_REGEX.test(trimmed)) return { kind: "address", value: trimmed }
    return trimmed.length < 10 ? { kind: "incomplete" } : { kind: "invalid_wallet" }
  }

  if (trimmed.includes("@") && trimmed.includes(".")) {
    const email = trimmed.toLowerCase()
    return emailSchema.safeParse(email).success
      ? { kind: "email", value: email }
      : { kind: "invalid_email" }
  }

  if (trimmed.includes("@") && !trimmed.startsWith("@")) {
    return trimmed.length < 6 ? { kind: "incomplete" } : { kind: "invalid_email" }
  }

  const username = sanitizeUsername(trimmed)
  if (!username) return { kind: "empty" }
  if (!USERNAME_REGEX.test(username)) {
    return username.length < 3 ? { kind: "incomplete" } : { kind: "invalid_username" }
  }
  return { kind: "username", value: username }
}
