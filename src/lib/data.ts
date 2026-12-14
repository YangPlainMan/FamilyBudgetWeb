import { supabase } from './supabase'
import { expenseSideAmount } from './aggregate'
import {
  canonicalId,
  emojiFor,
  builtInCategories,
  type CategoryKind
} from './categories'
import {
  annualPeriod,
  materializeAnnual,
  materializeMonthly,
  monthlyPeriod,
  type Budget,
  type BudgetCycleSettings,
  type BudgetPeriod,
  type BudgetPeriodKind,
  type BudgetPeriodSnapshot,
  type BudgetPlan,
  type BudgetScope,
  type TransactionRecord,
  type TransactionType
} from './budget'
import {
  compareDates,
  isoDate,
  isoDateTime,
  parseLocalDate,
  todayLocal,
  type LocalDate
} from './date'

export type HouseholdRole = 'owner' | 'admin' | 'member'

export interface Household {
  id: string
  name: string
  owner_id: string
  currency: string
  cycle_start_day: number
  annual_start_month: number
  annual_start_day: number
}

export interface HouseholdMembership {
  household: Household
  role: HouseholdRole
}

export interface FamilyMember {
  userId: string
  displayName: string
  role: HouseholdRole
  status: string
}

export interface CategoryRow {
  id: string
  household_id: string
  name: string
  kind: CategoryKind
  icon: string | null
}

export interface CategoryRollover {
  /** Unused/overspent amount carried into the selected month. */
  carryoverCents: number
  /** Monthly baseline plus carryover. */
  monthlyAvailableCents: number
  /** Monthly baseline × 12. */
  annualBudgetCents: number
  /** Category spending from the annual start through the selected month. */
  annualSpentCents: number
  annualRemainingCents: number
  /** Completed monthly periods before the selected month. */
  monthsElapsed: number
}

export interface MonthData {
  plans: BudgetPlan[]
  categories: CategoryRow[]
  monthly: BudgetPeriodSnapshot | null
  annual: BudgetPeriodSnapshot | null
  transactions: TransactionRecord[]
  /** Keyed by canonical category id. */
  rollovers: Record<string, CategoryRollover>
}

const DB_SCOPE: Record<BudgetScope, string> = {
  monthlyTotal: 'monthly_total',
  monthlyCategory: 'monthly_category',
  annualTotal: 'annual_total'
}

const APP_SCOPE: Record<string, BudgetScope> = {
  monthly_total: 'monthlyTotal',
  monthly_category: 'monthlyCategory',
  annual_total: 'annualTotal'
}

const errorMessage = (error: unknown) =>
  error && typeof error === 'object' && 'message' in error
    ? String((error as { message: unknown }).message)
    : String(error)

const requireData = <T>(data: T | null, error: unknown): T => {
  if (error) throw new Error(errorMessage(error))
  if (data === null) throw new Error('云端没有返回数据')
  return data
}

export const settingsFromHousehold = (household: Household): BudgetCycleSettings => ({
  monthlyStartDay: household.cycle_start_day ?? 1,
  annualStartMonth: household.annual_start_month ?? 1,
  annualStartDay: household.annual_start_day ?? 1
})

export const loadCategories = async (householdId: string): Promise<CategoryRow[]> => {
  const { data, error } = await supabase
    .from('categories')
    .select('id, household_id, name, kind, icon')
    .eq('household_id', householdId)
    .order('name')

  if (error) throw new Error(errorMessage(error))
  return ((data ?? []) as any[]).map((row) => ({
    id: row.id,
    household_id: row.household_id,
    name: row.name,
    kind: row.kind,
    icon: row.icon
  }))
}

const seedCategories = async (householdId: string) => {
  const rows = builtInCategories.map((category) => ({
    household_id: householdId,
    name: category.id,
    kind: category.kind,
    icon: category.emoji
  }))
  const { error } = await supabase
    .from('categories')
    .upsert(rows, { onConflict: 'household_id,name', ignoreDuplicates: true })
  if (error) throw new Error(errorMessage(error))
}

export const ensureCategories = async (
  householdId: string,
  names: { name: string; kind: CategoryKind }[]
): Promise<Map<string, string>> => {
  const existing = await loadCategories(householdId)
  const map = new Map(existing.map((row) => [row.name, row.id]))
  const missing = new Map<string, CategoryKind>()

  for (const item of names) {
    const canonical = canonicalId(item.name)
    if (!map.has(canonical)) {
      missing.set(canonical, item.kind)
    }
  }

  if (missing.size > 0) {
    const rows = [...missing.entries()].map(([name, kind]) => ({
      household_id: householdId,
      name,
      kind,
      icon: emojiFor(name)
    }))
    const { error } = await supabase
      .from('categories')
      .upsert(rows, { onConflict: 'household_id,name', ignoreDuplicates: true })
    if (error) throw new Error(errorMessage(error))

    const refreshed = await loadCategories(householdId)
    for (const row of refreshed) map.set(row.name, row.id)
  }

  return map
}

