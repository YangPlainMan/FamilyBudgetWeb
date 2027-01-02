/**
 * In-browser Supabase stand-in used ONLY when VITE_E2E_MOCK=1 (Playwright).
 *
 * It implements the subset of PostgREST/auth/RPC behaviour the app needs so
 * UI flows can be tested end-to-end without network access. Real database
 * security and RPC semantics are covered by the SQL tests in supabase/tests
 * (run against PostgreSQL in CI), not here.
 */
import type { Session } from '@supabase/auth-js'
import { templateParents } from './categoryTemplate'
import { annualPeriod, monthlyPeriod } from './budget'
import { isoDate, parseLocalDate } from './date'

type Row = Record<string, any>

const nowIso = () => new Date().toISOString()
const newId = () => crypto.randomUUID()

const tables: Record<string, Row[]> = {
  profiles: [],
  households: [],
  household_members: [],
  household_invites: [],
  categories: [],
  accounts: [],
  budget_plans: [],
  budget_periods: [],
  budget_instances: [],
  transactions: [],
  budget_alerts: [],
  audit_logs: [],
  tags: [],
  transaction_tags: [],
  recurring_rules: [],
  recurring_occurrences: [],
  activities: [],
  push_subscriptions: []
}

const users = new Map<string, { id: string; email: string; password: string }>()
let session: Session | null = null
const listeners = new Set<(event: string, next: Session | null) => void>()

const emit = (event: string) => {
  for (const listener of listeners) listener(event, session)
}

const makeSession = (user: { id: string; email: string }): Session =>
  ({
    access_token: 'e2e-access-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: 'e2e-refresh-token',
    user: {
      id: user.id,
      email: user.email,
      aud: 'authenticated',
      role: 'authenticated',
      app_metadata: {},
      user_metadata: {},
      created_at: nowIso()
    }
  }) as unknown as Session

const requireUser = () => {
  if (!session?.user) throw new Error('请先登录')
  return session.user.id
}

const templateRows = (householdId: string): Row[] =>
  templateParents.flatMap((parent) => {
    const parentSlug = parent.name.replace('__tpl.parent.', '')
    const parentId = `tpl-parent-${parentSlug}`
    return [
      {
        id: parentId,
        household_id: householdId,
        name: parent.name,
        kind: parent.kind,
        icon: parent.icon,
        parent_id: null,
        display_name: parent.displayName,
        color: parent.color,
        sort_order: parent.sortOrder,
        default_collapsed: parent.defaultCollapsed,
        archived_at: null,
        created_at: nowIso()
      },
      ...parent.leaves.map((leaf) => ({
        id: `tpl-leaf-${leaf.name.replace('__tpl.leaf.', '')}`,
        household_id: householdId,
        name: leaf.name,
        kind: leaf.kind,
        icon: leaf.icon,
        parent_id: parentId,
        display_name: leaf.displayName,
        color: leaf.color,
        sort_order: leaf.sortOrder,
        default_collapsed: false,
        archived_at: null,
        created_at: nowIso()
      }))
    ]
  })

const normalizeRow = (table: string, input: Row): Row => {
  const row: Row = { ...input }
  if (!['household_members', 'transaction_tags'].includes(table) && !row.id) {
    row.id = newId()
  }
  if (!row.created_at && table !== 'household_members')
    row.created_at = nowIso()
  if (table === 'households') {
    row.currency ??= 'CNY'
    row.cycle_start_day ??= 1
    row.annual_start_month ??= 1
    row.annual_start_day ??= 1
    row.category_rollover_enabled ??= true
  }
  if (table === 'household_members') {
    row.role ??= 'member'
    row.status ??= 'active'
    row.joined_at ??= nowIso()
  }
  if (table === 'categories') {
    row.display_name ??= row.name
    row.icon ??= ''
    row.color ??= '#D9D9CC'
    row.sort_order ??= 0
    row.default_collapsed ??= false
    row.archived_at ??= null
    row.parent_id ??= null
  }
  if (table === 'tags') {
    row.emoji ??= '🏷️'
    row.color ??= '#D9D9CC'
    row.sort_order ??= 0
    row.archived_at ??= null
    row.updated_at ??= nowIso()
  }
  if (table === 'transactions') {
    row.note ??= ''
    row.visibility ??= 'household'
    row.version ??= 1
    row.deleted_at ??= null
    row.account_id ??= null
  }
  if (table === 'budget_plans' || table === 'budget_instances') {
    row.active ??= true
  }
  if (table === 'recurring_rules') {
    row.note ??= ''
    row.active ??= true
    row.auto_generate ??= false
    if (!row.created_by) row.created_by = session?.user?.id ?? null
    row.updated_at ??= nowIso()
  }
  if (table === 'recurring_occurrences') {
    row.created_by ??= session?.user?.id ?? null
  }
  if (table === 'push_subscriptions') {
    row.updated_at ??= nowIso()
    if (!row.user_id) row.user_id = session?.user?.id ?? null
  }
  if (table === 'activities') {
    row.archived_at ??= null
    row.include_in_daily_budget ??= false
    row.updated_at ??= nowIso()
    if (!row.created_by) row.created_by = session?.user?.id ?? null
  }
  return row
}

