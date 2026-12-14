import type {
  CategoryRow,
  Household,
  HouseholdMembership,
  HouseholdRole,
  MonthData
} from './data'
import { isoDate, type LocalDate } from './date'

// v3 stores CategoryRow with parent_id/display_name/color/sort_order/
// default_collapsed/archive fields. v1/v2 entries use different keys, so
// pre-0010 template rows are ignored without parsing.
const VERSION = 3
const KEY_PREFIX = 'familybudget.cache.v3'
const CACHE_KEY_ROOT = 'familybudget.cache.'
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

export interface CachedBootstrap {
  memberships: HouseholdMembership[]
  household: Household
  role: HouseholdRole
  categories: CategoryRow[]
}

export interface CachedMonth {
  householdId: string
  /** Last selected date; kept for cache compatibility. */
  anchor: string
  /** Start of the cached budget period, used for month-level cache hits. */
  periodStart?: string
  savedAt: number
  data: MonthData
}

interface UserCache {
  version: number
  savedAt: number
  bootstrap: CachedBootstrap
  month: CachedMonth | null
}

const cacheKey = (userId: string) => `${KEY_PREFIX}.${userId}`

const isFresh = (savedAt: number) =>
  Number.isFinite(savedAt) && Date.now() - savedAt <= MAX_AGE_MS

export const readUserCache = (userId: string): UserCache | null => {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(cacheKey(userId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as UserCache
    if (parsed.version !== VERSION || !isFresh(parsed.savedAt)) return null
    if (!parsed.bootstrap?.household?.id) return null
    return parsed
  } catch {
    return null
  }
}

const writeCache = (userId: string, cache: UserCache) => {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(cacheKey(userId), JSON.stringify(cache))
  } catch {
    // Cache is an optimization; ignore quota/private-mode failures.
  }
}

export const writeBootstrapCache = (
  userId: string,
  bootstrap: CachedBootstrap
) => {
  const current = readUserCache(userId)
  const sameHousehold =
    current?.bootstrap.household.id === bootstrap.household.id
  writeCache(userId, {
    version: VERSION,
    savedAt: Date.now(),
    bootstrap,
    month: sameHousehold ? current?.month ?? null : null
  })
}

export const writeMonthCache = (
  userId: string,
  householdId: string,
  anchor: LocalDate,
  data: MonthData
) => {
  const current = readUserCache(userId)
  if (!current || current.bootstrap.household.id !== householdId) return
  writeCache(userId, {
    ...current,
    savedAt: Date.now(),
    month: {
      householdId,
      anchor: isoDate(anchor),
      periodStart: isoDate(data.monthly?.period.start ?? anchor),
      savedAt: Date.now(),
      data
    }
  })
}

export const clearUserCache = (userId: string) => {
  if (typeof localStorage === 'undefined') return
  try {
    // Remove every cache version for this user (v1/v2/v3...), never another
    // user's keys: the key shape is `familybudget.cache.v<N>.<userId>`.
    const suffix = `.${userId}`
    const keys: string[] = []
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index)
      if (key && key.startsWith(CACHE_KEY_ROOT) && key.endsWith(suffix)) {
        keys.push(key)
      }
    }
    for (const key of keys) localStorage.removeItem(key)
  } catch {
    // Ignore.
  }
}
