import { beforeEach, describe, expect, it, vi } from 'vitest'
import { saveBudget, type CategoryRow, type Household } from '../data'
import { date } from './fixtures'

const state = vi.hoisted(() => ({
  rpcCalls: [] as { name: string; params: any }[],
  fromCalls: [] as string[]
}))

vi.mock('../supabase', () => ({
  supabase: {
    from: (table: string) => {
      state.fromCalls.push(table)
      throw new Error(`unexpected direct table access: ${table}`)
    },
    rpc: async (name: string, params: any) => {
      state.rpcCalls.push({ name, params })
      return { data: {}, error: null }
    }
  }
}))

const household: Household = {
  id: 'h1',
  name: '家',
  owner_id: 'u1',
  currency: 'CNY',
  cycle_start_day: 1,
  annual_start_month: 1,
  annual_start_day: 1
}

const categories: CategoryRow[] = [
  {
    id: 'parent',
    household_id: 'h1',
    name: '__tpl.parent.food',
    kind: 'expense',
    icon: null,
    parent_id: null,
    display_name: '食品烟酒',
    color: null,
    sort_order: 0,
    default_collapsed: false,
    archived_at: null
  },
  {
    id: 'leaf',
    household_id: 'h1',
    name: '__tpl.leaf.home-cooking',
    kind: 'expense',
    icon: null,
    parent_id: 'parent',
    display_name: '在家做饭',
    color: null,
    sort_order: 0,
    default_collapsed: false,
    archived_at: null
  }
]

describe('saveBudget atomic RPC', () => {
  beforeEach(() => {
    state.rpcCalls = []
    state.fromCalls = []
  })

  it('sends settings, anchor and categories in one save_budget_atomic call', async () => {
    await saveBudget(
      household,
      'u1',
      { monthlyStartDay: 15, annualStartMonth: 4, annualStartDay: 1 },
      date(2026, 12, 20),
      100000,
      1200000,
      [{ categoryId: 'leaf', cents: 30000 }],
      categories,
      false
    )
    expect(state.fromCalls).toEqual([])
    expect(state.rpcCalls).toEqual([
      {
        name: 'save_budget_atomic',
        params: {
          p_household_id: 'h1',
          p_cycle_start_day: 15,
          p_annual_start_month: 4,
          p_annual_start_day: 1,
          p_anchor: '2026-12-20',
          p_monthly_total_cents: 100000,
          p_annual_total_cents: 1200000,
          p_categories: [{ category_id: 'leaf', amount_cents: 30000 }],
          p_rollover_enabled: false
        }
      }
    ])
  })

  it('rejects a parent category before calling the server', async () => {
    await expect(
      saveBudget(
        household,
        'u1',
        { monthlyStartDay: 1, annualStartMonth: 1, annualStartDay: 1 },
        date(2026, 12, 20),
        100000,
        1200000,
        [{ categoryId: 'parent', cents: 1000 }],
        categories
      )
    ).rejects.toThrow('预算必须使用二级分类')
    expect(state.rpcCalls).toHaveLength(0)
  })
})
