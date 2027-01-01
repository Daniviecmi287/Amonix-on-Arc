/** mock = Phase 1 display address. arc = provisioned Circle SCA (not used until 2B.2). */
export type WalletAddressSource = "mock" | "arc"

export type AmonixAccount = {
  id: string
  name: string
  /**
   * Display address for the current mock wallet UI.
   * This is not an onchain Arc SCA until `addressSource === "arc"`.
   */
  address: string
  addressSource?: WalletAddressSource
  createdAt: string
  isPrimary: boolean
}

export type Token = {
  id: string
  symbol: string
  name: string
  icon: string
  balance: number
  decimals: number
  priceUsd: number
  valueUsd: number
  change24h: number
  network: string
  contractAddress?: string
  /** Phase 1 user-imported asset — preserved across seed remigration. */
  imported?: boolean
  /**
   * Imported tokens: `priceUsd` is an explicitly configured valuation (legacy_unverified), even when it is 0. Absent =
   * no configured valuation: a 0 price then means unknown, not a known $0.
   */
  priceConfigured?: boolean
  /**
   * Official tokens only. Absent = priced now (live or catalog). "stale" = live, valued at its last trusted live price;
   * "unavailable" = live with no trusted price (shown as "—"; `priceUsd` / `valueUsd` are 0 and must not be displayed);
   * "pending" = the pricing method isn't known yet (value not displayed).
   */
  priceState?: "stale" | "unavailable" | "pending"
}

export type NFT = {
  id: string
  name: string
  collection: string
  image: string
  tokenId: string
  contractAddress: string
  ownerAccountId: string
  network: string
  standard?: "ERC-721" | "ERC-1155"
  quantity?: number
  imageUrl?: string
  imported?: boolean
}

export type Contact = {
  id: string
  name: string
  email: string
  avatar: string
  address: string
  username?: string
  /** Whether this AMONIX account can receive private/shielded transfers. */
  privateEligible?: boolean
}

export type RecipientMethod = "address" | "payee" | "email" | "username"

/**
 * A resolved recipient captured at transaction time and stored on the
 * historical record itself (Activity/PaymentRequest/SplitParticipant), so
 * deleting the saved Payee it may have come from never affects history.
 */
export type RecipientSnapshot = {
  method: RecipientMethod
  name: string
  address?: string
  email?: string
  /** AMONIX username when method is username. The server resolves the real SCA from this, not from `address`. */
  username?: string
  /** Canonical user for a Saved Payee. The server reads the current wallet from this id. */
  userId?: string
  /** Reference only — display convenience, never used to re-look-up data. */
  payeeId?: string
}

export type PayeeType = "username" | "email" | "address"

/** A saved Payee stores exactly one identifier — the `type` says which. */
export type Payee = {
  id: string
  name: string
  type: PayeeType
  value: string
  /** Canonical AMONIX user. Send reads the current wallet from this id. */
  userId?: string
  note?: string
  createdAt: string
  isFavorite?: boolean
}
