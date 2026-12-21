import { beforeEach, describe, expect, it, vi } from 'vitest'
import { exportArchive, importArchive, type ArchiveJson } from '../data'
import { archiveFromCSVFiles } from '../csv'
import { templateCategoryRows } from './categoryFixtures'
import { date } from './fixtures'

interface MockState {
  tables: Record<string, any[]>
  seq: number
  queries: string[]
}

const state = vi.hoisted(() => ({
  tables: {} as Record<string, any[]>,
  seq: 0,
  queries: [] as string[]
}))

vi.mock('../supabase', () => {
  const tableData = (table: string) => {
    if (!state.tables[table]) state.tables[table] = []
    return state.tables[table]
  }

  const makeBuilder = (table: string): any => {
    let filters: ((row: any) => boolean)[] = []
    let orders: { col: string; asc: boolean }[] = []
    let rangeFilter: [number, number] | null = null
    let mode: 'many' | 'single' | 'maybeSingle' = 'many'
    let operation: {
      type: 'insert' | 'upsert'
      rows: any[]
      ignoreDuplicates?: boolean
    } | null = null
    let wantsSelect = false

    const run = () => {
      if (operation) {
        const rows = operation.rows
        if (table === 'transactions' && operation.type === 'upsert') {
          const inserted: any[] = []
          for (const row of rows) {
            if (tableData(table).some((existing) => existing.id === row.id)) {
              continue
            }
            tableData(table).push({ ...row })
            inserted.push(row)
          }
          return { data: wantsSelect ? inserted : null, error: null }
        }
        if (table === 'tags' && operation.type === 'insert') {
          const inserted = rows.map((row) => {
            state.seq += 1
            const created = {
              id: `created-tag-${state.seq}`,
              archived_at: null,
              created_at: '2026-12-15T00:00:00Z',
              updated_at: '2026-12-15T00:00:00Z',
              ...row
            }
            tableData(table).push(created)
            return created
          })
          return { data: wantsSelect ? inserted : null, error: null }
        }
        for (const row of rows) tableData(table).push({ ...row })
        return { data: wantsSelect ? rows : null, error: null }
      }

      let data = tableData(table).filter((row) =>
        filters.every((filter) => filter(row))
      )
      for (const order of [...orders].reverse()) {
        data = [...data].sort((left, right) => {
          const leftValue = left[order.col]
          const rightValue = right[order.col]
          if (leftValue === rightValue) return 0
          if (leftValue === undefined || leftValue === null) {
            return order.asc ? -1 : 1
          }
          if (rightValue === undefined || rightValue === null) {
            return order.asc ? 1 : -1
          }
          return (leftValue < rightValue ? -1 : 1) * (order.asc ? 1 : -1)
        })
      }
      if (rangeFilter) {
        data = data.slice(rangeFilter[0], rangeFilter[1] + 1)
      }
      if (mode === 'single') {
        if (data.length !== 1) {
          return { data: null, error: { message: 'expected single row' } }
        }
        return { data: data[0], error: null }
      }
      if (mode === 'maybeSingle') {
        if (data.length > 1) {
          return { data: null, error: { message: 'multiple rows' } }
        }
        return { data: data[0] ?? null, error: null }
      }
      return { data: [...data], error: null }
    }

    const builder: any = {
      select: () => {
        wantsSelect = true
        return builder
      },
      eq: (col: string, value: any) => {
        filters.push((row) => row[col] === value)
        return builder
      },
      is: (col: string, value: any) => {
        filters.push((row) =>
          value === null
            ? row[col] === null || row[col] === undefined
            : row[col] === value
        )
        return builder
      },
      in: (col: string, values: any[]) => {
        filters.push((row) => values.includes(row[col]))
        return builder
      },
      order: (col: string, opts?: { ascending?: boolean }) => {
        orders.push({ col, asc: opts?.ascending !== false })
        return builder
      },
      range: (from: number, to: number) => {
        rangeFilter = [from, to]
        return builder
      },
      single: () => {
        mode = 'single'
        return builder
      },
      maybeSingle: () => {
        mode = 'maybeSingle'
        return builder
      },
      insert: (rows: any) => {
        operation = {
          type: 'insert',
          rows: Array.isArray(rows) ? rows : [rows]
        }
        return builder
      },
      upsert: (rows: any, opts?: { ignoreDuplicates?: boolean }) => {
        operation = {
          type: 'upsert',
          rows: Array.isArray(rows) ? rows : [rows],
          ignoreDuplicates: Boolean(opts?.ignoreDuplicates)
        }
        return builder
      },
      then: (
        resolve: (value: any) => void,
        reject?: (reason?: any) => void
      ) => {
        try {
          resolve(run())
        } catch (error) {
          if (reject) reject(error)
          else throw error
        }
      }
    }
    return builder
  }

  const rpc = async (name: string, params: any) => {
    if (name === 'import_transactions_atomic') {
      const insertedIds: string[] = []
      for (const row of params.p_transactions ?? []) {
        if (
          tableData('transactions').some((existing) => existing.id === row.id)
        ) {
          continue
        }
        tableData('transactions').push({ ...row })
        insertedIds.push(row.id)
      }
      let links = 0
      for (const link of params.p_tag_links ?? []) {
        if (!insertedIds.includes(link.transaction_id)) continue
        const tag = tableData('tags').find(
          (t) =>
            t.id === link.tag_id &&
            t.household_id === params.p_household_id &&
            !t.archived_at
        )
        if (!tag) {
          return {
            data: null,
            error: { message: '导入流水引用了无效或已归档的标签，导入已中止' }
          }
        }
        if (
          tableData('transaction_tags').some(
            (l) =>
              l.transaction_id === link.transaction_id &&
              l.tag_id === link.tag_id
          )
        ) {
          continue
        }
        tableData('transaction_tags').push({ ...link })
        links += 1
      }
      return {
        data: { inserted: insertedIds.length, tagLinks: links },
        error: null
      }
    }
    if (name === 'import_budget_atomic') {
      const plans = params.p_plans ?? []
      if (plans.length > 0) {
        for (const existing of tableData('budget_plans')) {
          if (
            existing.household_id === params.p_household_id &&
            existing.active
          ) {
            existing.active = false
          }
        }
        for (const plan of plans) {
          const index = tableData('budget_plans').findIndex(
            (row) => row.id === plan.id
          )
          if (index >= 0) {
            tableData('budget_plans')[index] = {
              ...tableData('budget_plans')[index],
              ...plan
            }
          } else {
            tableData('budget_plans').push({ ...plan })
          }
        }
      }
      let periods = 0
      for (const period of params.p_periods ?? []) {
        let existing = tableData('budget_periods').find(
          (row) =>
            row.household_id === params.p_household_id &&
            row.kind === period.kind &&
            row.start_date === period.start_date
        )
        if (existing) {
          state.tables.budget_instances = tableData('budget_instances').filter(
            (row) => row.period_id !== existing.id
          )
        } else {
          state.seq += 1
          existing = {
            id: `period-${state.seq}`,
            household_id: params.p_household_id,
            kind: period.kind,
            start_date: period.start_date,
            end_date: period.end_date
          }
          tableData('budget_periods').push(existing)
        }
        for (const budget of period.budgets ?? []) {
          state.seq += 1
          tableData('budget_instances').push({
            id: `budget-instance-${state.seq}`,
            period_id: existing.id,
            ...budget
          })
        }
        periods += 1
      }
      return {
        data: {
          plans: plans.length,
          periods,
          budgets: tableData('budget_instances').length
        },
        error: null
      }
    }
    return { data: null, error: { message: `unexpected rpc ${name}` } }
  }

  return {
    supabase: {
      from: (table: string) => {
        state.queries.push(table)
        return makeBuilder(table)
      },
      rpc
    }
  }
})

