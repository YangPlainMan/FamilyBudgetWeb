export interface LocalDate {
  year: number
  month: number
  day: number
}

export const pad2 = (value: number) => String(value).padStart(2, '0')

export const isoDate = (date: LocalDate) =>
  `${date.year}-${pad2(date.month)}-${pad2(date.day)}`

export const parseLocalDate = (iso: string): LocalDate => {
  const [year, month, day] = iso.split('-').map(Number)
  return { year, month, day }
}

export const daysInMonth = (year: number, month: number) =>
  new Date(Date.UTC(year, month, 0)).getUTCDate()

/**
 * A LocalDate is only valid when all parts are integers and the day exists in
 * that month. This rejects null dates such as "" (NaN-NaN-NaN) and dates like
 * 2025-02-29 that would otherwise be silently normalized by Date.
 */
export const isValidLocalDate = (date: LocalDate) =>
  Number.isInteger(date.year) &&
  Number.isInteger(date.month) &&
  Number.isInteger(date.day) &&
  date.year >= 1 &&
  date.year <= 9999 &&
  date.month >= 1 &&
  date.month <= 12 &&
  date.day >= 1 &&
  date.day <= daysInMonth(date.year, date.month)

/** Strict `YYYY-MM-DD` parser used by forms before any write request. */
export const parseDateInput = (value: string): LocalDate | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = parseLocalDate(value)
  return isValidLocalDate(date) ? date : null
}

export const makeDate = (
  year: number,
  month: number,
  day: number
): LocalDate => ({
  year,
  month,
  day: Math.min(day, daysInMonth(year, month))
})

export const todayLocal = (): LocalDate => {
  const now = new Date()
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate()
  }
}

export const compareDates = (a: LocalDate, b: LocalDate) => {
  if (a.year !== b.year) return a.year - b.year
  if (a.month !== b.month) return a.month - b.month
  return a.day - b.day
}

export const sameDate = (a: LocalDate, b: LocalDate) => compareDates(a, b) === 0

export const addMonths = (date: LocalDate, months: number): LocalDate => {
  const total = date.year * 12 + (date.month - 1) + months
  const year = Math.floor(total / 12)
  const month = (((total % 12) + 12) % 12) + 1
  return makeDate(year, month, date.day)
}

export const daysBetween = (from: LocalDate, to: LocalDate) => {
  const start = Date.UTC(from.year, from.month - 1, from.day)
  const end = Date.UTC(to.year, to.month - 1, to.day)
  return Math.round((end - start) / 86_400_000)
}

export const monthTitle = (date: LocalDate) => `${date.year}年${date.month}月`

export const shortDateLabel = (date: LocalDate) =>
  `${pad2(date.month)}/${pad2(date.day)}`

export const weekdayLabel = (date: LocalDate) => {
  const names = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const value = new Date(Date.UTC(date.year, date.month - 1, date.day))
  return names[value.getUTCDay()]
}

export const isoDateTime = (date: Date) =>
  date.toISOString().replace(/\.\d{3}Z$/, 'Z')

/**
 * Canonical occurred_at timestamp for a transaction date. Non-today entries
 * use 12:00 UTC (same convention as SQL materialize_recurring_occurrence in
 * 0014), so every device/timezone stores the same instant for a given date;
 * today's entries keep the actual current instant. Calendar grouping always
 * uses the separate occurred_on date column.
 */
export const occurredAtForDate = (
  occurredOn: LocalDate,
  today: LocalDate = todayLocal(),
  now: Date = new Date()
): string =>
  sameDate(occurredOn, today)
    ? isoDateTime(now)
    : `${isoDate(occurredOn)}T12:00:00Z`

export const money = (cents: number) => {
  const value = Math.abs(cents) / 100
  return value.toFixed(2)
}

/** Money with an explicit sign, for net totals that refunds can push below 0. */
export const moneyWithSign = (cents: number) =>
  `${cents < 0 ? '-' : ''}¥${money(cents)}`

export const MAX_AMOUNT_CENTS = 999_999_999

/**
 * Parses a user-typed yuan amount into integer cents without float math.
 * Accepts digits with optional comma grouping and up to 2 decimal places,
 * rejects negative/NaN/overflow input, and caps at 9,999,999.99.
 */
export const centsFromInput = (text: string): number | null => {
  const cleaned = text.replace(/,/g, '').trim()
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null
  const [wholeRaw, fraction = ''] = cleaned.split('.')
  const whole = wholeRaw.replace(/^0+(?=\d)/, '')
  if (whole.length > 7) return null
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > MAX_AMOUNT_CENTS) {
    return null
  }
  return cents
}
