import type { PotAction, PotRole, PotType } from "@/lib/moneyPots/permissions"
import type { RecurrenceFrequency } from "@/lib/moneyPots/recurrence"

/** All amounts are USDC base-unit strings (6 decimals). Format with formatPotAmount; never Number() them for math. */
export type MoneyPotFundsMode = "ALLOCATION" | "SHARED_SIMULATION" | "SHARED_UNFUNDED"
export type MoneyPotStatus = "ACTIVE" | "CLOSED"

export type MoneyPotPerson = {
  userId: string
  name: string
  username: string | null
  avatar: string | null
  avatarImage: string | null
}

export type MoneyPotSummary = {
  id: string
  type: PotType
  fundsMode: MoneyPotFundsMode
  name: string
  icon: string
  color: string
  description: string | null
  goalAmount: string | null
  goalDate: string | null
  goalProgressBps: number | null
  balance: string
  status: MoneyPotStatus
  role: PotRole
  owner: MoneyPotPerson
  memberCount: number
  /** Wallet pots: estimated USD value of every asset (+ legacy USDC), micro-USD; partial = an asset has no trusted price. */
  valueMicro?: string
  valuePartial?: boolean
  /** COMPLETE: all assets priced. PARTIAL: `valueMicro` is a minimum (an asset has no trusted price). UNAVAILABLE: no value (omitted). */
  valueState?: "COMPLETE" | "PARTIAL" | "UNAVAILABLE"
  /** Wallet pots: supported assets the pot wallet holds (non-zero), in display order. */
  assets?: ("USDC" | "EURC" | "CIRBTC")[]
  /** The viewer's own reserved share (allocation pots). null for legacy simulated / unfunded rows. */
  yourShare: string | null
  /** Confirmed shared-fund balance (pots with a shared fund only; already included in `balance`). */
  sharedBalance?: string | null
  /** The viewer's own recurring plan in this pot (not cancelled), from the same summary query. */
  yourPlan: {
    frequency: RecurrenceFrequency
    amount: string
    status: "ACTIVE" | "PAUSED"
    mode: "REMINDER" | "AUTO_RESERVE"
    nextLocalDate: string | null
    nextDueAt: string | null
    timeOfDay: string
    /** Only the viewer's own contributions toward a goal; endsFirst = the plan ends before reaching it. */
    projection: { contributions: number; completesOn: string | null; endsFirst: boolean } | null
  } | null
  createdAt: string
  updatedAt: string
  closedAt: string | null
  version: number
  /** Personal: when the signed-in user pinned this (active) pot; null = not pinned. Overview only. */
  pinnedAt?: string | null
  /** The latest real money movement (deposit, withdrawal, send, reservation), never a metadata edit. Overview only. */
  lastActivityAt?: string | null
}

/** Dashboard sort of the remaining (unpinned) pots. Pinned pots always come first, most recently pinned first. */
export const MONEY_POT_SORTS = ["CREATED", "BALANCE", "NAME", "ACTIVITY"] as const
export type MoneyPotSort = (typeof MONEY_POT_SORTS)[number]
export const isPotSort = (value: unknown): value is MoneyPotSort => typeof value === "string" && (MONEY_POT_SORTS as readonly string[]).includes(value)

export type MoneyPotAllocation = {
  /** Main Wallet USDC (ERC-20 view) or null when it couldn't be read. */
  walletBalance: string | null
  gasReserve: string
  pendingOutgoing: string
  allocated: string
  /** wallet − gas reserve − pending − allocated, floored at 0. */
  available: string | null
  /** > 0 when the Main Wallet no longer covers this user's reservations (external activity). */
  shortfall: string
  balanceSource: "chain" | "fixture" | "unavailable"
}

export type MoneyPotMember = MoneyPotPerson & {
  memberId: string
  role: PotRole
  joinedAt: string
  /** This member's current reserved share (allocation pots), null otherwise. */
  share: string | null
  /** Wallet pots: this member's confirmed Deposits in USD micro (valued when each entry was recorded); null elsewhere. */
  contributed: string | null
  /** Collaborators only, and only for the owner or the member themself; null otherwise. */
  allowance: MoneyPotAllowance | null
}
/**
 * A Collaborator's cumulative withdrawal allowance. `legacy`: a Collaborator from before limits existed, whose withdrawals
 * stay bounded only by their own share until the owner sets a limit (amounts are then null).
 */
