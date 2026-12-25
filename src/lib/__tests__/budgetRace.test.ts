import { describe, expect, it, vi } from 'vitest'
import { loadMonth } from '../data'
import { date } from './fixtures'

const state = vi.hoisted(() => ({ annualInsertAttempts: 0 }))

vi.mock('../supabase', () => {
  type EqMap = Record<string, unknown>

  const run = (
    table: string,
    operation: 'select' | 'insert' | 'upsert',
    eqs: EqMap
  ): { data: unknown; error: unknown } => {
    if (
      table === 'categories' ||
      table === 'tags' ||
      table === 'transactions' ||
      table === 'recurring_rules' ||
      table === 'recurring_occurrences' ||
      table === 'activities'
    ) {
      return { data: [], error: null }
    }
    if (table === 'budget_plans') {
      return {
        data: [
          {
            id: 'plan-m',
            scope: 'monthly_total',
            category_id: null,
            amount_cents: 300000,
            effective_from: '2026-12-01',
            active: true
          },
          {
            id: 'plan-a',
            scope: 'annual_total',
            category_id: null,
            amount_cents: 3600000,
            effective_from: '2026-01-01',
            active: true
          }
        ],
        error: null
      }
    }
    if (table === 'budget_periods') {
      if (operation === 'upsert') {
        return { data: { id: 'p-annual' }, error: null }
      }
      if (eqs.kind === 'monthly') {
        return {
          data: {
            id: 'p-monthly',
            start_date: '2026-12-01',
            end_date: '2027-01-01',
            budget_instances: [
              {
                id: 'bi-monthly',
                scope: 'monthly_total',
                category_id: null,
                amount_cents: 300000,
                source_plan_id: 'plan-m'
              }
            ]
          },
          error: null
        }
      }
      return { data: null, error: null }
    }
    if (table === 'budget_instances') {
      if (operation === 'insert') {
        state.annualInsertAttempts += 1
        return {
          data: null,
          error: {
            code: '23505',
            message: 'duplicate key value violates unique constraint'
          }
        }
      }
      if (eqs.period_id === 'p-monthly') {
        return {
          data: [
            {
              id: 'bi-monthly',
              scope: 'monthly_total',
              category_id: null,
              amount_cents: 300000,
              source_plan_id: 'plan-m'
            }
          ],
          error: null
        }
      }
      if (eqs.period_id === 'p-annual') {
        return {
          data: [
            {
              id: 'bi-annual-existing',
              scope: 'annual_total',
              category_id: null,
              amount_cents: 3600000,
              source_plan_id: 'plan-a'
            }
          ],
          error: null
        }
      }
      return { data: [], error: null }
    }
    return { data: [], error: null }
  }

  const makeBuilder = (table: string) => {
    let operation: 'select' | 'insert' | 'upsert' = 'select'
    const eqs: EqMap = {}
    const builder: any = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        eqs[column] = value
        return builder
      },
      is: () => builder,
      gte: () => builder,
      lt: () => builder,
      order: () => builder,
      range: () => builder,
      maybeSingle: () => builder,
      single: () => builder,
      insert: () => {
        operation = 'insert'
        return builder
      },
      upsert: () => {
        operation = 'upsert'
        return builder
      },
      then: (
        resolve: (value: { data: unknown; error: unknown }) => void,
        reject?: (reason?: unknown) => void
      ) => {
        try {
          resolve(run(table, operation, eqs))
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
      rpc: async () => ({ data: [], error: null })
    }
  }
})

describe('budget snapshot creation race', () => {
  it('re-reads an existing snapshot when a concurrent insert hits a unique violation', async () => {
    state.annualInsertAttempts = 0
    const result = await loadMonth(
      {
        id: 'h1',
        name: '家',
        owner_id: 'u1',
        currency: 'CNY',
        cycle_start_day: 1,
        annual_start_month: 1,
        annual_start_day: 1
      },
      date(2026, 12, 15),
      { includeAnnual: true }
    )
    expect(state.annualInsertAttempts).toBe(1)
    expect(result.monthly?.budgets.map((budget) => budget.id)).toEqual([
      'bi-monthly'
    ])
    expect(result.annual?.budgets.map((budget) => budget.id)).toEqual([
      'bi-annual-existing'
    ])
  })
})
