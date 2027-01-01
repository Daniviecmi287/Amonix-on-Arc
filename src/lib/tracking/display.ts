/**
 * Display precision only. A non-zero balance never becomes an authoritative zero.
 * Exact raw balances stay on the normalized holding.
 */
export function formatTrackedAmount(amount: string): string {
  const text = amount.trim()
  if (!text) return "0"
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text)
  if (!match) return text.length > 24 ? `${text.slice(0, 24)}…` : text
  const whole = match[1]
  const fraction = match[2] ?? ""
  if (whole === "0") {
    if (!fraction || /^0+$/.test(fraction)) return "0"
    if (fraction.search(/[1-9]/) >= 6) return "<0.000001"
    const shown = fraction.slice(0, 6).replace(/0+$/, "")
    return shown ? `0.${shown}` : "<0.000001"
  }
  const shown = fraction.slice(0, 6).replace(/0+$/, "")
  const display = shown ? `${whole}.${shown}` : whole
  return display.length > 24 ? `${display.slice(0, 24)}…` : display
}
