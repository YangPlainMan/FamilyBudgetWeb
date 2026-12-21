import { describe, expect, it, vi } from 'vitest'
import { importArchive, type ArchiveJson } from '../data'
import { date } from './fixtures'

const state = vi.hoisted(() => ({ writes: [] as string[] }))

vi.mock('../supabase', () => {
  const categoriesBuilder: any = {
    select: () => categoriesBuilder,
    eq: () => categoriesBuilder,
    order: () => categoriesBuilder,
    then: (
      resolve: (value: { data: unknown[]; error: null }) => void,
      reject: (reason?: unknown) => void
    ) => Promise.resolve({ data: [], error: null }).then(resolve, reject)
  }

  return {
    supabase: {
      from: (table: string) => {
        if (table === 'categories') return categoriesBuilder
        state.writes.push(table)
        throw new Error(`unexpected write to ${table}`)
      }
    }
  }
})

const archive = (plans: unknown[], periods: unknown[] = []): ArchiveJson =>
  ({
    schemaVersion: 1,
    exportedAt: '2026-12-14T00:00:00Z',
    transactions: [],
    plans,
    periods
  }) as ArchiveJson

describe('category-scoped import guards', () => {
  it('aborts before writing when a monthlyCategory plan has no category', async () => {
    state.writes.length = 0
    await expect(
      importArchive(
        'household-1',
        'user-1',
        archive([
          {
            id: 'plan-1',
            scope: 'monthlyCategory',
            category: '   ',
            amountCents: 1000,
            effectiveFrom: date(2026, 12, 1),
            active: true
          }
        ])
      )
    ).rejects.toThrow('预算计划 plan-1缺少分类')
    expect(state.writes).toEqual([])
  })

  it('aborts before writing when a category-scoped snapshot budget has no category', async () => {
    state.writes.length = 0
    await expect(
      importArchive(
        'household-1',
        'user-1',
        archive(
          [],
          [
            {
              period: {
                kind: 'monthly',
                start: date(2026, 12, 1),
                end: date(2027, 1, 1)
              },
              budgets: [
                {
                  id: 'budget-1',
                  scope: 'monthlyCategory',
                  category: null,
                  amountCents: 500
                }
              ]
            }
          ]
        )
      )
    ).rejects.toThrow('预算分类 budget-1缺少分类')
    expect(state.writes).toEqual([])
  })

  it('rejects archives above the transaction count limit before writing', async () => {
    state.writes.length = 0
    const huge = Array.from({ length: 20001 }, () => ({}))
    await expect(
      importArchive('household-1', 'user-1', {
        schemaVersion: 1,
        exportedAt: '2026-12-14T00:00:00Z',
        transactions: huge,
        plans: [],
        periods: []
      } as ArchiveJson)
    ).rejects.toThrow('导入流水超过 20000 条上限')
    expect(state.writes).toEqual([])
  })
})
