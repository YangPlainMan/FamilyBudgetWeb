import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadMonth } from '../data'
import { date } from './fixtures'

const state = vi.hoisted(() => ({
  rolloverRows: [] as any[] | null,
  rolloverError: null as any,
  rolloverCalls: [] as any[],
  transactionQueries: [] as Array<{ gte?: string; lt?: string }>,
  monthRows: [] as any[],
  yearRows: [] as any[]
}))

vi.mock('../supabase', () => {
  type FilterMap = {
    eqs: Record<string, unknown>
    gte?: string
    lt?: string
  }

  const txRow = (row: any) => ({
    id: row.id,
    occurred_at: `${row.occurred_on}T08:00:00Z`,
    occurred_on: row.occurred_on,
    type: row.type ?? 'expense',
    amount_cents: row.amount_cents,
    category_id: row.category_id ?? 'c1',
    created_by: 'u1',
    note: '',
    created_at: `${row.occurred_on}T08:00:00Z`,
    version: 1,
    categories: { name: '在家做饭' }
  })

  const run = (table: string, filters: FilterMap, mode: string) => {
    if (table === 'transactions') {
      state.transactionQueries.push({ gte: filters.gte, lt: filters.lt })
      const rows =
        filters.gte === '2026-12-01' ? state.monthRows : state.yearRows
      return { data: rows.map(txRow), error: null }
    }
    if (table === 'budget_periods') {
      const row = {
        id: 'p-monthly',
        start_date: '2026-12-01',
        end_date: '2027-01-01',
        budget_instances: [
          {
            id: 'bi-c1',
            scope: 'monthly_category',
            category_id: 'c1',
            amount_cents: 100000,
            source_plan_id: null
          }
        ]
      }
      return { data: mode === 'maybeSingle' ? row : [row], error: null }
    }
    return { data: [], error: null }
  }

  const makeBuilder = (table: string) => {
    const filters: FilterMap = { eqs: {} }
    let mode = 'many'
    const builder: any = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        filters.eqs[column] = value
        return builder
      },
      is: () => builder,
      in: () => builder,
      gte: (_column: string, value: string) => {
        filters.gte = value
        return builder
      },
      lt: (_column: string, value: string) => {
        filters.lt = value
        return builder
      },
      order: () => builder,
      range: () => builder,
      maybeSingle: () => {
        mode = 'maybeSingle'
        return builder
      },
      single: () => {
        mode = 'single'
        return builder
      },
      then: (
        resolve: (value: unknown) => void,
        reject?: (reason?: unknown) => void
      ) => {
        try {
          resolve(run(table, filters, mode))
        } catch (error) {
          if (reject) reject(error)
          else throw error
        }
      }
    }
    return builder
  }

  return {
    supabase: {
      from: (table: string) => makeBuilder(table),
      rpc: async (fn: string, args?: any) => {
        if (fn === 'get_category_rollovers') {
          state.rolloverCalls.push(args)
          if (state.rolloverError) {
            return { data: null, error: state.rolloverError }
          }
          return { data: state.rolloverRows, error: null }
        }
        return { data: [], error: null }
      }
    }
  }
})

const household = {
  id: 'h1',
  name: '家',
  owner_id: 'u1',
  currency: 'CNY',
  cycle_start_day: 1,
  annual_start_month: 1,
  annual_start_day: 1,
  category_rollover_enabled: true
}
const anchor = date(2026, 12, 15)

beforeEach(() => {
  state.rolloverRows = []
  state.rolloverError = null
  state.rolloverCalls = []
  state.transactionQueries = []
  state.monthRows = [
    { id: 'tx-dec', occurred_on: '2026-12-05', amount_cents: 5000 }
  ]
  state.yearRows = [
    { id: 'tx-jan', occurred_on: '2026-01-10', amount_cents: 10000 },
    {
      id: 'tx-feb-refund',
      occurred_on: '2026-02-10',
      amount_cents: 2000,
      type: 'refund'
    },
    { id: 'tx-nov?', occurred_on: '2026-12-05', amount_cents: 5000 },
    {
      id: 'tx-income',
      occurred_on: '2026-03-10',
      amount_cents: 99999,
      type: 'income'
    }
  ]
})

describe('category rollover RPC with local fallback', () => {
  it('uses get_category_rollovers and fetches only the selected month transactions', async () => {
    state.rolloverRows = [
      {
        category_id: 'c1',
        carryover_cents: 30000,
        monthly_available_cents: 130000,
        annual_budget_cents: 1200000,
        annual_spent_cents: 170000,
        annual_remaining_cents: 1030000,
        months_elapsed: 11,
        last_month_balance_cents: 20000
      }
    ]

    const result = await loadMonth(household, anchor, { includeAnnual: false })

    expect(state.rolloverCalls).toEqual([
      { p_household_id: 'h1', p_anchor: '2026-12-15' }
    ])
    expect(result.rollovers.c1).toEqual({
      carryoverCents: 30000,
      monthlyAvailableCents: 130000,
      annualBudgetCents: 1200000,
      annualSpentCents: 170000,
      annualRemainingCents: 1030000,
      monthsElapsed: 11,
      lastMonthBalanceCents: 20000
    })
    expect(result.transactions.map((row) => row.id)).toEqual(['tx-dec'])
    expect(state.transactionQueries).toEqual([
      { gte: '2026-12-01', lt: '2027-01-01' }
    ])
  })

  it('falls back to local computeRollovers when the RPC errors', async () => {
    state.rolloverError = {
      code: 'PGRST202',
      message: 'Could not find function'
    }

    const result = await loadMonth(household, anchor, { includeAnnual: false })

    expect(result.rollovers.c1).toMatchObject({
      monthsElapsed: 11,
      carryoverCents: 11 * 100000 - 8000,
      monthlyAvailableCents: 100000 + (11 * 100000 - 8000),
      lastMonthBalanceCents: 100000,
      annualBudgetCents: 1200000,
      // Jan expense 10000 - Feb refund 2000 + Dec expense 5000 = 13000;
      // the income row is ignored.
      annualSpentCents: 13000,
      annualRemainingCents: 1200000 - 13000
    })
    expect(result.transactions.map((row) => row.id)).toEqual(['tx-dec'])
    expect(state.transactionQueries).toEqual([
      { gte: '2026-12-01', lt: '2027-01-01' },
      { gte: '2026-01-01', lt: '2027-01-01' }
    ])
  })

  it('falls back when the RPC returns empty for a snapshot with category budgets', async () => {
    state.rolloverRows = []

    const result = await loadMonth(household, anchor, { includeAnnual: false })

    expect(result.rollovers.c1.carryoverCents).toBe(11 * 100000 - 8000)
    expect(state.transactionQueries).toHaveLength(2)
  })
})
