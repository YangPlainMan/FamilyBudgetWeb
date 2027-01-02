import type { TagRow } from './tags'
import type { TransactionRecord, TransactionType } from './budget'
import type { LocalDate } from './date'

export type OutboxOpKind = 'create' | 'update' | 'delete' | 'restore'
export type OutboxOpStatus = 'pending' | 'conflict' | 'error'

export interface OutboxPayload {
  type: TransactionType
  amountCents: number
  categoryId: string
  note: string
  occurredOn: LocalDate
  occurredAt: string
  /** Empty array clears tags on update; ignored on income rows. */
  tagIds: string[]
}

export interface OutboxOp {
  id: string
  householdId: string
  kind: OutboxOpKind
  /** For create this is the client-generated transaction id (idempotent RPC). */
  transactionId: string
  payload?: OutboxPayload
  /** Optimistic-lock version captured before editing (undefined = no check). */
  expectedVersion?: number | null
  /** Set by the conflict UI to overwrite the server row without a version check. */
  force?: boolean
  status: OutboxOpStatus
  error?: string
  createdAt: number
}

export interface OutboxCounts {
  total: number
  pending: number
  conflict: number
  error: number
}

const KEY_PREFIX = 'familybudget.outbox.v1.'

const defaultStorage = (): Storage | null => {
  if (typeof localStorage === 'undefined') return null
  return localStorage
}

export const outboxKey = (userId: string) => `${KEY_PREFIX}${userId}`

export const newClientId = (): string => {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `local-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

const isOutboxOp = (value: unknown): value is OutboxOp => {
  if (!value || typeof value !== 'object') return false
  const op = value as Record<string, unknown>
  return (
    typeof op.id === 'string' &&
    typeof op.householdId === 'string' &&
    typeof op.transactionId === 'string' &&
    ['create', 'update', 'delete', 'restore'].includes(String(op.kind)) &&
    ['pending', 'conflict', 'error'].includes(String(op.status))
  )
}

export const readOutbox = (
  userId: string,
  storage: Storage | null = defaultStorage()
): OutboxOp[] => {
  if (!storage) return []
  try {
    const raw = storage.getItem(outboxKey(userId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(isOutboxOp) : []
  } catch {
    return []
  }
}

/**
 * Persists the outbox. Returns false when storage is unavailable or the write
 * fails (for example quota exceeded / private mode) so enqueue callers can
 * surface 「离线记录保存失败」 instead of pretending the edit was queued.
 */
export const writeOutbox = (
  userId: string,
  ops: OutboxOp[],
  storage: Storage | null = defaultStorage()
): boolean => {
  if (!storage) return false
  try {
    if (ops.length === 0) storage.removeItem(outboxKey(userId))
    else storage.setItem(outboxKey(userId), JSON.stringify(ops))
    return true
  } catch {
    return false
  }
}

export const clearUserOutbox = (
  userId: string,
  storage: Storage | null = defaultStorage()
) => {
  if (!storage) return
  try {
    storage.removeItem(outboxKey(userId))
  } catch {
    // Ignore.
  }
}

/**
 * Adds an operation to the queue. Consecutive offline edits of the same
 * transaction collapse: editing an unsynced create keeps it a create, and
 * editing a queued update replaces its payload while keeping the original
 * expectedVersion (the version the user started editing from).
 */
export const enqueueOutbox = (
  userId: string,
  input: Omit<OutboxOp, 'id' | 'createdAt' | 'status'>,
  storage: Storage | null = defaultStorage()
): OutboxOp[] => {
  const ops = readOutbox(userId, storage)
  if (input.kind === 'update' && input.payload) {
    for (let index = ops.length - 1; index >= 0; index -= 1) {
      const op = ops[index]
      if (
        op.transactionId === input.transactionId &&
        op.status === 'pending' &&
        (op.kind === 'create' || op.kind === 'update')
      ) {
        op.payload = input.payload
        if (!writeOutbox(userId, ops, storage)) {
          throw new Error('离线记录保存失败，请检查浏览器存储空间后重试')
        }
        return ops
      }
    }
  }
  const op: OutboxOp = {
    ...input,
    id: newClientId(),
    status: 'pending',
    createdAt: Date.now()
  }
  ops.push(op)
  if (!writeOutbox(userId, ops, storage)) {
    throw new Error('离线记录保存失败，请检查浏览器存储空间后重试')
  }
  return ops
}

export const updateOutboxOp = (
  userId: string,
  opId: string,
  patch: Partial<OutboxOp>,
  storage: Storage | null = defaultStorage()
): OutboxOp[] => {
  const ops = readOutbox(userId, storage).map((op) =>
    op.id === opId ? { ...op, ...patch } : op
  )
  writeOutbox(userId, ops, storage)
  return ops
}

export const removeOutboxOp = (
  userId: string,
  opId: string,
  storage: Storage | null = defaultStorage()
): OutboxOp[] => {
  const ops = readOutbox(userId, storage).filter((op) => op.id !== opId)
  writeOutbox(userId, ops, storage)
  return ops
}

export const outboxCounts = (ops: OutboxOp[]): OutboxCounts => ({
  total: ops.length,
  pending: ops.filter((op) => op.status === 'pending').length,
  conflict: ops.filter((op) => op.status === 'conflict').length,
  error: ops.filter((op) => op.status === 'error').length
})

const NETWORK_ERROR_PATTERN =
  /failed to fetch|load failed|networkerror|network error|fetch failed|internet connection|offline|timeout|网络连接失败|网络错误/i

/** Detects fetch/network failures so callers know to queue instead of failing. */
export const isNetworkError = (error: unknown): boolean => {
  if (!error) return false
  const message =
    error instanceof Error
      ? error.message
      : String((error as any)?.message ?? error)
  if (NETWORK_ERROR_PATTERN.test(message)) return true
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.onLine === 'boolean' &&
    navigator.onLine === false
  ) {
    return true
  }
  return false
}

/** True when a Supabase error is the optimistic-lock conflict (SQLSTATE 40001). */
export const isVersionConflictError = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') return false
  const value = error as { code?: unknown; message?: unknown }
  if (String(value.code ?? '') === '40001') return true
  return /已在其他设备被修改/.test(String(value.message ?? ''))
}

export const buildOptimisticTransaction = (input: {
  id: string
  type: TransactionType
  amountCents: number
  categoryId: string
  categoryName: string
  note: string
  occurredOn: LocalDate
  occurredAt: string
  createdBy?: string | null
  version?: number
  createdAt?: string
  tags: TagRow[]
}): TransactionRecord => ({
  id: input.id,
  occurredAt: input.occurredAt,
  occurredOn: input.occurredOn,
  type: input.type,
  amountCents: input.amountCents,
  category: input.categoryName,
  categoryId: input.categoryId,
  createdBy: input.createdBy ?? null,
  note: input.note,
  account: 'Default',
  currency: 'CNY',
  source: 'web',
  createdAt: input.createdAt ?? new Date().toISOString(),
  version: input.version ?? 1,
  pending: true,
  tags: input.type === 'income' ? [] : input.tags
})
