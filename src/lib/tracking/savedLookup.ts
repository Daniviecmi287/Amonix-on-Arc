export type SavedLookupPhase = "idle" | "pending" | "saved" | "unsaved" | "failed"

export type SavedLookupMatch = {
  id: string
  address: string
  label: string
}

export type SavedLookupState = {
  phase: SavedLookupPhase
  wallet: SavedLookupMatch | null
  generation: number
  error: boolean
}

export type SavedLookupResult = {
  type: "success" | "failure"
  generation: number
  userMatches: boolean
  aborted: boolean
  match?: SavedLookupMatch | null
}

/** No lookup has been requested. Distinct from pending, which means a request is in flight. */
export function initialSavedLookup(): SavedLookupState {
  return { phase: "idle", wallet: null, generation: 0, error: false }
}

/** A cached list is a completed lookup, not a pending one. */
export function savedLookupFromCache(generation: number, match: SavedLookupMatch | null): SavedLookupState {
  return match
    ? { phase: "saved", wallet: match, generation, error: false }
    : { phase: "unsaved", wallet: null, generation, error: false }
}

/**
 * A new request keeps a confirmed saved wallet visible.
 * Pending, failed, and in-flight unsaved results stay pending so Save address
 * cannot appear before this request succeeds.
 */
export function noteLookupStarted(state: SavedLookupState, generation: number): SavedLookupState {
  if (state.phase === "saved" && state.wallet) {
    return { phase: "saved", wallet: state.wallet, generation, error: false }
  }
  return { phase: "pending", wallet: null, generation, error: false }
}

export function applySavedLookupResult(state: SavedLookupState, event: SavedLookupResult): SavedLookupState {
  if (event.generation !== state.generation || !event.userMatches || event.aborted) return state
  if (event.type === "failure") {
    if (state.phase === "saved" && state.wallet) {
      return { phase: "saved", wallet: state.wallet, generation: state.generation, error: true }
    }
    return { phase: "failed", wallet: null, generation: state.generation, error: true }
  }
  return event.match
    ? { phase: "saved", wallet: event.match, generation: state.generation, error: false }
    : { phase: "unsaved", wallet: null, generation: state.generation, error: false }
}

/** Save address is only for a successful lookup that found no wallet. */
export function showsSaveAddress(state: SavedLookupState, markedSaved: boolean): boolean {
  return state.phase === "unsaved" && !state.error && !markedSaved
}