const seedDefaultPlans = async (
  householdId: string,
  userId: string,
  settings: BudgetCycleSettings
) => {
  const { count, error } = await supabase
    .from('budget_plans')
    .select('id', { count: 'exact', head: true })
    .eq('household_id', householdId)

  if (error) throw new Error(errorMessage(error))
  if ((count ?? 0) > 0) return

  const today = todayLocal()
  const monthly = monthlyPeriod(today, settings)
  const annual = annualPeriod(today, settings)

  const { error: insertError } = await supabase.from('budget_plans').insert([
    {
      household_id: householdId,
      scope: DB_SCOPE.monthlyTotal,
      amount_cents: 300_000,
      effective_from: isoDate(monthly.start),
      active: true,
      created_by: userId
    },
    {
      household_id: householdId,
      scope: DB_SCOPE.annualTotal,
      amount_cents: 3_600_000,
      effective_from: isoDate(annual.start),
      active: true,
      created_by: userId
    }
  ])
  if (insertError) throw new Error(errorMessage(insertError))
}

export const activeHouseholdKey = 'familybudget.activeHousehold'

export const loadMemberships = async (
  userId: string
): Promise<HouseholdMembership[]> => {
  const { data, error } = await supabase
    .from('household_members')
    .select('role, status, households(*)')
    .eq('user_id', userId)
    .eq('status', 'active')
    .order('joined_at')

  if (error) throw new Error(errorMessage(error))

  return ((data ?? []) as any[])
    .filter((row) => row.households)
    .map((row) => ({
      household: row.households as Household,
      role: (row.role ?? 'member') as HouseholdRole
    }))
}

interface HouseholdBootstrapResult {
  memberships: HouseholdMembership[]
  household: Household
  role: HouseholdRole
  categories: CategoryRow[]
}

let householdRequest:
  | { userId: string; promise: Promise<HouseholdBootstrapResult> }
  | null = null

export const ensureHousehold = async (
  userId: string
): Promise<HouseholdBootstrapResult> => {
  if (householdRequest?.userId === userId) {
    return householdRequest.promise
  }

  const promise = ensureHouseholdInner(userId)
  householdRequest = { userId, promise }
  try {
    return await promise
  } finally {
    householdRequest = null
  }
}

const ensureHouseholdInner = async (
  userId: string
): Promise<HouseholdBootstrapResult> => {
  let memberships = await loadMemberships(userId)

  if (memberships.length === 0) {
    const { data: created, error: createError } = await supabase
      .from('households')
      .insert({
        name: '我的家庭',
        owner_id: userId,
        currency: 'CNY',
        cycle_start_day: 1,
        annual_start_month: 1,
        annual_start_day: 1
      })
      .select('*')
      .single()

    const household = requireData(created as Household | null, createError)
    await seedCategories(household.id)
    await seedDefaultPlans(household.id, userId, settingsFromHousehold(household))
    memberships = [{ household, role: 'owner' }]
  }

  const stored =
    typeof localStorage !== 'undefined'
      ? localStorage.getItem(activeHouseholdKey)
      : null
  const active =
    memberships.find((item) => item.household.id === stored) ?? memberships[0]

  return {
    memberships,
    household: active.household,
    role: active.role,
    categories: await loadCategories(active.household.id)
  }
}

export const ensureProfile = async (
  userId: string,
  displayName: string
): Promise<string> => {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, display_name')
    .eq('id', userId)
    .maybeSingle()

  if (error) throw new Error(errorMessage(error))

  if (!data) {
    const { error: insertError } = await supabase
      .from('profiles')
      .upsert(
        { id: userId, display_name: displayName },
        { onConflict: 'id', ignoreDuplicates: true }
      )
    if (insertError) throw new Error(errorMessage(insertError))
    return displayName
  }

  if (!data.display_name) {
    const { error: updateError } = await supabase
      .from('profiles')
      .update({ display_name: displayName })
      .eq('id', userId)
    if (updateError) throw new Error(errorMessage(updateError))
    return displayName
  }

  return data.display_name
}

export const updateProfileName = async (
  userId: string,
  displayName: string
): Promise<void> => {
  const { error } = await supabase.from('profiles').upsert(
    { id: userId, display_name: displayName },
    { onConflict: 'id' }
  )
  if (error) throw new Error(errorMessage(error))
}

export const renameHousehold = async (
  householdId: string,
  name: string
): Promise<void> => {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('家庭名称不能为空')
  const { data, error } = await supabase
    .from('households')
    .update({ name: trimmed })
    .eq('id', householdId)
    .select('id')
  if (error) throw new Error(errorMessage(error))
  if (!data || data.length === 0) {
    throw new Error('没有权限修改家庭名称')
  }
}

