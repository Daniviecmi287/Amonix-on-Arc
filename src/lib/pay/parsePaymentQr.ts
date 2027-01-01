/** Canonical AMONIX payment QR version. JSON and `amonixpay:` payloads use the field `v`. */
export const AMONIX_PAY_QR_VERSION = 1

/** Intent QR type. Merchant name, amount, and wallet stay on the server intent. */
export const AMONIX_PAY_QR_TYPE = "amonix_pay"

const INTENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const UNSUPPORTED_VERSION = "This AMONIX payment QR version is not supported."

function isCurrentVersion(value: unknown) {
  return Number(value) === AMONIX_PAY_QR_VERSION
}

export type ParsedPaymentQr =
  | {
      kind: "onchain"
      address?: string
      username?: string
      email?: string
      asset: "USDC"
      amount?: string
      purpose?: string
    }
  | {
      kind: "bank"
      bankBin?: string
      bankName?: string
      account: string
      amount?: string
      purpose?: string
    }
  | { kind: "intent"; intentId: string }
  | { kind: "invalid"; message: string }

const BANKS: Record<string, string> = {
  "970436": "Vietcombank",
  "970407": "Techcombank",
  "970422": "MB Bank",
  "970415": "VietinBank",
  "970418": "BIDV",
  "970405": "Agribank",
  "970432": "VPBank",
  "970423": "TPBank",
  "970403": "Sacombank",
  "970416": "ACB",
}

function tlv(payload: string) {
  const fields = new Map<string, string>()
  let index = 0
  while (index + 4 <= payload.length) {
    const tag = payload.slice(index, index + 2)
    const length = Number(payload.slice(index + 2, index + 4))
    if (!Number.isInteger(length) || length < 0 || index + 4 + length > payload.length) break
    fields.set(tag, payload.slice(index + 4, index + 4 + length))
    index += 4 + length
  }
  return fields
}

function amountOk(value: string | null | undefined) {
  if (!value) return undefined
  if (!/^\d+(\.\d{1,6})?$/.test(value) || Number(value) <= 0) return null
  return value
}

function versionRejected(parsed: Record<string, unknown>) {
  const hasV = parsed.v !== undefined && parsed.v !== ""
  const hasVersion = parsed.version !== undefined && parsed.version !== ""
  if (!hasV && !hasVersion) return true
  if (hasV && !isCurrentVersion(parsed.v)) return true
  if (hasVersion && !isCurrentVersion(parsed.version)) return true
  return false
}

/** Compact QR. Only the intent id is authoritative; extra fields are ignored. */
export function buildAmonixPayIntentQr(intentId: string) {
  return JSON.stringify({
    v: AMONIX_PAY_QR_VERSION,
    type: AMONIX_PAY_QR_TYPE,
    intentId,
  })
}

function parseAmonix(raw: string): ParsedPaymentQr | null {
  const text = raw.trim()
  let data: Record<string, string> | null = null
  if (text.startsWith("{")) {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>
      if (versionRejected(parsed)) return { kind: "invalid", message: UNSUPPORTED_VERSION }
      data = Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, String(value ?? "")]))
    } catch {
      return { kind: "invalid", message: "This QR code could not be read." }
    }
  } else if (text.toLowerCase().startsWith("amonixpay:")) {
    const url = new URL(text.replace(/^amonixpay:/i, "https://amonix.pay/"))
    data = Object.fromEntries(url.searchParams.entries())
    if (!data.v && !data.version) data.v = String(AMONIX_PAY_QR_VERSION)
    if (versionRejected(data)) return { kind: "invalid", message: UNSUPPORTED_VERSION }
  }
  if (!data) return null
  if (data.intentId) {
    if (data.type && data.type !== AMONIX_PAY_QR_TYPE) return { kind: "invalid", message: "Unsupported payment QR." }
    if (!INTENT_ID.test(data.intentId)) return { kind: "invalid", message: "Unsupported payment QR." }
    return { kind: "intent", intentId: data.intentId }
  }
  if (data.merchant || data.vnd || data.fiatAmount) {
    return { kind: "invalid", message: "Unsupported payment QR." }
  }
  const asset = (data.asset || "USDC").toUpperCase()
  if (asset !== "USDC") return { kind: "invalid", message: "This QR asks for an asset AMONIX Pay cannot send." }
  const network = (data.network || "arc-testnet").toLowerCase()
  if (network !== "arc-testnet" && network !== "5042002") {
    return { kind: "invalid", message: "This QR is for a network AMONIX Pay does not use." }
  }
  const amount = amountOk(data.amount)
  if (amount === null) return { kind: "invalid", message: "This QR has an invalid amount." }
  const purpose = data.purpose?.slice(0, 140)
  const to = data.to || data.address || ""
  if (/^0x[a-fA-F0-9]{40}$/.test(to)) return { kind: "onchain", address: to, asset: "USDC", amount, purpose }
  if (to.includes("@")) return { kind: "onchain", email: to, asset: "USDC", amount, purpose }
  if (/^[a-zA-Z0-9_]{3,24}$/.test(to)) return { kind: "onchain", username: to.replace(/^@/, ""), asset: "USDC", amount, purpose }
  return { kind: "invalid", message: "This AMONIX payment QR does not include a valid recipient." }
}

