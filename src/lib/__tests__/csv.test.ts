import { describe, expect, it } from 'vitest'
import {
  archiveFromCSVFiles,
  parseCSV,
  transactionsToExternalCsv
} from '../csv'
import { date } from './fixtures'

const exported = transactionsToExternalCsv([
  {
    occurredAt: '2026-12-01T08:00:00Z',
    occurredOn: date(2026, 12, 1),
    type: 'expense',
    amountCents: 1234,
    category: 'Dining',
    note: '午餐'
  },
  {
    occurredAt: '2026-12-02T08:00:00Z',
    occurredOn: date(2026, 12, 2),
    type: 'income',
    amountCents: 5000,
    category: 'Salary',
    note: '工资'
  },
  {
    occurredAt: '2026-12-03T08:00:00Z',
    occurredOn: date(2026, 12, 3),
    type: 'refund',
    amountCents: 3000,
    category: 'Dining',
    note: '退款'
  },
  {
    occurredAt: '2026-12-04T08:00:00Z',
    occurredOn: date(2026, 12, 4),
    type: 'transfer',
    amountCents: 2000,
    category: 'Others',
    note: '转账'
  }
])

describe('CSV refund/transfer convention', () => {
  it('exports each type in the documented direction', () => {
    const rows = parseCSV(exported)
    expect(rows[0]).toEqual([
      'Date',
      'Income Or Expenditure',
      'Amount',
      'Type',
      'Remarks'
    ])
    expect(rows[1]).toEqual([
      '2026-12-01',
      'Expenditure',
      '12.34',
      'Dining',
      '午餐'
    ])
    expect(rows[2]).toEqual(['2026-12-02', 'Income', '50.00', 'Salary', '工资'])
    expect(rows[3]).toEqual([
      '2026-12-03',
      'Expenditure',
      '-30.00',
      'Dining',
      '退款'
    ])
    expect(rows[4]).toEqual([
      '2026-12-04',
      'Transfer',
      '20.00',
      'Others',
      '转账'
    ])
  })

  it('round-trips expense/income/refund/transfer without changing semantics', async () => {
    const archive = await archiveFromCSVFiles([
      { name: 'export.csv', text: exported }
    ])
    expect(archive.transactions).toHaveLength(4)

    const byType = (type: string) =>
      archive.transactions.find(
        (transaction: { type: string }) => transaction.type === type
      )

    expect(byType('expense')).toMatchObject({
      type: 'expense',
      amountCents: 1234,
      category: 'Dining',
      note: '午餐'
    })
    expect(byType('income')).toMatchObject({
      type: 'income',
      amountCents: 5000,
      category: 'Salary',
      note: '工资'
    })
    expect(byType('refund')).toMatchObject({
      type: 'refund',
      amountCents: 3000,
      category: 'Dining',
      note: '退款'
    })
    expect(byType('transfer')).toMatchObject({
      type: 'transfer',
      amountCents: 2000,
      category: 'Others',
      note: '转账'
    })
  })

  it('generates stable IDs so importing the same file dedupes', async () => {
    const first = await archiveFromCSVFiles([
      { name: 'export.csv', text: exported }
    ])
    const second = await archiveFromCSVFiles([
      { name: 'export.csv', text: exported }
    ])
    expect(
      first.transactions.map((transaction: { id: string }) => transaction.id)
    ).toEqual(
      second.transactions.map((transaction: { id: string }) => transaction.id)
    )
    expect(
      new Set(
        first.transactions.map((transaction: { id: string }) => transaction.id)
      ).size
    ).toBe(4)
  })

  it('imports variable-width legacy dates and rejects impossible ones', async () => {
    const text =
      'Date,Income Or Expenditure,Amount,Type,Remarks\r\n' +
      '2026-1-1,Expenditure,1.00,Dining,legacy\r\n' +
      '2026-2-30,Expenditure,2.00,Dining,invalid\r\n'
    const archive = await archiveFromCSVFiles([{ name: 'legacy.csv', text }])
    expect(archive.transactions).toHaveLength(1)
    expect(archive.transactions[0]).toMatchObject({
      occurredOn: { year: 2026, month: 1, day: 1 },
      amountCents: 100
    })
  })

  it('normalizes malformed time text without aborting the file', async () => {
    const text =
      'Date,Income Or Expenditure,Amount,Type,Remarks\r\n' +
      '2026-1-1 8:00,Expenditure,1.00,Dining,single-digit hour\r\n' +
      '2026-12-14T08:00:00Z+08:00,Expenditure,2.00,Dining,bad zone text\r\n' +
      '2026-1-2 09:30:45,Expenditure,3.00,Dining,valid time\r\n'
    const archive = await archiveFromCSVFiles([{ name: 'time.csv', text }])
    expect(archive.transactions).toHaveLength(3)
    expect(
      archive.transactions.map((transaction: any) => transaction.occurredAt)
    ).toEqual([
      '2026-01-01T00:00:00Z',
      '2026-12-13T16:00:00Z',
      '2026-01-02T01:30:45Z'
    ])
    expect(
      archive.transactions.map((transaction: any) => transaction.occurredOn)
    ).toEqual([
      { year: 2026, month: 1, day: 1 },
      { year: 2026, month: 12, day: 14 },
      { year: 2026, month: 1, day: 2 }
    ])
  })

  it('skips leading-zero-year rows without aborting the file', async () => {
    const text =
      'Date,Income Or Expenditure,Amount,Type,Remarks\r\n' +
      '0202-01-01,Expenditure,1.00,Dining,leading-zero year\r\n' +
      '0001-01-01,Expenditure,2.00,Dining,leading-zero year\r\n' +
      '2026-1-2,Expenditure,3.00,Dining,valid row\r\n'
    const archive = await archiveFromCSVFiles([{ name: 'years.csv', text }])
    expect(archive.transactions).toHaveLength(1)
    expect(archive.transactions[0]).toMatchObject({
      occurredOn: { year: 2026, month: 1, day: 2 },
      amountCents: 300
    })
  })

  it('maps a negative Expenditure row to refund and leaves positives alone', async () => {
    const text =
      '﻿Date,Income Or Expenditure,Amount,Type,Remarks\r\n' +
      '2026-12-05,Expenditure,-8.88,Dining,退款\r\n' +
      '2026-12-06,Expenditure,10.00,Dining,午餐\r\n' +
      '2026-12-07,Income,20.00,Salary,工资\r\n'
    const archive = await archiveFromCSVFiles([{ name: 'in.csv', text }])
    expect(archive.transactions).toHaveLength(3)
    expect(archive.transactions[0]).toMatchObject({
      type: 'refund',
      amountCents: 888
    })
    expect(archive.transactions[1]).toMatchObject({
      type: 'expense',
      amountCents: 1000
    })
    expect(archive.transactions[2]).toMatchObject({
      type: 'income',
      amountCents: 2000
    })
  })

  it('exports an optional Tags column and round-trips tag names', async () => {
    const csv = transactionsToExternalCsv([
      {
        occurredAt: '2026-12-01T08:00:00Z',
        occurredOn: date(2026, 12, 1),
        type: 'expense',
        amountCents: 1234,
        category: 'Dining',
        note: '午餐',
        tags: ['社交', '报销']
      },
      {
        occurredAt: '2026-12-02T08:00:00Z',
        occurredOn: date(2026, 12, 2),
        type: 'expense',
        amountCents: 500,
        category: 'Dining',
        note: '无标签'
      }
    ])
    const rows = parseCSV(csv)
    expect(rows[0]).toEqual([
      'Date',
      'Income Or Expenditure',
      'Amount',
      'Type',
      'Remarks',
      'Tags'
    ])
    expect(rows[1][5]).toBe('社交;报销')
    expect(rows[2][5]).toBe('')

    const archive = await archiveFromCSVFiles([
      { name: 'tagged.csv', text: csv }
    ])
    expect(archive.transactions).toHaveLength(2)
    const withTags = archive.transactions.find(
      (transaction: any) => transaction.note === '午餐'
    )
    const withoutTags = archive.transactions.find(
      (transaction: any) => transaction.note === '无标签'
    )
    expect(withTags.tags).toEqual(['社交', '报销'])
    expect(withoutTags.tags).toBeUndefined()
  })

  it('does not export Tags for income transactions', () => {
    const csv = transactionsToExternalCsv([
      {
        occurredAt: '2026-12-01T08:00:00Z',
        occurredOn: date(2026, 12, 1),
        type: 'income',
        amountCents: 500000,
        category: 'Salary',
        note: '工资',
        tags: ['旅游']
      },
      {
        occurredAt: '2026-12-02T08:00:00Z',
        occurredOn: date(2026, 12, 2),
        type: 'expense',
        amountCents: 2000,
        category: 'Dining',
        note: '午餐',
        tags: ['旅游']
      }
    ])
    const rows = parseCSV(csv)
    expect(rows[0]).toEqual([
      'Date',
      'Income Or Expenditure',
      'Amount',
      'Type',
      'Remarks',
      'Tags'
    ])
    const incomeRow = rows.find((row) => row[1] === 'Income')
    const expenseRow = rows.find((row) => row[1] === 'Expenditure')
    expect(incomeRow?.[5]).toBe('')
    expect(expenseRow?.[5]).toBe('旅游')
  })

  it('neutralizes spreadsheet formula prefixes in user text cells only', () => {
    const dangerous = [
      '=SUM(A1:A2)',
      '+cmd|calc',
      '-1+1',
      '@SUM(1,2)',
      '\tx',
      '\rx'
    ]
    const csv = transactionsToExternalCsv(
      dangerous.map((note, index) => ({
        occurredAt: `2026-12-0${index + 1}T08:00:00Z`,
        occurredOn: date(2026, 12, index + 1),
        type: 'expense',
        amountCents: 1234,
        category: '=Danger',
        note,
        tags: ['@tag']
      }))
    )
    const rows = parseCSV(csv)
    expect(rows[0]).toEqual([
      'Date',
      'Income Or Expenditure',
      'Amount',
      'Type',
      'Remarks',
      'Tags'
    ])
    for (let index = 0; index < dangerous.length; index += 1) {
      const row = rows[index + 1]
      // Amount is app-generated numeric data: never prefixed.
      expect(row[2]).toBe('12.34')
      expect(row[3]).toBe("'=Danger")
      expect(row[4]).toBe(`'${dangerous[index]}`)
      expect(row[5]).toBe("'@tag")
    }
  })

  it('keeps negative refund amounts untouched while escaping text', () => {
    const csv = transactionsToExternalCsv([
      {
        occurredAt: '2026-12-03T08:00:00Z',
        occurredOn: date(2026, 12, 3),
        type: 'refund',
        amountCents: 3000,
        category: 'Dining',
        note: '-30'
      }
    ])
    const rows = parseCSV(csv)
    expect(rows[1]).toEqual([
      '2026-12-03',
      'Expenditure',
      '-30.00',
      'Dining',
      "'-30"
    ])
  })

  it('reads optional Tags from external CSV without corrupting untagged rows', async () => {
    const text =
      'Date,Income Or Expenditure,Amount,Type,Remarks,Tags\r\n' +
      '2026-12-05,Expenditure,8.88,Dining,午餐, 社交 ; ;旅行 ;社交\r\n' +
      '2026-12-06,Expenditure,10.00,Dining,无标签,\r\n'
    const archive = await archiveFromCSVFiles([{ name: 'in.csv', text }])
    expect(archive.transactions).toHaveLength(2)
    expect(archive.transactions[0]).toMatchObject({
      note: '午餐',
      tags: ['社交', '旅行']
    })
    expect(archive.transactions[1].tags).toBeUndefined()
  })
})

