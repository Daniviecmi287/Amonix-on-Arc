/**
 * Money Pot permission matrix. The server enforces it on every mutation; the client uses it only to hide controls.
 *
 *                         OWNER  COLLABORATOR  CONTRIBUTOR
 * view / history / reports  ✓         ✓             ✓        (members see activity from when they joined; see service)
 * add money (own share)     ✓         ✓             ✓
 * withdraw (own share)      ✓         ✓             –
 * recurring plan (own)      ✓         ✓             ✓
 * edit details / goal       ✓         –             –
 * invite members            ✓         –             –
 * approve join requests     ✓         –             –
 * change roles              ✓         –             –
 * remove members            ✓         –             –
 * pot code                  ✓         –             –
 * close (empty pot)         ✓         –             –
 * leave                     –         ✓             ✓        (leaving releases the member's own reserved share)
 *
 * Every pot is one concept: it starts with the owner alone and members can be invited at any time. Money is never pooled:
 * each member's share is a reservation inside that member's own Main Wallet, so "withdraw" only ever releases the
 * caller's own share.
 */
export type PotRole = "OWNER" | "COLLABORATOR" | "CONTRIBUTOR"
/** Storage value. 'POT' for every new pot; 'PERSONAL' / 'SHARED' only on rows from the unreleased draft. Never shown. */
export type PotType = "POT" | "PERSONAL" | "SHARED"

export type PotAction =
  | "VIEW"
  | "VIEW_REPORTS"
  | "CONTRIBUTE"
  | "WITHDRAW"
  | "EDIT"
  | "INVITE"
  | "MANAGE_REQUESTS"
  | "CHANGE_ROLES"
  | "REMOVE_MEMBER"
  | "MANAGE_JOIN_CODE"
  | "CLOSE"
  | "LEAVE"
  | "SCHEDULE"

export const POT_ACTIONS: readonly PotAction[] = [
  "VIEW",
  "VIEW_REPORTS",
  "CONTRIBUTE",
  "WITHDRAW",
  "EDIT",
  "INVITE",
  "MANAGE_REQUESTS",
  "CHANGE_ROLES",
  "REMOVE_MEMBER",
  "MANAGE_JOIN_CODE",
  "CLOSE",
  "LEAVE",
  "SCHEDULE",
]

const MEMBER = ["VIEW", "VIEW_REPORTS", "CONTRIBUTE", "SCHEDULE"] as const

const MATRIX: Record<PotRole, ReadonlySet<PotAction>> = {
  OWNER: new Set<PotAction>(POT_ACTIONS.filter((action) => action !== "LEAVE")),
  COLLABORATOR: new Set<PotAction>([...MEMBER, "WITHDRAW", "LEAVE"]),
  CONTRIBUTOR: new Set<PotAction>([...MEMBER, "LEAVE"]),
}

export function canPot(role: PotRole | null | undefined, action: PotAction): boolean {
  if (!role) return false
  return MATRIX[role].has(action)
}

/** Only the owner invites, and may grant either member role. */
export function invitableRoles(role: PotRole | null | undefined): PotRole[] {
  return role === "OWNER" ? ["COLLABORATOR", "CONTRIBUTOR"] : []
}

export function permissionsFor(role: PotRole | null | undefined) {
  return Object.fromEntries(POT_ACTIONS.map((action) => [action, canPot(role, action)])) as Record<PotAction, boolean>
}
