import { z } from "zod"
import { normalizeDecimalAmount } from "@/lib/validation/decimalAmount"

export const createPaymentRequestSchema = z.object({
  recipientContactId: z.string().min(1, "Choose a recipient"),
  amount: z.coerce
    .number({ error: "Enter an amount" })
    .gt(0, "Amount must be greater than zero"),
  assetSymbol: z.string().min(1, "Choose an asset"),
  purpose: z.string().max(140).optional(),
  note: z.string().max(140, "Keep notes under 140 characters").optional(),
})
export type CreatePaymentRequestFormValues = z.infer<typeof createPaymentRequestSchema>

export const createSplitBillSchema = z.object({
  title: z.string().max(60).optional(),
  totalAmount: z.coerce
    .number({ error: "Enter a total amount" })
    .gt(0, "Total must be greater than zero"),
  assetSymbol: z.string().min(1, "Choose an asset"),
  participantContactIds: z
    .array(z.string())
    .min(1, "Add at least one participant"),
  splitType: z.enum(["equal", "custom"]),
})
export type CreateSplitBillFormValues = z.infer<typeof createSplitBillSchema>

/**
 * Splits a total into `count` shares of 2-decimal USD-style amounts, with the
 * final participant absorbing the rounding remainder so shares total exactly.
 */
export function splitEqually(total: number, count: number): number[] {
  if (count <= 0) return []
  const base = Math.floor((total / count) * 100) / 100
  const shares = new Array(count).fill(base)
  const remainder = Math.round((total - base * count) * 100) / 100
  shares[count - 1] = Math.round((base + remainder) * 100) / 100
  return shares
}

/** Same 2-decimal scale as splitEqually, stored as integer minor units. */
const SHARE_DECIMALS = 2
const SHARE_SCALE = BigInt(100)

export function parseShareUnits(value: string): bigint | null {
  const trimmed = normalizeDecimalAmount(value)
  if (trimmed == null) return null
  const [whole, fraction = ""] = trimmed.split(".")
  if (fraction.length > SHARE_DECIMALS) return null
  return BigInt(whole) * SHARE_SCALE + BigInt(fraction.padEnd(SHARE_DECIMALS, "0"))
}

export function formatShareUnits(units: bigint): string {
  const whole = units / SHARE_SCALE
  const fraction = units % SHARE_SCALE
  if (fraction === BigInt(0)) return whole.toString()
  return `${whole}.${fraction.toString().padStart(SHARE_DECIMALS, "0").replace(/0+$/, "")}`
}

export type CustomShareSlot = {
  key: string
  amount: string
  manual: boolean
}

/**
 * Keeps manually edited shares and splits the remainder across the others.
 * The leftover minor unit goes to the last automatic share so the parts sum exactly.
 * Automatic shares are never set below zero.
 */
export function distributeCustomShares(total: string, slots: CustomShareSlot[]) {
  const totalUnits = parseShareUnits(total)
  const amounts: Record<string, string> = {}
  if (totalUnits == null) {
    for (const slot of slots) amounts[slot.key] = slot.amount
    return { amounts, exceedsTotal: false }
  }

  const manuals = slots.filter((slot) => slot.manual)
  const autos = slots.filter((slot) => !slot.manual)
  let manualSum = BigInt(0)
  let manualsValid = true
  for (const slot of manuals) {
    const units = parseShareUnits(slot.amount)
    amounts[slot.key] = slot.amount
    if (units == null) manualsValid = false
    else manualSum += units
  }
  if (!manualsValid || autos.length === 0) {
    for (const slot of autos) amounts[slot.key] = slot.amount
    return { amounts, exceedsTotal: manualsValid && manualSum > totalUnits }
  }
  if (manualSum > totalUnits) {
    for (const slot of autos) amounts[slot.key] = "0"
    return { amounts, exceedsTotal: true }
  }

  const count = BigInt(autos.length)
  const base = (totalUnits - manualSum) / count
  const remainder = totalUnits - manualSum - base * count
  autos.forEach((slot, index) => {
    const units = base + (index === autos.length - 1 ? remainder : BigInt(0))
    amounts[slot.key] = formatShareUnits(units)
  })
  return { amounts, exceedsTotal: false }
}
