import { z } from "zod"
import { ADDRESS_REGEX } from "@/lib/utils/address"

export function createSendSchema(maxAmount: number) {
  return z.object({
    recipient: z
      .string()
      .min(1, "Recipient address is required")
      .regex(ADDRESS_REGEX, "Enter a valid wallet address"),
    amount: z.coerce
      .number({ error: "Enter an amount" })
      .gt(0, "Amount must be greater than zero")
      .max(maxAmount, "Amount exceeds available balance"),
    note: z.string().max(140, "Keep notes under 140 characters").optional(),
  })
}
export type SendFormValues = z.infer<ReturnType<typeof createSendSchema>>

export function createSwapAmountSchema(maxAmount: number) {
  return z.object({
    amount: z.coerce
      .number({ error: "Enter an amount" })
      .gt(0, "Amount must be greater than zero")
      .max(maxAmount, "Amount exceeds available balance"),
  })
}
export type SwapAmountFormValues = z.infer<ReturnType<typeof createSwapAmountSchema>>