const resetState = (tables: Record<string, any[]>) => {
  state.tables = {}
  state.seq = 0
  state.queries = []
  for (const table of [
    'categories',
    'tags',
    'transactions',
    'transaction_tags',
    'household_members',
    'budget_plans',
    'budget_periods',
    'budget_instances'
  ]) {
    state.tables[table] = (tables[table] ?? []).map((row) => ({ ...row }))
  }
  for (const [table, rows] of Object.entries(tables)) {
    if (!state.tables[table]) {
      state.tables[table] = rows.map((row) => ({ ...row }))
    }
  }
}

const baseTables = (role: string) => ({
  categories: templateCategoryRows('h1'),
  household_members: [
    {
      household_id: 'h1',
      user_id: `user-${role}`,
      role,
      status: 'active'
    }
  ]
})

const transaction = (id: string, tags?: string[]) => ({
  id,
  occurredAt: '2026-12-01T08:00:00Z',
  occurredOn: date(2026, 12, 1),
  type: 'expense',
  amountCents: 1234,
  category: '在家做饭',
  note: '午餐',
  account: 'Default',
  currency: 'CNY',
  source: 'web',
  createdAt: '2026-12-01T08:00:00Z',
  ...(tags ? { tags } : {})
})

beforeEach(() => {
  resetState({})
})

