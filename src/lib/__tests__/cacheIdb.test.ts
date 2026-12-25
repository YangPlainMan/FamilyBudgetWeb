import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearCachedMonthsForUser,
  readCachedMonth,
  writeCachedMonth
} from '../cache'
import type { MonthData } from '../data'

const monthData = (marker: string): MonthData =>
  ({
    plans: [],
    categories: [],
    tags: [],
    monthly: null,
    annual: null,
    transactions: [],
    rollovers: {},
    recurringRules: [],
    recurringOccurrences: [],
    activities: [],
    marker
  }) as MonthData

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('IndexedDB multi-month cache', () => {
  it('stores and reads MonthData keyed by user, household and period start', async () => {
    const nov = monthData('nov')
    const dec = monthData('dec')
    await writeCachedMonth('u1', 'h1', '2026-11-01', nov)
    await writeCachedMonth('u1', 'h1', '2026-12-01', dec)

    await expect(readCachedMonth('u1', 'h1', '2026-11-01')).resolves.toEqual(
      nov
    )
    await expect(readCachedMonth('u1', 'h1', '2026-12-01')).resolves.toEqual(
      dec
    )
    await expect(readCachedMonth('u1', 'h1', '2026-10-01')).resolves.toBeNull()
    await expect(readCachedMonth('u1', 'h2', '2026-11-01')).resolves.toBeNull()
    await expect(readCachedMonth('u2', 'h1', '2026-11-01')).resolves.toBeNull()
  })

  it('keeps at most 24 recent months per user and does not touch other users', async () => {
    let clock = 1_700_000_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => {
      clock += 1000
      return clock
    })
    for (let index = 1; index <= 26; index += 1) {
      const month = String(index).padStart(2, '0')
      await writeCachedMonth('u1', 'h1', `2026-${month}-01`, monthData(month))
    }
    await writeCachedMonth('u2', 'h1', '2026-01-01', monthData('other'))
    // Touch u2 after u1's trimming so we know u1's writes don't remove u2.
    await expect(readCachedMonth('u2', 'h1', '2026-01-01')).resolves.toEqual(
      monthData('other')
    )
    await expect(readCachedMonth('u1', 'h1', '2026-01-01')).resolves.toBeNull()
    await expect(readCachedMonth('u1', 'h1', '2026-02-01')).resolves.toBeNull()
    await expect(readCachedMonth('u1', 'h1', '2026-03-01')).resolves.toEqual(
      monthData('03')
    )
    await expect(readCachedMonth('u1', 'h1', '2026-12-01')).resolves.toEqual(
      monthData('12')
    )
  })

  it('ignores expired entries and clears one user without affecting another', async () => {
    const now = Date.now()
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(now)
    await writeCachedMonth('u1', 'h1', '2026-11-01', monthData('old'))
    await writeCachedMonth('u2', 'h1', '2026-11-01', monthData('keep'))
    await clearCachedMonthsForUser('u1')
    await expect(readCachedMonth('u1', 'h1', '2026-11-01')).resolves.toBeNull()
    await expect(readCachedMonth('u2', 'h1', '2026-11-01')).resolves.toEqual(
      monthData('keep')
    )

    await writeCachedMonth('u3', 'h1', '2026-11-01', monthData('expiring'))
    nowSpy.mockReturnValue(now + 31 * 24 * 60 * 60 * 1000)
    await expect(readCachedMonth('u3', 'h1', '2026-11-01')).resolves.toBeNull()
  })
})
