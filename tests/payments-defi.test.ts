import assert from "node:assert/strict"
import { test } from "node:test"
import { normalizeDecimalAmount } from "@/lib/validation/decimalAmount"
import { formatShareUnits, parseShareUnits, splitEqually } from "@/lib/validation/payments"
import { AUTO_SLIPPAGE_MAX_BPS, resolveAutoSlippageBps } from "@/lib/swap/autoSlippage"

test("decimal input is normalised and ambiguous text is rejected", () => {
  assert.equal(normalizeDecimalAmount("1,5"), "1.5")
  assert.equal(normalizeDecimalAmount("abc"), null)
})
test("equal split always adds back to the total", () => {
  for (const [total, n] of [[10, 3], [100, 7], [0.3, 3], [1, 1]] as const) {
    const shares = splitEqually(total, n)
    assert.equal(shares.length, n)
    assert.ok(Math.abs(shares.reduce((a, b) => a + b, 0) - total) < 1e-9)
  }
})
test("share units keep 2 decimals exactly and reject finer precision", () => {
  const units = parseShareUnits("12.34")
  assert.equal(units, BigInt(1234))
  assert.equal(formatShareUnits(units as bigint), "12.34")
  assert.equal(parseShareUnits("12.345"), null)
})
test("auto slippage never exceeds the protection ceiling", () => {
  for (const impact of [null, "0", "0.5", "3", "50", "not-a-number"]) {
    const bps = resolveAutoSlippageBps(50, impact)
    assert.ok(bps >= 0 && bps <= AUTO_SLIPPAGE_MAX_BPS, `${impact} -> ${bps}`)
  }
})
