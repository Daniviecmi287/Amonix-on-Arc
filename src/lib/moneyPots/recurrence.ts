/**
 * Money Pot recurring schedules. Pure date math, no scheduler.
 *
 * - Dates are local calendar dates ("YYYY-MM-DD") in the schedule's IANA timezone; the due instant is that date at
 *   `timeOfDay` in that zone, converted to UTC (DST-aware via Intl).
 * - DAILY: every day. WEEKLY: on `weekday` (0 = Sunday … 6 = Saturday). MONTHLY: on `dayOfMonth`, clamped to the last valid
 *   day of shorter months (31 → 30 Apr, 28/29 Feb by leap year).
 * - One occurrence per schedule period. The period key is the unique key in money_pot_occurrences:
 *   D:YYYY-MM-DD, W:<ISO week-year>-W<week>, M:YYYY-MM.
 */
export type RecurrenceFrequency = "DAILY" | "WEEKLY" | "MONTHLY"

export type RecurrenceRule = {
  frequency: RecurrenceFrequency
  weekday?: number | null
  dayOfMonth?: number | null
  timeOfDay?: string | null
  timezone: string
  startDate: string
  endDate?: string | null
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/

export function isValidLocalDate(value: string | null | undefined): value is string {
  const match = DATE.exec(value ?? "")
  if (!match) return false
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m)
}

export function isValidTimeOfDay(value: string | null | undefined) {
  return TIME.test(value ?? "")
}

export function isValidTimezone(zone: string | null | undefined): zone is string {
  if (!zone || zone.length > 64) return false
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone }).format(0)
    return true
  } catch {
    return false
  }
}

export function isLeapYear(year: number) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

export function daysInMonth(year: number, month: number) {
  if (month === 2) return isLeapYear(year) ? 29 : 28
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

type Parts = { y: number; m: number; d: number }

function parts(date: string): Parts {
  const match = DATE.exec(date)
  if (!match) throw new Error("Invalid date.")
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) }
}

function format({ y, m, d }: Parts) {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
}

/** Calendar arithmetic on local dates via UTC midnight (no timezone involved). */
export function addDays(date: string, days: number) {
  const { y, m, d } = parts(date)
  const next = new Date(Date.UTC(y, m - 1, d + days))
  return format({ y: next.getUTCFullYear(), m: next.getUTCMonth() + 1, d: next.getUTCDate() })
}

export function weekdayOf(date: string) {
  const { y, m, d } = parts(date)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

/** The clamped monthly date in a given month: day 31 in April → 30, day 30 in Feb 2028 → 29. */
export function monthlyDate(year: number, month: number, dayOfMonth: number) {
  return format({ y: year, m: month, d: Math.min(dayOfMonth, daysInMonth(year, month)) })
}

function isoWeekKey(date: string) {
  const { y, m, d } = parts(date)
  const day = new Date(Date.UTC(y, m - 1, d))
  const weekday = day.getUTCDay() || 7
  day.setUTCDate(day.getUTCDate() + 4 - weekday)
  const yearStart = new Date(Date.UTC(day.getUTCFullYear(), 0, 1))
  const week = Math.ceil(((day.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7)
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, "0")}`
}

export function periodKey(frequency: RecurrenceFrequency, localDate: string) {
  if (frequency === "DAILY") return `D:${localDate}`
  if (frequency === "WEEKLY") return `W:${isoWeekKey(localDate)}`
  return `M:${localDate.slice(0, 7)}`
}

/** The local calendar date of an instant in a timezone. */
export function localDateIn(instant: Date, timezone: string) {
  const formatted = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant)
  return formatted
}

function zoneOffsetMs(instant: Date, timezone: string) {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(instant)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)])
  ) as Record<string, number>
  const asUtc = Date.UTC(values.year, values.month - 1, values.day, values.hour % 24, values.minute, values.second)
  return asUtc - instant.getTime()
}

/** A local wall-clock time in a timezone → the UTC instant. Two passes settle DST transitions. */
export function zonedInstant(localDate: string, timeOfDay: string, timezone: string) {
  const { y, m, d } = parts(localDate)
  const [hh, mm] = (isValidTimeOfDay(timeOfDay) ? timeOfDay : "09:00").split(":").map(Number)
  const wall = Date.UTC(y, m - 1, d, hh, mm)
  let guess = wall - zoneOffsetMs(new Date(wall), timezone)
  guess = wall - zoneOffsetMs(new Date(guess), timezone)
  return new Date(guess)
}

/** First occurrence date on or after `from` (a local date), or null when the schedule has ended. */
export function nextOccurrenceDate(rule: RecurrenceRule, from: string): string | null {
  let cursor = from < rule.startDate ? rule.startDate : from
  let result: string | null = null
  if (rule.frequency === "DAILY") {
    result = cursor
  } else if (rule.frequency === "WEEKLY") {
    const target = rule.weekday ?? weekdayOf(rule.startDate)
    const shift = (target - weekdayOf(cursor) + 7) % 7
    result = addDays(cursor, shift)
  } else {
    const day = rule.dayOfMonth ?? parts(rule.startDate).d
    let { y, m } = parts(cursor)
    for (let guard = 0; guard < 24 && !result; guard += 1) {
      const candidate = monthlyDate(y, m, day)
      if (candidate >= cursor) result = candidate
      m += 1
      if (m > 12) {
        m = 1
        y += 1
      }
    }
    cursor = result ?? cursor
  }
  if (!result) return null
  if (rule.endDate && result > rule.endDate) return null
  return result
}

export type DueOccurrence = { localDate: string; periodKey: string; dueAt: string }

/**
 * Occurrences due at `now` that come after `lastPeriodKey`'s date (exclusive), oldest first, capped. The caller keeps only
 * the newest one actionable and records the rest as missed, so a user returning after a month sees one reminder, not 30.
 */
export function dueOccurrences(rule: RecurrenceRule, now: Date, afterLocalDate: string | null, cap = 62): DueOccurrence[] {
  const today = localDateIn(now, rule.timezone)
  const out: DueOccurrence[] = []
  let from = afterLocalDate ? addDays(afterLocalDate, 1) : rule.startDate
  const time = rule.timeOfDay ?? "09:00"
  while (out.length < cap) {
    const date = nextOccurrenceDate(rule, from)
    if (!date || date > today) break
    const dueAt = zonedInstant(date, time, rule.timezone)
    if (dueAt.getTime() > now.getTime()) break
    out.push({ localDate: date, periodKey: periodKey(rule.frequency, date), dueAt: dueAt.toISOString() })
    from = addDays(date, 1)
  }
  return out
}

/** The next upcoming occurrence (for display), on or after today in the schedule's zone. */
export function upcomingOccurrence(rule: RecurrenceRule, now: Date, afterLocalDate: string | null): DueOccurrence | null {
  const today = localDateIn(now, rule.timezone)
  let from = afterLocalDate && addDays(afterLocalDate, 1) > today ? addDays(afterLocalDate, 1) : today
  for (let guard = 0; guard < 3; guard += 1) {
    const date = nextOccurrenceDate(rule, from)
    if (!date) return null
    const dueAt = zonedInstant(date, rule.timeOfDay ?? "09:00", rule.timezone)
    if (dueAt.getTime() > now.getTime()) return { localDate: date, periodKey: periodKey(rule.frequency, date), dueAt: dueAt.toISOString() }
    from = addDays(date, 1)
  }
  return null
}
