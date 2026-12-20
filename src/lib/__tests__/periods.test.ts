import { describe, expect, it } from 'vitest'
import {
  annualPeriod,
  defaultSettings,
  monthlyPeriod,
  validateCycleSettings,
  type BudgetCycleSettings
} from '../budget'
import { date } from './fixtures'

describe('monthly and annual periods', () => {
  it('uses calendar months with the default settings', () => {
    expect(monthlyPeriod(date(2026, 12, 14), defaultSettings)).toEqual({
      kind: 'monthly',
      start: date(2026, 12, 1),
      end: date(2027, 1, 1)
    })
    expect(annualPeriod(date(2026, 12, 14), defaultSettings)).toEqual({
      kind: 'annual',
      start: date(2026, 1, 1),
      end: date(2027, 1, 1)
    })
  })

  it('honours a custom monthly start day', () => {
    const settings: BudgetCycleSettings = {
      monthlyStartDay: 15,
      annualStartMonth: 1,
      annualStartDay: 1
    }
    expect(monthlyPeriod(date(2026, 12, 14), settings)).toEqual({
      kind: 'monthly',
      start: date(2026, 11, 15),
      end: date(2026, 12, 15)
    })
    expect(monthlyPeriod(date(2026, 12, 15), settings).start).toEqual(
      date(2026, 12, 15)
    )
  })

  it('honours a custom annual start month/day', () => {
    const settings: BudgetCycleSettings = {
      monthlyStartDay: 1,
      annualStartMonth: 4,
      annualStartDay: 1
    }
    expect(annualPeriod(date(2026, 12, 14), settings)).toEqual({
      kind: 'annual',
      start: date(2026, 4, 1),
      end: date(2027, 4, 1)
    })
    expect(annualPeriod(date(2026, 3, 31), settings)).toEqual({
      kind: 'annual',
      start: date(2025, 4, 1),
      end: date(2026, 4, 1)
    })
  })
})

describe('cycle settings validation', () => {
  const base: BudgetCycleSettings = {
    monthlyStartDay: 1,
    annualStartMonth: 1,
    annualStartDay: 1
  }

  it('accepts valid settings including leap-day annual starts', () => {
    expect(validateCycleSettings(base)).toBeNull()
    expect(
      validateCycleSettings({
        ...base,
        annualStartMonth: 2,
        annualStartDay: 29
      })
    ).toBeNull()
    expect(validateCycleSettings({ ...base, monthlyStartDay: 31 })).toBeNull()
  })

  it('rejects out-of-range and non-integer values', () => {
    expect(
      validateCycleSettings({ ...base, monthlyStartDay: 0 })
    ).not.toBeNull()
    expect(
      validateCycleSettings({ ...base, monthlyStartDay: 32 })
    ).not.toBeNull()
    expect(
      validateCycleSettings({ ...base, monthlyStartDay: 1.5 })
    ).not.toBeNull()
    expect(
      validateCycleSettings({ ...base, annualStartMonth: 0 })
    ).not.toBeNull()
    expect(
      validateCycleSettings({ ...base, annualStartMonth: 13 })
    ).not.toBeNull()
    expect(
      validateCycleSettings({ ...base, annualStartDay: 32 })
    ).not.toBeNull()
  })

  it('rejects a day that does not exist in the annual month', () => {
    expect(
      validateCycleSettings({
        ...base,
        annualStartMonth: 2,
        annualStartDay: 30
      })
    ).not.toBeNull()
    expect(
      validateCycleSettings({
        ...base,
        annualStartMonth: 4,
        annualStartDay: 31
      })
    ).not.toBeNull()
  })
})
