import { formatUnits, parseUnits } from "viem"

/** Integer Uniswap V2 quote: amountOut = amountIn * reserveOut / reserveIn. */
export function proportionalRaw(amountIn: bigint, reserveIn: bigint, reserveOut: bigint) {
  if (amountIn <= BigInt(0) || reserveIn <= BigInt(0) || reserveOut <= BigInt(0)) return BigInt(0)
  return (amountIn * reserveOut) / reserveIn
}

/**
 * Counterpart amount for a deposit, in the other token's own decimals.
 * Uses raw integer units so an 8-decimal token is not rounded to 6 places.
 */
export function proportionalAmount(
  primary: string,
  primaryDecimals: number,
  otherDecimals: number,
  reservePrimary: string,
  reserveOther: string,
) {
  if (!primary || primary === ".") return ""
  try {
    const optimal = proportionalRaw(
      parseUnits(primary, primaryDecimals),
      parseUnits(reservePrimary, primaryDecimals),
      parseUnits(reserveOther, otherDecimals),
    )
    if (optimal <= BigInt(0)) return ""
    return formatUnits(optimal, otherDecimals)
  } catch {
    return ""
  }
}

const RATIO_MESSAGE = "These amounts are outside this pool's ratio. Match the reserves before adding."

function applySlippage(value: bigint, slippageBps: number) {
  return (value * (BigInt(10000) - BigInt(slippageBps))) / BigInt(10000)
}

function withinRounding(left: bigint, right: bigint) {
  const delta = left > right ? left - right : right - left
  return delta <= BigInt(1)
}

/** Router-optimal deposit. A one-unit rounding gap is accepted; larger gaps must stay inside slippage. */
export function optimalDeposit(
  amount0: bigint,
  amount1: bigint,
  reserve0: bigint,
  reserve1: bigint,
  slippageBps: number,
) {
  if (reserve0 === BigInt(0) || reserve1 === BigInt(0)) return { amount0, amount1 }
  const optimal1 = proportionalRaw(amount0, reserve0, reserve1)
  if (optimal1 > BigInt(0) && withinRounding(optimal1, amount1)) return { amount0, amount1: optimal1 }
  const optimal0 = proportionalRaw(amount1, reserve1, reserve0)
  if (optimal0 > BigInt(0) && withinRounding(optimal0, amount0)) return { amount0: optimal0, amount1 }
  if (optimal1 <= amount1) {
    if (optimal1 < applySlippage(amount1, slippageBps) || amount0 <= BigInt(0) || optimal1 <= BigInt(0)) {
      throw new Error(RATIO_MESSAGE)
    }
    return { amount0, amount1: optimal1 }
  }
  if (optimal0 < applySlippage(amount0, slippageBps) || optimal0 <= BigInt(0) || amount1 <= BigInt(0)) {
    throw new Error(RATIO_MESSAGE)
  }
  return { amount0: optimal0, amount1 }
}
