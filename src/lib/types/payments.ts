import type { RecipientMethod, RecipientSnapshot } from "./wallet"

export type PaymentRequestStatus = "pending" | "paid" | "rejected" | "cancelled"

export type PaymentRequest = {
  id: string
  direction: "incoming" | "outgoing"
  requesterUserId: string
  requesterName: string
  requesterUsername?: string | null
  requesterEmail?: string | null
  requesterAddress?: string | null
  requesterResolved?: boolean
  recipientUserId?: string
  recipientName?: string
  recipientUsername?: string | null
  recipientEmail?: string | null
  recipientAddress?: string | null
  recipientResolved?: boolean
  amount: number
  assetSymbol: string
  purpose: string
  note?: string
  createdAt: string
  status: PaymentRequestStatus
  paidAt?: string
  transactionHash?: string
  /** Activity row for the settlement, when one was recorded. */
  settlementTransactionId?: string
  /** Full recipient snapshot for outgoing requests created via the 3-method picker. */
  recipient?: RecipientSnapshot
  rejectedAt?: string
  rejectionReason?: string
  cancelledAt?: string
  cancelReason?: string
  /** ISO timestamp of the last successful reminder. Absent means never reminded. */
  lastRemindedAt?: string
}

export type SplitParticipantStatus = "pending" | "paid" | "rejected" | "cancelled"

export type SplitParticipant = {
  id: string
  userId?: string
  name: string
  email?: string
  resolved?: boolean
  amount: number
  status: SplitParticipantStatus
  paidAt?: string
  /** Set when this participant's own share is paid — each share is its own transaction. */
  transactionHash?: string
  /** How this participant was added — omitted for legacy/contact-based seed data. */
  method?: RecipientMethod
  address?: string
  payeeId?: string
  rejectedAt?: string
  rejectionReason?: string
  cancelledAt?: string
  /** ISO timestamp of the last successful reminder for this participant only. */
  lastRemindedAt?: string
  username?: string
  /** Viewer-owned activity id for this share's real settlement, when one exists. */
  receiptTransactionId?: string
}

export type SplitBillStatus = "active" | "settled" | "cancelled"

export type SplitBillSplitType = "equal" | "custom"

export type SplitBill = {
  id: string
  direction: "incoming" | "outgoing"
  title: string
  description?: string
  creatorUserId: string
  creatorName: string
  creatorUsername?: string | null
  creatorEmail?: string | null
  creatorAddress?: string | null
  creatorResolved?: boolean
  totalAmount: number
  assetSymbol: string
  splitType: SplitBillSplitType
  participants: SplitParticipant[]
  createdAt: string
  status: SplitBillStatus
  /** Which participant entry represents the signed-in user, for incoming bills. */
  currentUserParticipantId?: string
}

export type ActivityType =
  | "receive"
  | "send"
  | "swap"
  | "payment_request_received"
  | "payment_request_paid"
  | "payment_request_created"
  | "payment_request_rejected"
  | "payment_request_cancelled"
  | "split_bill_created"
  | "split_bill_paid"
  | "split_bill_rejected"
  | "split_bill_cancelled"
  | "nft_received"
  | "nft_sent"
  | "shield"
  | "private_send"
  | "unshield"

export type ActivityStatus = "pending" | "completed" | "failed"

export type Activity = {
  id: string
  type: ActivityType
  title: string
  description?: string
  assetSymbol?: string
  amount?: number
  sourceAsset?: string
  sourceAmount?: number
  destinationAsset?: string
  destinationAmount?: number
  timestamp: string
  status: ActivityStatus
  transactionHash?: string
  accountId: string
  /** Full counterparty snapshot for send/receive, used by the receipt screen. */
  counterparty?: RecipientSnapshot
  relatedRequestId?: string
  relatedSplitBillId?: string
  /** Split bill / transfer note — kept separate from title and counterparty. */
  note?: string
}
