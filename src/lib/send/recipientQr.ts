import { getAddress, isAddress } from "viem"
import { parseAmonixPayQr } from "@/lib/pay/parsePaymentQr"

/** Arc Testnet chain id. A Send QR for any other chain is refused, never re-routed. */
const ARC_TESTNET_CHAIN_ID = "5042002"

export type RecipientQrResult =
  | { ok: true; method: "address"; address: string }
  | { ok: true; method: "username"; username: string }
  | { ok: true; method: "email"; email: string }
  | { ok: false; reason: "invalid" | "network" | "format" }

const OTHER_CHAIN_SCHEME = /^(bitcoin|solana|tron|litecoin|cosmos|near|sui|aptos|ton|xrp|ripple|stellar|polkadot):/i

function addressResult(candidate: string): RecipientQrResult {
  return isAddress(candidate, { strict: false })
    ? { ok: true, method: "address", address: getAddress(candidate) }
    : { ok: false, reason: "invalid" }
}

/**
 * Send recipient from a scanned QR. Only the recipient is extracted: amounts,
 * purposes and payment intents in the QR are ignored, so a scan can never
 * pre-authorize or skip Review / Confirm / Passkey.
 *
 * Accepted: plain 0x address, `ethereum:0x…[@5042002]`, EIP-681 ERC-20
 * `ethereum:<token>[@5042002]/transfer?address=0x…` (recipient = `address`),
 * and AMONIX payment QRs (amonixpay: / JSON) that name an address, username or email.
 */
export function parseRecipientQr(raw: string): RecipientQrResult {
  const text = (raw ?? "").trim()
  if (!text || text.length > 2048) return { ok: false, reason: "invalid" }
  if (/^https?:/i.test(text)) return { ok: false, reason: "format" }
  if (OTHER_CHAIN_SCHEME.test(text)) return { ok: false, reason: "network" }

  if (/^0x[0-9a-fA-F]{40}$/.test(text)) return addressResult(text)

  const eip681 = text.match(/^ethereum:(?:pay-)?(0x[0-9a-fA-F]{40})(?:@(\d+))?(\/[A-Za-z]+)?(?:\?(.*))?$/i)
  if (eip681) {
    const [, target, chainId, fn, query] = eip681
    if (chainId && chainId !== ARC_TESTNET_CHAIN_ID) return { ok: false, reason: "network" }
    if (fn) {
      if (fn.toLowerCase() !== "/transfer") return { ok: false, reason: "format" }
      const recipient = new URLSearchParams(query ?? "").get("address") ?? ""
      return addressResult(recipient)
    }
    return addressResult(target)
  }
  if (/^ethereum:/i.test(text)) return { ok: false, reason: "invalid" }

  const parsed = parseAmonixPayQr(text)
  if (parsed.kind === "onchain") {
    if (parsed.address) return addressResult(parsed.address)
    if (parsed.username) return { ok: true, method: "username", username: parsed.username }
    if (parsed.email) return { ok: true, method: "email", email: parsed.email }
    return { ok: false, reason: "invalid" }
  }
  if (parsed.kind === "bank" || parsed.kind === "intent") return { ok: false, reason: "format" }
  if (/network/i.test(parsed.message)) return { ok: false, reason: "network" }
  if (/recipient/i.test(parsed.message)) return { ok: false, reason: "invalid" }
  return { ok: false, reason: "format" }
}
