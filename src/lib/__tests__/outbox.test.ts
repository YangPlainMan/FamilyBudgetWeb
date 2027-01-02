import { describe, expect, it } from 'vitest'
import {
  clearUserOutbox,
  enqueueOutbox,
  isNetworkError,
  isVersionConflictError,
  outboxCounts,
  readOutbox,
  removeOutboxOp,
  updateOutboxOp,
  writeOutbox
} from '../outbox'
import { date } from './fixtures'

const memoryStorage = () => {
  const store = new Map<string, string>()
  return {
    length: 0,
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => [...store.keys()][index] ?? null,
    removeItem: (key: string) => void store.delete(key),
    setItem: (key: string, value: string) => void store.set(key, value)
  } as Storage
}

const payload = {
  type: 'expense' as const,
  amountCents: 1234,
  categoryId: 'c1',
  note: '午饭',
  occurredOn: date(2026, 12, 20),
  occurredAt: '2026-12-20T04:00:00Z',
  tagIds: []
}

describe('offline outbox queue', () => {
  it('stores operations per user and clears them', () => {
    const storage = memoryStorage()
    enqueueOutbox(
      'u1',
      { householdId: 'h1', kind: 'create', transactionId: 'tx1', payload },
      storage
    )
    expect(readOutbox('u1', storage)).toHaveLength(1)
    expect(readOutbox('u2', storage)).toHaveLength(0)
    clearUserOutbox('u1', storage)
    expect(readOutbox('u1', storage)).toHaveLength(0)
  })

  it('collapses updates into an unsynced create without losing the payload', () => {
    const storage = memoryStorage()
    enqueueOutbox(
      'u1',
      { householdId: 'h1', kind: 'create', transactionId: 'tx1', payload },
      storage
    )
    enqueueOutbox(
      'u1',
      {
        householdId: 'h1',
        kind: 'update',
        transactionId: 'tx1',
        payload: { ...payload, amountCents: 2000 },
        expectedVersion: 5
      },
      storage
    )
    const ops = readOutbox('u1', storage)
    expect(ops).toHaveLength(1)
    expect(ops[0].kind).toBe('create')
    expect(ops[0].payload?.amountCents).toBe(2000)
  })

  it('collapses consecutive updates and keeps the original expected version', () => {
    const storage = memoryStorage()
    enqueueOutbox(
      'u1',
      {
        householdId: 'h1',
        kind: 'update',
        transactionId: 'tx1',
        payload,
        expectedVersion: 3
      },
      storage
    )
    enqueueOutbox(
      'u1',
      {
        householdId: 'h1',
        kind: 'update',
        transactionId: 'tx1',
        payload: { ...payload, note: '第二次修改' },
        expectedVersion: 9
      },
      storage
    )
    const ops = readOutbox('u1', storage)
    expect(ops).toHaveLength(1)
    expect(ops[0].expectedVersion).toBe(3)
    expect(ops[0].payload?.note).toBe('第二次修改')
  })

  it('marks conflicts/errors and removes discarded operations', () => {
    const storage = memoryStorage()
    const ops = enqueueOutbox(
      'u1',
      { householdId: 'h1', kind: 'delete', transactionId: 'tx1' },
      storage
    )
    updateOutboxOp('u1', ops[0].id, { status: 'conflict' }, storage)
    expect(outboxCounts(readOutbox('u1', storage))).toEqual({
      total: 1,
      pending: 0,
      conflict: 1,
      error: 0
    })
    removeOutboxOp('u1', ops[0].id, storage)
    expect(readOutbox('u1', storage)).toHaveLength(0)
  })

  it('detects network failures and optimistic-lock conflicts', () => {
    expect(isNetworkError(new Error('TypeError: Failed to fetch'))).toBe(true)
    expect(isNetworkError(new Error('Load failed'))).toBe(true)
    expect(isNetworkError(new Error('分类不存在'))).toBe(false)
    expect(isVersionConflictError({ code: '40001' })).toBe(true)
    expect(
      isVersionConflictError({
        message: '这笔流水已在其他设备被修改，请刷新后重试'
      })
    ).toBe(true)
    expect(isVersionConflictError({ message: '没有权限修改这笔流水' })).toBe(
      false
    )
  })
})

describe('outbox storage failures', () => {
  it('reports write failures instead of pretending the op was queued', () => {
    const storage = memoryStorage()
    const broken = {
      ...storage,
      setItem: () => {
        throw new Error('QuotaExceededError')
      }
    } as Storage
    expect(writeOutbox('u1', [], broken)).toBe(true)
    expect(
      writeOutbox(
        'u1',
        [
          {
            id: 'op1',
            householdId: 'h1',
            kind: 'create',
            transactionId: 'tx1',
            status: 'pending',
            createdAt: 1
          }
        ],
        broken
      )
    ).toBe(false)
    expect(() =>
      enqueueOutbox(
        'u1',
        { householdId: 'h1', kind: 'create', transactionId: 'tx1', payload },
        broken
      )
    ).toThrow('离线记录保存失败')
    expect(readOutbox('u1', broken)).toHaveLength(0)
  })

  it('returns false when no storage is available', () => {
    expect(writeOutbox('u1', [], null)).toBe(false)
  })
})
