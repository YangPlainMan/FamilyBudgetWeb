import {
  compareDates,
  daysInMonth,
  isoDate,
  makeDate,
  parseLocalDate,
  type LocalDate
} from './date'

export type RecurringFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly'
export type RecurringKind = 'expense' | 'income'

export interface RecurringRule {
  id: string
  household_id: string
  created_by?: string | null
  name: string
  kind: RecurringKind
  amountCents: number
  categoryId: string
  note: string
  frequency: RecurringFrequency
  dayOfMonth?: number | null
  weekday?: number | null
  month?: number | null
  startDate: LocalDate
  endDate?: LocalDate | null
  autoGenerate: boolean
  active: boolean
  createdAt?: string
}

export interface RecurringOccurrence {
  id: string
  ruleId: string
  occurrenceDate: LocalDate
  status: 'generated' | 'skipped'
  transactionId?: string | null
}

export interface RecurringPendingItem {
  rule: RecurringRule
  date: LocalDate
}

export interface RecurringRuleInput {
  name: string
  kind: RecurringKind
  amountCents: number
  categoryId: string
  note: string
  frequency: RecurringFrequency
  dayOfMonth?: number | null
  weekday?: number | null
  month?: number | null
  startDate: LocalDate
  endDate?: LocalDate | null
  autoGenerate: boolean
}

const dateKey = isoDate

const addDays = (value: LocalDate, days: number): LocalDate => {
  const time =
    Date.UTC(value.year, value.month - 1, value.day) + days * 86_400_000
  const date = new Date(time)
  return makeDate(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate()
  )
}

const weekdayOf = (value: LocalDate): number =>
  new Date(Date.UTC(value.year, value.month - 1, value.day)).getUTCDay()

const clampDay = (year: number, month: number, day: number): number =>
  Math.min(Math.max(day, 1), daysInMonth(year, month))

/**
 * All occurrence dates of a rule between `from` and `to` (inclusive),
 * respecting startDate/endDate. Monthly/yearly days are clamped to the
 * month's last day (e.g. day 31 in February -> Feb 28/29).
 */
export const recurringOccurrencesBetween = (
  rule: RecurringRule,
  from: LocalDate,
  to: LocalDate
): LocalDate[] => {
  if (!rule.active && rule.frequency) {
    // Inactive rules still describe their schedule; callers decide whether to
    // show them. Keep date generation independent of `active`.
  }
  const lower = compareDates(from, rule.startDate) > 0 ? from : rule.startDate
  const upper =
    rule.endDate && compareDates(rule.endDate, to) < 0 ? rule.endDate : to
  if (compareDates(lower, upper) > 0) return []

  const results: LocalDate[] = []
  if (rule.frequency === 'daily') {
    let cursor = lower
    while (compareDates(cursor, upper) <= 0) {
      results.push(cursor)
      cursor = addDays(cursor, 1)
    }
    return results
  }
  if (rule.frequency === 'weekly') {
    const weekday = rule.weekday ?? 0
    let cursor = lower
    while (compareDates(cursor, upper) <= 0) {
      if (weekdayOf(cursor) === weekday) results.push(cursor)
      cursor = addDays(cursor, 1)
    }
    return results
  }
  if (rule.frequency === 'monthly') {
    const day = rule.dayOfMonth ?? 1
    let year = lower.year
    let month = lower.month
    while (year < upper.year || (year === upper.year && month <= upper.month)) {
      const candidate = makeDate(year, month, clampDay(year, month, day))
      if (
        compareDates(candidate, lower) >= 0 &&
        compareDates(candidate, upper) <= 0
      ) {
        results.push(candidate)
      }
      month += 1
      if (month === 13) {
        month = 1
        year += 1
      }
    }
    return results
  }
  // yearly
  const month = rule.month ?? 1
  const day = rule.dayOfMonth ?? 1
  for (let year = lower.year; year <= upper.year; year += 1) {
    const candidate = makeDate(year, month, clampDay(year, month, day))
    if (
      compareDates(candidate, lower) >= 0 &&
      compareDates(candidate, upper) <= 0
    ) {
      results.push(candidate)
    }
  }
  return results
}

const MAX_PENDING_PER_RULE = 60

/**
 * Occurrences that are due (<= today) and have no recurring_occurrences row
 * yet (neither generated nor skipped).
 */
export const pendingRecurringOccurrences = (
  rules: RecurringRule[],
  occurrences: RecurringOccurrence[],
  today: LocalDate
): RecurringPendingItem[] => {
  const done = new Set<string>()
  for (const occurrence of occurrences) {
    done.add(`${occurrence.ruleId}:${dateKey(occurrence.occurrenceDate)}`)
  }
  const pending: RecurringPendingItem[] = []
  for (const rule of rules) {
    if (!rule.active) continue
    const due = recurringOccurrencesBetween(rule, rule.startDate, today)
    let added = 0
    for (const date of due) {
      if (done.has(`${rule.id}:${dateKey(date)}`)) continue
      pending.push({ rule, date })
      added += 1
      if (added >= MAX_PENDING_PER_RULE) break
    }
  }
  return pending
}

export const nextRecurringDate = (
  rule: RecurringRule,
  from: LocalDate
): LocalDate | null => {
  if (!rule.active) return null
  const lower = compareDates(from, rule.startDate) > 0 ? from : rule.startDate
  let horizon = makeDate(lower.year + 2, lower.month, lower.day)
  if (rule.endDate && compareDates(rule.endDate, horizon) < 0) {
    horizon = rule.endDate
  }
  if (compareDates(horizon, lower) < 0) return null
  const matches = recurringOccurrencesBetween(rule, lower, horizon)
  return matches[0] ?? null
}

const WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六']

export const describeRecurringSchedule = (rule: RecurringRule): string => {
  switch (rule.frequency) {
    case 'daily':
      return '每天'
    case 'weekly':
      return `每周${WEEKDAY_NAMES[rule.weekday ?? 0]}`
    case 'monthly':
      return `每月 ${rule.dayOfMonth ?? 1} 日`
    case 'yearly':
      return `每年 ${rule.month ?? 1} 月 ${rule.dayOfMonth ?? 1} 日`
  }
}

/** Parses the DB row shape into the typed rule. */
export const mapRecurringRuleRow = (row: any): RecurringRule => ({
  id: row.id,
  household_id: row.household_id,
  created_by: row.created_by ?? null,
  name: row.name,
  kind: row.kind === 'income' ? 'income' : 'expense',
  amountCents: Number(row.amount_cents ?? 0),
  categoryId: row.category_id,
  note: row.note ?? '',
  frequency: row.frequency as RecurringFrequency,
  dayOfMonth: row.day_of_month ?? null,
  weekday: row.weekday ?? null,
  month: row.month ?? null,
  startDate: parseLocalDate(row.start_date),
  endDate: row.end_date ? parseLocalDate(row.end_date) : null,
  autoGenerate: row.auto_generate === true,
  active: row.active !== false,
  createdAt: row.created_at
})

export const mapRecurringOccurrenceRow = (row: any): RecurringOccurrence => ({
  id: row.id,
  ruleId: row.rule_id,
  occurrenceDate: parseLocalDate(row.occurrence_date),
  status: row.status === 'skipped' ? 'skipped' : 'generated',
  transactionId: row.transaction_id ?? null
})
