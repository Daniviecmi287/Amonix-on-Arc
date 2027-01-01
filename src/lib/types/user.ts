export type LoginMethods = {
  email: boolean
  x: boolean
  passkey: boolean
}

export type WalletProvisioningStatus = "NOT_PROVISIONED" | "PROVISIONING" | "ACTIVE" | "FAILED"

export type User = {
  id: string
  name: string
  /** Empty until claimed — see usernameClaimedAt. Once non-empty, permanently locked. */
  username: string
  email: string
  avatar: string
  avatarImage?: string
  loginMethods: LoginMethods
  /** X username returned by X. Not used as the account identity. */
  xHandle?: string | null
  passkeyCreatedAt?: string | null
  /** Set once, when the username is first claimed; null/undefined means not yet claimed. */
  usernameClaimedAt?: string | null
  /**
   * Account creation time when already present on the client profile payload.
   * Never invent this in UI — fall back to a generic member label when missing.
   */
  createdAt?: string | null
  /** Server-authoritative wallet provisioning. Existing users start NOT_PROVISIONED. */
  walletProvisioningStatus?: WalletProvisioningStatus
  /**
   * Persisted Circle UCW Arc Testnet SCA. Null until provisioning is ACTIVE.
   * Arc reads must use this value. Never substitute the mock account address.
   */
  arcWalletAddress?: string | null
}