export type MoneyPotAllowance = {
  granted: string | null
  used: string | null
  /** Reserved by shared withdrawals still processing (released if they fail). */
  pending: string | null
  remaining: string | null
  legacy: boolean
  /** Shared pots: WITHDRAW = withdrawals only (limits granted before Send existed); SPEND = withdrawals and sends. */
  scope?: "WITHDRAW" | "SPEND" | null
}
/**
 * Why the viewer can or can't withdraw, computed by the server from authoritative data.
 * SHARED: from the pot's shared fund (role + allowance + available balance; own contributions don't matter).
 * PERSONAL: the legacy model, where money stays in each member's own wallet and only one's own reservation is released.
 */
export type MoneyPotWithdrawReason = "OK" | "ROLE" | "CLOSED" | "NO_LIMIT" | "LIMIT_REACHED" | "NO_FUNDS" | "PENDING" | "OWN_SHARE_ONLY" | "FROZEN"
export type MoneyPotSendReason = MoneyPotWithdrawReason | "SEND_NOT_ENABLED" | "PERSONAL"
export type MoneyPotWithdrawal = {
  mode: "SHARED" | "PERSONAL"
  withdrawable: string
  reason: MoneyPotWithdrawReason
  /** The viewer's own personal reservation in this pot (in their Main Wallet). */
  ownShare: string
  /** SHARED: confirmed balance minus spends still processing (principal + fee reserve). */
  available: string | null
  /** Direct Send from the pot (shared funds only; same spending limit as withdrawals). */
  send: { allowed: boolean; reason: MoneyPotSendReason }
  /** Collaborator: spending authority left, micro-USD (one limit across every asset, Withdraw and Send). */
  limitRemaining?: string | null
}
export type MoneyPotSharedOperation = {
  id: string
  potId: string
  kind: "DEPOSIT" | "WITHDRAW" | "SEND"
  /** AMBIGUOUS = the provider's answer was lost; funds stay reserved until evidence arrives (never resent). */
  status: "PENDING" | "SUBMITTED" | "AMBIGUOUS" | "CONFIRMED" | "FAILED"
  amount: string
  /** The asset moved (base units of its decimals). */
  asset: "USDC" | "EURC" | "CIRBTC"
  /** Trusted USD value at authorization (micro-USD), when a price was available. */
  valueMicro: string | null
  batchId: string | null
  /** Network fee actually charged to the pot (null until settled; 0 when sponsored). */
  fee: string | null
  feeReserved: string
  recipient: { label: string; address: string; userId: string | null } | null
  note: string | null
  /** Circle deposits only, to the depositing member: the Main Wallet challenge to sign. */
  challenge: { challengeId: string; userToken: string; encryptionKey: string } | null
  convertReservation: boolean
  txHash: string | null
  errorCode: string | null
  createdAt: string
  settledAt: string | null
}
export type MoneyPotAssetBalance = {
  key: "USDC" | "EURC" | "CIRBTC"
  balance: string
  available: string
  pendingOut: string
  pendingIn: string
  /** USDC only: native wei below 6 decimals (exact; 0 ≤ residual < 10^12). */
  residualWei?: string
}
export type MoneyPotSharedFund = {
  provider: "MOCK" | "CIRCLE_DCW"
  status: "ACTIVE" | "FROZEN"
  /** SHORTFALL (wallet below the ledger) or BALANCE_INCONSISTENT; spending is blocked while frozen. */
  frozenReason: string | null
  /** Operator kill switch: no new transfers anywhere. */
  paused: boolean
  /** On-chain funds no operation explains (never credited to anyone). */
  unrecognized: string
  reconciledAt: string | null
  balance: string
  available: string
  pendingWithdrawals: string
  pendingDeposits: string
  walletAddress: string
  activatedAt: string
  /** Deposits can be made in this environment (mock custody only for now). */
  depositsAvailable: boolean
  /** Every enabled asset in the pot's one wallet (base units of that asset). USDC also pays unsponsored gas. */
  assets: MoneyPotAssetBalance[]
  /** Owner only: inbound transfers of tokens that aren't supported (never counted). */
  unsupportedCount: number
  myOperations: MoneyPotSharedOperation[]
}

export type MoneyPotInvitation = {
  id: string
  potId: string
  potName: string
  potIcon: string
  potColor: string
  role: PotRole
  /** The owner-chosen Collaborator limit carried by the invitation (null for Contributors / older invitations). */
  withdrawalLimit: string | null
  inviter: MoneyPotPerson
  invitee: MoneyPotPerson
  status: "PENDING" | "ACCEPTED" | "DECLINED" | "CANCELLED" | "EXPIRED"
  createdAt: string
  expiresAt: string
}

