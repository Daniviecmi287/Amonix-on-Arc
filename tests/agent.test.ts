import assert from "node:assert/strict"
import { test } from "node:test"
import { exitTriggerFor } from "@/lib/agent/execution/positionTriggers"

// Synthetic position: entry 1.00 USDC, take-profit +10%, stop-loss -5%. No provider, no wallet, no trade.
const position = { entryPriceUsdc: 1, takeProfitPct: 10, stopLossPct: 5 } as Parameters<typeof exitTriggerFor>[0]

test("take-profit triggers at or above the target", () => {
  assert.equal(exitTriggerFor(position, 1.1), "take_profit")
  assert.equal(exitTriggerFor(position, 1.25), "take_profit")
})
test("stop-loss triggers at or below the limit", () => {
  assert.equal(exitTriggerFor(position, 0.95), "stop_loss")
  assert.equal(exitTriggerFor(position, 0.5), "stop_loss")
})
test("no exit inside the band", () => {
  for (const price of [0.951, 1, 1.099]) assert.equal(exitTriggerFor(position, price), null)
})