const splitColumns = (spec: string): string[] => {
  const parts: string[] = []
  let depth = 0
  let current = ''
  for (const char of spec) {
    if (char === '(') depth += 1
    if (char === ')') depth -= 1
    if (char === ',' && depth === 0) {
      parts.push(current.trim())
      current = ''
    } else {
      current += char
    }
  }
  if (current.trim()) parts.push(current.trim())
  return parts
}

const projectRow = (table: string, row: Row, spec: string | null): Row => {
  if (!spec || spec.trim() === '*') return { ...row }
  const out: Row = {}
  for (const token of splitColumns(spec)) {
    const relation = token.match(/^(\w+)\((\*|[\w,\s]+)\)$/)
    if (relation) {
      const [, name, inner] = relation
      if (table === 'household_members' && name === 'households') {
        const household =
          tables.households.find((item) => item.id === row.household_id) ?? null
        out.households = household
          ? projectRow('households', household, inner)
          : null
      } else if (table === 'transactions' && name === 'categories') {
        const category =
          tables.categories.find((item) => item.id === row.category_id) ?? null
        out.categories = category
          ? projectRow('categories', category, inner)
          : null
      } else if (table === 'budget_periods' && name === 'budget_instances') {
        out.budget_instances = tables.budget_instances
          .filter((item) => item.period_id === row.id)
          .map((item) => projectRow('budget_instances', item, inner))
      }
      continue
    }
    out[token] = row[token] ?? null
  }
  return out
}

