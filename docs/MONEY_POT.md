# Money Pot

Personal and shared savings with roles, limits, goals, reminders and reports. Production availability is controlled by private feature flags; this page describes the published logic (`src/lib/moneyPots/`).

| Role | Deposit | Withdraw | Administer (edit, invite, roles, remove, close) | Leave |
| --- | --- | --- | --- | --- |
| Owner | Yes | Yes | Yes | No |
| Collaborator | Yes | Yes (per-member limit) | No | Yes |
| Contributor | Yes | No | No | Yes |

Source of truth: `src/lib/moneyPots/permissions.ts` (tested in `tests/money-pot.test.ts`). Amounts use exact 6-decimal USDC base units (`amounts.ts`); recurrence is in `recurrence.ts`.

## Money Pot V2

A contract-vault design for Money Pot is in private development. It is not released, not enabled in Production, and no V2 source, ABI or tests are published here. This page will be extended when it ships.
