/**
 * Bounded lists in the Agent UI. Plain array slicing of data that is already in memory: no virtualization, no request, no
 * hidden-by-CSS rows. Activity, current Strategies and Archived strategies all show a window of 10 and grow it by 10.
 */
export const AGENT_PAGE_SIZE = 10

/** The rows to render. `mustInclude` is an index that has to be on screen (a strategy the user was just taken to). */
export function visibleSlice<T>(items: readonly T[], count: number, mustInclude = -1): T[] {
  return items.slice(0, Math.max(count, mustInclude + 1))
}

/** How many rows are shown after one "Show more". Never past the total. */
export const nextVisibleCount = (shown: number, total: number, step = AGENT_PAGE_SIZE) => Math.min(total, shown + step)

/** Whether "Show more" should exist at all: only while matching rows are still hidden. */
export const hasMoreRows = (total: number, shown: number) => total > shown