describe('JSON tag import', () => {
  it('creates missing tags with archive definitions for owner/admin and attaches links', async () => {
    resetState({
      ...baseTables('owner'),
      tags: [
        {
          id: 'tag-social',
          household_id: 'h1',
          name: '社交',
          emoji: '🎉',
          color: '#F6D7A7',
          sort_order: 0,
          archived_at: null
        }
      ]
    })
    const archive: ArchiveJson = {
      schemaVersion: 1,
      exportedAt: '2026-12-15T00:00:00Z',
      plans: [],
      periods: [],
      tags: [
        { name: ' 社交 ', emoji: '🎉', color: '#F6D7A7' },
        { name: '旅行', emoji: '✈️', color: '#C9D8F0' }
      ],
      transactions: [transaction('tx-1', ['社交', '旅行'])]
    }

    const result = await importArchive('h1', 'user-owner', archive)

    expect(result).toMatchObject({
      transactions: 1,
      tagsCreated: 1,
      tagsResolved: 1,
      tagsSkipped: 0
    })
    expect(state.tables.tags.map((tag) => tag.name)).toEqual(['社交', '旅行'])
    expect(state.tables.tags.find((tag) => tag.name === '旅行')).toMatchObject({
      emoji: '✈️',
      color: '#C9D8F0'
    })
    expect(state.tables.transaction_tags).toHaveLength(2)
    const linkedTagIds = state.tables.transaction_tags.map(
      (link) => link.tag_id
    )
    expect(linkedTagIds).toContain('tag-social')
    expect(
      linkedTagIds.some((id) =>
        state.tables.tags.some((tag) => tag.id === id && tag.name === '旅行')
      )
    ).toBe(true)
  })

  it('resolves case-insensitively and skips unknown tags for members with counts', async () => {
    resetState({
      ...baseTables('member'),
      tags: [
        {
          id: 'tag-social',
          household_id: 'h1',
          name: '社交',
          emoji: '🎉',
          color: '#F6D7A7',
          sort_order: 0,
          archived_at: null
        }
      ]
    })
    const archive: ArchiveJson = {
      schemaVersion: 1,
      exportedAt: '2026-12-15T00:00:00Z',
      plans: [],
      periods: [],
      transactions: [transaction('tx-1', [' 社交 ', '未知标签'])]
    }

    const result = await importArchive('h1', 'user-member', archive)

    expect(result).toMatchObject({
      transactions: 1,
      tagsCreated: 0,
      tagsResolved: 1,
      tagsSkipped: 1
    })
    expect(state.tables.tags).toHaveLength(1)
    expect(state.tables.transaction_tags).toEqual([
      expect.objectContaining({ transaction_id: 'tx-1', tag_id: 'tag-social' })
    ])
  })

  it('imports old backups without tags without querying tag tables', async () => {
    resetState(baseTables('member'))
    const archive: ArchiveJson = {
      schemaVersion: 1,
      exportedAt: '2026-12-15T00:00:00Z',
      plans: [],
      periods: [],
      transactions: [transaction('tx-old')]
    }

    const result = await importArchive('h1', 'user-member', archive)

    expect(result).toMatchObject({
      transactions: 1,
      tagsCreated: 0,
      tagsResolved: 0,
      tagsSkipped: 0
    })
    expect(state.queries).not.toContain('tags')
    expect(state.queries).not.toContain('transaction_tags')
    expect(state.queries).not.toContain('household_members')
  })

  it('deduplicates duplicate transaction IDs and caps merged tags at 5', async () => {
    resetState(baseTables('owner'))
    const definitions = Array.from({ length: 6 }, (_, index) => ({
      name: `标签${index + 1}`,
      emoji: '🏷️',
      color: '#D9D9CC'
    }))
    const archive: ArchiveJson = {
      schemaVersion: 1,
      exportedAt: '2026-12-15T00:00:00Z',
      plans: [],
      periods: [],
      tags: definitions,
      transactions: [
        {
          ...transaction('tx-dup', ['标签1', '标签2', '标签3']),
          amountCents: 1111,
          note: '第一条'
        },
        {
          ...transaction('tx-dup', ['标签3', '标签4', '标签5', '标签6']),
          amountCents: 2222,
          note: '第二条'
        }
      ]
    }

    const result = await importArchive('h1', 'user-owner', archive)

    expect(result).toMatchObject({
      transactions: 1,
      tagsCreated: 6,
      tagsResolved: 0,
      tagsSkipped: 0
    })
    expect(state.tables.transactions).toHaveLength(1)
    expect(state.tables.transactions[0]).toMatchObject({
      id: 'tx-dup',
      amount_cents: 1111,
      note: '第一条'
    })
    expect(state.tables.transaction_tags).toHaveLength(5)
    const pairs = state.tables.transaction_tags.map(
      (link) => `${link.transaction_id}:${link.tag_id}`
    )
    expect(new Set(pairs).size).toBe(5)
    const names = state.tables.transaction_tags.map(
      (link) => state.tables.tags.find((tag) => tag.id === link.tag_id)?.name
    )
    expect(names).toEqual(['标签1', '标签2', '标签3', '标签4', '标签5'])
  })

  it('skips existing transaction IDs and leaves their tag links unchanged', async () => {
    resetState({
      ...baseTables('owner'),
      tags: [
        {
          id: 'tag-social',
          household_id: 'h1',
          name: '社交',
          emoji: '🎉',
          color: '#F6D7A7',
          sort_order: 0,
          archived_at: null
        },
        {
          id: 'tag-travel',
          household_id: 'h1',
          name: '旅行',
          emoji: '✈️',
          color: '#C9D8F0',
          sort_order: 1,
          archived_at: null
        }
      ],
      transactions: [
        {
          id: 'tx-existing',
          household_id: 'h1',
          created_by: 'user-owner',
          type: 'expense',
          amount_cents: 500,
          category_id: 'tpl-leaf-home-cooking',
          occurred_at: '2026-12-01T08:00:00Z',
          occurred_on: '2026-12-01',
          note: '旧记录',
          visibility: 'household',
          created_at: '2026-12-01T08:00:00Z'
        }
      ],
      transaction_tags: [
        { transaction_id: 'tx-existing', tag_id: 'tag-social' }
      ]
    })
    const archive: ArchiveJson = {
      schemaVersion: 1,
      exportedAt: '2026-12-15T00:00:00Z',
      plans: [],
      periods: [],
      transactions: [
        {
          ...transaction('tx-existing', ['旅行']),
          amountCents: 999,
          note: '新记录'
        }
      ]
    }

    const result = await importArchive('h1', 'user-owner', archive)

    expect(result).toMatchObject({
      transactions: 0,
      tagsCreated: 0,
      tagsResolved: 1,
      tagsSkipped: 0
    })
    expect(state.tables.transactions).toHaveLength(1)
    expect(state.tables.transactions[0]).toMatchObject({
      id: 'tx-existing',
      amount_cents: 500,
      note: '旧记录'
    })
    expect(state.tables.transaction_tags).toEqual([
      { transaction_id: 'tx-existing', tag_id: 'tag-social' }
    ])
  })

  it('recreates missing tags active but skips links to existing archived tags', async () => {
    resetState({
      ...baseTables('owner'),
      tags: [
        {
          id: 'tag-archived',
          household_id: 'h1',
          name: '旧标签',
          emoji: '🏷️',
          color: '#D9D9CC',
          sort_order: 0,
          archived_at: '2026-12-01T00:00:00Z'
        }
      ]
    })
    const archive: ArchiveJson = {
      schemaVersion: 1,
      exportedAt: '2026-12-15T00:00:00Z',
      plans: [],
      periods: [],
      tags: [
        { name: '旧标签', emoji: '🏷️', color: '#D9D9CC' },
        { name: '新标签', emoji: '✈️', color: '#C9D8F0' }
      ],
      transactions: [transaction('tx-archived-tag', ['旧标签', '新标签'])]
    }

    const result = await importArchive('h1', 'user-owner', archive)

    expect(result).toMatchObject({
      transactions: 1,
      tagsCreated: 1,
      tagsResolved: 1,
      tagsSkipped: 0
    })
    expect(
      state.tables.tags.find((tag) => tag.name === '新标签')?.archived_at
    ).toBeNull()
    expect(state.tables.transaction_tags).toHaveLength(1)
    expect(state.tables.transaction_tags[0].tag_id).not.toBe('tag-archived')
  })
})

