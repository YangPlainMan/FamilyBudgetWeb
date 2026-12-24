import { describe, expect, it } from 'vitest'
import {
  annualPeriod,
  previousMonthlyPeriod,
  defaultSettings,
  monthlyPeriod,
  type Budget,
  type BudgetPeriod,
  type BudgetPeriodSnapshot,
  type BudgetPlan,
  type BudgetCycleSettings,
  type TransactionRecord
} from '../budget'
import { canonicalId, expenseCategories } from '../categories'
import { compareDates } from '../date'
import { computeRollovers, type CategoryRollover } from '../data'
import { date, makeTransaction } from './fixtures'

const settings: BudgetCycleSettings = defaultSettings
const yearPeriod = annualPeriod(date(2026, 12, 15), settings)
const monthPeriod = monthlyPeriod(date(2026, 12, 15), settings)
const categoryIds = expenseCategories.slice(0, 8).map((category) => category.id)

const budgets: Budget[] = categoryIds.map((category, index) => ({
  id: `budget-${index}`,
  scope: 'monthlyCategory',
  period: monthPeriod,
  category,
  amountCents: 100_000
}))

const monthly: BudgetPeriodSnapshot = { period: monthPeriod, budgets }

const plans: BudgetPlan[] = categoryIds.map((category, index) => ({
  id: `plan-${index}`,
  scope: 'monthlyCategory',
  category,
  amountCents: 100_000,
  effectiveFrom: date(2026, 1, 1),
  active: true
}))

const buildAnnualTransactions = (): TransactionRecord[] => {
  const rows: TransactionRecord[] = []
  for (let index = 0; index < 500; index += 1) {
    const month = 1 + (index % 12)
    const day = 1 + (index % 28)
    const category = categoryIds[index % categoryIds.length]
    const type =
      index % 7 === 0
        ? 'refund'
        : index % 11 === 0
          ? 'income'
          : index % 13 === 0
            ? 'transfer'
            : 'expense'
    rows.push(
      makeTransaction({
        type,
        amountCents: 100 + (index % 90),
        category,
        occurredOn: date(2026, month, day)
      })
    )
  }
  return rows
}

/**
 * Reference implementation copied from the previous per-category full scan.
 * The indexed implementation must produce exactly the same record.
 */
const referenceRollovers = (
  snapshot: BudgetPeriodSnapshot | null,
  planList: BudgetPlan[],
  yearTransactions: TransactionRecord[],
  cycleSettings: BudgetCycleSettings,
  annualRange: BudgetPeriod
): Record<string, CategoryRollover> => {
  const result: Record<string, CategoryRollover> = {}
  if (!snapshot) return result
  const period = snapshot.period
  const previousPeriod = previousMonthlyPeriod(period, cycleSettings)

  const planStarts = new Map<string, typeof annualRange.start>()
  for (const plan of planList) {
    if (
      plan.scope !== 'monthlyCategory' ||
      !plan.category ||
      plan.amountCents <= 0
    ) {
      continue
    }
    const key = canonicalId(plan.category)
    const existing = planStarts.get(key)
    if (!existing || compareDates(plan.effectiveFrom, existing) < 0) {
      planStarts.set(key, plan.effectiveFrom)
    }
  }

  for (const budget of snapshot.budgets) {
    if (budget.scope !== 'monthlyCategory' || !budget.category) continue
    const key = canonicalId(budget.category)
    const planStart = planStarts.get(key)
    const startDate =
      planStart && compareDates(planStart, annualRange.start) > 0
        ? planStart
        : annualRange.start
    const startPeriod = monthlyPeriod(startDate, cycleSettings)
    if (compareDates(startPeriod.start, period.end) >= 0) continue

    const monthsElapsed = Math.max(
      0,
      (period.start.year - startPeriod.start.year) * 12 +
        (period.start.month - startPeriod.start.month)
    )
    const startOffset = Math.max(
      0,
      (startPeriod.start.year - annualRange.start.year) * 12 +
        (startPeriod.start.month - annualRange.start.month)
    )
    const monthsInYear = Math.max(0, 12 - startOffset)

    let spentBefore = 0
    let annualSpent = 0
    let lastMonthSpent = 0
    const hasPreviousMonth =
      monthsElapsed > 0 &&
      compareDates(startPeriod.start, previousPeriod.start) <= 0
    for (const transaction of yearTransactions) {
      if (transaction.type !== 'expense' && transaction.type !== 'refund') {
        continue
      }
      if (canonicalId(transaction.category) !== key) continue
      if (compareDates(transaction.occurredOn, startPeriod.start) < 0) continue
      const signed =
        transaction.type === 'refund'
          ? -transaction.amountCents
          : transaction.amountCents
      if (compareDates(transaction.occurredOn, period.start) < 0) {
        spentBefore += signed
        if (
          hasPreviousMonth &&
          compareDates(transaction.occurredOn, previousPeriod.start) >= 0
        ) {
          lastMonthSpent += signed
        }
      }
      if (compareDates(transaction.occurredOn, period.end) < 0) {
        annualSpent += signed
      }
    }

    const annualBudgetCents = budget.amountCents * monthsInYear
    const carryoverCents = monthsElapsed * budget.amountCents - spentBefore
    result[key] = {
      carryoverCents,
      monthlyAvailableCents: budget.amountCents + carryoverCents,
      annualBudgetCents,
      annualSpentCents: annualSpent,
      annualRemainingCents: annualBudgetCents - annualSpent,
      monthsElapsed,
      lastMonthBalanceCents: hasPreviousMonth
        ? budget.amountCents - lastMonthSpent
        : null
    }
  }

  return result
}

describe('category rollover pre-indexing', () => {
  it('matches the previous full-scan result for 8 categories and 500 rows', () => {
    const yearTransactions = buildAnnualTransactions()
    const expected = referenceRollovers(
      monthly,
      plans,
      yearTransactions,
      settings,
      yearPeriod
    )
    const actual = computeRollovers(
      monthly,
      plans,
      yearTransactions,
      settings,
      yearPeriod
    )

    expect(Object.keys(actual)).toHaveLength(8)
    expect(actual).toEqual(expected)
  })

  it('returns no rollovers without a monthly snapshot', () => {
    expect(
      computeRollovers(
        null,
        plans,
        buildAnnualTransactions(),
        settings,
        yearPeriod
      )
    ).toEqual({})
  })

  it('keeps refunds negative and ignores income/transfer rows', () => {
    const yearTransactions = [
      makeTransaction({
        type: 'expense',
        amountCents: 1000,
        category: 'Dining',
        occurredOn: date(2026, 3, 10)
      }),
      makeTransaction({
        type: 'refund',
        amountCents: 400,
        category: 'Dining',
        occurredOn: date(2026, 4, 10)
      }),
      makeTransaction({
        type: 'income',
        amountCents: 50_000,
        category: 'Dining',
        occurredOn: date(2026, 5, 10)
      }),
      makeTransaction({
        type: 'transfer',
        amountCents: 60_000,
        category: 'Dining',
        occurredOn: date(2026, 6, 10)
      })
    ]
    const rollovers = computeRollovers(
      monthly,
      plans,
      yearTransactions,
      settings,
      yearPeriod
    )
    const dining = rollovers.Dining
    // Jan-Nov: 11 × 100000 baseline, less 600 net spent before December.
    expect(dining.carryoverCents).toBe(11 * 100_000 - 600)
    expect(dining.annualSpentCents).toBe(600)
  })
})
