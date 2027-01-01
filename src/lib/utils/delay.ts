/** Simulates a realistic network delay so mock interactions never feel instant. */
export function mockDelay(minMs: number, maxMs: number): Promise<void> {
  const duration = minMs + Math.random() * (maxMs - minMs)
  return new Promise((resolve) => setTimeout(resolve, duration))
}

export const DELAY = {
  auth: [180, 320] as const,
  createRequest: [300, 600] as const,
  swapQuote: [250, 500] as const,
  transaction: [1000, 1800] as const,
}
