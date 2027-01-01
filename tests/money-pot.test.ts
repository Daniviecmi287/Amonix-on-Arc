import assert from "node:assert/strict"
import { test } from "node:test"
import { canPot, invitableRoles, permissionsFor } from "@/lib/moneyPots/permissions"
import { baseToDecimal, parseUsdcAmount } from "@/lib/moneyPots/amounts"

test("Owner has full control and cannot leave", () => {
  const p = permissionsFor("OWNER")
  assert.equal(p.EDIT && p.INVITE && p.CHANGE_ROLES && p.CLOSE, true)
  assert.equal(p.LEAVE, false)
  assert.deepEqual(invitableRoles("OWNER"), ["COLLABORATOR", "CONTRIBUTOR"])
})
test("Collaborator can withdraw but not administer", () => {
  const p = permissionsFor("COLLABORATOR")
  assert.equal(p.WITHDRAW, true)
  assert.equal(p.EDIT || p.INVITE || p.CHANGE_ROLES || p.REMOVE_MEMBER, false)
  assert.deepEqual(invitableRoles("COLLABORATOR"), [])
})
test("Contributor can deposit only", () => {
  assert.equal(canPot("CONTRIBUTOR", "CONTRIBUTE"), true)
  assert.equal(canPot("CONTRIBUTOR", "WITHDRAW"), false)
  assert.equal(canPot(null, "CONTRIBUTE"), false)
})
test("USDC amounts keep 6 decimals exactly and reject invalid input", () => {
  assert.equal(parseUsdcAmount("1.5"), BigInt(1_500_000))
  assert.equal(baseToDecimal(BigInt(1_500_000)), "1.5")
  assert.equal(parseUsdcAmount("1.1234567"), null)
  assert.equal(parseUsdcAmount("-1"), null)
  assert.equal(parseUsdcAmount("abc"), null)
})
