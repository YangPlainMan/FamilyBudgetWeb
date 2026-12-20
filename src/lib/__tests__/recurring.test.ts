import { describe, expect, it } from 'vitest'
import {
  describeRecurringSchedule,
  nextRecurringDate,
  pendingRecurringOccurrences,
  recurringOccurrencesBetween,
  type RecurringOccurrence,
  type RecurringRule
} from '../recurring'
import { date } from './fixtures'

const rule = (input: Partial<RecurringRule> = {}): RecurringRule => ({
  id: 'r1',
  household_id: 'h1',
  name: '房租',
  kind: 'expense',
  amountCents: 350000,
  categoryId: 'c1',
  note: '',
  frequency: 'monthly',
  dayOfMonth: 5,
  weekday: null,
  month: null,
  startDate: date(2026, 12, 5),
  endDate: null,
  autoGenerate: true,
  active: true,
  ...input
})

describe('recurring schedule dates', () => {
  it('generates monthly occurrences and clamps day 31 to month end', () => {
    const monthly = rule({ dayOfMonth: 31, startDate: date(2026, 1, 1) })
    expect(
      recurringOccurrencesBetween(
        monthly,
        date(2026, 1, 1),
        date(2026, 4, 30)
      ).map((value) => `${value.year}-${value.month}-${value.day}`)
    ).toEqual(['2026-1-31', '2026-2-28', '2026-3-31', '2026-4-30'])
  })

  it('handles leap-year February and yearly schedules', () => {
    const yearly = rule({
      frequency: 'yearly',
      month: 2,
      dayOfMonth: 29,
      startDate: date(2024, 1, 1)
    })
    expect(
      recurringOccurrencesBetween(
        yearly,
        date(2024, 1, 1),
        date(2028, 12, 31)
      ).map((value) => `${value.year}-${value.month}-${value.day}`)
    ).toEqual(['2024-2-29', '2025-2-28', '2026-2-28', '2027-2-28', '2028-2-29'])
  })

  it('handles weekly and daily with start/end bounds', () => {
    const weekly = rule({
      frequency: 'weekly',
      weekday: 1,
      dayOfMonth: null,
      startDate: date(2026, 12, 1),
      endDate: date(2026, 12, 20)
    })
    // 2026-12-07 and 2026-12-14 are Mondays.
    expect(
      recurringOccurrencesBetween(
        weekly,
        date(2026, 12, 1),
        date(2026, 12, 20)
      ).map((value) => value.day)
    ).toEqual([7, 14])

    const daily = rule({
      frequency: 'daily',
      dayOfMonth: null,
      startDate: date(2026, 12, 30),
      endDate: date(2027, 1, 2)
    })
    expect(
      recurringOccurrencesBetween(
        daily,
        date(2026, 12, 1),
        date(2027, 1, 31)
      ).map((value) => `${value.year}-${value.month}-${value.day}`)
    ).toEqual(['2026-12-30', '2026-12-31', '2027-1-1', '2027-1-2'])
  })

  it('lists pending occurrences excluding generated/skipped and inactive rules', () => {
    const monthly = rule({ id: 'rent' })
    const skipped = rule({ id: 'salary', autoGenerate: false })
    const paused = rule({
      id: 'paused',
      active: false,
      startDate: date(2026, 1, 1)
    })
    const occurrences: RecurringOccurrence[] = [
      {
        id: 'o1',
        ruleId: 'rent',
        occurrenceDate: date(2026, 12, 5),
        status: 'generated'
      },
      {
        id: 'o2',
        ruleId: 'salary',
        occurrenceDate: date(2026, 11, 5),
        status: 'skipped'
      }
    ]
    const pending = pendingRecurringOccurrences(
      [monthly, skipped, paused],
      occurrences,
      date(2027, 1, 10)
    )
    const keys = pending.map(
      (item) =>
        `${item.rule.id}:${item.date.year}-${item.date.month}-${item.date.day}`
    )
    expect(keys).toContain('rent:2027-1-5')
    expect(keys).not.toContain('rent:2026-12-5')
    expect(keys).toContain('salary:2026-12-5')
    expect(keys).toContain('salary:2027-1-5')
    expect(keys).not.toContain('salary:2026-11-5')
    expect(keys.some((key) => key.startsWith('paused:'))).toBe(false)
  })

  it('computes next dates and Chinese schedule descriptions', () => {
    const monthly = rule()
    expect(nextRecurringDate(monthly, date(2026, 12, 6))).toEqual(
      date(2027, 1, 5)
    )
    expect(describeRecurringSchedule(monthly)).toBe('每月 5 日')
    expect(
      describeRecurringSchedule(
        rule({ frequency: 'weekly', weekday: 1, dayOfMonth: null })
      )
    ).toBe('每周一')
    expect(
      describeRecurringSchedule(
        rule({ frequency: 'yearly', month: 10, dayOfMonth: 1 })
      )
    ).toBe('每年 10 月 1 日')
  })
})
