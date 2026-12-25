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
  const periodStart = isoDate(data.monthly?.period.start ?? anchor)
  writeCache(userId, {
    ...current,
    savedAt: Date.now(),
    month: {
      householdId,
      anchor: isoDate(anchor),
      periodStart,
      savedAt: Date.now(),
      data
    }
  })
  // Keep a multi-month IndexedDB cache so switching months can show cached
  // data immediately (and work offline). Fire-and-forget: localStorage remains
  // the synchronous fast path for the current month.
  void writeCachedMonth(userId, householdId, periodStart, data)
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
  void clearCachedMonthsForUser(userId)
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

// ---------------------------------------------------------------------------
// Multi-month IndexedDB cache (selected month + recently visited months).
// localStorage keeps only the latest month for synchronous first paint;
// IndexedDB stores up to MAX_CACHED_MONTHS per user so previous/next month
// navigation and offline reading can reuse cached MonthData.

const MONTH_DB_NAME = 'familybudget-cache'
const MONTH_DB_VERSION = 1
const MONTH_STORE = 'months'
const MAX_CACHED_MONTHS = 24
const MONTH_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

interface CachedMonthRecord {
  key: string
  userId: string
  householdId: string
  periodStart: string
  savedAt: number
  data: MonthData
}

const monthStorageKey = (
  userId: string,
  householdId: string,
  periodStart: string
) => `${userId}|${householdId}|${periodStart}`

const openMonthDb = (): Promise<IDBDatabase | null> =>
  new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null)
      return
    }
    try {
      const request = indexedDB.open(MONTH_DB_NAME, MONTH_DB_VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(MONTH_STORE)) {
          const store = db.createObjectStore(MONTH_STORE, { keyPath: 'key' })
          store.createIndex('userId', 'userId', { unique: false })
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
      request.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })

export const readCachedMonth = async (
  userId: string,
  householdId: string,
  periodStart: string
): Promise<MonthData | null> => {
  const db = await openMonthDb()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const transaction = db.transaction(MONTH_STORE, 'readonly')
      const request = transaction
        .objectStore(MONTH_STORE)
        .get(monthStorageKey(userId, householdId, periodStart))
      request.onsuccess = () => {
        const record = request.result as CachedMonthRecord | undefined
        if (
          !record ||
          record.userId !== userId ||
          record.householdId !== householdId ||
          record.periodStart !== periodStart ||
          !Number.isFinite(record.savedAt) ||
          Date.now() - record.savedAt > MONTH_MAX_AGE_MS
        ) {
          resolve(null)
        } else {
          resolve(record.data)
        }
      }
      request.onerror = () => resolve(null)
      transaction.oncomplete = () => db.close()
      transaction.onerror = () => {
        db.close()
        resolve(null)
      }
      transaction.onabort = () => {
        db.close()
        resolve(null)
      }
    } catch {
      db.close()
      resolve(null)
    }
  })
}

export const writeCachedMonth = async (
  userId: string,
  householdId: string,
  periodStart: string,
  data: MonthData
): Promise<void> => {
  const db = await openMonthDb()
  if (!db) return
  const now = Date.now()
  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction(MONTH_STORE, 'readwrite')
      const store = transaction.objectStore(MONTH_STORE)
      store.put({
        key: monthStorageKey(userId, householdId, periodStart),
        userId,
        householdId,
        periodStart,
        savedAt: now,
        data
      } satisfies CachedMonthRecord)

      const index = store.index('userId')
      const request = index.getAll(userId)
      request.onsuccess = () => {
        const records = (request.result ?? []) as CachedMonthRecord[]
        const sorted = [...records].sort((a, b) => b.savedAt - a.savedAt)
        let kept = 0
        for (const record of sorted) {
          const fresh = now - record.savedAt <= MONTH_MAX_AGE_MS
          if (fresh && kept < MAX_CACHED_MONTHS) {
            kept += 1
            continue
          }
          store.delete(record.key)
        }
      }
      transaction.oncomplete = () => {
        db.close()
        resolve()
      }
      transaction.onerror = () => {
        db.close()
        resolve()
      }
      transaction.onabort = () => {
        db.close()
        resolve()
      }
    } catch {
      db.close()
      resolve()
    }
  })
}

export const clearCachedMonthsForUser = async (
  userId: string
): Promise<void> => {
  const db = await openMonthDb()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction(MONTH_STORE, 'readwrite')
      const store = transaction.objectStore(MONTH_STORE)
      const request = store.index('userId').getAllKeys(userId)
      request.onsuccess = () => {
        for (const key of request.result ?? []) store.delete(key)
      }
      transaction.oncomplete = () => {
        db.close()
        resolve()
      }
      transaction.onerror = () => {
        db.close()
        resolve()
      }
      transaction.onabort = () => {
        db.close()
        resolve()
      }
    } catch {
      db.close()
      resolve()
    }
  })
}