export const removeHouseholdMember = async (
  householdId: string,
  userId: string
): Promise<void> => {
  const { data, error } = await supabase
    .from('household_members')
    .delete()
    .eq('household_id', householdId)
    .eq('user_id', userId)
    .select('user_id')
  if (error) throw new Error(errorMessage(error))
  if (!data || data.length === 0) {
    throw new Error('没有权限移除该成员（所有者不能被移除）')
  }
}

export const updateMemberRole = async (
  householdId: string,
  userId: string,
  role: 'admin' | 'member'
): Promise<void> => {
  const { data, error } = await supabase
    .from('household_members')
    .update({ role })
    .eq('household_id', householdId)
    .eq('user_id', userId)
    .select('user_id')
  if (error) throw new Error(errorMessage(error))
  if (!data || data.length === 0) {
    throw new Error('没有权限修改该成员角色')
  }
}

export const loadMembers = async (
  householdId: string,
  currentUserId?: string
): Promise<FamilyMember[]> => {
  const { data, error } = await supabase
    .from('household_members')
    .select('user_id, role, status, joined_at')
    .eq('household_id', householdId)
    .eq('status', 'active')
    .order('joined_at')

  if (error) throw new Error(errorMessage(error))

  const rows = (data ?? []) as any[]
  const ids = rows.map((row) => row.user_id)
  let names = new Map<string, string>()

  if (ids.length > 0) {
    const { data: profiles, error: profileError } = await supabase
      .from('profiles')
      .select('id, display_name')
      .in('id', ids)
    if (profileError) throw new Error(errorMessage(profileError))
    names = new Map(
      ((profiles ?? []) as any[])
        .filter((profile) => profile.display_name)
        .map((profile) => [profile.id, profile.display_name])
    )
  }

  return rows.map((row) => ({
    userId: row.user_id,
    displayName:
      names.get(row.user_id) ??
      (row.user_id === currentUserId
        ? '我'
        : `成员 ${String(row.user_id).slice(0, 4)}`),
    role: (row.role ?? 'member') as HouseholdRole,
    status: row.status
  }))
}

export const createHouseholdInvite = async (
  householdId: string,
  role: 'admin' | 'member' = 'member'
): Promise<{ token: string; expiresAt?: string }> => {
  const { data, error } = await supabase.rpc('create_household_invite', {
    target_household: householdId,
    invite_role: role,
    invite_email: null,
    valid_days: 7
  })
  if (error) throw new Error(errorMessage(error))

  const row = Array.isArray(data) ? data[0] : data
  if (!row?.token) throw new Error('生成邀请失败')
  return { token: row.token, expiresAt: row.expires_at }
}

export const acceptHouseholdInvite = async (
  token: string
): Promise<string> => {
  const { data, error } = await supabase.rpc('accept_household_invite', {
    invite_token: token
  })
  if (error) throw new Error(errorMessage(error))
  return data as string
}

export const extractInviteToken = (input: string): string => {
  const trimmed = input.trim()
  if (!trimmed) return ''
  try {
    const url = new URL(trimmed)
    return url.searchParams.get('invite') ?? trimmed
  } catch {
    return trimmed
  }
}

export const loadPlans = async (
  householdId: string,
  preloadedCategories?: CategoryRow[] | Promise<CategoryRow[]>
): Promise<BudgetPlan[]> => {
  const [{ data, error }, categories] = await Promise.all([
    supabase
      .from('budget_plans')
      .select('id, scope, category_id, amount_cents, effective_from, active')
      .eq('household_id', householdId)
      .order('effective_from'),
    preloadedCategories ?? loadCategories(householdId)
  ])

  if (error) throw new Error(errorMessage(error))
  const categoryNames = new Map(categories.map((row) => [row.id, row.name]))

  return ((data ?? []) as any[]).map((row) => ({
    id: row.id,
    scope: APP_SCOPE[row.scope] ?? 'monthlyTotal',
    category: row.category_id ? categoryNames.get(row.category_id) ?? null : null,
    amountCents: row.amount_cents,
    effectiveFrom: parseLocalDate(row.effective_from),
    active: row.active
  }))
}

const ensurePeriod = async (
  householdId: string,
  kind: BudgetPeriodKind,
  period: BudgetPeriod
): Promise<string> => {
  const { data, error } = await supabase
    .from('budget_periods')
    .upsert(
      {
        household_id: householdId,
        kind,
        start_date: isoDate(period.start),
        end_date: isoDate(period.end)
      },
      { onConflict: 'household_id,kind,start_date' }
    )
    .select('id')
    .single()

  return (requireData(data as { id: string } | null, error)).id
}

