import { describe, expect, it } from 'vitest'
import { buildTimeRange, defaultCustomKeys, monthKey } from '../timeRange'
import { defaultSettings } from '../budget'
import { date } from './fixtures'

describe('time ranges', () => {
  it('builds the selected month range', () => {
    const res = buildTimeRange({
      preset: 'month',
      anchor: date(2026, 12, 15),
      settings: defaultSettings
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.range.label).toBe('2026年12月')
    expect(res.range.months.map((m) => m.key)).toEqual(['2026-12'])
  })

  it('builds last three months including the anchor month', () => {
    const res = buildTimeRange({
      preset: 'last3',
      anchor: date(2027, 1, 10),
      settings: defaultSettings
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.range.months.map((m) => m.key)).toEqual([
      '2026-11',
      '2026-12',
      '2027-01'
    ])
    expect(res.range.label).toBe('最近三个月（2026年11月–2027年1月）')
  })

  it('uses the configured budget year instead of the calendar year', () => {
    const settings = {
      monthlyStartDay: 1,
      annualStartMonth: 7,
      annualStartDay: 1
    }
    const res = buildTimeRange({
      preset: 'year',
      anchor: date(2026, 12, 15),
      settings
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(monthKey(res.range.months[0].start)).toBe('2026-07')
    expect(res.range.months).toHaveLength(12)
    expect(res.range.months[11].key).toBe('2027-06')
    expect(res.range.label).toBe('预算年度 2026年7月–2027年6月')
  })

  it('labels a January-based budget year as the year number', () => {
    const res = buildTimeRange({
      preset: 'year',
      anchor: date(2026, 5, 1),
      settings: defaultSettings
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.range.label).toBe('2026年')
    expect(res.range.months).toHaveLength(12)
  })

  it('validates and builds custom month ranges', () => {
    const defaults = defaultCustomKeys(date(2026, 12, 10), defaultSettings)
    expect(defaults).toEqual({ customStart: '2026-12', customEnd: '2026-12' })

    const ok = buildTimeRange({
      preset: 'custom',
      anchor: date(2026, 12, 10),
      customStart: '2026-10',
      customEnd: '2026-12',
      settings: defaultSettings
    })
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.range.months.map((m) => m.key)).toEqual([
        '2026-10',
        '2026-11',
        '2026-12'
      ])
      expect(ok.range.label).toBe('2026年10月–12月')
      expect(ok.range.start).toEqual(date(2026, 10, 1))
      expect(ok.range.end).toEqual(date(2027, 1, 1))
    }

    const reversed = buildTimeRange({
      preset: 'custom',
      anchor: date(2026, 12, 10),
      customStart: '2026-12',
      customEnd: '2026-10',
      settings: defaultSettings
    })
    expect(reversed.ok).toBe(false)
    if (!reversed.ok) expect(reversed.error).toContain('起始月份不能晚于')
  })
})