export type MoneyPotJoinRequest = {
  id: string
  potId: string
  potName: string
  requester: MoneyPotPerson
  message: string | null
  status: "PENDING" | "APPROVED" | "DECLINED" | "CANCELLED"
  createdAt: string
}

export type MoneyPotSchedule = {
  id: string
  /** Wallet pots: the asset this reminder asks for (amount in its base units). */
  asset: "USDC" | "EURC" | "CIRBTC"
  potId: string
  userId: string
  amount: string
  frequency: RecurrenceFrequency
  weekday: number | null
  dayOfMonth: number | null
  timeOfDay: string
  timezone: string
  startDate: string
  endDate: string | null
  mode: "REMINDER" | "AUTO_RESERVE"
  /** AUTO_RESERVE only runs with an authorization that covers the current amount. */
  autoAuthorized: boolean
  status: "ACTIVE" | "PAUSED" | "CANCELLED"
  nextDueAt: string | null
  nextLocalDate: string | null
}

export type MoneyPotReminder = {
  id: string
  /** The asset the reminder asks for (amount in its base units). */
  asset: "USDC" | "EURC" | "CIRBTC"
  scheduleId: string
  potId: string
  potName: string
  potIcon: string
  potColor: string
  amount: string
  localDate: string
  /** When the reminder becomes (became) actionable: the plan's time, or the later time of a snooze / same-day reschedule. */
  dueAt: string
  /** DUE: actionable now. SNOOZED: the member chose a later time. UPCOMING: the plan was rescheduled to a later time. */
  state: "DUE" | "SNOOZED" | "UPCOMING"
  /** The time the plan originally asked for, when a snooze moved it. */
  originalDueAt: string | null
  frequency: "DAILY" | "WEEKLY" | "MONTHLY"
  /** When the plan's next occurrence is due: a snoozed reminder must come before it. null when the plan ends. */
  nextDueAt: string | null
  note: string | null
}

export type MoneyPotOccurrenceStatus = "UPCOMING" | "DUE" | "SNOOZED" | "COMPLETED" | "SKIPPED" | "MISSED" | "CANCELLED"
/** One row of a plan's reminder history. Separate from the financial ledger: it records what the reminder did, not money. */
export type MoneyPotOccurrenceItem = {
  id: string
  scheduleId: string
  localDate: string
  dueAt: string
  amount: string
  asset: "USDC" | "EURC" | "CIRBTC"
  status: MoneyPotOccurrenceStatus
  resolvedAt: string | null
  /** Open reminder of a paused plan: shown as Paused (display only; status is unchanged). */
  planPaused?: boolean
}

export type MoneyPotEntry = {
  id: string
  operationId: string
  kind: "CONTRIBUTE" | "WITHDRAW" | "SEND"
  source: "MANUAL" | "INITIAL" | "RECURRING" | "RELEASE" | "EXTERNAL"
  amount: string
  balanceAfter: string
  simulated: boolean
  actor: MoneyPotPerson
  createdAt: string
  /** SHARED = a confirmed shared-fund movement, visible to every member. */
  funds?: "PERSONAL" | "SHARED"
  fee?: string | null
  recipient?: { address: string; userId: string | null; label: string; username: string | null } | null
  note?: string | null
  /** A verified external deposit (any source); the actor is unknown. */
  external?: { from: string } | null
  /** The asset (USDC for every legacy row) and its USD value when the entry happened (null = no trusted price then). */
  asset?: "USDC" | "EURC" | "CIRBTC"
  valueMicro?: string | null
  txHash?: string | null
  /** USDC moved in exact native wei when it isn't whole micro-USDC (sub-micro deposits, full-balance sweeps). */
  amountWei?: string | null
}
export type MoneyPotEvent = {
  id: string
  type: string
  actor: MoneyPotPerson | null
  subject: MoneyPotPerson | null
  details: Record<string, string> | null
  createdAt: string
}

export type MoneyPotOperationReceipt = {
  id: string
  potId: string
  potName: string
  potType: PotType
  kind: "CONTRIBUTE" | "WITHDRAW" | "SEND"
  source: "MANUAL" | "INITIAL" | "RECURRING" | "RELEASE"
  status: "PENDING" | "COMPLETED" | "FAILED"
  amount: string
  balanceAfter: string | null
  simulated: boolean
  actor: MoneyPotPerson
  createdAt: string
  completedAt: string | null
  failureReason: string | null
  funds?: "PERSONAL" | "SHARED"
  fee?: string | null
  recipient?: { address: string; userId: string | null; label: string } | null
  note?: string | null
  txHash?: string | null
  /** Local mock custody: nothing happened on chain. */
  testCustody?: boolean
  asset?: "USDC" | "EURC" | "CIRBTC"
  valueMicro?: string | null
}

