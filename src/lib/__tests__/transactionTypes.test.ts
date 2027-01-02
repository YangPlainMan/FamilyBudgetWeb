import { describe, expect, it } from 'vitest'
import { transactionTypeOptions } from '../budget'

describe('transaction type options', () => {
  it('offers expense, income, refund and transfer for new and edit forms', () => {
    expect(transactionTypeOptions).toEqual([
      { value: 'expense', label: '支出' },
      { value: 'income', label: '收入' },
      { value: 'refund', label: '退款' },
      { value: 'transfer', label: '转账' }
    ])
  })
})
