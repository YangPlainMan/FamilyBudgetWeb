import { describe, expect, it } from 'vitest'
import {
  annualPeriod,
  defaultSettings,
  monthlyPeriod,
  type Budget,
  type BudgetCycleSettings,
  type BudgetPeriodSnapshot,
  type BudgetPlan
} from '../budget'
import { computeRollovers } from '../data'
import { date, makeTransaction } from './fixtures'

/**
 * Focused behavior tests designed with the rattle-on test-design workflow.
 * Expected values are derived from docs/USER_GUIDE.md and CHANGELOG.md
 * (2026-12-14 / 2026-12-24 rollover rules), not read back from the code.
 *
 * | Behavior at risk | Sequence | Expected | Wrong behavior exposed |
 * | --- | --- | --- | --- |
 * | Documented annual rollover | Jan 1500, Feb-Nov 1800 each, open Dec | carry 300, available 2100, annual spent 19500 / budget 21600 | off-by-one month or missing baseline |
 * | Previous-month overspend | Base 1000, Jan spent 1200, open Feb | carry -200, available 800, lastMonth -200 | negative carryover clamped or ignored |
 * | Month/year boundaries + refunds | Plan from Feb; Jan/Feb/Mar/Apr edge rows + current refund | only [plan start, period end) counts in annual; current refund not in carry | inclusive end date, wrong month bucket |
 * | Plan starts in selected month | Plan effective Mar 1, open Mar | elapsed 0, carry 0, lastMonth null, Feb rows ignored | counting pre-plan months as savings |
 * | Custom billing-cycle start day | monthlyStartDay 15, open Nov 15-Dec 15 | period boundary rows split correctly | using calendar months instead of cycle |
 */
