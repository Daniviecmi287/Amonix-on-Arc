/** Canonical self check shared by Send, Payment Request, Split Bill, and Payees. */
export function isCurrentUserRecipient(input: {
  recipientUserId?: string | null
  recipientWalletAddress?: string | null
  currentUserId?: string | null
  currentArcWalletAddress?: string | null
}): boolean {
  if (input.recipientUserId && input.currentUserId && input.recipientUserId === input.currentUserId) {
    return true
  }
  const wallet = input.recipientWalletAddress?.trim().toLowerCase()
  const own = input.currentArcWalletAddress?.trim().toLowerCase()
  return Boolean(wallet && own && wallet === own)
}