export type MoneyPotNotice = { id: string; type: string; entityId: string; payload: Record<string, string> }

export type MoneyPotOverview = {
  available: true
  backend: "database" | "dev-local"
  sharedFunds: "SIMULATION" | "DISABLED"
  /** Every pot has its own wallet here (shared custody on; never Production today). */
  walletPots: boolean
  /** Running in local development (so the data source is shown: local store or the development database). */
  localDev?: boolean
  /** Assets a deposit (and a recurring reminder) can use right now. */
  depositAssets: ("USDC" | "EURC" | "CIRBTC")[]
  /** When the next reminder changes state (a plan occurrence or a snoozed / moved reminder arriving); null = nothing pending. */
  nextReminderAt?: string | null
  /** The signed-in user's saved dashboard sort (default CREATED). */
  potSort?: MoneyPotSort
  /** False when personal preferences (pins, sort) can't be stored here (migration 41 missing). */
  prefsAvailable?: boolean
  pots: MoneyPotSummary[]
  closed: MoneyPotSummary[]
  allocation: MoneyPotAllocation
  invitations: MoneyPotInvitation[]
  joinRequests: MoneyPotJoinRequest[]
  /** Pending invitations the viewer sent (owner). */
  sentInvitations: MoneyPotInvitation[]
  /** Pending join requests the viewer sent. */
  outgoingRequests: MoneyPotJoinRequest[]
  reminders: MoneyPotReminder[]
  notices: MoneyPotNotice[]
  /** The viewer's own savings (never other members' money). monthStart is the viewer's local month start. */
  stats: {
    totalSaved: string
    /** Confirmed shared funds in the viewer's pots: common money, never counted in totalSaved. */
    sharedBalance: string
    savedThisMonth: string
    /** Wallet pots: the viewer's entries this month recorded without a trusted price (left out of savedThisMonth). */
    monthUnvalued?: number
    monthStart: string
    activePots: number
    goalsReached: number
    goalsSet: number
    /** PARTIAL when a pot counted in totalSaved / sharedBalance has an asset without a trusted price (the total is a minimum). */
    totalSavedState?: "COMPLETE" | "PARTIAL"
    sharedState?: "COMPLETE" | "PARTIAL"
    /** Goals whose pot is only partially / not valued and not already certainly reached. */
    goalsUncertain?: number
  }
  limits: { ownedActive: number; maxOwnedActive: number }
}

export type MoneyPotValuation = {
  totalMicro: string
  partial: boolean
  state: "COMPLETE" | "PARTIAL" | "UNAVAILABLE"
  assets: { key: "USDC" | "EURC" | "CIRBTC"; balance: string; valueMicro: string | null; priceE8: string | null }[]
}
export type MoneyPotDetail = {
  viewerUserId: string
  /** Wallet pots: USD estimate of the pot wallet from trusted prices (never a ledger movement). */
  valuation: MoneyPotValuation | null
  pot: MoneyPotSummary
  permissions: Record<PotAction, boolean>
  withdrawal: MoneyPotWithdrawal
  /** The pot's shared fund, or null (personal reservations only). */
  shared: MoneyPotSharedFund | null
  /** Shared custody in this environment ("off" everywhere in Production). */
  sharedCustody: "off" | "mock" | "circle"
  invitableRoles: PotRole[]
  members: MoneyPotMember[]
  invitations: MoneyPotInvitation[]
  joinRequests: MoneyPotJoinRequest[]
  schedules: MoneyPotSchedule[]
  reminders: MoneyPotReminder[]
  /** Assets a deposit (and a recurring reminder) can use right now. */
  depositAssets: ("USDC" | "EURC" | "CIRBTC")[]
  nextReminderAt?: string | null
  recent: MoneyPotEntry[]
  /** More than the 10 recent entries exist (bounded LIMIT 11 query). */
  recentHasMore: boolean
  joinCode: string | null
  allocation: MoneyPotAllocation
  sharedFunds: "SIMULATION" | "DISABLED"
  closeBlockers: string[]
  /** Owner of an active pot: what must happen before it can be archived (empty = it can be archived). */
  archiveBlockers: MoneyPotArchiveBlocker[]
  /** The pot's own wallet (wallet pots only; null where custody is off). */
  wallet: MoneyPotWallet | null
  /** Internal reservations made before the pot had a wallet: the viewer's own, and the pot total. */
  legacyReserved: { mine: string; total: string }
  /** null for the owner (sees everything); otherwise the instant this member's view of pot activity starts. */
  historyVisibleSince: string | null
  totals: { contributed: string; withdrawn: string; sent: string; entries: number }
}

