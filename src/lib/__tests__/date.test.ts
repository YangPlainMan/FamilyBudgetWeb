import { describe, expect, it } from 'vitest'
import {
  daysInMonth,
  isValidLocalDate,
  isoDate,
  moneyWithSign,
  occurredAtForDate,
  parseDateInput,
  parseLocalDate
} from '../date'

describe('date validation and parsing', () => {
  it('parses strict YYYY-MM-DD input', () => {
    expect(parseDateInput('2026-12-14')).toEqual({
      year: 2026,
      month: 12,
      day: 14
    })
    expect(parseDateInput('2024-02-29')).toEqual({
      year: 2024,
      month: 2,
      day: 29
    })
  })

  it('rejects empty, malformed and impossible dates', () => {
    for (const value of [
      '',
      '2026-12',
      '2026-1-1',
      '2026-13-01',
      '2026-00-10',
      '2026-12-00',
      '2026-04-31',
      '2025-02-29',
      '0000-01-01'
    ]) {
      expect(parseDateInput(value), value).toBeNull()
    }
  })

  it('rejects the NaN date produced by clearing the date field', () => {
    expect(isValidLocalDate(parseLocalDate(''))).toBe(false)
    expect(isValidLocalDate({ year: 2026, month: 2, day: 30 })).toBe(false)
    expect(isValidLocalDate({ year: 2026, month: 12, day: 31 })).toBe(true)
  })

  it('formats dates with zero padding and knows month lengths', () => {
    expect(isoDate({ year: 2026, month: 2, day: 3 })).toBe('2026-02-03')
    expect(daysInMonth(2024, 2)).toBe(29)
    expect(daysInMonth(2025, 2)).toBe(28)
    expect(daysInMonth(2026, 4)).toBe(30)
  })

  it('keeps the sign on negative net totals', () => {
    expect(moneyWithSign(3500)).toBe('¥35.00')
    expect(moneyWithSign(-50)).toBe('-¥0.50')
    expect(moneyWithSign(0)).toBe('¥0.00')
  })
})

describe('occurredAtForDate', () => {
  it('uses the actual instant for today and 12:00 UTC for other dates', () => {
    const today = { year: 2027, month: 1, day: 1 }
    const now = new Date('2027-01-01T03:04:05.678Z')
    expect(occurredAtForDate(today, today, now)).toBe('2027-01-01T03:04:05Z')
    expect(
      occurredAtForDate({ year: 2026, month: 12, day: 5 }, today, now)
    ).toBe('2026-12-05T12:00:00Z')
    expect(
      occurredAtForDate({ year: 2027, month: 1, day: 2 }, today, now)
    ).toBe('2027-01-02T12:00:00Z')
  })
})