const createQueryBuilder = (table: string) => {
  if (!tables[table]) tables[table] = []
  const filters: ((row: Row) => boolean)[] = []
  const orders: { col: string; asc: boolean }[] = []
  let rangeFilter: [number, number] | null = null
  let selectSpec: string | null = null
  let countMode = false
  let headMode = false
  let mode: 'many' | 'single' | 'maybeSingle' = 'many'
  let operation:
    | { type: 'insert' | 'upsert' | 'update'; payload: any; opts?: any }
    | { type: 'delete' }
    | null = null

  const runMutation = () => {
    if (!operation) return null
    const returning = selectSpec !== null
    if (operation.type === 'insert') {
      const inputs: Row[] = Array.isArray(operation.payload)
        ? operation.payload
        : [operation.payload]
      const inserted = inputs.map((input) => {
        const row = normalizeRow(table, input)
        tables[table].push(row)
        if (table === 'households') {
          tables.household_members.push(
            normalizeRow('household_members', {
              household_id: row.id,
              user_id: row.owner_id,
              role: 'owner',
              status: 'active'
            })
          )
        }
        return row
      })
      return returning
        ? inserted.map((row) => projectRow(table, row, selectSpec))
        : null
    }
    if (operation.type === 'upsert') {
      const inputs: Row[] = Array.isArray(operation.payload)
        ? operation.payload
        : [operation.payload]
      const conflictCols = String(operation.opts?.onConflict ?? 'id')
        .split(',')
        .map((value) => value.trim())
      const ignoreDuplicates = Boolean(operation.opts?.ignoreDuplicates)
      const affected: Row[] = []
      for (const input of inputs) {
        const existing = tables[table].find((row) =>
          conflictCols.every((col) => row[col] === input[col])
        )
        if (existing) {
          if (!ignoreDuplicates) {
            Object.assign(existing, input)
            affected.push(existing)
          }
          continue
        }
        const row = normalizeRow(table, input)
        tables[table].push(row)
        affected.push(row)
      }
      return returning
        ? affected.map((row) => projectRow(table, row, selectSpec))
        : null
    }
    if (operation.type === 'update') {
      const affected = tables[table].filter((row) =>
        filters.every((filter) => filter(row))
      )
      for (const row of affected) Object.assign(row, operation.payload)
      return returning
        ? affected.map((row) => projectRow(table, row, selectSpec))
        : null
    }
    // delete
    const removed = tables[table].filter((row) =>
      filters.every((filter) => filter(row))
    )
    tables[table] = tables[table].filter((row) => !removed.includes(row))
    return returning
      ? removed.map((row) => projectRow(table, row, selectSpec))
      : null
  }

  const runSelect = () => {
    let rows = tables[table].filter((row) =>
      filters.every((filter) => filter(row))
    )
    for (const order of [...orders].reverse()) {
      rows = [...rows].sort((left, right) => {
        const a = left[order.col]
        const b = right[order.col]
        if (a === b) return 0
        if (a === undefined || a === null) return order.asc ? -1 : 1
        if (b === undefined || b === null) return order.asc ? 1 : -1
        return (a < b ? -1 : 1) * (order.asc ? 1 : -1)
      })
    }
    const count = rows.length
    if (rangeFilter) rows = rows.slice(rangeFilter[0], rangeFilter[1] + 1)
    if (headMode) {
      return { data: null, count: countMode ? count : null, error: null }
    }
    const projected = rows.map((row) => projectRow(table, row, selectSpec))
    if (mode === 'single') {
      if (projected.length !== 1) {
        return { data: null, error: { message: 'expected single row' } }
      }
      return { data: projected[0], error: null }
    }
    if (mode === 'maybeSingle') {
      if (projected.length > 1) {
        return { data: null, error: { message: 'multiple rows' } }
      }
      return { data: projected[0] ?? null, error: null }
    }
    return { data: projected, count: countMode ? count : null, error: null }
  }

  const builder: any = {
    select: (columns = '*', opts?: { count?: string; head?: boolean }) => {
      selectSpec = columns
      if (opts?.count === 'exact') countMode = true
      if (opts?.head) headMode = true
      return builder
    },
    eq: (col: string, value: any) => {
      filters.push((row) => row[col] === value)
      return builder
    },
    in: (col: string, values: any[]) => {
      filters.push((row) => values.includes(row[col]))
      return builder
    },
    gte: (col: string, value: any) => {
      filters.push((row) => row[col] >= value)
      return builder
    },
    lt: (col: string, value: any) => {
      filters.push((row) => row[col] < value)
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
    order: (col: string, opts?: { ascending?: boolean }) => {
      orders.push({ col, asc: opts?.ascending !== false })
      return builder
    },
    range: (from: number, to: number) => {
      rangeFilter = [from, to]
      return builder
    },
    limit: (value: number) => {
      rangeFilter = [0, value - 1]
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
    insert: (payload: any) => {
      operation = { type: 'insert', payload }
      return builder
    },
    upsert: (payload: any, opts?: any) => {
      operation = { type: 'upsert', payload, opts }
      return builder
    },
    update: (payload: any) => {
      operation = { type: 'update', payload }
      return builder
    },
    delete: () => {
      operation = { type: 'delete' }
      return builder
    },
    then: (resolve: (value: any) => void, reject?: (reason?: any) => void) => {
      try {
        if (!operation) {
          resolve(runSelect())
          return
        }
        const result = runMutation()
        if (result === null) {
          resolve({ data: null, error: null })
          return
        }
        if (mode === 'single') {
          if (result.length !== 1) {
            resolve({ data: null, error: { message: 'expected single row' } })
            return
          }
          resolve({ data: result[0], error: null })
          return
        }
        if (mode === 'maybeSingle') {
          resolve({ data: result[0] ?? null, error: null })
          return
        }
        resolve({ data: result, error: null })
      } catch (error) {
        if (reject) reject(error)
        else throw error
      }
    }
  }
  return builder
}

const TRX_FIELDS = [
  'id',
  'household_id',
  'created_by',
  'type',
  'amount_cents',
  'category_id',
  'occurred_at',
  'occurred_on',
  'note'
]

const assertTransactionFields = (input: Row) => {
  if (!['expense', 'income', 'transfer', 'refund'].includes(input.type)) {
    throw new Error('无效的流水类型')
  }
  const amount = Number(input.amount_cents)
  if (!Number.isInteger(amount) || amount < 1 || amount > 999999999) {
    throw new Error('金额必须在 0.01 到 9,999,999.99 之间')
  }
  const note = String(input.note ?? '').trim()
  if (note.length > 2000) throw new Error('备注最多 2000 个字符')
  if (!input.occurred_at || !input.occurred_on) throw new Error('缺少流水日期')
  const category = tables.categories.find(
    (row) =>
      row.id === input.category_id && row.household_id === input.household_id
  )
  if (!category) throw new Error('分类不存在或不属于当前家庭')
  const expectedKind = input.type === 'income' ? 'income' : 'expense'
  if (category.kind !== expectedKind) throw new Error('分类收支类型不一致')
  if (category.archived_at) throw new Error('该分类已归档，不能用于新记录')
  if (!category.parent_id) throw new Error('请选择二级分类')
  const parent = tables.categories.find((row) => row.id === category.parent_id)
  if (!parent) throw new Error('分类父级不存在')
  if (parent.household_id !== input.household_id) {
    throw new Error('分类父级属于其他家庭')
  }
  if (parent.kind !== expectedKind) throw new Error('分类父级类型不一致')
  if (parent.parent_id) throw new Error('分类最多支持两层')
  return note
}

const assertTags = (
  householdId: string,
  tagIds: string[],
  existingTransactionId?: string
) => {
  const unique = [...new Set(tagIds ?? [])]
  if (unique.length > 5) throw new Error('每笔流水最多添加 5 个标签')
  for (const tagId of unique) {
    const tag = tables.tags.find(
      (row) => row.id === tagId && row.household_id === householdId
    )
    const wasAttached =
      existingTransactionId &&
      tables.transaction_tags.some(
        (link) =>
          link.transaction_id === existingTransactionId && link.tag_id === tagId
      )
    if (!tag || (tag.archived_at && !wasAttached)) {
      throw new Error('标签不存在、已归档或属于其他家庭')
    }
  }
  return unique
}

const rpcHandlers: Record<string, (params: any) => any> = {
  seed_default_categories: ({ p_household }) => {
    requireUser()
    const existing = new Set(
      tables.categories
        .filter((row) => row.household_id === p_household)
        .map((row) => row.name)
    )
    for (const row of templateRows(p_household)) {
      if (!existing.has(row.name)) tables.categories.push(row)
    }
    return null
  },
  create_transaction_with_tags: (p) => {
    const userId = requireUser()
    if (p.p_id) {
      const existing = tables.transactions.find((row) => row.id === p.p_id)
      if (existing) {
        if (
          existing.household_id === p.p_household_id &&
          existing.created_by === userId
        ) {
          return existing
        }
        throw new Error('流水 ID 已被占用')
      }
    }
    const input = {
      household_id: p.p_household_id,
      created_by: userId,
      type: p.p_type,
      amount_cents: p.p_amount_cents,
      category_id: p.p_category_id,
      occurred_at: p.p_occurred_at,
      occurred_on: p.p_occurred_on,
      note: p.p_note
    }
    const note = assertTransactionFields(input)
    const tagIds = assertTags(p.p_household_id, p.p_tag_ids ?? [])
    const row = normalizeRow('transactions', {
      ...input,
      id: p.p_id ?? undefined,
      note,
      visibility: 'household'
    })
    tables.transactions.push(row)
    for (const tagId of tagIds) {
      tables.transaction_tags.push({
        transaction_id: row.id,
        tag_id: tagId,
        created_at: nowIso()
      })
    }
    return row
  },
  update_transaction_with_tags: (p) => {
    const userId = requireUser()
    const tx = tables.transactions.find(
      (row) => row.id === p.p_transaction_id && !row.deleted_at
    )
    if (!tx) throw new Error('流水不存在或已删除')
    if (
      p.p_expected_version !== null &&
      p.p_expected_version !== undefined &&
      tx.version !== p.p_expected_version
    ) {
      throw new Error('这笔流水已在其他设备被修改，请刷新后重试')
    }
    const input = {
      household_id: tx.household_id,
      type: p.p_type,
      amount_cents: p.p_amount_cents,
      category_id: p.p_category_id,
      occurred_at: p.p_occurred_at,
      occurred_on: p.p_occurred_on,
      note: p.p_note
    }
    const note = assertTransactionFields(input)
    let tagIds: string[] | null = null
    if (p.p_tag_ids !== null && p.p_tag_ids !== undefined) {
      tagIds = assertTags(tx.household_id, p.p_tag_ids, tx.id)
    }
    Object.assign(tx, {
      type: input.type,
      amount_cents: input.amount_cents,
      category_id: input.category_id,
      occurred_at: input.occurred_at,
      occurred_on: input.occurred_on,
      note,
      version: (tx.version ?? 1) + 1,
      updated_at: nowIso(),
      updated_by: userId
    })
    if (tagIds) {
      tables.transaction_tags = tables.transaction_tags.filter(
        (link) => link.transaction_id !== tx.id
      )
      for (const tagId of tagIds) {
        tables.transaction_tags.push({
          transaction_id: tx.id,
          tag_id: tagId,
          created_at: nowIso()
        })
      }
    }
    return tx
  },
  soft_delete_transaction: ({ p_transaction_id }) => {
    requireUser()
    const tx = tables.transactions.find((row) => row.id === p_transaction_id)
    if (!tx) throw new Error('流水不存在')
    if (!tx.deleted_at) {
      tx.deleted_at = nowIso()
      tx.version = (tx.version ?? 1) + 1
    }
    return tx
  },
  restore_transaction: ({ p_transaction_id }) => {
    requireUser()
    const tx = tables.transactions.find((row) => row.id === p_transaction_id)
    if (!tx) throw new Error('流水不存在')
    if (tx.deleted_at) {
      tx.deleted_at = null
      tx.version = (tx.version ?? 1) + 1
    }
    return tx
  },
  import_transactions_atomic: (p) => {
    const userId = requireUser()
    const insertedIds: string[] = []
    for (const item of p.p_transactions ?? []) {
      if (tables.transactions.some((row) => row.id === item.id)) continue
      const note = assertTransactionFields(item)
      const row = normalizeRow('transactions', {
        ...item,
        household_id: p.p_household_id,
        created_by: userId,
        note,
        version: 1,
        deleted_at: null,
        visibility: 'household',
        created_at: item.created_at ?? nowIso()
      })
      tables.transactions.push(row)
      insertedIds.push(row.id)
    }
    let links = 0
    const seen = new Set<string>()
    for (const link of p.p_tag_links ?? []) {
      if (!insertedIds.includes(link.transaction_id)) continue
      const key = `${link.transaction_id}:${link.tag_id}`
      if (seen.has(key)) continue
      seen.add(key)
      const tag = tables.tags.find(
        (row) =>
          row.id === link.tag_id &&
          row.household_id === p.p_household_id &&
          !row.archived_at
      )
      if (!tag) throw new Error('导入流水引用了无效或已归档的标签，导入已中止')
      tables.transaction_tags.push({
        transaction_id: link.transaction_id,
        tag_id: link.tag_id,
        created_at: nowIso()
      })
      links += 1
    }
    return { inserted: insertedIds.length, tagLinks: links }
  },
  import_budget_atomic: (p) => {
    requireUser()
    const plans = p.p_plans ?? []
    const periods = p.p_periods ?? []
    if (plans.length > 0) {
      for (const plan of tables.budget_plans) {
        if (plan.household_id === p.p_household_id && plan.active) {
          plan.active = false
        }
      }
      for (const plan of plans) {
        const existing = tables.budget_plans.find((row) => row.id === plan.id)
        if (existing) Object.assign(existing, plan)
        else tables.budget_plans.push(normalizeRow('budget_plans', plan))
      }
    }
    let budgetCount = 0
    for (const snapshot of periods) {
      let period = tables.budget_periods.find(
        (row) =>
          row.household_id === p.p_household_id &&
          row.kind === snapshot.kind &&
          row.start_date === snapshot.start_date
      )
      if (period) {
        tables.budget_instances = tables.budget_instances.filter(
          (row) => row.period_id !== period!.id
        )
      } else {
        period = normalizeRow('budget_periods', {
          household_id: p.p_household_id,
          kind: snapshot.kind,
          start_date: snapshot.start_date,
          end_date: snapshot.end_date
        })
        tables.budget_periods.push(period)
      }
      for (const budget of snapshot.budgets ?? []) {
        tables.budget_instances.push(
          normalizeRow('budget_instances', {
            period_id: period.id,
            scope: budget.scope,
            category_id: budget.category_id ?? null,
            amount_cents: budget.amount_cents,
            source_plan_id: budget.source_plan_id ?? null
          })
        )
        budgetCount += 1
      }
    }
    return {
      plans: plans.length,
      periods: periods.length,
      budgets: budgetCount
    }
  },
  save_budget_atomic: (p) => {
    const userId = requireUser()
    const household = tables.households.find(
      (row) => row.id === p.p_household_id
    )
    if (!household) throw new Error('家庭不存在')
    const isAdmin = tables.household_members.some(
      (row) =>
        row.household_id === p.p_household_id &&
        row.user_id === userId &&
        row.status === 'active' &&
        ['owner', 'admin'].includes(row.role)
    )
    if (!isAdmin) throw new Error('只有家庭所有者/管理员可以修改家庭预算')

    const settings = {
      monthlyStartDay: Number(p.p_cycle_start_day),
      annualStartMonth: Number(p.p_annual_start_month),
      annualStartDay: Number(p.p_annual_start_day)
    }
    const anchor = parseLocalDate(String(p.p_anchor))
    const monthly = monthlyPeriod(anchor, settings)
    const annual = annualPeriod(anchor, settings)

    const expenseLeaves = tables.categories.filter((row) => {
      if (row.household_id !== p.p_household_id) return false
      if (row.kind !== 'expense' || !row.parent_id) return false
      const parent = tables.categories.find((c) => c.id === row.parent_id)
      return Boolean(
        parent &&
        parent.household_id === p.p_household_id &&
        parent.kind === 'expense' &&
        !parent.parent_id
      )
    })
    const editableLeaves = expenseLeaves.filter((row) => {
      if (row.archived_at) return false
      const parent = tables.categories.find((c) => c.id === row.parent_id)
      return !String(parent?.name ?? '').startsWith('__system.legacy.')
    })
    const editableIds = new Set(editableLeaves.map((row) => row.id))
    const categoriesInput = Array.isArray(p.p_categories) ? p.p_categories : []
    let categorySum = 0
    for (const item of categoriesInput) {
      const leaf = expenseLeaves.find((row) => row.id === item.category_id)
      if (!leaf) throw new Error('预算分类不存在或不是支出二级分类')
      const cents = Number(item.amount_cents)
      if (!Number.isInteger(cents) || cents < 0 || cents > 999999999) {
        throw new Error('预算金额无效')
      }
      categorySum += cents
    }
    if (categorySum > Number(p.p_monthly_total_cents)) {
      throw new Error('分类预算合计不能超过月度总预算')
    }

    household.cycle_start_day = settings.monthlyStartDay
    household.annual_start_month = settings.annualStartMonth
    household.annual_start_day = settings.annualStartDay
    household.category_rollover_enabled = p.p_rollover_enabled !== false

    const ensurePeriod = (kind: 'monthly' | 'annual', period: any) => {
      const start = isoDate(period.start)
      let row = tables.budget_periods.find(
        (item) =>
          item.household_id === p.p_household_id &&
          item.kind === kind &&
          item.start_date === start
      )
      if (row) {
        row.end_date = isoDate(period.end)
      } else {
        row = normalizeRow('budget_periods', {
          household_id: p.p_household_id,
          kind,
          start_date: start,
          end_date: isoDate(period.end)
        })
        tables.budget_periods.push(row)
      }
      return row.id as string
    }
    const monthlyPeriodId = ensurePeriod('monthly', monthly)
    const annualPeriodId = ensurePeriod('annual', annual)

    tables.budget_instances = tables.budget_instances.filter((row) => {
      if (row.period_id === annualPeriodId) return false
      if (row.period_id !== monthlyPeriodId) return true
      if (row.scope === 'monthly_total') return false
      if (
        row.scope === 'monthly_category' &&
        editableIds.has(row.category_id)
      ) {
        return false
      }
      return true
    })
    tables.budget_instances.push(
      normalizeRow('budget_instances', {
        period_id: monthlyPeriodId,
        scope: 'monthly_total',
        category_id: null,
        amount_cents: Number(p.p_monthly_total_cents),
        source_plan_id: null
      })
    )
    for (const item of categoriesInput) {
      const category = tables.categories.find(
        (row) => row.id === item.category_id
      )
      if (!category || !editableIds.has(category.id)) continue
      tables.budget_instances.push(
        normalizeRow('budget_instances', {
          period_id: monthlyPeriodId,
          scope: 'monthly_category',
          category_id: category.id,
          amount_cents: Number(item.amount_cents),
          source_plan_id: null
        })
      )
    }
    tables.budget_instances.push(
      normalizeRow('budget_instances', {
        period_id: annualPeriodId,
        scope: 'annual_total',
        category_id: null,
        amount_cents: Number(p.p_annual_total_cents),
        source_plan_id: null
      })
    )

    for (const plan of tables.budget_plans) {
      if (plan.household_id !== p.p_household_id || !plan.active) continue
      if (plan.scope === 'monthly_total' || plan.scope === 'annual_total') {
        plan.active = false
      } else if (
        plan.scope === 'monthly_category' &&
        editableIds.has(plan.category_id)
      ) {
        plan.active = false
      }
    }
    const planRows: Row[] = [
      {
        household_id: p.p_household_id,
        scope: 'monthly_total',
        category_id: null,
        amount_cents: Number(p.p_monthly_total_cents),
        effective_from: isoDate(monthly.end),
        active: true,
        created_by: userId
      },
      ...categoriesInput
        .filter((item: any) => editableIds.has(item.category_id))
        .map((item: any) => ({
          household_id: p.p_household_id,
          scope: 'monthly_category',
          category_id: item.category_id,
          amount_cents: Number(item.amount_cents),
          effective_from: isoDate(monthly.end),
          active: true,
          created_by: userId
        })),
      {
        household_id: p.p_household_id,
        scope: 'annual_total',
        category_id: null,
        amount_cents: Number(p.p_annual_total_cents),
        effective_from: isoDate(annual.end),
        active: true,
        created_by: userId
      }
    ]
    for (const row of planRows) {
      tables.budget_plans.push(normalizeRow('budget_plans', row))
    }
    return {
      monthlyPeriodId,
      annualPeriodId,
      plans: planRows.length,
      instances: 3
    }
  },
  materialize_recurring_occurrence: (p) => {
    const userId = requireUser()
    const rule = tables.recurring_rules.find((row) => row.id === p.p_rule_id)
    if (!rule) throw new Error('周期规则不存在')
    if (rule.active === false) throw new Error('周期规则已暂停')
    const existing = tables.recurring_occurrences.find(
      (row) =>
        row.rule_id === p.p_rule_id &&
        row.occurrence_date === p.p_occurrence_date
    )
    if (existing) {
      return {
        occurrenceId: existing.id,
        status: existing.status,
        transactionId: existing.transaction_id ?? null,
        created: false
      }
    }
    const category = tables.categories.find(
      (row) =>
        row.id === rule.category_id && row.household_id === rule.household_id
    )
    if (!category) throw new Error('分类不存在或不属于当前家庭')
    const tx = normalizeRow('transactions', {
      household_id: rule.household_id,
      created_by: rule.created_by ?? userId,
      type: rule.kind,
      amount_cents: rule.amount_cents,
      category_id: rule.category_id,
      occurred_at: `${p.p_occurrence_date}T12:00:00Z`,
      occurred_on: p.p_occurrence_date,
      note: rule.note ?? '',
      visibility: 'household',
      version: 1,
      deleted_at: null
    })
    tables.transactions.push(tx)
    const occurrence = normalizeRow('recurring_occurrences', {
      rule_id: rule.id,
      household_id: rule.household_id,
      occurrence_date: p.p_occurrence_date,
      status: 'generated',
      transaction_id: tx.id,
      created_by: userId
    })
    tables.recurring_occurrences.push(occurrence)
    return {
      occurrenceId: occurrence.id,
      status: 'generated',
      transactionId: tx.id,
      created: true
    }
  },
  skip_recurring_occurrence: (p) => {
    const userId = requireUser()
    const rule = tables.recurring_rules.find((row) => row.id === p.p_rule_id)
    if (!rule) throw new Error('周期规则不存在')
    const existing = tables.recurring_occurrences.find(
      (row) =>
        row.rule_id === p.p_rule_id &&
        row.occurrence_date === p.p_occurrence_date
    )
    if (existing) {
      return {
        occurrenceId: existing.id,
        status: existing.status,
        transactionId: existing.transaction_id ?? null,
        created: false
      }
    }
    const occurrence = normalizeRow('recurring_occurrences', {
      rule_id: rule.id,
      household_id: rule.household_id,
      occurrence_date: p.p_occurrence_date,
      status: 'skipped',
      transaction_id: null,
      created_by: userId
    })
    tables.recurring_occurrences.push(occurrence)
    return {
      occurrenceId: occurrence.id,
      status: 'skipped',
      transactionId: null,
      created: true
    }
  },
  get_activity_summaries: (p) => {
    requireUser()
    return tables.activities
      .filter((row) => row.household_id === p.p_household)
      .map((activity) => {
        let spent = 0
        for (const link of tables.transaction_tags) {
          if (link.tag_id !== activity.tag_id) continue
          const transaction = tables.transactions.find(
            (row) =>
              row.id === link.transaction_id &&
              row.household_id === activity.household_id &&
              !row.deleted_at &&
              row.occurred_on >= activity.start_date &&
              row.occurred_on <= activity.end_date
          )
          if (!transaction) continue
          if (transaction.type === 'expense') {
            spent += Number(transaction.amount_cents)
          } else if (transaction.type === 'refund') {
            spent -= Number(transaction.amount_cents)
          }
        }
        return { activity_id: activity.id, spent_cents: spent }
      })
  },
  create_household_invite: (p) => {
    requireUser()
    const token = newId().replace(/-/g, '')
    const expiresAt = new Date(Date.now() + 7 * 86400_000).toISOString()
    tables.household_invites.push({
      id: newId(),
      household_id: p.target_household,
      token,
      role: p.invite_role ?? 'member',
      expires_at: expiresAt,
      created_by: requireUser(),
      created_at: nowIso()
    })
    return [{ token, expires_at: expiresAt }]
  },
  accept_household_invite: ({ invite_token }) => {
    const userId = requireUser()
    const invite = tables.household_invites.find(
      (row) => row.token === invite_token
    )
    if (!invite) throw new Error('invite not found')
    tables.household_members.push(
      normalizeRow('household_members', {
        household_id: invite.household_id,
        user_id: userId,
        role: invite.role,
        status: 'active'
      })
    )
    return invite.household_id
  }
}

const auth = {
  getSession: async () => ({ data: { session }, error: null }),
  setSession: async ({
    access_token,
    refresh_token
  }: {
    access_token: string
    refresh_token: string
  }) => {
    if (!access_token || !refresh_token) {
      return {
        data: { user: null, session: null },
        error: { message: 'invalid session' }
      }
    }
    const email = 'recovery@example.invalid'
    let user = users.get(email)
    if (!user) {
      user = { id: newId(), email, password: '' }
      users.set(email, user)
    }
    session = makeSession(user)
    emit('SIGNED_IN')
    return { data: { user: session.user, session }, error: null }
  },
  onAuthStateChange: (
    callback: (event: string, next: Session | null) => void
  ) => {
    listeners.add(callback)
    setTimeout(() => callback('INITIAL_SESSION', session), 0)
    return {
      data: {
        subscription: {
          unsubscribe: () => listeners.delete(callback)
        }
      }
    }
  },
  signInWithPassword: async ({
    email,
    password
  }: {
    email: string
    password: string
  }) => {
    const user = users.get(email.trim().toLowerCase())
    if (!user || user.password !== password) {
      return {
        data: { user: null, session: null },
        error: { message: 'Invalid login credentials' }
      }
    }
    session = makeSession(user)
    emit('SIGNED_IN')
    return { data: { user: session.user, session }, error: null }
  },
  signUp: async ({ email, password }: { email: string; password: string }) => {
    const key = email.trim().toLowerCase()
    if (users.has(key)) {
      return {
        data: { user: null, session: null },
        error: { message: 'User already registered' }
      }
    }
    const user = { id: newId(), email: email.trim(), password }
    users.set(key, user)
    session = makeSession(user)
    emit('SIGNED_IN')
    return { data: { user: session.user, session }, error: null }
  },
  signOut: async () => {
    session = null
    emit('SIGNED_OUT')
    return { error: null }
  },
  updateUser: async (payload: { password?: string; email?: string }) => {
    if (!session?.user?.email) {
      return { data: { user: null }, error: { message: 'not logged in' } }
    }
    const currentKey = session.user.email.toLowerCase()
    const user = users.get(currentKey)
    if (!user) {
      return { data: { user: null }, error: { message: 'not logged in' } }
    }
    if (payload.email !== undefined) {
      const nextEmail = payload.email.trim()
      const nextKey = nextEmail.toLowerCase()
      if (nextKey !== currentKey && users.has(nextKey)) {
        return {
          data: { user: null },
          error: {
            message:
              'A user with this email address has already been registered'
          }
        }
      }
      if (nextKey !== currentKey) {
        users.delete(currentKey)
        user.email = nextEmail
        users.set(nextKey, user)
        session = { ...session, user: { ...session.user, email: nextEmail } }
        emit('USER_UPDATED')
      }
    }
    if (payload.password) user.password = payload.password
    return { data: { user: session.user }, error: null }
  },
  resetPasswordForEmail: async () => ({ data: {}, error: null })
}

const channel = () => {
  const instance: any = {
    on: () => instance,
    subscribe: () => instance
  }
  return instance
}

export const createMockSupabase = () => ({
  auth,
  from: (table: string) => createQueryBuilder(table),
  rpc: async (name: string, params: any = {}) => {
    const handler = rpcHandlers[name]
    if (!handler)
      return { data: null, error: { message: `unknown rpc ${name}` } }
    try {
      return { data: handler(params), error: null }
    } catch (error) {
      return {
        data: null,
        error: {
          message: error instanceof Error ? error.message : String(error)
        }
      }
    }
  },
  channel,
  removeChannel: async () => 'ok'
})