const loadSnapshot = async (
  householdId: string,
  kind: BudgetPeriodKind,
  anchor: LocalDate,
  settings: BudgetCycleSettings,
  plans: BudgetPlan[],
  categoryNames: Map<string, string>,
  userId: string
): Promise<BudgetPeriodSnapshot | null> => {
  const period =
    kind === 'monthly' ? monthlyPeriod(anchor, settings) : annualPeriod(anchor, settings)

  const { data: periodRow, error: periodError } = await supabase
    .from('budget_periods')
    .select('id, start_date, end_date')
    .eq('household_id', householdId)
    .eq('kind', kind)
    .eq('start_date', isoDate(period.start))
    .maybeSingle()

  if (periodError) throw new Error(errorMessage(periodError))

  let periodId = (periodRow as any)?.id as string | undefined
  let rows: any[] = []

  if (periodId) {
    const { data: instances, error } = await supabase
      .from('budget_instances')
      .select('id, scope, category_id, amount_cents, source_plan_id')
      .eq('period_id', periodId)
    if (error) throw new Error(errorMessage(error))
    rows = (instances ?? []) as any[]
  } else {
    const materialized =
      kind === 'monthly'
        ? materializeMonthly(anchor, plans, settings)
        : materializeAnnual(anchor, plans, settings)

    if (materialized.budgets.length === 0) return materialized

    periodId = await ensurePeriod(householdId, kind, period)

    const categoryMap = await ensureCategories(
      householdId,
      materialized.budgets
        .filter((budget) => Boolean(budget.category))
        .map((budget) => ({
          name: budget.category as string,
          kind: 'expense' as CategoryKind
        }))
    )

    const insertRows = materialized.budgets.map((budget) => ({
      id: budget.id,
      period_id: periodId,
      scope: DB_SCOPE[budget.scope],
      category_id: budget.category
        ? categoryMap.get(canonicalId(budget.category)) ?? null
        : null,
      amount_cents: budget.amountCents,
      source_plan_id: budget.sourcePlanID ?? null
    }))

    const { error: insertError } = await supabase
      .from('budget_instances')
      .insert(insertRows)
    if (insertError) throw new Error(errorMessage(insertError))

    const { data: saved, error: savedError } = await supabase
      .from('budget_instances')
      .select('id, scope, category_id, amount_cents, source_plan_id')
      .eq('period_id', periodId)
    if (savedError) throw new Error(errorMessage(savedError))
    rows = (saved ?? []) as any[]
  }

  const budgets: Budget[] = rows.map((row) => ({
    id: row.id,
    scope: APP_SCOPE[row.scope] ?? 'monthlyTotal',
    period,
    category: row.category_id ? categoryNames.get(row.category_id) ?? null : null,
    amountCents: row.amount_cents,
    sourcePlanID: row.source_plan_id
  }))

  return { period, budgets }
}

const loadTransactions = async (
  householdId: string,
  start: LocalDate,
  end: LocalDate
): Promise<TransactionRecord[]> => {
  const { data, error } = await supabase
    .from('transactions')
    .select(
      'id, occurred_at, occurred_on, type, amount_cents, category_id, created_by, note, created_at, categories(name)'
    )
    .eq('household_id', householdId)
    .gte('occurred_on', isoDate(start))
    .lt('occurred_on', isoDate(end))
    .order('occurred_on', { ascending: false })
    .order('created_at', { ascending: false })

  if (error) throw new Error(errorMessage(error))

  return ((data ?? []) as any[]).map((row) => {
    const category = Array.isArray(row.categories) ? row.categories[0] : row.categories
    return {
      id: row.id,
      occurredAt: row.occurred_at,
      occurredOn: parseLocalDate(row.occurred_on),
      type: row.type,
      amountCents: row.amount_cents,
      category: category?.name ?? 'Others',
      categoryId: row.category_id,
      createdBy: row.created_by,
      note: row.note ?? '',
      account: 'Default',
      currency: 'CNY',
      source: 'web',
      createdAt: row.created_at
    }
  })
}

/**
 * Category rollover for the selected month. Annual transactions are indexed by
 * canonical category once, so each category budget walks only its own rows
 * instead of rescanning the full annual window. Numerically identical to the
 * previous per-category full scan.
 */
