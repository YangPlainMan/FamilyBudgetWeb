import { describe, expect, it } from 'vitest'
import {
  activityProgress,
  excludeActivityTransactions,
  isInActivity,
  type Activity
} from '../activityBudget'
import { makeTag, makeTransaction } from './fixtures'
import { date } from './fixtures'

const tag = makeTag({ id: 'tag-cny', name: '春节回家' })
const otherTag = makeTag({ id: 'tag-other', name: '其他' })
const activity = (input: Partial<Activity> = {}): Activity => ({
  id: 'a1',
  household_id: 'h1',
  name: '2027 春节回家',
  budgetCents: 300000,
  tagId: tag.id,
  startDate: date(2027, 1, 20),
  endDate: date(2027, 2, 20),
  includeInDailyBudget: false,
  archivedAt: null,
  spentCents: 180000,
  ...input
})

const tx = (id: string, day: number, tags: (typeof tag)[] = [tag]) =>
  makeTransaction({
    id,
    type: 'expense',
    amountCents: 10000,
    category: '长途出行',
    occurredOn: date(2027, 1, day),
    tags
  })

describe('activity budgets (independent mode)', () => {
  it('matches tagged transactions inside the activity date range', () => {
    const rule = activity()
    expect(isInActivity(rule, tx('in', 25))).toBe(true)
    expect(isInActivity(rule, tx('before', 10))).toBe(false)
    expect(
      isInActivity(
        rule,
        tx('after', 25) && { ...tx('after', 25), occurredOn: date(2027, 2, 21) }
      )
    ).toBe(false)
    expect(isInActivity(rule, tx('untagged', 25, [otherTag]))).toBe(false)
  })

  it('excludes independent activity transactions from daily budget calculations', () => {
    const transactions = [tx('event', 25), tx('normal', 25, [otherTag])]
    const result = excludeActivityTransactions(transactions, [activity()])
    expect(result.map((item) => item.id)).toEqual(['normal'])
  })

  it('keeps activity transactions when includeInDailyBudget is enabled or dates do not overlap', () => {
    const transactions = [tx('event', 25), tx('normal', 25, [otherTag])]
    expect(
      excludeActivityTransactions(transactions, [
        activity({ includeInDailyBudget: true })
      ]).map((item) => item.id)
    ).toEqual(['event', 'normal'])

    expect(
      excludeActivityTransactions(
        [tx('march', 25)],
        [activity({ startDate: date(2027, 3, 1), endDate: date(2027, 3, 10) })]
      ).map((item) => item.id)
    ).toEqual(['march'])
  })

  it('computes progress, remaining and overspend', () => {
    expect(activityProgress(activity())).toEqual({
      spentCents: 180000,
      remainingCents: 120000,
      ratio: 0.6,
      overspentCents: 0
    })
    const over = activityProgress(activity({ spentCents: 350000 }))
    expect(over.remainingCents).toBe(-50000)
    expect(over.overspentCents).toBe(50000)
    expect(over.ratio).toBe(1)
  })
})
