import type { ArchiveJson } from './data'
import { isoDateTime } from './date'

type Row = string[]

export type CSVKind =
  | 'external'
  | 'transactions'
  | 'plans'
  | 'budgets'
  | 'accounts'
  | 'unknown'

const normalize = (value: string) =>
  value
    .replace(/^﻿/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')

export interface CsvExportTransaction {
  occurredAt: string
  occurredOn: { year: number; month: number; day: number }
  type: string
  amountCents: number
  category?: string | null
  note?: string | null
}

const csvField = (value: string) =>
  /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value

const pad2 = (value: number) => String(value).padStart(2, '0')

const csvDate = (date: CsvExportTransaction['occurredOn']) =>
  `${date.year}-${pad2(date.month)}-${pad2(date.day)}`

/**
 * Export transactions in the same header format accepted by the external CSV
 * importer. A UTF-8 BOM keeps Chinese text readable when opened in Excel.
 */
export const transactionsToExternalCsv = (
  transactions: CsvExportTransaction[]
): string => {
  const lines = [
    ['Date', 'Income Or Expenditure', 'Amount', 'Type', 'Remarks']
      .map(csvField)
      .join(',')
  ]

  const sorted = [...transactions].sort((left, right) => {
    const leftDate = csvDate(left.occurredOn)
    const rightDate = csvDate(right.occurredOn)
    if (leftDate !== rightDate) return leftDate < rightDate ? -1 : 1
    if (left.occurredAt === right.occurredAt) return 0
    return left.occurredAt < right.occurredAt ? -1 : 1
  })

  for (const transaction of sorted) {
    const flow = transaction.type === 'income' ? 'Income' : 'Expenditure'
    const amount = (transaction.amountCents / 100).toFixed(2)
    lines.push(
      [
        csvDate(transaction.occurredOn),
        flow,
        amount,
        transaction.category ?? 'Others',
        transaction.note ?? ''
      ]
        .map(csvField)
        .join(',')
    )
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`
}

/** Minimal RFC4180-ish CSV parser: quotes, doubled quotes, CRLF/LF, BOM. */
export const parseCSV = (input: string): Row[] => {
  const text = input.replace(/^﻿/, '')
  const rows: Row[] = []
  let row: Row = []
  let field = ''
  let inQuotes = false

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]

    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"'
          index += 1
        } else {
          inQuotes = false
        }
      } else {
        field += char
      }
      continue
    }

    if (char === '"') {
      inQuotes = true
    } else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (char === '\r') {
      if (text[index + 1] !== '\n') {
        row.push(field)
        rows.push(row)
        row = []
        field = ''
      }
    } else {
      field += char
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }

  return rows.filter((value) => value.some((cell) => cell.trim() !== ''))
}

export const detectCSVKind = (text: string): CSVKind => {
  const rows = parseCSV(text)
  if (rows.length === 0) return 'unknown'
  const header = rows[0].map(normalize)
  const has = (name: string) => header.includes(name)

  if (has('period_kind') && has('budget_id')) return 'budgets'
  if (has('effective_from') && has('scope')) return 'plans'
  if (has('occurred_on') && has('type')) return 'transactions'
  if (has('account') && has('currency')) return 'accounts'
  if (has('date') && (has('income or expenditure') || has('amount'))) {
    return 'external'
  }
  return 'unknown'
}

const headerIndex = (header: Row, name: string) =>
  header.findIndex((cell) => normalize(cell) === name)

const cell = (row: Row, index: number) =>
  index >= 0 ? (row[index] ?? '').trim() : ''

const parseDateObject = (value: string) => {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number)
  if (!year || !month || !day) return null
  return { year, month, day }
}

const isoFromDateParts = (value: string) => {
  const date = parseDateObject(value)
  if (!date) return null
  return `${String(date.year).padStart(4, '0')}-${String(date.month).padStart(
    2,
    '0'
  )}-${String(date.day).padStart(2, '0')}`
}

const dateObject = (value: string) => {
  const date = parseDateObject(value)
  if (!date) throw new Error(`日期无效：${value}`)
  return date
}

const amountCents = (value: string) => {
  const cleaned = value.replace(/[,\s¥￥]/g, '')
  const number = Number(cleaned)
  if (!Number.isFinite(number)) return null
  return Math.round(Math.abs(number) * 100)
}

const sha256Hex = async (text: string): Promise<string> => {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(text)
    const digest = await crypto.subtle.digest('SHA-256', data)
    return [...new Uint8Array(digest)]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('')
  }

  // Fallback for non-secure contexts: two FNV-1a rounds.
  let first = 0x811c9dc5
  let second = 0x01000193
  for (let index = 0; index < text.length; index += 1) {
    first = Math.imul(first ^ text.charCodeAt(index), 0x01000193) >>> 0
    second = Math.imul(second ^ (text.charCodeAt(index) + index), 0x85ebca6b) >>> 0
  }
  return (
    first.toString(16).padStart(8, '0') +
    second.toString(16).padStart(8, '0') +
    (first ^ second).toString(16).padStart(8, '0') +
    ((first + second) >>> 0).toString(16).padStart(8, '0')
  )
}

const uuidFromHash = (hex: string) => {
  const value = hex.padEnd(32, '0').slice(0, 32)
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(
    12,
    16
  )}-${value.slice(16, 20)}-${value.slice(20, 32)}`
}

const parseExternalCSV = async (text: string): Promise<ArchiveJson> => {
  const rows = parseCSV(text)
  if (rows.length < 2) throw new Error('外部 CSV 没有数据行')
  const header = rows[0]
  const dateIndex = headerIndex(header, 'date')
  const flowIndex = headerIndex(header, 'income or expenditure')
  const amountIndex = headerIndex(header, 'amount')
  const categoryIndex = headerIndex(header, 'type')
  const noteIndex = headerIndex(header, 'remarks')

  if (dateIndex < 0 || amountIndex < 0) {
    throw new Error('外部 CSV 缺少 Date 或 Amount 列')
  }

  const fileHash = await sha256Hex(text)
  const transactions: any[] = []

  for (let index = 1; index < rows.length; index += 1) {
    const row = rows[index]
    const dateText = cell(row, dateIndex)
    if (!dateText || normalize(dateText) === 'total') continue
    const flow = normalize(cell(row, flowIndex))
    const cents = amountCents(cell(row, amountIndex))
    if (cents === null) continue

    const datePart = isoFromDateParts(dateText)
    if (!datePart) continue
    const timePart = dateText.slice(10).trim() || '00:00:00'
    const occurredAt = isoDateTime(
      new Date(`${datePart}T${timePart || '00:00:00'}+08:00`)
    )

    const category = cell(row, categoryIndex) || 'Others'
    const note = cell(row, noteIndex)
    const id = uuidFromHash(await sha256Hex(`${fileHash}:${index}`))

    transactions.push({
      id,
      occurredAt,
      occurredOn: dateObject(datePart),
      type: flow.includes('income') ? 'income' : 'expense',
      amountCents: cents,
      category,
      note,
      account: 'Imported',
      currency: 'CNY',
      source: 'csv',
      createdAt: occurredAt
    })
  }

  if (transactions.length === 0) {
    throw new Error('外部 CSV 中没有可导入的流水')
  }

  return {
    schemaVersion: 1,
    exportedAt: isoDateTime(new Date()),
    plans: [],
    periods: [],
    transactions
  }
}

const parseOwnTransactions = (rows: Row[]): ArchiveJson => {
  const header = rows[0]
  const idx = (name: string) => headerIndex(header, name)
  const ids = idx('id')
  const occurredAtIndex = idx('occurred_at')
  const occurredOnIndex = idx('occurred_on')
  const typeIndex = idx('type')
  const amountIndex = idx('amount_cents')
  const categoryIndex = idx('category')
  const noteIndex = idx('note')
  const accountIndex = idx('account')
  const currencyIndex = idx('currency')
  const sourceIndex = idx('source')
  const createdAtIndex = idx('created_at')

  const transactions: any[] = []
  for (let index = 1; index < rows.length; index += 1) {
    const row = rows[index]
    const id = cell(row, ids)
    const occurredOnText = cell(row, occurredOnIndex)
    if (!id || !occurredOnText) continue
    const amount = Number(cell(row, amountIndex))
    if (!Number.isFinite(amount)) continue
    const occurredAt = cell(row, occurredAtIndex) || `${occurredOnText}T00:00:00Z`
    transactions.push({
      id,
      occurredAt,
      occurredOn: dateObject(occurredOnText),
      type: cell(row, typeIndex),
      amountCents: Math.round(amount),
      category: cell(row, categoryIndex) || 'Others',
      note: cell(row, noteIndex),
      account: cell(row, accountIndex) || 'Default',
      currency: cell(row, currencyIndex) || 'CNY',
      source: cell(row, sourceIndex) || 'csv',
      createdAt: cell(row, createdAtIndex) || occurredAt
    })
  }

  return {
    schemaVersion: 1,
    exportedAt: isoDateTime(new Date()),
    plans: [],
    periods: [],
    transactions
  }
}

const parseOwnPlans = (rows: Row[]): ArchiveJson => {
  const header = rows[0]
  const idx = (name: string) => headerIndex(header, name)
  const ids = idx('id')
  const scopes = idx('scope')
  const categories = idx('category')
  const amounts = idx('amount_cents')
  const effective = idx('effective_from')
  const actives = idx('active')

  const plans: any[] = []
  for (let index = 1; index < rows.length; index += 1) {
    const row = rows[index]
    const id = cell(row, ids)
    const scope = cell(row, scopes)
    const effectiveFrom = cell(row, effective)
    const amount = Number(cell(row, amounts))
    if (!id || !scope || !effectiveFrom || !Number.isFinite(amount)) continue
    const category = cell(row, categories)
    plans.push({
      id,
      scope,
      ...(category ? { category } : {}),
      amountCents: Math.round(amount),
      effectiveFrom: dateObject(effectiveFrom),
      active: ['1', 'true', 'yes', 'y'].includes(normalize(cell(row, actives)))
    })
  }

  return {
    schemaVersion: 1,
    exportedAt: isoDateTime(new Date()),
    plans,
    periods: [],
    transactions: []
  }
}

const parseOwnBudgets = (rows: Row[]): ArchiveJson => {
  const header = rows[0]
  const idx = (name: string) => headerIndex(header, name)
  const kinds = idx('period_kind')
  const starts = idx('period_start')
  const ends = idx('period_end')
  const budgetIds = idx('budget_id')
  const scopes = idx('scope')
  const categories = idx('category')
  const amounts = idx('amount_cents')
  const sourcePlans = idx('source_plan_id')

  const periods = new Map<string, any>()
  for (let index = 1; index < rows.length; index += 1) {
    const row = rows[index]
    const kind = cell(row, kinds)
    const startText = cell(row, starts)
    const endText = cell(row, ends)
    const budgetID = cell(row, budgetIds)
    const scope = cell(row, scopes)
    const amount = Number(cell(row, amounts))
    if (!kind || !startText || !endText || !budgetID || !scope) continue
    if (!Number.isFinite(amount)) continue

    const period = {
      kind,
      start: dateObject(startText),
      end: dateObject(endText)
    }
    const key = `${kind}:${startText}:${endText}`
    const snapshot = periods.get(key) ?? { period, budgets: [] }
    const category = cell(row, categories)
    const sourcePlan = cell(row, sourcePlans)
    snapshot.budgets.push({
      id: budgetID,
      scope,
      period,
      ...(category ? { category } : {}),
      amountCents: Math.round(amount),
      ...(sourcePlan ? { sourcePlanID: sourcePlan } : {})
    })
    periods.set(key, snapshot)
  }

  return {
    schemaVersion: 1,
    exportedAt: isoDateTime(new Date()),
    plans: [],
    periods: [...periods.values()],
    transactions: []
  }
}

export interface CSVFile {
  name: string
  text: string
}

/**
 * Parses one or more CSV files (external billing CSV and/or the app's own
 * transaction/plan/period CSVs) into the same archive shape used by JSON
 * import, so the database import path is shared.
 */
export const archiveFromCSVFiles = async (
  files: CSVFile[]
): Promise<ArchiveJson> => {
  const plans = new Map<string, any>()
  const transactions = new Map<string, any>()
  const periods = new Map<string, any>()
  let recognized = 0

  for (const file of files) {
    const rows = parseCSV(file.text)
    if (rows.length === 0) continue
    const kind = detectCSVKind(file.text)

    if (kind === 'external') {
      const archive = await parseExternalCSV(file.text)
      for (const transaction of archive.transactions) {
        transactions.set(transaction.id, transaction)
      }
      recognized += 1
      continue
    }

    if (kind === 'transactions') {
      const archive = parseOwnTransactions(rows)
      for (const transaction of archive.transactions) {
        transactions.set(transaction.id, transaction)
      }
      recognized += 1
    } else if (kind === 'plans') {
      const archive = parseOwnPlans(rows)
      for (const plan of archive.plans) {
        plans.set(plan.id, plan)
      }
      recognized += 1
    } else if (kind === 'budgets') {
      const archive = parseOwnBudgets(rows)
      for (const snapshot of archive.periods) {
        const key = `${snapshot.period.kind}:${snapshot.period.start.year}-${
          snapshot.period.start.month
        }-${snapshot.period.start.day}`
        const existing = periods.get(key) ?? {
          period: snapshot.period,
          budgets: new Map<string, any>()
        }
        for (const budget of snapshot.budgets) {
          existing.budgets.set(budget.id, budget)
        }
        periods.set(key, existing)
      }
      recognized += 1
    } else if (kind === 'accounts') {
      // Accounts are not used by the web v1; ignore the file.
      recognized += 1
    }
  }

  if (recognized === 0) {
    throw new Error(
      '没有识别到 CSV。支持外部账单格式，或本 App 导出的流水/预算计划/预算周期/账户 CSV。'
    )
  }

  const result: ArchiveJson = {
    schemaVersion: 1,
    exportedAt: isoDateTime(new Date()),
    plans: [...plans.values()],
    periods: [...periods.values()].map((snapshot) => ({
      period: snapshot.period,
      budgets: [...snapshot.budgets.values()]
    })),
    transactions: [...transactions.values()]
  }

  if (
    result.transactions.length === 0 &&
    result.plans.length === 0 &&
    result.periods.length === 0
  ) {
    throw new Error('CSV 中没有可导入的数据')
  }

  return result
}