export const computeRollovers = (
  monthly: BudgetPeriodSnapshot | null,
  plans: BudgetPlan[],
  yearTransactions: TransactionRecord[],
  settings: BudgetCycleSettings,
  yearPeriod: BudgetPeriod
): Record<string, CategoryRollover> => {
  const rollovers: Record<string, CategoryRollover> = {}
  if (!monthly) return rollovers

  const period = monthly.period
  const transactionsByCategory = new Map<string, TransactionRecord[]>()
  for (const transaction of yearTransactions) {
    if (transaction.type !== 'expense' && transaction.type !== 'refund') {
      continue
    }
    const key = canonicalId(transaction.category)
    const list = transactionsByCategory.get(key)
    if (list) {
      list.push(transaction)
    } else {
      transactionsByCategory.set(key, [transaction])
    }
  }

  const planStarts = new Map<string, LocalDate>()
  for (const plan of plans) {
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

  for (const budget of monthly.budgets) {
    if (budget.scope !== 'monthlyCategory' || !budget.category) continue
    const key = canonicalId(budget.category)
    const planStart = planStarts.get(key)
    const startDate =
      planStart && compareDates(planStart, yearPeriod.start) > 0
        ? planStart
        : yearPeriod.start
    const startPeriod = monthlyPeriod(startDate, settings)

    if (compareDates(startPeriod.start, period.end) >= 0) {
      continue
    }

    const monthsElapsed = Math.max(
      0,
      (period.start.year - startPeriod.start.year) * 12 +
        (period.start.month - startPeriod.start.month)
    )
    const startOffset = Math.max(
      0,
      (startPeriod.start.year - yearPeriod.start.year) * 12 +
        (startPeriod.start.month - yearPeriod.start.month)
    )
    const monthsInYear = Math.max(0, 12 - startOffset)

    let spentBefore = 0
    let annualSpent = 0

    for (const transaction of transactionsByCategory.get(key) ?? []) {
      if (compareDates(transaction.occurredOn, startPeriod.start) < 0) {
        continue
      }
      const signed =
        transaction.type === 'refund'
          ? -transaction.amountCents
          : transaction.amountCents
      if (compareDates(transaction.occurredOn, period.start) < 0) {
        spentBefore += signed
      }
      if (compareDates(transaction.occurredOn, period.end) < 0) {
        annualSpent += signed
      }
    }

    const annualBudgetCents = budget.amountCents * monthsInYear
    const carryoverCents = monthsElapsed * budget.amountCents - spentBefore
    rollovers[key] = {
      carryoverCents,
      monthlyAvailableCents: budget.amountCents + carryoverCents,
      annualBudgetCents,
      annualSpentCents: annualSpent,
      annualRemainingCents: annualBudgetCents - annualSpent,
      monthsElapsed
    }
  }

  return rollovers
}

export const loadMonth = async (
  household: Household,
  anchor: LocalDate,
  options: { includeAnnual?: boolean } = {}
): Promise<MonthData> => {
  const settings = settingsFromHousehold(household)
  const period = monthlyPeriod(anchor, settings)
  const yearPeriod = annualPeriod(anchor, settings)
  const categoriesPromise = loadCategories(household.id)

  // Categories and plans share one request. Loading the annual transaction
  // window lets us calculate category rollover without a second query.
  const [categories, plans, yearTransactions] = await Promise.all([
    categoriesPromise,
    loadPlans(household.id, categoriesPromise),
    loadTransactions(household.id, yearPeriod.start, yearPeriod.end)
  ])
  const transactions = yearTransactions.filter(
    (transaction) =>
      compareDates(transaction.occurredOn, period.start) >= 0 &&
      compareDates(transaction.occurredOn, period.end) < 0
  )
  const categoryNames = new Map(categories.map((row) => [row.id, row.name]))

  const monthly = await loadSnapshot(
    household.id,
    'monthly',
    anchor,
    settings,
    plans,
    categoryNames,
    household.owner_id
  )
  const annual = options.includeAnnual
    ? await loadSnapshot(
        household.id,
        'annual',
        anchor,
        settings,
        plans,
        categoryNames,
        household.owner_id
      )
    : null

  const rollovers = computeRollovers(
    monthly,
    plans,
    yearTransactions,
    settings,
    yearPeriod
  )

  return { plans, categories, monthly, annual, transactions, rollovers }
}

export const addTransaction = async (
  household: Household,
  userId: string,
  input: {
    type: TransactionType
    amountCents: number
    category: string
    note: string
    occurredOn: LocalDate
  }
): Promise<void> => {
  const kind: CategoryKind =
    input.type === 'income' ? 'income' : 'expense'
  const categoryMap = await ensureCategories(household.id, [
    { name: input.category, kind }
  ])
  const categoryId = categoryMap.get(canonicalId(input.category)) ?? null

  const today = todayLocal()
  const occurredAt =
    compareDates(input.occurredOn, today) === 0
      ? isoDateTime(new Date())
      : isoDateTime(new Date(`${isoDate(input.occurredOn)}T12:00:00`))

  const { error } = await supabase.from('transactions').insert({
    household_id: household.id,
    created_by: userId,
    type: input.type,
    amount_cents: input.amountCents,
    category_id: categoryId,
    occurred_at: occurredAt,
    occurred_on: isoDate(input.occurredOn),
    note: input.note,
    visibility: 'household'
  })
  if (error) throw new Error(errorMessage(error))
}

export const updateTransaction = async (
  householdId: string,
  transactionId: string,
  input: {
    type: TransactionType
    amountCents: number
    category: string
    note: string
    occurredOn: LocalDate
    occurredAt: string
  }
): Promise<void> => {
  const kind: CategoryKind = input.type === 'income' ? 'income' : 'expense'
  const categoryMap = await ensureCategories(householdId, [
    { name: input.category, kind }
  ])
  const categoryId = categoryMap.get(canonicalId(input.category)) ?? null

  const { data, error } = await supabase
    .from('transactions')
    .update({
      type: input.type,
      amount_cents: input.amountCents,
      category_id: categoryId,
      occurred_at: input.occurredAt,
      occurred_on: isoDate(input.occurredOn),
      note: input.note
    })
    .eq('id', transactionId)
    .select('id')

  if (error) throw new Error(errorMessage(error))
  if (!data || data.length === 0) {
    throw new Error('没有权限修改这笔流水')
  }
}

export const deleteTransaction = async (id: string): Promise<void> => {
  const { error } = await supabase.from('transactions').delete().eq('id', id)
  if (error) throw new Error(errorMessage(error))
}

const insertPlanRows = async (
  householdId: string,
  userId: string,
  settings: BudgetCycleSettings,
  monthlyTotalCents: number,
  annualTotalCents: number,
  categories: { name: string; cents: number }[]
) => {
  const today = todayLocal()
  const monthly = monthlyPeriod(today, settings)
  const annual = annualPeriod(today, settings)
  const categoryMap = await ensureCategories(
    householdId,
    categories.map((item) => ({ name: item.name, kind: 'expense' as CategoryKind }))
  )

  const { error: deactivateError } = await supabase
    .from('budget_plans')
    .update({ active: false })
    .eq('household_id', householdId)
    .eq('active', true)
  if (deactivateError) throw new Error(errorMessage(deactivateError))

  const rows: any[] = [
    {
      household_id: householdId,
      scope: DB_SCOPE.monthlyTotal,
      amount_cents: monthlyTotalCents,
      effective_from: isoDate(monthly.end),
      active: true,
      created_by: userId
    },
    ...categories.map((item) => ({
      household_id: householdId,
      scope: DB_SCOPE.monthlyCategory,
      category_id: categoryMap.get(canonicalId(item.name)) ?? null,
      amount_cents: item.cents,
      effective_from: isoDate(monthly.end),
      active: true,
      created_by: userId
    })),
    {
      household_id: householdId,
      scope: DB_SCOPE.annualTotal,
      amount_cents: annualTotalCents,
      effective_from: isoDate(annual.end),
      active: true,
      created_by: userId
    }
  ]

  const { error } = await supabase.from('budget_plans').insert(rows)
  if (error) throw new Error(errorMessage(error))
}

export const saveBudget = async (
  household: Household,
  userId: string,
  settings: BudgetCycleSettings,
  anchor: LocalDate,
  monthlyTotalCents: number,
  annualTotalCents: number,
  categories: { name: string; cents: number }[]
): Promise<void> => {
  const monthly = monthlyPeriod(anchor, settings)
  const annual = annualPeriod(anchor, settings)
  const categoryMap = await ensureCategories(
    household.id,
    categories.map((item) => ({ name: item.name, kind: 'expense' as CategoryKind }))
  )

  const { error: householdError } = await supabase
    .from('households')
    .update({
      cycle_start_day: settings.monthlyStartDay,
      annual_start_month: settings.annualStartMonth,
      annual_start_day: settings.annualStartDay
    })
    .eq('id', household.id)
  if (householdError) throw new Error(errorMessage(householdError))

  const monthlyPeriodId = await ensurePeriod(household.id, 'monthly', monthly)
  const { error: deleteMonthlyError } = await supabase
    .from('budget_instances')
    .delete()
    .eq('period_id', monthlyPeriodId)
  if (deleteMonthlyError) throw new Error(errorMessage(deleteMonthlyError))

  const monthlyRows: any[] = [
    {
      period_id: monthlyPeriodId,
      scope: DB_SCOPE.monthlyTotal,
      amount_cents: monthlyTotalCents,
      category_id: null,
      source_plan_id: null
    },
    ...categories.map((item) => ({
      period_id: monthlyPeriodId,
      scope: DB_SCOPE.monthlyCategory,
      category_id: categoryMap.get(canonicalId(item.name)) ?? null,
      amount_cents: item.cents,
      source_plan_id: null
    }))
  ]
  const { error: monthlyError } = await supabase
    .from('budget_instances')
    .insert(monthlyRows)
  if (monthlyError) throw new Error(errorMessage(monthlyError))

  const annualPeriodId = await ensurePeriod(household.id, 'annual', annual)
  const { error: deleteAnnualError } = await supabase
    .from('budget_instances')
    .delete()
    .eq('period_id', annualPeriodId)
  if (deleteAnnualError) throw new Error(errorMessage(deleteAnnualError))

  const { error: annualError } = await supabase.from('budget_instances').insert({
    period_id: annualPeriodId,
    scope: DB_SCOPE.annualTotal,
    amount_cents: annualTotalCents,
    category_id: null,
    source_plan_id: null
  })
  if (annualError) throw new Error(errorMessage(annualError))

  await insertPlanRows(
    household.id,
    userId,
    settings,
    monthlyTotalCents,
    annualTotalCents,
    categories
  )
}

export interface ArchiveJson {
  schemaVersion: number
  exportedAt: string
  plans: any[]
  periods: any[]
  transactions: any[]
}

export const exportArchive = async (householdId: string): Promise<ArchiveJson> => {
  const [plansResult, periodsResult, transactionsResult, categories] = await Promise.all([
    supabase
      .from('budget_plans')
      .select('id, scope, category_id, amount_cents, effective_from, active')
      .eq('household_id', householdId),
    supabase
      .from('budget_periods')
      .select('id, kind, start_date, end_date')
      .eq('household_id', householdId),
    supabase
      .from('transactions')
      .select(
        'id, occurred_at, occurred_on, type, amount_cents, category_id, note, created_at'
      )
      .eq('household_id', householdId)
      .order('occurred_on'),
    loadCategories(householdId)
  ])

  if (plansResult.error) throw new Error(errorMessage(plansResult.error))
  if (periodsResult.error) throw new Error(errorMessage(periodsResult.error))
  if (transactionsResult.error) throw new Error(errorMessage(transactionsResult.error))

  const categoryNames = new Map(categories.map((row) => [row.id, row.name]))
  const periods = (periodsResult.data ?? []) as any[]
  const periodIds = periods.map((period) => period.id)
  let instanceRows: any[] = []

  if (periodIds.length > 0) {
    const { data, error } = await supabase
      .from('budget_instances')
      .select('id, period_id, scope, category_id, amount_cents, source_plan_id')
      .in('period_id', periodIds)
    if (error) throw new Error(errorMessage(error))
    instanceRows = (data ?? []) as any[]
  }

  const budgetsByPeriod = new Map<string, any[]>()
  for (const row of instanceRows) {
    const list = budgetsByPeriod.get(row.period_id) ?? []
    list.push(row)
    budgetsByPeriod.set(row.period_id, list)
  }

  const localDate = (iso: string) => {
    const date = parseLocalDate(iso)
    return { year: date.year, month: date.month, day: date.day }
  }

  return {
    schemaVersion: 1,
    exportedAt: isoDateTime(new Date()),
    plans: ((plansResult.data ?? []) as any[]).map((row) => ({
      id: row.id,
      scope: APP_SCOPE[row.scope] ?? 'monthlyTotal',
      ...(row.category_id
        ? { category: categoryNames.get(row.category_id) ?? null }
        : {}),
      amountCents: row.amount_cents,
      effectiveFrom: localDate(row.effective_from),
      active: row.active
    })),
    periods: periods.map((period) => {
      const periodValue = {
        kind: period.kind,
        start: localDate(period.start_date),
        end: localDate(period.end_date)
      }
      return {
        period: periodValue,
        budgets: (budgetsByPeriod.get(period.id) ?? []).map((row) => ({
          id: row.id,
          scope: APP_SCOPE[row.scope] ?? 'monthlyTotal',
          period: periodValue,
          ...(row.category_id
            ? { category: categoryNames.get(row.category_id) ?? null }
            : {}),
          amountCents: row.amount_cents,
          ...(row.source_plan_id ? { sourcePlanID: row.source_plan_id } : {})
        }))
      }
    }),
    transactions: ((transactionsResult.data ?? []) as any[]).map((row) => ({
      id: row.id,
      occurredAt: isoDateTime(new Date(row.occurred_at)),
      occurredOn: localDate(row.occurred_on),
      type: row.type,
      amountCents: row.amount_cents,
      category: row.category_id
        ? categoryNames.get(row.category_id) ?? 'Others'
        : 'Others',
      note: row.note ?? '',
      account: 'Default',
      currency: 'CNY',
      source: 'web',
      createdAt: isoDateTime(new Date(row.created_at))
    }))
  }
}

const chunk = <T,>(items: T[], size: number): T[][] => {
  const chunks: T[][] = []
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size))
  }
  return chunks
}

