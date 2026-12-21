import {
  annualPeriod,
  monthlyPeriod,
  nextMonthlyPeriod,
  previousMonthlyPeriod,
  type BudgetCycleSettings,
  type BudgetPeriod
} from './budget'
import {
  compareDates,
  daysInMonth,
  makeDate,
  monthTitle,
  pad2,
  type LocalDate
} from './date'

export type TimeRangePreset = 'month' | 'last3' | 'year' | 'custom'

export interface TimeMonth {
  start: LocalDate
  end: LocalDate
  key: string
  label: string
}

export interface TimeRange {
  preset: TimeRangePreset
  /** Inclusive start date. */
  start: LocalDate
  /** Exclusive end date. */
  end: LocalDate
  months: TimeMonth[]
  label: string
}

export interface BuildTimeRangeInput {
  preset: TimeRangePreset
  /** Selected month (used by month / last3). */
  anchor: LocalDate
  /** Selected year anchor (used by year). */
  rangeAnchor?: LocalDate
  customStart?: string
  customEnd?: string
  settings: BudgetCycleSettings
}

export const monthKey = (date: LocalDate): string =>
  `${date.year}-${pad2(date.month)}`

export const parseMonthKey = (
  value: string
): { year: number; month: number } | null => {
  const match = /^(\d{4})-(\d{2})$/.exec(value.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  if (!Number.isInteger(year) || month < 1 || month > 12) return null
  return { year, month }
}

const periodForMonthKey = (
  key: string,
  settings: BudgetCycleSettings
): BudgetPeriod | null => {
  const parsed = parseMonthKey(key)
  if (!parsed) return null
  const startDay = Math.max(1, Math.min(31, settings.monthlyStartDay || 1))
  const day = Math.min(startDay, daysInMonth(parsed.year, parsed.month))
  return monthlyPeriod(makeDate(parsed.year, parsed.month, day), settings)
}

const addDays = (date: LocalDate, days: number): LocalDate => {
  const time = Date.UTC(date.year, date.month - 1, date.day) + days * 86_400_000
  const value = new Date(time)
  return makeDate(
    value.getUTCFullYear(),
    value.getUTCMonth() + 1,
    value.getUTCDate()
  )
}

const monthsBetween = (
  start: LocalDate,
  end: LocalDate,
  settings: BudgetCycleSettings
): TimeMonth[] => {
  const months: TimeMonth[] = []
  let period = monthlyPeriod(start, settings)
  let guard = 0
  while (compareDates(period.start, end) < 0 && guard < 480) {
    months.push({
      start: period.start,
      end: period.end,
      key: monthKey(period.start),
      label: monthTitle(period.start)
    })
    const next = nextMonthlyPeriod(period, settings)
    if (compareDates(next.start, period.start) <= 0) break
    period = next
    guard += 1
  }
  return months
}

const compactMonthSpan = (months: TimeMonth[]): string => {
  if (months.length === 0) return ''
  const first = months[0]
  const last = months[months.length - 1]
  if (months.length === 1) return first.label
  if (first.start.year === last.start.year) {
    return `${first.start.year}年${first.start.month}月–${last.start.month}月`
  }
  return `${first.start.year}年${first.start.month}月–${last.start.year}年${last.start.month}月`
}

export const defaultCustomKeys = (
  anchor: LocalDate,
  settings: BudgetCycleSettings
): { customStart: string; customEnd: string } => {
  const key = monthKey(monthlyPeriod(anchor, settings).start)
  return { customStart: key, customEnd: key }
}

export const buildTimeRange = (
  input: BuildTimeRangeInput
): { ok: true; range: TimeRange } | { ok: false; error: string } => {
  const { preset, anchor, settings } = input
  if (preset === 'month') {
    const period = monthlyPeriod(anchor, settings)
    const month: TimeMonth = {
      start: period.start,
      end: period.end,
      key: monthKey(period.start),
      label: monthTitle(period.start)
    }
    return {
      ok: true,
      range: {
        preset,
        start: period.start,
        end: period.end,
        months: [month],
        label: month.label
      }
    }
  }
  if (preset === 'last3') {
    const base = monthlyPeriod(anchor, settings)
    const prev1 = previousMonthlyPeriod(base, settings)
    const prev2 = previousMonthlyPeriod(prev1, settings)
    const start = prev2.start
    const end = base.end
    const months = monthsBetween(start, end, settings)
    return {
      ok: true,
      range: {
        preset,
        start,
        end,
        months,
        label: `最近三个月（${compactMonthSpan(months)}）`
      }
    }
  }
  if (preset === 'year') {
    const annual = annualPeriod(input.rangeAnchor ?? anchor, settings)
    const months = monthsBetween(annual.start, annual.end, settings)
    const endInclusive = addDays(annual.end, -1)
    const calendarYear = annual.start.month === 1 && annual.start.day === 1
    const label = calendarYear
      ? `${annual.start.year}年`
      : `预算年度 ${annual.start.year}年${annual.start.month}月–${endInclusive.year}年${endInclusive.month}月`
    return {
      ok: true,
      range: {
        preset,
        start: annual.start,
        end: annual.end,
        months,
        label
      }
    }
  }
  // custom
  const startKey = input.customStart ?? ''
  const endKey = input.customEnd ?? ''
  const startPeriod = periodForMonthKey(startKey, settings)
  const endPeriod = periodForMonthKey(endKey, settings)
  if (!startPeriod || !endPeriod) {
    return { ok: false, error: '请选择有效的起止月份' }
  }
  if (compareDates(startPeriod.start, endPeriod.start) > 0) {
    return { ok: false, error: '起始月份不能晚于结束月份' }
  }
  const start = startPeriod.start
  const end = endPeriod.end
  const months = monthsBetween(start, end, settings)
  return {
    ok: true,
    range: {
      preset,
      start,
      end,
      months,
      label: compactMonthSpan(months)
    }
  }
}

export const transactionInRange = (
  transaction: { occurredOn: LocalDate },
  range: TimeRange
): boolean =>
  compareDates(transaction.occurredOn, range.start) >= 0 &&
  compareDates(transaction.occurredOn, range.end) < 0

export const bucketForDate = (
  date: LocalDate,
  months: TimeMonth[]
): TimeMonth | null =>
  months.find(
    (month) =>
      compareDates(date, month.start) >= 0 && compareDates(date, month.end) < 0
  ) ?? null