describe('category rollover behavior (rattle-on design)', () => {
  const CATEGORY_ID = '33333333-3333-4333-8333-333333333333'
  const CATEGORY = '在家做饭'
  const settings = defaultSettings

  const setup = (
    anchor: ReturnType<typeof date>,
    effectiveFrom: ReturnType<typeof date>,
    amountCents: number,
    cycleSettings: BudgetCycleSettings = settings
  ) => {
    const monthPeriod = monthlyPeriod(anchor, cycleSettings)
    const year = annualPeriod(anchor, cycleSettings)
    const budget: Budget = {
      id: 'budget-1',
      scope: 'monthlyCategory',
      period: monthPeriod,
      category: CATEGORY,
      categoryId: CATEGORY_ID,
      amountCents
    }
    const plan: BudgetPlan = {
      id: 'plan-1',
      scope: 'monthlyCategory',
      category: CATEGORY,
      categoryId: CATEGORY_ID,
      amountCents,
      effectiveFrom,
      active: true
    }
    const snapshot: BudgetPeriodSnapshot = {
      period: monthPeriod,
      budgets: [budget]
    }
    return { snapshot, plans: [plan], year, cycleSettings }
  }

  it('matches the documented example: Jan 1500, Feb-Nov 1800, open Dec with base 1800', () => {
    const { snapshot, plans, year } = setup(
      date(2026, 12, 15),
      date(2026, 1, 1),
      180_000
    )
    const transactions = [
      makeTransaction({
        type: 'expense',
        amountCents: 150_000,
        category: CATEGORY,
        categoryId: CATEGORY_ID,
        occurredOn: date(2026, 1, 10)
      })
    ]
    for (let month = 2; month <= 11; month += 1) {
      transactions.push(
        makeTransaction({
          type: 'expense',
          amountCents: 180_000,
          category: CATEGORY,
          categoryId: CATEGORY_ID,
          occurredOn: date(2026, month, 10)
        })
      )
    }

    const rollover = computeRollovers(
      snapshot,
      plans,
      transactions,
      settings,
      year
    )[CATEGORY_ID]

    expect(rollover).toMatchObject({
      monthsElapsed: 11,
      carryoverCents: 30_000,
      monthlyAvailableCents: 210_000,
      annualBudgetCents: 2_160_000,
      annualSpentCents: 1_950_000,
      annualRemainingCents: 210_000,
      lastMonthBalanceCents: 0
    })
  })

  it('lets a previous-month overspend reduce this month available below the base', () => {
    const { snapshot, plans, year } = setup(
      date(2026, 2, 15),
      date(2026, 1, 1),
      100_000
    )
    const transactions = [
      makeTransaction({
        type: 'expense',
        amountCents: 120_000,
        category: CATEGORY,
        categoryId: CATEGORY_ID,
        occurredOn: date(2026, 1, 12)
      })
    ]

    const rollover = computeRollovers(
      snapshot,
      plans,
      transactions,
      settings,
      year
    )[CATEGORY_ID]

    expect(rollover).toMatchObject({
      monthsElapsed: 1,
      carryoverCents: -20_000,
      monthlyAvailableCents: 80_000,
      lastMonthBalanceCents: -20_000,
      annualBudgetCents: 1_200_000,
      annualSpentCents: 120_000,
      annualRemainingCents: 1_080_000
    })
  })

  it('counts only rows in [plan start, period end) for the year and keeps current-month refunds out of carryover', () => {
    const { snapshot, plans, year } = setup(
      date(2026, 3, 15),
      date(2026, 2, 1),
      100_000
    )
    const tx = (
      type: 'expense' | 'refund' | 'income' | 'transfer',
      amountCents: number,
      occurredOn: ReturnType<typeof date>
    ) =>
      makeTransaction({
        type,
        amountCents,
        category: CATEGORY,
        categoryId: CATEGORY_ID,
        occurredOn
      })
    const transactions = [
      // Before plan start: must not count anywhere.
      tx('expense', 5_000, date(2026, 1, 15)),
      // Previous month: counts in yearly spent and last-month balance.
      tx('expense', 30_000, date(2026, 2, 28)),
      // Current month refund: reduces yearly spent only.
      tx('refund', 10_000, date(2026, 3, 1)),
      tx('expense', 25_000, date(2026, 3, 31)),
      // Period end is exclusive in the budget period.
      tx('expense', 9_000, date(2026, 4, 1)),
      // Non-expense-side rows are ignored everywhere.
      tx('income', 50_000, date(2026, 3, 5)),
      tx('transfer', 20_000, date(2026, 3, 6))
    ]

    const rollover = computeRollovers(
      snapshot,
      plans,
      transactions,
      settings,
      year
    )[CATEGORY_ID]

    expect(rollover).toMatchObject({
      monthsElapsed: 1,
      carryoverCents: 70_000,
      monthlyAvailableCents: 170_000,
      lastMonthBalanceCents: 70_000,
      // Feb 2026 start leaves 11 budget months in calendar year 2026.
      annualBudgetCents: 1_100_000,
      annualSpentCents: 45_000,
      annualRemainingCents: 1_055_000
    })
  })

  it('does not treat a plan starting in the selected month as accumulated savings', () => {
    const { snapshot, plans, year } = setup(
      date(2026, 3, 15),
      date(2026, 3, 1),
      100_000
    )
    const transactions = [
      makeTransaction({
        type: 'expense',
        amountCents: 50_000,
        category: CATEGORY,
        categoryId: CATEGORY_ID,
        occurredOn: date(2026, 2, 10)
      }),
      makeTransaction({
        type: 'expense',
        amountCents: 20_000,
        category: CATEGORY,
        categoryId: CATEGORY_ID,
        occurredOn: date(2026, 3, 10)
      })
    ]

    const rollover = computeRollovers(
      snapshot,
      plans,
      transactions,
      settings,
      year
    )[CATEGORY_ID]

    expect(rollover).toMatchObject({
      monthsElapsed: 0,
      carryoverCents: 0,
      monthlyAvailableCents: 100_000,
      lastMonthBalanceCents: null,
      annualBudgetCents: 1_000_000,
      annualSpentCents: 20_000,
      annualRemainingCents: 980_000
    })
  })

  it('starts a mid-cycle plan from the next cycle boundary, not the containing cycle', () => {
    const cycleSettings: BudgetCycleSettings = {
      monthlyStartDay: 15,
      annualStartMonth: 1,
      annualStartDay: 1
    }
    // Plan effective Jan 1; with cycle start day 15 the first active period is
    // Jan 15 - Feb 15 (selectedPlans), so Dec 15 - Jan 15 must not count.
    const { snapshot, plans, year } = setup(
      date(2026, 3, 20),
      date(2026, 1, 1),
      100_000,
      cycleSettings
    )
    expect(snapshot.period).toMatchObject({
      start: date(2026, 3, 15),
      end: date(2026, 4, 15)
    })
    const tx = (amountCents: number, occurredOn: ReturnType<typeof date>) =>
      makeTransaction({
        type: 'expense',
        amountCents,
        category: CATEGORY,
        categoryId: CATEGORY_ID,
        occurredOn
      })
    const transactions = [
      tx(5_000, date(2025, 12, 20)), // containing cycle before effectiveFrom
      tx(6_000, date(2026, 1, 10)), // same cycle, still before first active period
      tx(10_000, date(2026, 1, 20)), // first active period
      tx(20_000, date(2026, 2, 20)), // previous period
      tx(5_000, date(2026, 3, 16)), // selected period start
      tx(7_000, date(2026, 4, 15)) // selected period end (exclusive)
    ]

    const rollover = computeRollovers(
      snapshot,
      plans,
      transactions,
      cycleSettings,
      year
    )[CATEGORY_ID]

    expect(rollover).toMatchObject({
      monthsElapsed: 2,
      carryoverCents: 2 * 100_000 - (10_000 + 20_000),
      monthlyAvailableCents: 100_000 + (2 * 100_000 - 30_000),
      lastMonthBalanceCents: 100_000 - 20_000,
      annualBudgetCents: 1_200_000,
      annualSpentCents: 10_000 + 20_000 + 5_000,
      annualRemainingCents: 1_200_000 - 35_000
    })
  })

  it('respects a custom monthly cycle start day when splitting previous/current periods', () => {
    const cycleSettings: BudgetCycleSettings = {
      monthlyStartDay: 15,
      annualStartMonth: 1,
      annualStartDay: 1
    }
    // Anchor Dec 10 with cycle start day 15 => selected period Nov 15 - Dec 15.
    const { snapshot, plans, year } = setup(
      date(2026, 12, 10),
      date(2026, 1, 15),
      100_000,
      cycleSettings
    )
    expect(snapshot.period).toMatchObject({
      start: date(2026, 11, 15),
      end: date(2026, 12, 15)
    })
    const tx = (amountCents: number, occurredOn: ReturnType<typeof date>) =>
      makeTransaction({
        type: 'expense',
        amountCents,
        category: CATEGORY,
        categoryId: CATEGORY_ID,
        occurredOn
      })
    const transactions = [
      tx(10_000, date(2026, 1, 14)), // before plan start
      tx(5_000, date(2026, 1, 15)), // first plan month
      tx(6_000, date(2026, 10, 14)), // older month, not previous period
      tx(7_000, date(2026, 10, 15)), // previous period start
      tx(8_000, date(2026, 11, 14)), // previous period end - 1
      tx(4_000, date(2026, 11, 15)), // selected period start
      tx(3_000, date(2026, 12, 15)) // selected period end (exclusive)
    ]

    const rollover = computeRollovers(
      snapshot,
      plans,
      transactions,
      cycleSettings,
      year
    )[CATEGORY_ID]

    expect(rollover).toMatchObject({
      monthsElapsed: 10,
      carryoverCents: 10 * 100_000 - (5_000 + 6_000 + 7_000 + 8_000),
      monthlyAvailableCents: 100_000 + (10 * 100_000 - 26_000),
      lastMonthBalanceCents: 100_000 - (7_000 + 8_000),
      annualBudgetCents: 1_200_000,
      annualSpentCents: 5_000 + 6_000 + 7_000 + 8_000 + 4_000,
      annualRemainingCents: 1_200_000 - 30_000
    })
  })
})
