/**
 * Bounded solve for "You receive" entry on exact-input routes.
 *
 * Every current Swap provider executes exact-input only. To let a user type the amount
 * they want to receive, AMONIX finds the smallest input whose quoted output reaches the
 * target, using the real provider quote as the oracle, then requests a normal canonical
 * exact-input quote for that input. Nothing here executes or persists anything.
 *
 * Deterministic and bounded: at most `maxQuotes` oracle calls. Proportional step first,
 * then secant steps, always kept inside the [highest short input, lowest sufficient input]
 * bracket. Output is monotonic in input for constant-product pools, so the bracket narrows.
 */
export type TargetSolveResult = {
  inputBase: bigint
  outputBase: bigint
  /** The quoted output reached the target. */
  met: boolean
  quotes: number
}

export const TARGET_SOLVE_MAX_QUOTES = 4
/** Accept the first sufficient input whose output is within 0.3% above the target. */
export const TARGET_SOLVE_TOLERANCE_BPS = BigInt(30)

const ZERO = BigInt(0)
const ONE = BigInt(1)
const BPS = BigInt(10_000)

function ceilDiv(a: bigint, b: bigint) {
  return (a + b - ONE) / b
}

export async function solveInputForTarget(input: {
  targetBase: bigint
  seedInputBase: bigint
  quoteOutput: (inputBase: bigint) => Promise<bigint>
  maxQuotes?: number
  toleranceBps?: bigint
  isCancelled?: () => boolean
}): Promise<TargetSolveResult> {
  const maxQuotes = Math.max(1, input.maxQuotes ?? TARGET_SOLVE_MAX_QUOTES)
  const tolerance = input.toleranceBps ?? TARGET_SOLVE_TOLERANCE_BPS
  const target = input.targetBase
  if (target <= ZERO) throw new Error("Enter an amount greater than zero.")

  let x = input.seedInputBase > ZERO ? input.seedInputBase : ONE
  let lo: { x: bigint; out: bigint } | null = null // highest input whose output is short
  let hi: { x: bigint; out: bigint } | null = null // lowest input whose output reaches target
  let prev: { x: bigint; out: bigint } | null = null
  let quotes = 0

  while (quotes < maxQuotes) {
    if (input.isCancelled?.()) throw new TargetSolveCancelled()
    const out = await input.quoteOutput(x)
    quotes += 1
    if (out <= ZERO) throw new Error("No liquidity for this amount.")
    const point = { x, out }
    if (out >= target) {
      if (!hi || x < hi.x) hi = point
      if (out * BPS <= target * (BPS + tolerance)) break
    } else if (!lo || x > lo.x) {
      lo = point
    }
    if (lo && hi && hi.x - lo.x <= ONE) break

    // Next guess: secant through the last two points, else proportional to the shortfall.
    let next: bigint
    if (prev && prev.out !== out && prev.x !== x) {
      const slopeNum = x - prev.x
      const slopeDen = out - prev.out
      const delta = target - out
      const step = (delta * slopeNum) / slopeDen
      next = x + step + (out < target ? ONE : ZERO)
    } else {
      next = ceilDiv(x * target, out)
    }
    // Keep strictly inside the bracket so the search always makes progress.
    const floor = lo ? lo.x + ONE : ONE
    if (next < floor) next = floor
    if (hi && next >= hi.x) next = lo ? lo.x + (hi.x - lo.x) / BigInt(2) : hi.x - ONE
    if (next < floor) next = floor
    if (next === x) next = out < target ? x + ONE : x - ONE
    if (next <= ZERO) break
    prev = point
    x = next
  }

  if (hi) return { inputBase: hi.x, outputBase: hi.out, met: true, quotes }
  // Budget spent without reaching the target: report the closest short input truthfully.
  const best = lo ?? { x, out: ZERO }
  return { inputBase: best.x, outputBase: best.out, met: false, quotes }
}

export class TargetSolveCancelled extends Error {
  constructor() {
    super("Target quote was superseded.")
    this.name = "TargetSolveCancelled"
  }
}