describe('CSV tag import', () => {
  it('creates unknown tags with defaults for admins', async () => {
    resetState(baseTables('admin'))
    const text =
      'Date,Income Or Expenditure,Amount,Type,Remarks,Tags\r\n' +
      '2026-12-01,Expenditure,12.34,在家做饭,午餐,报销;社交\r\n'
    const archive = await archiveFromCSVFiles([{ name: 'in.csv', text }])

    const result = await importArchive('h1', 'user-admin', archive)

    expect(result).toMatchObject({
      transactions: 1,
      tagsCreated: 2,
      tagsResolved: 0,
      tagsSkipped: 0
    })
    expect(state.tables.tags).toHaveLength(2)
    expect(
      state.tables.tags.every(
        (tag) => tag.emoji === '🏷️' && tag.color === '#D9D9CC'
      )
    ).toBe(true)
    expect(state.tables.transaction_tags).toHaveLength(2)
  })

  it('skips unknown tags for members while keeping CSV rows intact', async () => {
    resetState(baseTables('member'))
    const text =
      'Date,Income Or Expenditure,Amount,Type,Remarks,Tags\r\n' +
      '2026-12-01,Expenditure,12.34,在家做饭,午餐,未知;未知2\r\n'
    const archive = await archiveFromCSVFiles([{ name: 'in.csv', text }])

    const result = await importArchive('h1', 'user-member', archive)

    expect(result).toMatchObject({
      transactions: 1,
      tagsCreated: 0,
      tagsResolved: 0,
      tagsSkipped: 2
    })
    expect(state.tables.transaction_tags).toHaveLength(0)
    expect(state.tables.transactions).toHaveLength(1)
    expect(state.tables.transactions[0].category_id).toBeTruthy()
  })
})