export const importArchive = async (
  householdId: string,
  userId: string,
  archive: ArchiveJson
): Promise<{ transactions: number; plans: number; periods: number }> => {
  if (archive.schemaVersion !== 1) {
    throw new Error('不支持的备份版本')
  }

  const categoryRequests = new Map<string, CategoryKind>()
  for (const transaction of archive.transactions ?? []) {
    categoryRequests.set(
      canonicalId(transaction.category ?? 'Others'),
      transaction.type === 'income' ? 'income' : 'expense'
    )
  }
  for (const plan of archive.plans ?? []) {
    if (plan.category) {
      categoryRequests.set(canonicalId(plan.category), 'expense')
    }
  }
  for (const snapshot of archive.periods ?? []) {
    for (const budget of snapshot.budgets ?? []) {
      if (budget.category) {
        categoryRequests.set(canonicalId(budget.category), 'expense')
      }
    }
  }

  const categoryMap = await ensureCategories(
    householdId,
    [...categoryRequests.entries()].map(([name, kind]) => ({ name, kind }))
  )

  const transactionRows = (archive.transactions ?? []).map((transaction) => ({
    id: transaction.id,
    household_id: householdId,
    created_by: userId,
    type: transaction.type,
    amount_cents: transaction.amountCents,
    category_id:
      categoryMap.get(canonicalId(transaction.category ?? 'Others')) ?? null,
    occurred_at: isoDateTime(new Date(transaction.occurredAt)),
    occurred_on: `${transaction.occurredOn.year}-${String(
      transaction.occurredOn.month
    ).padStart(2, '0')}-${String(transaction.occurredOn.day).padStart(2, '0')}`,
    note: transaction.note ?? '',
    visibility: 'household',
    created_at: isoDateTime(new Date(transaction.createdAt))
  }))

  let insertedTransactions = 0
  for (const batch of chunk(transactionRows, 200)) {
    const { data, error } = await supabase
      .from('transactions')
      .upsert(batch, { onConflict: 'id', ignoreDuplicates: true })
      .select('id')
    if (error) throw new Error(errorMessage(error))
    insertedTransactions += (data ?? []).length
  }

  const planRows = (archive.plans ?? []).map((plan) => ({
    id: plan.id,
    household_id: householdId,
    scope: DB_SCOPE[plan.scope as BudgetScope] ?? plan.scope,
    category_id: plan.category
      ? categoryMap.get(canonicalId(plan.category)) ?? null
      : null,
    amount_cents: plan.amountCents,
    effective_from: `${plan.effectiveFrom.year}-${String(
      plan.effectiveFrom.month
    ).padStart(2, '0')}-${String(plan.effectiveFrom.day).padStart(2, '0')}`,
    active: plan.active,
    created_by: userId
  }))

  let insertedPlans = 0
  if (planRows.length > 0) {
    const { error: deactivateError } = await supabase
      .from('budget_plans')
      .update({ active: false })
      .eq('household_id', householdId)
      .eq('active', true)
    if (deactivateError) throw new Error(errorMessage(deactivateError))

    const { data, error } = await supabase
      .from('budget_plans')
      .upsert(planRows, { onConflict: 'id', ignoreDuplicates: false })
      .select('id')
    if (error) throw new Error(errorMessage(error))
    insertedPlans = (data ?? []).length
  }

  let importedPeriods = 0
  for (const snapshot of archive.periods ?? []) {
    const period = snapshot.period
    const startDate = `${period.start.year}-${String(period.start.month).padStart(
      2,
      '0'
    )}-${String(period.start.day).padStart(2, '0')}`
    const endDate = `${period.end.year}-${String(period.end.month).padStart(
      2,
      '0'
    )}-${String(period.end.day).padStart(2, '0')}`

    const { data: existingPeriod, error: findError } = await supabase
      .from('budget_periods')
      .select('id')
      .eq('household_id', householdId)
      .eq('kind', period.kind)
      .eq('start_date', startDate)
      .maybeSingle()
    if (findError) throw new Error(errorMessage(findError))

    let periodId = (existingPeriod as any)?.id as string | undefined
    if (periodId) {
      const { error: deleteError } = await supabase
        .from('budget_instances')
        .delete()
        .eq('period_id', periodId)
      if (deleteError) throw new Error(errorMessage(deleteError))
    } else {
      const { data: createdPeriod, error: periodError } = await supabase
        .from('budget_periods')
        .insert({
          household_id: householdId,
          kind: period.kind,
          start_date: startDate,
          end_date: endDate
        })
        .select('id')
        .single()
      periodId = requireData(createdPeriod as { id: string } | null, periodError).id
    }

    const rows = (snapshot.budgets ?? []).map((budget: any) => ({
      id: budget.id,
      period_id: periodId,
      scope: DB_SCOPE[budget.scope as BudgetScope] ?? budget.scope,
      category_id: budget.category
        ? categoryMap.get(canonicalId(budget.category)) ?? null
        : null,
      amount_cents: budget.amountCents,
      source_plan_id: budget.sourcePlanID ?? null
    }))

    if (rows.length > 0) {
      const { error } = await supabase.from('budget_instances').insert(rows)
      if (error) throw new Error(errorMessage(error))
    }
    importedPeriods += 1
  }

  return {
    transactions: insertedTransactions,
    plans: insertedPlans,
    periods: importedPeriods
  }
}

export const categorySpendingFrom = (
  transactions: TransactionRecord[]
): { name: string; cents: number }[] => {
  const totals = new Map<string, number>()

  for (const transaction of transactions) {
    if (transaction.type !== 'expense' && transaction.type !== 'refund') continue
    const key = canonicalId(transaction.category)
    totals.set(
      key,
      (totals.get(key) ?? 0) + expenseSideAmount(transaction)
    )
  }

  return [...totals.entries()]
    .filter(([, cents]) => cents > 0)
    .map(([name, cents]) => ({ name, cents }))
    .sort((left, right) => right.cents - left.cents)
}
