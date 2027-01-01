/** Server notice types written by Money Pot. Stored in user_notices (one row per user/type/entity). */
export const MONEY_POT_NOTICE_TYPES = [
  "money_pot_invite",
  "money_pot_invite_accepted",
  "money_pot_invite_declined",
  "money_pot_join_request",
  "money_pot_join_approved",
  "money_pot_join_declined",
  "money_pot_member_left",
  "money_pot_removed",
  "money_pot_role_changed",
  "money_pot_contribution",
  "money_pot_withdrawal",
  "money_pot_send",
  "money_pot_shared_enabled",
  "money_pot_closed",
  "money_pot_reminder",
  "money_pot_shortfall",
  "money_pot_external_deposit",
  "money_pot_archived_deposit",
  "money_pot_fee_charged",
] as const
export type MoneyPotNoticeType = (typeof MONEY_POT_NOTICE_TYPES)[number]

/** Notices that ask the recipient to do something (they also surface in Home → Needs attention). */
export const MONEY_POT_ACTIONABLE_NOTICE_TYPES: readonly MoneyPotNoticeType[] = [
  "money_pot_invite",
  "money_pot_join_request",
  "money_pot_reminder",
  "money_pot_shortfall",
  "money_pot_archived_deposit",
  "money_pot_fee_charged",
]

export function isMoneyPotNoticeType(type: string): type is MoneyPotNoticeType {
  return (MONEY_POT_NOTICE_TYPES as readonly string[]).includes(type)
}

/** In-app destination for a Money Pot notice. Removed members and shortfalls land on the overview. */
export function moneyPotNoticeHref(type: string, entityId: string, payload: Record<string, string | undefined>) {
  const potId = payload.potId && /^[A-Za-z0-9_-]{1,80}$/.test(payload.potId) ? payload.potId : null
  switch (type) {
    case "money_pot_invite":
      return "/app/money-pots/invitations"
    case "money_pot_join_request":
      return potId ? `/app/money-pots/${potId}/members` : "/app/money-pots/invitations"
    case "money_pot_removed":
    case "money_pot_join_declined":
    case "money_pot_shortfall":
      return "/app/money-pots"
    case "money_pot_contribution":
    case "money_pot_withdrawal":
    case "money_pot_send":
      return potId && /^[A-Za-z0-9_-]{1,80}$/.test(entityId) ? `/app/money-pots/${potId}/receipts/${entityId}` : potId ? `/app/money-pots/${potId}` : "/app/money-pots"
    default:
      return potId ? `/app/money-pots/${potId}` : "/app/money-pots"
  }
}