describe('CSV amount parsing precision and bounds', () => {
  it('parses signed yuan amounts with string math and skips bad rows', async () => {
    const text =
      'Date,Income Or Expenditure,Amount,Type,Remarks\r\n' +
      '2026-12-01,Expenditure,19.99,Dining,float edge\r\n' +
      '2026-12-02,Expenditure,-0.29,Dining,tiny refund\r\n' +
      '2026-12-03,Income,"+1,234.56",Salary,signed grouped\r\n' +
      '2026-12-04,Expenditure,10000000.00,Dining,over max\r\n' +
      '2026-12-05,Expenditure,1.234,Dining,too many decimals\r\n' +
      '2026-12-06,Expenditure,0.00,Dining,zero\r\n' +
      '2026-12-07,Expenditure,abc,Dining,not a number\r\n' +
      '2026-12-08,Expenditure,¥8.88,Dining,currency symbol\r\n'
    const archive = await archiveFromCSVFiles([{ name: 'amounts.csv', text }])
    expect(
      archive.transactions.map((transaction: any) => [
        transaction.type,
        transaction.amountCents
      ])
    ).toEqual([
      ['expense', 1999],
      ['refund', 29],
      ['income', 123456],
      ['expense', 888]
    ])
  })

  it('skips own CSV rows whose amount_cents is non-integer or out of range', async () => {
    const text =
      'id,occurred_at,occurred_on,type,amount_cents,category,note\r\n' +
      't1,2026-12-01T12:00:00Z,2026-12-01,expense,1999,Dining,ok\r\n' +
      't2,2026-12-02T12:00:00Z,2026-12-02,expense,1.5,Dining,decimal\r\n' +
      't3,2026-12-03T12:00:00Z,2026-12-03,expense,9999999999,Dining,overflow\r\n' +
      't4,2026-12-04T12:00:00Z,2026-12-04,expense,0,Dining,zero\r\n' +
      't5,2026-12-05T12:00:00Z,2026-12-05,expense,999999999,Dining,max\r\n'
    const archive = await archiveFromCSVFiles([{ name: 'own.csv', text }])
    expect(
      archive.transactions.map((transaction: any) => [
        transaction.id,
        transaction.amountCents
      ])
    ).toEqual([
      ['t1', 1999],
      ['t5', 999999999]
    ])
  })

  it('skips own plan and budget rows with invalid or out-of-range amount_cents', async () => {
    const plans =
      'id,scope,category,amount_cents,effective_from,active\r\n' +
      'p1,monthly_category,Dining,123456,2026-12-01,true\r\n' +
      'p2,monthly_category,Dining,1e3,2026-12-01,true\r\n' +
      'p3,monthly_category,Dining,1000000000,2026-12-01,true\r\n' +
      'p4,monthly_total,,0,2026-12-01,true\r\n'
    const planArchive = await archiveFromCSVFiles([
      { name: 'plans.csv', text: plans }
    ])
    expect(
      planArchive.plans.map((plan: any) => [plan.id, plan.amountCents])
    ).toEqual([
      ['p1', 123456],
      ['p4', 0]
    ])

    const budgets =
      'period_kind,period_start,period_end,budget_id,scope,category,amount_cents,source_plan_id\r\n' +
      'monthly,2026-12-01,2027-01-01,b1,monthly_total,,500000,\r\n' +
      'monthly,2026-12-01,2027-01-01,b2,monthly_total,,5000000000,\r\n' +
      'monthly,2026-12-01,2027-01-01,b3,monthly_total,,abc,\r\n'
    const budgetArchive = await archiveFromCSVFiles([
      { name: 'budgets.csv', text: budgets }
    ])
    expect(
      budgetArchive.periods[0].budgets.map((budget: any) => [
        budget.id,
        budget.amountCents
      ])
    ).toEqual([['b1', 500000]])
  })
})
