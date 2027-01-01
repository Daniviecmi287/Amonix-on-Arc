/**
 * Text normalization for local, in-list search (saved Payees): case-insensitive, whitespace-collapsed and
 * accent-insensitive, with Vietnamese đ/Đ folded to d ("Đặng Thế Anh" ⇄ "dang the anh").
 */
export function normalizeSearch(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
}

/** True when every word of the query appears in one of the fields (order-free, partial words allowed). */
export function matchesSearch(query: string, fields: (string | null | undefined)[]) {
  const words = normalizeSearch(query.replace(/^@+/, "")).split(" ").filter(Boolean)
  if (!words.length) return true
  const haystack = fields.map((field) => normalizeSearch(field ?? "")).join(" ")
  return words.every((word) => haystack.includes(word))
}
