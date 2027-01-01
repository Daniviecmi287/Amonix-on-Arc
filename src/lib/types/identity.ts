import type { LoginMethods, User, WalletProvisioningStatus } from "@/lib/types/user"

export type { WalletProvisioningStatus }

export const WALLET_PROVISIONING_STATUSES = [
  "NOT_PROVISIONED",
  "PROVISIONING",
  "ACTIVE",
  "FAILED",
] as const satisfies readonly WalletProvisioningStatus[]

/** Safe current-user payload. `circleUserId` stays server-internal. */
export type PublicAmonixUser = {
  id: string
  email: string
  username: string
  displayName: string
  avatar: string
  avatarImage?: string
  loginMethods: LoginMethods
  xHandle?: string | null
  passkeyCreatedAt?: string | null
  usernameClaimedAt?: string | null
  /** Original AMONIX account creation time from users.created_at. */
  createdAt?: string | null
  walletProvisioningStatus: WalletProvisioningStatus
  arcWalletAddress: string | null
}

export function toClientUser(user: PublicAmonixUser): User {
  return {
    id: user.id,
    name: user.displayName,
    username: user.username,
    email: user.email,
    avatar: user.avatar,
    avatarImage: user.avatarImage,
    loginMethods: user.loginMethods,
    xHandle: user.xHandle,
    passkeyCreatedAt: user.passkeyCreatedAt,
    usernameClaimedAt: user.usernameClaimedAt,
    createdAt: user.createdAt,
    walletProvisioningStatus: user.walletProvisioningStatus,
    arcWalletAddress: user.arcWalletAddress,
  }
}