/** Owner only: unsupported token transfers that reached the pot wallet (never credited or counted). */
export type MoneyPotUnsupportedTransfer = {
  id: string
  txHash: string
  tokenContract: string
  from: string
  /** The token's raw on-chain amount (its decimals are unknown and untrusted). */
  rawAmount: string
  nft: boolean
  receivedAt: string
  hidden: boolean
}
export type MoneyPotUnsupportedList = { items: MoneyPotUnsupportedTransfer[]; hasMore: boolean; hiddenCount: number; nftCount: number }
export type MoneyPotArchiveBlocker = {
  code: "WALLET_BALANCE" | "WALLET_ASSETS" | "LEGACY_RESERVED" | "MEMBERS" | "PENDING" | "UNRESOLVED" | "FROZEN" | "NOT_OWNER"
  amount?: string
  count?: number
  assets?: { key: "USDC" | "EURC" | "CIRBTC"; amount: string }[]
}
export type MoneyPotWallet = {
  /** PROVISIONING = being created (no address yet); FAILED = will be retried; NONE = archived before it had one. */
  state: "READY" | "PROVISIONING" | "FAILED" | "NONE"
  address: string | null
  network: "ARC-TESTNET"
  asset: "USDC"
  /** Copy / QR may be offered as a deposit address (inbound transfers are detected and credited). */
  depositAddress: boolean
  /** Archived pot holding money that arrived after archiving: the owner can withdraw it. */
  recovery: boolean
  /** The viewer is outside the custody rollout: balances and history are visible, spending is temporarily unavailable. */
  restricted?: boolean
}
export type MoneyPotReport = {
  potId: string
  /** Inclusive local dates actually covered; scope SINCE_JOIN = a member's report, which never shows pre-join activity. */
  range: { from: string; to: string; timezone: string; bucket: "day" | "week" | "month"; scope: "ALL" | "SINCE_JOIN" | "SHARED"; clipped: boolean }
  contributed: string
  withdrawn: string
  /** Direct sends from the shared fund, and the network fees the pot paid (0 for personal pots). */
  sent: string
  fees: string
  /** Part of `contributed` that came from verified external deposits (no member attributed). */
  external: string
  /** Wallet pots: exact quantities per asset (base units). Money fields above are then USD (micro-USD) at recorded prices. */
  /** `decimals`: the unit of this row's numbers (USDC rows are exact native wei = 18; others their own decimals). */
  assets?: { key: "USDC" | "EURC" | "CIRBTC"; decimals: number; opening: string; deposited: string; withdrawn: string; sent: string; fees: string; closing: string }[]
  /** Wallet pots, period ending today: current trusted value and market change vs the book closing; null when unknown. */
  market?: { closingValue: string | null; change: string | null; partial: boolean } | null
  /** Entries without a recorded USD valuation (counted in quantities, not in USD totals). */
  unvalued?: number
  net: string
  entries: number
  openingBalance: string
  closingBalance: string
  /** Every bucket in the range (empty ones included); balance = closing pot balance of that bucket. */
  series: { bucket: string; contributed: string; withdrawn: string; sent: string; fees: string; net: string; balance: string }[]
  byMember: { person: MoneyPotPerson; contributed: string; withdrawn: string; sent: string; net: string }[]
  byMonth: { month: string; contributed: string; withdrawn: string; sent: string; fees: string; net: string }[]
  goalAmount: string | null
  goalDate: string | null
  balance: string
  goalProgressBps: number | null
}

export type MoneyPotUnavailable = { available: false; reason: "NOT_MIGRATED" | "NOT_SIGNED_IN"; message: string }

export type MoneyPotInviteCandidate = MoneyPotPerson & {
  payeeName: string
  /** The viewer's own saved identifiers for this account (username / email / wallet), for local search only. */
  payeeValues?: string[]
  status: "AVAILABLE" | "MEMBER" | "INVITED" | "REQUESTED"
}
