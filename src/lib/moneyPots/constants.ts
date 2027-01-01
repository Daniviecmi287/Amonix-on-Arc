export const MONEY_POT_MAX_ACTIVE_OWNED = 20
export const MONEY_POT_NAME_MAX = 40
export const MONEY_POT_DESCRIPTION_MAX = 200
export const MONEY_POT_JOIN_MESSAGE_MAX = 140
export const MONEY_POT_INVITE_TTL_DAYS = 14
export const MONEY_POT_MAX_MEMBERS = 50

/**
 * Curated icon identifiers (server allowlist). Stored as TEXT; the first ten are the original set and stay valid.
 * "other" is the explicit catch-all; "general" (the jar) remains for pots created before it existed.
 */
export const MONEY_POT_ICONS = [
  "savings",
  "travel",
  "family",
  "home",
  "shopping",
  "food",
  "coffee",
  "gifts",
  "celebration",
  "wedding",
  "baby",
  "pets",
  "car",
  "health",
  "emergency",
  "education",
  "technology",
  "entertainment",
  "music",
  "sports",
  "camera",
  "heart",
  "star",
  "flower",
  "general",
  "other",
] as const
export type MoneyPotIcon = (typeof MONEY_POT_ICONS)[number]

/**
 * Curated palette shown in the picker (server allowlist together with the legacy ids below). Stored as the key and
 * rendered from static class names only, never as raw CSS.
 */
export const MONEY_POT_COLORS = [
  "burgundy",
  "raspberry",
  "dusty-rose",
  "coral",
  "terracotta",
  "apricot",
  "honey",
  "sage",
  "mint",
  "seafoam",
  "emerald",
  "teal",
  "ocean",
  "sky",
  "periwinkle",
  "lavender",
  "plum",
  "mauve",
  "slate",
  "graphite",
] as const
export type MoneyPotColor = (typeof MONEY_POT_COLORS)[number]

/**
 * Colour ids saved by earlier releases. They stay valid forever (no data migration) and render as the closest curated
 * colour. Ids shared with the new palette (coral, emerald, teal, sky, slate) are the same key.
 */
export const MONEY_POT_LEGACY_COLORS: Record<string, MoneyPotColor> = {
  crimson: "burgundy",
  rose: "raspberry",
  pink: "dusty-rose",
  orange: "apricot",
  amber: "honey",
  yellow: "honey",
  lime: "sage",
  green: "emerald",
  cyan: "seafoam",
  blue: "ocean",
  indigo: "periwinkle",
  purple: "plum",
  violet: "lavender",
}

/** Any stored colour id → its curated colour (unknown values fall back to Burgundy). */
export function canonicalPotColor(value: string): MoneyPotColor {
  if ((MONEY_POT_COLORS as readonly string[]).includes(value)) return value as MoneyPotColor
  return MONEY_POT_LEGACY_COLORS[value] ?? "burgundy"
}

/**
 * chip = soft icon background + readable foreground (≥ 4.5:1 for the glyph); bar = accent for progress and swatches;
 * ring = selected outline; soft = tinted surface for selected tiles. Accents are mid-saturation so small fills read well
 * and nothing large is painted in a loud colour.
 */
