import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearUserCache,
  readRangeCache,
  readUserCache,
  writeRangeCache
} from '../cache'
import { isDefaultCollapsedCategory } from '../categoryTree'
import type { CategoryRow } from '../data'

const memoryStorage = () => {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    key: (index: number) => [...store.keys()][index] ?? null,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
    removeItem: (key: string) => {
      store.delete(key)
    },
    clear: () => store.clear()
  }
}

const categoryWithoutCollapsedField = {
  id: 'c1',
  household_id: 'h1',
  name: '__tpl.parent.dining',
  kind: 'expense',
  icon: '🍚',
  parent_id: null,
  display_name: '餐饮',
  color: '#F3C6C2',
  sort_order: 0,
  archived_at: null
}

const bootstrap = {
  memberships: [],
  household: {
    id: 'h1',
    name: '家',
    owner_id: 'u1',
    currency: 'CNY',
    cycle_start_day: 1,
    annual_start_month: 1,
    annual_start_day: 1
  },
  role: 'owner',
  categories: [categoryWithoutCollapsedField]
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('cache version', () => {
  it('ignores v2 caches so pre-0010 template rows are not reused', () => {
    vi.stubGlobal('localStorage', memoryStorage())
    localStorage.setItem(
      'familybudget.cache.v2.u1',
      JSON.stringify({
        version: 2,
        savedAt: Date.now(),
        bootstrap,
        month: null
      })
    )
    expect(readUserCache('u1')).toBeNull()
  })

  it('ignores v3 caches without crashing and reads v4 tags', () => {
    vi.stubGlobal('localStorage', memoryStorage())
    localStorage.setItem(
      'familybudget.cache.v3.u1',
      JSON.stringify({
        version: 3,
        savedAt: Date.now(),
        bootstrap,
        month: null
      })
    )
    expect(readUserCache('u1')).toBeNull()

    const tag = {
      id: 'tag-1',
      household_id: 'h1',
      name: '社交',
      emoji: '🎉',
      color: '#F6D7A7',
      sort_order: 0,
      archived_at: null
    }
    localStorage.setItem(
      'familybudget.cache.v4.u1',
      JSON.stringify({
        version: 4,
        savedAt: Date.now(),
        bootstrap,
        month: {
          householdId: 'h1',
          anchor: '2026-12-15',
          savedAt: Date.now(),
          data: {
            plans: [],
            categories: bootstrap.categories,
            tags: [tag],
            monthly: null,
            annual: null,
            transactions: [
              {
                id: 'tx-1',
                occurredAt: '2026-12-15T08:00:00Z',
                occurredOn: { year: 2026, month: 12, day: 15 },
                type: 'expense',
                amountCents: 100,
                category: 'Dining',
                note: '',
                account: 'Default',
                currency: 'CNY',
                source: 'web',
                createdAt: '2026-12-15T08:00:00Z',
                tags: [tag]
              }
            ],
            rollovers: {}
          }
        }
      })
    )
    const cached = readUserCache('u1')
    expect(cached).not.toBeNull()
    const row = cached?.bootstrap.categories[0] as unknown as CategoryRow
    expect(row.name).toBe('__tpl.parent.dining')
    expect(isDefaultCollapsedCategory(row)).toBe(false)
    expect(cached?.month?.data.tags).toEqual([tag])
    expect(cached?.month?.data.transactions[0].tags).toEqual([tag])
  })

  it('reads v4 caches with transactions whose tags are empty by default', () => {
    vi.stubGlobal('localStorage', memoryStorage())
    localStorage.setItem(
      'familybudget.cache.v4.u1',
      JSON.stringify({
        version: 4,
        savedAt: Date.now(),
        bootstrap,
        month: null
      })
    )
    const cached = readUserCache('u1')
    expect(cached).not.toBeNull()
    expect(cached?.month).toBeNull()
  })

  it('clears every cache-version prefix for the signed-out user only', () => {
    vi.stubGlobal('localStorage', memoryStorage())
    localStorage.setItem('familybudget.cache.v1.u1', 'old-v1')
    localStorage.setItem('familybudget.cache.v2.u1', 'old-v2')
    localStorage.setItem('familybudget.cache.v3.u1', 'old-v3')
    localStorage.setItem('familybudget.cache.v4.u1', 'current')
    localStorage.setItem('familybudget.cache.v2.u2', 'other-user')
    localStorage.setItem('familybudget.categoryPins.v1.u1.h1', 'pins')

    clearUserCache('u1')

    expect(localStorage.getItem('familybudget.cache.v1.u1')).toBeNull()
    expect(localStorage.getItem('familybudget.cache.v2.u1')).toBeNull()
    expect(localStorage.getItem('familybudget.cache.v3.u1')).toBeNull()
    expect(localStorage.getItem('familybudget.cache.v4.u1')).toBeNull()
    expect(localStorage.getItem('familybudget.cache.v2.u2')).toBe('other-user')
    expect(localStorage.getItem('familybudget.categoryPins.v1.u1.h1')).toBe(
      'pins'
    )
  })
})

describe('time range cache', () => {
  const row = {
    id: 'tx-1',
    occurredAt: '2026-12-15T08:00:00Z',
    occurredOn: { year: 2026, month: 12, day: 15 },
    type: 'expense' as const,
    amountCents: 100,
    category: '在家做饭',
    note: '',
    account: 'Default',
    currency: 'CNY',
    source: 'web',
    createdAt: '2026-12-15T08:00:00Z',
    version: 1,
    tags: []
  }

  it('persists and reads a range for the same household/user', () => {
    vi.stubGlobal('localStorage', memoryStorage())
    writeRangeCache('u1', 'h1', '2026-12-01', '2027-01-01', [row])
    expect(readRangeCache('u1', 'h1', '2026-12-01', '2027-01-01')).toEqual([
      row
    ])
    expect(readRangeCache('u2', 'h1', '2026-12-01', '2027-01-01')).toBeNull()
    expect(readRangeCache('u1', 'h2', '2026-12-01', '2027-01-01')).toBeNull()
  })

  it('keeps at most 12 saved ranges per user and clearUserCache removes them', () => {
    vi.stubGlobal('localStorage', memoryStorage())
    for (let index = 0; index < 15; index += 1) {
      writeRangeCache(
        'u1',
        'h1',
        `2026-${String(index + 1).padStart(2, '0')}-01`,
        `2026-${String(index + 2).padStart(2, '0')}-01`,
        [row]
      )
    }
    expect(readRangeCache('u1', 'h1', '2026-01-01', '2026-02-01')).toBeNull()
    expect(readRangeCache('u1', 'h1', '2026-15-01', '2026-16-01')).toEqual([
      row
    ])
    clearUserCache('u1')
    expect(readRangeCache('u1', 'h1', '2026-15-01', '2026-16-01')).toBeNull()
  })
})