describe('JSON tag export round-trip', () => {
  it('exports tag definitions and names, then re-imports them into an empty household', async () => {
    resetState({
      ...baseTables('owner'),
      tags: [
        {
          id: 'tag-social',
          household_id: 'h1',
          name: '社交',
          emoji: '🎉',
          color: '#F6D7A7',
          sort_order: 0,
          archived_at: null
        },
        {
          id: 'tag-travel',
          household_id: 'h1',
          name: '旅行',
          emoji: '✈️',
          color: '#C9D8F0',
          sort_order: 1,
          archived_at: null
        }
      ],
      transactions: [
        {
          id: 'tx-1',
          household_id: 'h1',
          occurred_at: '2026-12-01T08:00:00Z',
          occurred_on: '2026-12-01',
          type: 'expense',
          amount_cents: 1234,
          category_id: 'tpl-leaf-home-cooking',
          note: '午餐',
          created_at: '2026-12-01T08:00:00Z'
        }
      ],
      transaction_tags: [
        { transaction_id: 'tx-1', tag_id: 'tag-social' },
        { transaction_id: 'tx-1', tag_id: 'tag-travel' }
      ]
    })

    const archive = await exportArchive('h1')
    expect(archive.tags).toEqual([
      { name: '社交', emoji: '🎉', color: '#F6D7A7' },
      { name: '旅行', emoji: '✈️', color: '#C9D8F0' }
    ])
    expect(archive.transactions[0].tags).toEqual(['社交', '旅行'])

    resetState(baseTables('owner'))
    const result = await importArchive(
      'h1',
      'user-owner',
      JSON.parse(JSON.stringify(archive)) as ArchiveJson
    )
    expect(result).toMatchObject({
      transactions: 1,
      tagsCreated: 2,
      tagsResolved: 0,
      tagsSkipped: 0
    })
    expect(state.tables.tags.map((tag) => tag.name)).toEqual(['社交', '旅行'])
    expect(state.tables.transaction_tags).toHaveLength(2)
  })

  it('exports more than 1000 transactions without PostgREST truncation', async () => {
    const rows = Array.from({ length: 1505 }, (_, index) => ({
      id: `tx-${String(index).padStart(4, '0')}`,
      household_id: 'h1',
      occurred_at: '2026-12-01T08:00:00Z',
      occurred_on: '2026-12-01',
      type: 'expense',
      amount_cents: 100 + index,
      category_id: 'tpl-leaf-home-cooking',
      note: '',
      created_at: '2026-12-01T08:00:00Z'
    }))
    resetState({ ...baseTables('owner'), transactions: rows })
    const archive = await exportArchive('h1')
    expect(archive.transactions).toHaveLength(1505)
    expect(archive.transactions[0].id).toBe('tx-0000')
    expect(archive.transactions[1504].id).toBe('tx-1504')
  })

  it('ignores tags on income transactions during import', async () => {
    resetState({ ...baseTables('owner'), tags: [] })
    const income = {
      ...transaction('tx-income', ['旅游']),
      type: 'income',
      category: '工资'
    }
    const expense = transaction('tx-expense', ['旅游'])
    const archive: ArchiveJson = {
      schemaVersion: 1,
      exportedAt: '2026-12-15T00:00:00Z',
      plans: [],
      periods: [],
      tags: [{ name: '旅游', emoji: '✈️', color: '#C9D8F0' }],
      transactions: [income, expense]
    }

    const result = await importArchive('h1', 'user-owner', archive)

    expect(result.transactions).toBe(2)
    const links = state.tables.transaction_tags ?? []
    expect(links).toHaveLength(1)
    expect(links[0].transaction_id).toBe('tx-expense')
  })
})