function parseEvm(raw: string): ParsedPaymentQr | null {
  const text = raw.trim()
  const uri = text.match(/^ethereum:(0x[a-fA-F0-9]{40})(?:@(\d+))?(?:\?(.*))?$/i)
  if (uri) {
    if (uri[2] && uri[2] !== "5042002") return { kind: "invalid", message: "This QR is for a network AMONIX Pay does not use." }
    const params = new URLSearchParams(uri[3] ?? "")
    const amount = amountOk(params.get("amount") ?? params.get("value") ?? undefined)
    if (amount === null) return { kind: "invalid", message: "This QR has an invalid amount." }
    return { kind: "onchain", address: uri[1], asset: "USDC", amount, purpose: params.get("purpose") ?? undefined }
  }
  if (/^0x[a-fA-F0-9]{40}$/.test(text)) return { kind: "onchain", address: text, asset: "USDC" }
  return null
}

function parseVietQr(raw: string): ParsedPaymentQr | null {
  const text = raw.trim()
  if (!text.startsWith("000201")) return null
  const fields = tlv(text)
  const merchant = fields.get("38")
  if (!merchant) return { kind: "invalid", message: "This bank QR is missing account details." }
  const nested = tlv(merchant)
  const info = [...nested.values()].map((value) => tlv(value))
  const accountInfo = info.find((item) => item.has("01")) ?? nested
  const bin = accountInfo.get("00") && accountInfo.get("01") ? accountInfo.get("00") : [...nested.values()].flatMap((value) => {
    const inner = tlv(value)
    return inner.get("01") ? [inner.get("00") ?? ""] : []
  })[0]
  const account = [...info, nested].map((item) => item.get("01")).find(Boolean)
  if (!account) return { kind: "invalid", message: "This bank QR is missing an account number." }
  const amount = amountOk(fields.get("54"))
  if (amount === null) return { kind: "invalid", message: "This bank QR has an invalid amount." }
  const extra = fields.get("62") ? tlv(fields.get("62") ?? "") : new Map<string, string>()
  return {
    kind: "bank",
    bankBin: bin,
    bankName: bin ? BANKS[bin] : undefined,
    account,
    amount,
    purpose: extra.get("08") || extra.get("01"),
  }
}

/** Camera scan and photo upload both use this parser. */
export function parseAmonixPayQr(raw: string): ParsedPaymentQr {
  const text = raw.trim()
  if (!text || text.length > 2048) return { kind: "invalid", message: "This QR code could not be read." }
  if (/^https?:/i.test(text)) return { kind: "invalid", message: "This QR opens a link. AMONIX Pay will not follow it." }
  return parseAmonix(text) ?? parseEvm(text) ?? parseVietQr(text) ?? { kind: "invalid", message: "Unsupported payment QR." }
}

export const parsePaymentQr = parseAmonixPayQr
