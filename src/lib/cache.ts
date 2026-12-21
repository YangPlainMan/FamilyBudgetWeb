import type {
  CategoryRow,
  Household,
  HouseholdMembership,
  HouseholdRole,
  MonthData
} from './data'
import { isoDate, type LocalDate } from './date'

// v4 stores MonthData.tags and TransactionRecord.tags (transaction-tag
// milestone). v1/v2/v3 entries use different keys, so older cached shapes
// are ignored without parsing.
const VERSION = 4
const KEY_PREFIX = 'familybudget.cache.v4'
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
    month: sameHousehold ? (current?.month ?? null) : null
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
    // Remove every cache version for this user (v1/v2/v3/v4...), never
    // another user's keys: the key shape is `familybudget.cache.v<N>.<userId>`.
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

// ---------------------------------------------------------------------------
// Time-range data cache (Stats / transaction detail). Persisted per user so
// previously viewed months/years remain readable while offline.

const RANGE_KEY_PREFIX = 'familybudget.cache.range.v1'
const RANGE_INDEX_PREFIX = 'familybudget.cache.range-index.v1'
const MAX_CACHED_RANGES = 12

interface RangeIndexEntry {
  key: string
  savedAt: number
}

const defaultStorage = (): Storage | null =>
  typeof localStorage === 'undefined' ? null : localStorage

const rangeStorageKey = (
  userId: string,
  householdId: string,
  startIso: string,
  endIso: string
) => `${RANGE_KEY_PREFIX}.${householdId}.${startIso}_${endIso}.${userId}`

const rangeIndexKey = (userId: string) => `${RANGE_INDEX_PREFIX}.${userId}`

const readRangeIndex = (
  userId: string,
  storage: Storage | null
): RangeIndexEntry[] => {
  if (!storage) return []
  try {
    const raw = storage.getItem(rangeIndexKey(userId))
    const parsed = raw ? JSON.parse(raw) : []
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (entry): entry is RangeIndexEntry =>
        Boolean(entry) &&
        typeof entry.key === 'string' &&
        typeof entry.savedAt === 'number'
    )
  } catch {
    return []
  }
}

const writeRangeIndex = (
  userId: string,
  entries: RangeIndexEntry[],
  storage: Storage | null
) => {
  if (!storage) return
  try {
    storage.setItem(rangeIndexKey(userId), JSON.stringify(entries))
  } catch {
    // Ignore quota/private-mode failures.
  }
}

export const readRangeCache = (
  userId: string,
  householdId: string,
  startIso: string,
  endIso: string,
  storage: Storage | null = defaultStorage()
): import('./budget').TransactionRecord[] | null => {
  if (!storage) return null
  try {
    const key = rangeStorageKey(userId, householdId, startIso, endIso)
    const raw = storage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { savedAt?: number; rows?: unknown }
    if (
      typeof parsed.savedAt !== 'number' ||
      !isFresh(parsed.savedAt) ||
      !Array.isArray(parsed.rows)
    ) {
      return null
    }
    return parsed.rows as import('./budget').TransactionRecord[]
  } catch {
    return null
  }
}

export const writeRangeCache = (
  userId: string,
  householdId: string,
  startIso: string,
  endIso: string,
  rows: import('./budget').TransactionRecord[],
  storage: Storage | null = defaultStorage()
) => {
  if (!storage) return
  const key = rangeStorageKey(userId, householdId, startIso, endIso)
  try {
    storage.setItem(key, JSON.stringify({ savedAt: Date.now(), rows }))
    const index = readRangeIndex(userId, storage)
    const next = [
      ...index.filter((entry) => entry.key !== key),
      { key, savedAt: Date.now() }
    ]
    next.sort((left, right) => left.savedAt - right.savedAt)
    const kept = next.slice(-MAX_CACHED_RANGES)
    const keptKeys = new Set(kept.map((entry) => entry.key))
    for (const entry of index) {
      if (!keptKeys.has(entry.key)) storage.removeItem(entry.key)
    }
    writeRangeIndex(userId, kept, storage)
  } catch {
    // Cache is best-effort; ignore quota/private-mode failures.
  }
}