export const MONEY_POT_COLOR_CLASSES: Record<MoneyPotColor, { chip: string; bar: string; ring: string; soft: string; text: string }> = {
  burgundy: { chip: "bg-[#F7E8ED] text-[#7A1231]", bar: "bg-[#8A1538]", ring: "ring-[#8A1538]", soft: "bg-[#F7E8ED]", text: "text-[#7A1231]" },
  raspberry: { chip: "bg-[#FBE9F0] text-[#952352]", bar: "bg-[#B83266]", ring: "ring-[#B83266]", soft: "bg-[#FBE9F0]", text: "text-[#952352]" },
  "dusty-rose": { chip: "bg-[#F8EDF0] text-[#874456]", bar: "bg-[#C27C8E]", ring: "ring-[#C27C8E]", soft: "bg-[#F8EDF0]", text: "text-[#874456]" },
  coral: { chip: "bg-[#FCEEE9] text-[#9C432C]", bar: "bg-[#E07A5F]", ring: "ring-[#E07A5F]", soft: "bg-[#FCEEE9]", text: "text-[#9C432C]" },
  terracotta: { chip: "bg-[#F7ECE6] text-[#8A3F22]", bar: "bg-[#B85C38]", ring: "ring-[#B85C38]", soft: "bg-[#F7ECE6]", text: "text-[#8A3F22]" },
  apricot: { chip: "bg-[#FDF1E6] text-[#95561C]", bar: "bg-[#E39554]", ring: "ring-[#E39554]", soft: "bg-[#FDF1E6]", text: "text-[#95561C]" },
  honey: { chip: "bg-[#FBF3E0] text-[#7E5C10]", bar: "bg-[#D2A13A]", ring: "ring-[#D2A13A]", soft: "bg-[#FBF3E0]", text: "text-[#7E5C10]" },
  sage: { chip: "bg-[#EFF4EC] text-[#4B613A]", bar: "bg-[#87A177]", ring: "ring-[#87A177]", soft: "bg-[#EFF4EC]", text: "text-[#4B613A]" },
  mint: { chip: "bg-[#E8F6F1] text-[#2A7360]", bar: "bg-[#5DB39B]", ring: "ring-[#5DB39B]", soft: "bg-[#E8F6F1]", text: "text-[#2A7360]" },
  seafoam: { chip: "bg-[#E6F4F4] text-[#276A6C]", bar: "bg-[#4DA2A4]", ring: "ring-[#4DA2A4]", soft: "bg-[#E6F4F4]", text: "text-[#276A6C]" },
  emerald: { chip: "bg-[#E4F3EC] text-[#1D6650]", bar: "bg-[#2E8B6B]", ring: "ring-[#2E8B6B]", soft: "bg-[#E4F3EC]", text: "text-[#1D6650]" },
  teal: { chip: "bg-[#E2F1F2] text-[#155A5F]", bar: "bg-[#1F7A80]", ring: "ring-[#1F7A80]", soft: "bg-[#E2F1F2]", text: "text-[#155A5F]" },
  ocean: { chip: "bg-[#E7EFF8] text-[#1E5189]", bar: "bg-[#2B6CB0]", ring: "ring-[#2B6CB0]", soft: "bg-[#E7EFF8]", text: "text-[#1E5189]" },
  sky: { chip: "bg-[#E9F4FB] text-[#205F8E]", bar: "bg-[#4A9FD8]", ring: "ring-[#4A9FD8]", soft: "bg-[#E9F4FB]", text: "text-[#205F8E]" },
  periwinkle: { chip: "bg-[#ECEFFB] text-[#3F4DA0]", bar: "bg-[#6C7FD8]", ring: "ring-[#6C7FD8]", soft: "bg-[#ECEFFB]", text: "text-[#3F4DA0]" },
  lavender: { chip: "bg-[#F1EDF9] text-[#5F4A9B]", bar: "bg-[#9B87D0]", ring: "ring-[#9B87D0]", soft: "bg-[#F1EDF9]", text: "text-[#5F4A9B]" },
  plum: { chip: "bg-[#F3E8F3] text-[#652F64]", bar: "bg-[#7E3F7E]", ring: "ring-[#7E3F7E]", soft: "bg-[#F3E8F3]", text: "text-[#652F64]" },
  mauve: { chip: "bg-[#F5ECF1] text-[#744862]", bar: "bg-[#A3708F]", ring: "ring-[#A3708F]", soft: "bg-[#F5ECF1]", text: "text-[#744862]" },
  slate: { chip: "bg-[#EEF0F3] text-[#434D5A]", bar: "bg-[#5E6B7D]", ring: "ring-[#5E6B7D]", soft: "bg-[#EEF0F3]", text: "text-[#434D5A]" },
  graphite: { chip: "bg-[#ECECEE] text-[#2F3238]", bar: "bg-[#3B3F46]", ring: "ring-[#3B3F46]", soft: "bg-[#ECECEE]", text: "text-[#2F3238]" },
}

export function isMoneyPotIcon(value: string): value is MoneyPotIcon {
  return (MONEY_POT_ICONS as readonly string[]).includes(value)
}

/** Server allowlist: a curated colour or a legacy id saved by an earlier release. */
export function isMoneyPotColor(value: string): boolean {
  return (MONEY_POT_COLORS as readonly string[]).includes(value) || value in MONEY_POT_LEGACY_COLORS
}
