import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearUserCache, readUserCache } from '../cache'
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

  it('reads v3 caches and treats a missing default_collapsed field as false', () => {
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
    const cached = readUserCache('u1')
    expect(cached).not.toBeNull()
    const row = cached?.bootstrap.categories[0] as unknown as CategoryRow
    expect(row.name).toBe('__tpl.parent.dining')
    expect(isDefaultCollapsedCategory(row)).toBe(false)
  })

  it('clears every cache-version prefix for the signed-out user only', () => {
    vi.stubGlobal('localStorage', memoryStorage())
    localStorage.setItem('familybudget.cache.v1.u1', 'old-v1')
    localStorage.setItem('familybudget.cache.v2.u1', 'old-v2')
    localStorage.setItem('familybudget.cache.v3.u1', 'current')
    localStorage.setItem('familybudget.cache.v2.u2', 'other-user')
    localStorage.setItem('familybudget.categoryPins.v1.u1.h1', 'pins')

    clearUserCache('u1')

    expect(localStorage.getItem('familybudget.cache.v1.u1')).toBeNull()
    expect(localStorage.getItem('familybudget.cache.v2.u1')).toBeNull()
    expect(localStorage.getItem('familybudget.cache.v3.u1')).toBeNull()
    expect(localStorage.getItem('familybudget.cache.v2.u2')).toBe('other-user')
    expect(localStorage.getItem('familybudget.categoryPins.v1.u1.h1')).toBe(
      'pins'
    )
  })
})
