import { supabase } from './supabase'
import { isUniqueViolationError, userError } from './errors'
import { fetchAllPages } from './pagination'
import { validateImportCounts } from './importLimits'
import { isVersionConflictError, newClientId, type OutboxOp } from './outbox'
import {
  excludeActivityTransactions,
  mapActivityRow,
  type Activity,
  type ActivityInput
} from './activityBudget'
import {
  mapRecurringOccurrenceRow,
  mapRecurringRuleRow,
  type RecurringOccurrence,
  type RecurringRule,
  type RecurringRuleInput
} from './recurring'
import { type CategoryKind } from './categories'
import { buildCategoryTree, resolveImportCategory } from './categoryTree'
import { isLegacyInternalName } from './categoryTemplate'
import {
  DEFAULT_TAG_COLOR,
  DEFAULT_TAG_EMOJI,
  MAX_TAGS_PER_TRANSACTION,
  isTagArchived,
  normalizeTagName,
  sanitizeTagDefinition,
  sortTagsForDisplay,
  tagNameKey,
  tagsForIds,
  validateTagColor,
  validateTagEmoji,
  validateTagIdsForTransaction,
  validateTagName,
  type SanitizedTagDefinition,
  type TagRow
} from './tags'

export type { TagRow } from './tags'
import {
  annualPeriod,
  categoryKey,
  materializeAnnual,
  materializeMonthly,
  monthlyPeriod,
  nextMonthlyPeriod,
  previousMonthlyPeriod,
  type Budget,
  type BudgetCycleSettings,
  type BudgetPeriod,
  type BudgetPeriodKind,
  type BudgetPeriodSnapshot,
  type BudgetPlan,
  type BudgetScope,
  type TransactionInput,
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
  category_rollover_enabled?: boolean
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
  /** Stable internal name used by imports/CSV; never shown directly. */
  name: string
  kind: CategoryKind
  icon: string | null
  parent_id: string | null
  display_name: string | null
  color: string | null
  sort_order: number
  default_collapsed: boolean
  archived_at: string | null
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
  /**
   * Previous month's base budget minus its net spending.
   * Positive = 上月结余, negative = 上月超支; null when the plan started
   * in the selected month (no previous budget month).
   */
  lastMonthBalanceCents?: number | null
}

export interface MonthData {
  plans: BudgetPlan[]
  categories: CategoryRow[]
  tags: TagRow[]
  monthly: BudgetPeriodSnapshot | null
  annual: BudgetPeriodSnapshot | null
  transactions: TransactionRecord[]
  /** Keyed by canonical category id. */
  rollovers: Record<string, CategoryRollover>
  /** Recurring rules/occurrences; optional for old cached MonthData. */
  recurringRules?: RecurringRule[]
  recurringOccurrences?: RecurringOccurrence[]
  /** Activity / event envelopes (independent budgets linked by tag). */
  activities?: Activity[]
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

const rawErrorMessage = (error: unknown) =>
  error && typeof error === 'object' && 'message' in error
    ? String((error as { message: unknown }).message)
    : String(error)

const errorMessage = (error: unknown) => userError(error)

const requireData = <T>(data: T | null, error: unknown): T => {
  if (error) throw new Error(errorMessage(error))
  if (data === null) throw new Error('云端没有返回数据')
  return data
}

export const settingsFromHousehold = (
  household: Household
): BudgetCycleSettings => ({
  monthlyStartDay: household.cycle_start_day ?? 1,
  annualStartMonth: household.annual_start_month ?? 1,
  annualStartDay: household.annual_start_day ?? 1
})

export const loadCategories = async (
  householdId: string
): Promise<CategoryRow[]> => {
  const { data, error } = await supabase
    .from('categories')
    .select(
      'id, household_id, name, kind, icon, parent_id, display_name, color, sort_order, default_collapsed, archived_at'
    )
    .eq('household_id', householdId)
    .order('sort_order')
    .order('name')

  if (error) throw new Error(errorMessage(error))
  return ((data ?? []) as any[]).map((row) => ({
    id: row.id,
    household_id: row.household_id,
    name: row.name,
    kind: row.kind,
    icon: row.icon,
    parent_id: row.parent_id ?? null,
    display_name: row.display_name ?? null,
    color: row.color ?? null,
    sort_order: row.sort_order ?? 0,
    default_collapsed: row.default_collapsed === true,
    archived_at: row.archived_at ?? null
  }))
}

const mapTagRow = (row: any): TagRow => ({
  id: row.id,
  household_id: row.household_id,
  name: row.name,
  emoji: row.emoji ?? DEFAULT_TAG_EMOJI,
  color: row.color ?? DEFAULT_TAG_COLOR,
  sort_order: row.sort_order ?? 0,
  archived_at: row.archived_at ?? null
})

export const loadTags = async (householdId: string): Promise<TagRow[]> => {
  const { data, error } = await supabase
    .from('tags')
    .select('id, household_id, name, emoji, color, sort_order, archived_at')
    .eq('household_id', householdId)
    .order('sort_order')
    .order('name')

  if (error) throw new Error(errorMessage(error))
  return sortTagsForDisplay(((data ?? []) as any[]).map(mapTagRow))
}

const tagMutationError = (error: unknown) => {
  const message = rawErrorMessage(error)
  if (/duplicate key|unique constraint/i.test(message)) {
    return new Error('同一家庭已有同名标签（不区分大小写）')
  }
  return new Error(userError(error))
}

export interface TagMutation {
  name: string
  emoji: string
  color: string
  sortOrder?: number
}

const validateTagMutation = (input: Partial<TagMutation>) => {
  if (input.name !== undefined) {
    const nameError = validateTagName(input.name)
    if (nameError) throw new Error(nameError)
  }
  if (input.emoji !== undefined) {
    const emojiError = validateTagEmoji(input.emoji)
    if (emojiError) throw new Error(emojiError)
  }
  if (input.color !== undefined) {
    const colorError = validateTagColor(input.color)
    if (colorError) throw new Error(colorError)
  }
}

export const createTag = async (
  householdId: string,
  userId: string,
  input: TagMutation
): Promise<TagRow> => {
  validateTagMutation(input)
  const { data, error } = await supabase
    .from('tags')
    .insert({
      household_id: householdId,
      name: normalizeTagName(input.name),
      emoji: input.emoji.trim(),
      color: input.color.trim(),
      sort_order: input.sortOrder ?? 0,
      created_by: userId
    })
    .select('id, household_id, name, emoji, color, sort_order, archived_at')
    .single()
  if (error) throw tagMutationError(error)
  if (!data) throw new Error('创建标签失败，请重试')
  return mapTagRow(data)
}

export const updateTag = async (
  tagId: string,
  input: Partial<TagMutation & { archivedAt: string | null }>
): Promise<void> => {
  validateTagMutation(input)
  const row: Record<string, unknown> = {}
  if (input.name !== undefined) row.name = normalizeTagName(input.name)
  if (input.emoji !== undefined) row.emoji = input.emoji.trim()
  if (input.color !== undefined) row.color = input.color.trim()
  if (input.sortOrder !== undefined) row.sort_order = input.sortOrder
  if (input.archivedAt !== undefined) row.archived_at = input.archivedAt
  if (Object.keys(row).length === 0) return

  const { data, error } = await supabase
    .from('tags')
    .update(row)
    .eq('id', tagId)
    .select('id')
  if (error) throw tagMutationError(error)
  if (!data || data.length === 0) {
    throw new Error('没有权限修改标签')
  }
}

const TAG_USAGE_TAG_BATCH = 120
const TAG_USAGE_PAGE_SIZE = 1000

/**
 * Count transaction_tags links per tag in bounded batches instead of one
 * request per tag. Tag ids are chunked to keep `.in` filters small; rows are
 * paged in deterministic (transaction_id, tag_id) order so counts stay exact
 * beyond PostgREST's default row cap.
 */
export const loadTagUsageCounts = async (
  tagIds: readonly string[]
): Promise<Record<string, number>> => {
  const counts: Record<string, number> = {}
  const uniqueIds = [...new Set(tagIds)]
  if (uniqueIds.length === 0) return counts
  for (const tagId of uniqueIds) counts[tagId] = 0

  for (const batch of chunk(uniqueIds, TAG_USAGE_TAG_BATCH)) {
    let from = 0
    while (true) {
      const { data, error } = await supabase
        .from('transaction_tags')
        .select('tag_id, transaction_id')
        .in('tag_id', batch)
        .order('transaction_id')
        .order('tag_id')
        .range(from, from + TAG_USAGE_PAGE_SIZE - 1)
      if (error) throw new Error(errorMessage(error))
      const rows = (data ?? []) as any[]
      for (const row of rows) {
        if (typeof row?.tag_id === 'string' && row.tag_id in counts) {
          counts[row.tag_id] += 1
        }
      }
      if (rows.length < TAG_USAGE_PAGE_SIZE) break
      from += TAG_USAGE_PAGE_SIZE
    }
  }

  return counts
}

/**
 * New households and the "应用推荐分类" action use the guarded RPC from
 * migration 0009. It only inserts missing template rows and never overwrites
 * edits/archive state; clients do not seed categories directly.
 */
export const seedDefaultCategories = async (
  householdId: string
): Promise<void> => {
  const { error } = await supabase.rpc('seed_default_categories', {
    p_household: householdId
  })
  if (error) throw new Error(errorMessage(error))
}

export interface CategoryMutation {
  displayName: string
  icon: string
  color: string
  sortOrder: number
}

const categoryUpdate = (input: Partial<CategoryMutation>) => {
  const row: Record<string, unknown> = {}
  if (input.displayName !== undefined) {
    const displayName = input.displayName.trim()
    if (!displayName) throw new Error('分类名称不能为空')
    row.display_name = displayName
  }
  if (input.icon !== undefined) row.icon = input.icon
  if (input.color !== undefined) row.color = input.color
  if (input.sortOrder !== undefined) row.sort_order = input.sortOrder
  return row
}

const newCategoryName = () =>
  `__custom.${
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`
  }`

export const createCategory = async (
  householdId: string,
  input: {
    displayName: string
    kind: CategoryKind
    parentId: string | null
    icon: string
    color: string
    sortOrder: number
  }
): Promise<void> => {
  const displayName = input.displayName.trim()
  if (!displayName) throw new Error('分类名称不能为空')
  const { error } = await supabase.from('categories').insert({
    household_id: householdId,
    name: newCategoryName(),
    kind: input.kind,
    icon: input.icon,
    display_name: displayName,
    color: input.color,
    sort_order: input.sortOrder,
    parent_id: input.parentId
  })
  if (error) throw new Error(errorMessage(error))
}

export const updateCategory = async (
  categoryId: string,
  input: Partial<CategoryMutation & { archivedAt: string | null }>
): Promise<void> => {
  const row: Record<string, unknown> = categoryUpdate(input)
  if (input.archivedAt !== undefined) row.archived_at = input.archivedAt
  if (Object.keys(row).length === 0) return

  const { data, error } = await supabase
    .from('categories')
    .update(row)
    .eq('id', categoryId)
    .select('id')
  if (error) throw new Error(errorMessage(error))
  if (!data || data.length === 0) {
    throw new Error('没有权限修改分类')
  }
}

/**
 * Swap two siblings' sort_order values (up/down buttons). Runs in one RPC
 * transaction (0024) so a failure can never leave duplicate sort_order values.
 */
export const swapCategoryOrder = async (
  first: { id: string; sortOrder: number },
  second: { id: string; sortOrder: number }
): Promise<void> => {
  const { error } = await supabase.rpc('swap_category_sort_order', {
    p_first_id: first.id,
    p_second_id: second.id
  })
  if (error) throw new Error(errorMessage(error))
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

let householdRequest: {
  userId: string
  promise: Promise<HouseholdBootstrapResult>
} | null = null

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
    await seedDefaultCategories(household.id)
    await seedDefaultPlans(
      household.id,
      userId,
      settingsFromHousehold(household)
    )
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
  const { error } = await supabase
    .from('profiles')
    .upsert({ id: userId, display_name: displayName }, { onConflict: 'id' })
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

export const acceptHouseholdInvite = async (token: string): Promise<string> => {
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
    category: row.category_id
      ? (categoryNames.get(row.category_id) ?? null)
      : null,
    categoryId: row.category_id ?? null,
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

  return requireData(data as { id: string } | null, error).id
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
    kind === 'monthly'
      ? monthlyPeriod(anchor, settings)
      : annualPeriod(anchor, settings)

  const { data: periodRow, error: periodError } = await supabase
    .from('budget_periods')
    .select(
      'id, start_date, end_date, budget_instances(id, scope, category_id, amount_cents, source_plan_id)'
    )
    .eq('household_id', householdId)
    .eq('kind', kind)
    .eq('start_date', isoDate(period.start))
    .maybeSingle()

  if (periodError) throw new Error(errorMessage(periodError))

  let periodId = (periodRow as any)?.id as string | undefined
  let rows: any[]

  if (periodId) {
    const embedded = (periodRow as any)?.budget_instances
    if (Array.isArray(embedded)) {
      rows = embedded as any[]
    } else {
      // Fallback for older mocks/clients without embedded relation support.
      const { data: instances, error } = await supabase
        .from('budget_instances')
        .select('id, scope, category_id, amount_cents, source_plan_id')
        .eq('period_id', periodId)
      if (error) throw new Error(errorMessage(error))
      rows = (instances ?? []) as any[]
    }
  } else {
    const materialized =
      kind === 'monthly'
        ? materializeMonthly(anchor, plans, settings)
        : materializeAnnual(anchor, plans, settings)

    if (materialized.budgets.length === 0) return materialized

    periodId = await ensurePeriod(householdId, kind, period)

    const insertRows = materialized.budgets.map((budget) => ({
      id: budget.id,
      period_id: periodId,
      scope: DB_SCOPE[budget.scope],
      category_id: budget.categoryId ?? null,
      amount_cents: budget.amountCents,
      source_plan_id: budget.sourcePlanID ?? null
    }))

    const { error: insertError } = await supabase
      .from('budget_instances')
      .insert(insertRows)
    // Two concurrent loads (for example React StrictMode double effects on a
    // fresh account) can both try to create the same snapshot. The unique
    // scope index rejects the loser; treat a unique violation as "another
    // request created it" and read back the winner's rows instead of showing
    // a duplicate-submit error to the user.
    if (insertError && !isUniqueViolationError(insertError)) {
      throw new Error(errorMessage(insertError))
    }

    const { data: saved, error: savedError } = await supabase
      .from('budget_instances')
      .select('id, scope, category_id, amount_cents, source_plan_id')
      .eq('period_id', periodId)
    if (savedError) throw new Error(errorMessage(savedError))
    rows = (saved ?? []) as any[]
    if (insertError && rows.length === 0) {
      throw new Error(errorMessage(insertError))
    }
  }

  const budgets: Budget[] = rows.map((row) => ({
    id: row.id,
    scope: APP_SCOPE[row.scope] ?? 'monthlyTotal',
    period,
    category: row.category_id
      ? (categoryNames.get(row.category_id) ?? null)
      : null,
    categoryId: row.category_id ?? null,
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
  const data = await fetchAllPages<any>((from, to) =>
    supabase
      .from('transactions')
      .select(
        'id, occurred_at, occurred_on, type, amount_cents, category_id, created_by, note, created_at, version, categories(name)'
      )
      .eq('household_id', householdId)
      .is('deleted_at', null)
      .gte('occurred_on', isoDate(start))
      .lt('occurred_on', isoDate(end))
      .order('occurred_on', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to)
  )

  return (data as any[]).map((row) => {
    const category = Array.isArray(row.categories)
      ? row.categories[0]
      : row.categories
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
      createdAt: row.created_at,
      version:
        typeof row.version === 'number'
          ? row.version
          : Number(row.version ?? 1),
      tags: []
    }
  })
}

interface TransactionTagLink {
  transaction_id: string
  tag_id: string
}

const loadTransactionTagLinks = async (
  transactionIds: readonly string[]
): Promise<TransactionTagLink[]> => {
  const links: TransactionTagLink[] = []
  for (const batch of chunk([...transactionIds], 200)) {
    const rows = await fetchAllPages<any>((from, to) =>
      supabase
        .from('transaction_tags')
        .select('transaction_id, tag_id')
        .in('transaction_id', batch)
        .order('transaction_id', { ascending: true })
        .order('tag_id', { ascending: true })
        .range(from, to)
    )
    for (const row of rows) {
      if (
        typeof row.transaction_id === 'string' &&
        typeof row.tag_id === 'string'
      ) {
        links.push({
          transaction_id: row.transaction_id,
          tag_id: row.tag_id
        })
      }
    }
  }
  return links
}

/**
 * Attach household tags to month transactions. Only tags from the loaded
 * household tag list are mapped, and tag rows from another household are
 * dropped defensively in addition to the RLS/trigger guards.
 */
const attachTagsToTransactions = async (
  householdId: string,
  transactions: TransactionRecord[],
  tags: TagRow[]
): Promise<TransactionRecord[]> => {
  if (transactions.length === 0 || tags.length === 0) {
    return transactions.map((transaction) => ({
      ...transaction,
      tags: transaction.tags ?? []
    }))
  }

  const links = await loadTransactionTagLinks(
    transactions.map((transaction) => transaction.id)
  )
  const allowedTags = tags.filter((tag) => tag.household_id === householdId)
  const allowedIds = new Set(allowedTags.map((tag) => tag.id))
  const idsByTransaction = new Map<string, string[]>()

  for (const link of links) {
    if (!allowedIds.has(link.tag_id)) continue
    const list = idsByTransaction.get(link.transaction_id) ?? []
    if (!list.includes(link.tag_id)) list.push(link.tag_id)
    idsByTransaction.set(link.transaction_id, list)
  }

  return transactions.map((transaction) => {
    const ids = idsByTransaction.get(transaction.id) ?? []
    const resolved = tagsForIds(allowedTags, ids)
    return { ...transaction, tags: sortTagsForDisplay(resolved) }
  })
}

/** Loads live transactions for [start, end) with household tags attached. */
export const loadTransactionsRange = async (
  householdId: string,
  start: LocalDate,
  end: LocalDate,
  tags: TagRow[]
): Promise<TransactionRecord[]> => {
  const rows = await loadTransactions(householdId, start, end)
  return attachTagsToTransactions(householdId, rows, tags)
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
  yearPeriod: BudgetPeriod,
  options: { rolloverEnabled?: boolean } = {}
): Record<string, CategoryRollover> => {
  const rolloverEnabled = options.rolloverEnabled !== false
  const rollovers: Record<string, CategoryRollover> = {}
  if (!monthly) return rollovers

  const period = monthly.period
  const previousPeriod = previousMonthlyPeriod(period, settings)
  const transactionsByCategory = new Map<string, TransactionRecord[]>()
  for (const transaction of yearTransactions) {
    if (transaction.type !== 'expense' && transaction.type !== 'refund') {
      continue
    }
    const key = categoryKey(transaction.categoryId, transaction.category)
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
      (!plan.categoryId && !plan.category) ||
      plan.amountCents <= 0
    ) {
      continue
    }
    const key = categoryKey(plan.categoryId, plan.category)
    const existing = planStarts.get(key)
    if (!existing || compareDates(plan.effectiveFrom, existing) < 0) {
      planStarts.set(key, plan.effectiveFrom)
    }
  }

  for (const budget of monthly.budgets) {
    if (
      budget.scope !== 'monthlyCategory' ||
      (!budget.categoryId && !budget.category)
    ) {
      continue
    }
    const key = categoryKey(budget.categoryId, budget.category)
    const planStart = planStarts.get(key)
    const startDate =
      planStart && compareDates(planStart, yearPeriod.start) > 0
        ? planStart
        : yearPeriod.start
    let startPeriod = monthlyPeriod(startDate, settings)
    // selectedPlans activates a plan only from the first period whose start
    // is >= effectiveFrom. If effectiveFrom falls mid-cycle (custom
    // monthlyStartDay), that is the next cycle, not the containing one.
    if (planStart && compareDates(startPeriod.start, planStart) < 0) {
      startPeriod = nextMonthlyPeriod(startPeriod, settings)
    }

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
    let lastMonthSpent = 0
    const hasPreviousMonth =
      monthsElapsed > 0 &&
      compareDates(startPeriod.start, previousPeriod.start) <= 0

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
    const carryoverCents = rolloverEnabled
      ? monthsElapsed * budget.amountCents - spentBefore
      : 0
    rollovers[key] = {
      carryoverCents,
      monthlyAvailableCents: budget.amountCents + carryoverCents,
      annualBudgetCents,
      annualSpentCents: annualSpent,
      annualRemainingCents: annualBudgetCents - annualSpent,
      monthsElapsed,
      lastMonthBalanceCents:
        rolloverEnabled && hasPreviousMonth
          ? budget.amountCents - lastMonthSpent
          : null
    }
  }

  return rollovers
}

export const loadActivities = async (
  householdId: string
): Promise<Activity[]> => {
  const [activitiesResult, summariesResult] = await Promise.all([
    supabase
      .from('activities')
      .select(
        'id, household_id, name, budget_cents, tag_id, start_date, end_date, include_in_daily_budget, archived_at, created_by, created_at'
      )
      .eq('household_id', householdId)
      .order('created_at'),
    supabase.rpc('get_activity_summaries', { p_household: householdId })
  ])
  if (activitiesResult.error) {
    throw new Error(errorMessage(activitiesResult.error))
  }
  if (summariesResult.error) {
    throw new Error(errorMessage(summariesResult.error))
  }
  const spentById = new Map<string, number>()
  for (const row of (summariesResult.data ?? []) as any[]) {
    if (typeof row?.activity_id === 'string') {
      spentById.set(row.activity_id, Number(row.spent_cents ?? 0))
    }
  }
  return ((activitiesResult.data ?? []) as any[]).map((row) =>
    mapActivityRow(row, spentById.get(row.id) ?? 0)
  )
}

const activityRow = (input: ActivityInput) => ({
  name: input.name.trim(),
  budget_cents: input.budgetCents,
  tag_id: input.tagId,
  start_date: isoDate(input.startDate),
  end_date: isoDate(input.endDate),
  include_in_daily_budget: input.includeInDailyBudget
})

export const createActivity = async (
  householdId: string,
  input: ActivityInput
): Promise<string> => {
  const { data, error } = await supabase
    .from('activities')
    .insert({ household_id: householdId, ...activityRow(input) })
    .select('id')
    .single()
  const row = requireData(data as { id: string } | null, error)
  return row.id
}

export const updateActivity = async (
  activityId: string,
  input: ActivityInput
): Promise<void> => {
  const { data, error } = await supabase
    .from('activities')
    .update(activityRow(input))
    .eq('id', activityId)
    .select('id')
  if (error) throw new Error(errorMessage(error))
  if (!data || (Array.isArray(data) && data.length === 0)) {
    throw new Error('没有权限修改该活动预算')
  }
}

export const setActivityArchived = async (
  activityId: string,
  archived: boolean
): Promise<void> => {
  const { data, error } = await supabase
    .from('activities')
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq('id', activityId)
    .select('id')
  if (error) throw new Error(errorMessage(error))
  if (!data || (Array.isArray(data) && data.length === 0)) {
    throw new Error('没有权限修改该活动预算')
  }
}

export const deleteActivity = async (activityId: string): Promise<void> => {
  const { data, error } = await supabase
    .from('activities')
    .delete()
    .eq('id', activityId)
    .select('id')
  if (error) throw new Error(errorMessage(error))
  if (!data || (Array.isArray(data) && data.length === 0)) {
    throw new Error('没有权限删除该活动预算')
  }
}

const mapRolloverRpcRows = (
  rows: unknown[]
): Record<string, CategoryRollover> => {
  const rollovers: Record<string, CategoryRollover> = {}
  for (const raw of rows) {
    const row = raw as Record<string, unknown>
    const categoryId = row.category_id
    if (typeof categoryId !== 'string') continue
    const number = (value: unknown) => Number(value ?? 0)
    rollovers[categoryId] = {
      carryoverCents: number(row.carryover_cents),
      monthlyAvailableCents: number(row.monthly_available_cents),
      annualBudgetCents: number(row.annual_budget_cents),
      annualSpentCents: number(row.annual_spent_cents),
      annualRemainingCents: number(row.annual_remaining_cents),
      monthsElapsed: number(row.months_elapsed),
      lastMonthBalanceCents:
        row.last_month_balance_cents === null ||
        row.last_month_balance_cents === undefined
          ? null
          : number(row.last_month_balance_cents)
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

  // Rollover is computed in Postgres (get_category_rollovers) so we only need
  // the selected month's transactions. If the RPC is unavailable (migration
  // not applied yet) or returns nothing for a freshly materialized snapshot,
  // fall back to the local computation over the full budget year.
  const rolloverRpcPromise = (async () => {
    try {
      const { data, error } = await supabase.rpc('get_category_rollovers', {
        p_household_id: household.id,
        p_anchor: isoDate(anchor)
      })
      if (error || !Array.isArray(data)) return null
      return mapRolloverRpcRows(data)
    } catch {
      return null
    }
  })()

  const [
    categories,
    plans,
    tags,
    recurring,
    activities,
    rpcRollovers,
    monthTransactions
  ] = await Promise.all([
    categoriesPromise,
    loadPlans(household.id, categoriesPromise),
    loadTags(household.id),
    loadRecurringData(household.id),
    loadActivities(household.id),
    rolloverRpcPromise,
    loadTransactions(household.id, period.start, period.end)
  ])
  const categoryNames = new Map(categories.map((row) => [row.id, row.name]))

  const [monthly, annual, transactions] = await Promise.all([
    loadSnapshot(
      household.id,
      'monthly',
      anchor,
      settings,
      plans,
      categoryNames,
      household.owner_id
    ),
    options.includeAnnual
      ? loadSnapshot(
          household.id,
          'annual',
          anchor,
          settings,
          plans,
          categoryNames,
          household.owner_id
        )
      : Promise.resolve(null),
    attachTagsToTransactions(household.id, monthTransactions, tags)
  ])

  const hasCategoryBudgets = (monthly?.budgets ?? []).some(
    (budget) => budget.scope === 'monthlyCategory'
  )
  let rollovers: Record<string, CategoryRollover>
  if (
    rpcRollovers &&
    (!hasCategoryBudgets || Object.keys(rpcRollovers).length > 0)
  ) {
    rollovers = rpcRollovers
  } else {
    const yearTransactions = await loadTransactions(
      household.id,
      yearPeriod.start,
      yearPeriod.end
    )
    // Only activity-range expense rows need tags so rollover can exclude
    // independent activities.
    const independentActivities = activities.filter(
      (activity) => !activity.includeInDailyBudget
    )
    const tagIds = new Set<string>()
    if (independentActivities.length > 0) {
      for (const transaction of yearTransactions) {
        if (transaction.type !== 'expense' && transaction.type !== 'refund') {
          continue
        }
        if (
          independentActivities.some(
            (activity) =>
              compareDates(transaction.occurredOn, activity.startDate) >= 0 &&
              compareDates(transaction.occurredOn, activity.endDate) <= 0
          )
        ) {
          tagIds.add(transaction.id)
        }
      }
    }
    const tagTargets = yearTransactions.filter((transaction) =>
      tagIds.has(transaction.id)
    )
    const taggedTargets = await attachTagsToTransactions(
      household.id,
      tagTargets,
      tags
    )
    const taggedById = new Map(
      taggedTargets.map((transaction) => [transaction.id, transaction])
    )
    const budgetYearTransactions = excludeActivityTransactions(
      yearTransactions.map(
        (transaction) => taggedById.get(transaction.id) ?? transaction
      ),
      activities
    )
    rollovers = computeRollovers(
      monthly,
      plans,
      budgetYearTransactions,
      settings,
      yearPeriod,
      { rolloverEnabled: household.category_rollover_enabled !== false }
    )
  }

  return {
    plans,
    categories,
    tags,
    monthly,
    annual,
    transactions,
    rollovers,
    recurringRules: recurring.rules,
    recurringOccurrences: recurring.occurrences,
    activities
  }
}

export const categoryKindForType = (type: TransactionType): CategoryKind =>
  type === 'income' ? 'income' : 'expense'

/**
 * Category writes may only target a leaf. Existing legacy transactions keep
 * their category (`allowLegacy`), but new selections must be active, non-legacy
 * leaves from the same household and kind.
 */
export const validateCategorySelection = (
  categories: CategoryRow[],
  categoryId: string,
  kind: CategoryKind,
  householdId: string,
  options: { allowLegacy?: boolean } = {}
): CategoryRow => {
  const row = categories.find((category) => category.id === categoryId)
  if (!row) throw new Error('请选择有效分类')
  if (row.household_id !== householdId) throw new Error('分类属于其他家庭')
  if (row.kind !== kind) throw new Error('分类收支类型不一致')
  if (row.archived_at) throw new Error('该分类已归档，不能用于新记录')
  if (!row.parent_id) throw new Error('请选择二级分类')
  const parent = categories.find((category) => category.id === row.parent_id)
  if (!parent) throw new Error('分类父级不存在')
  if (parent.household_id !== householdId)
    throw new Error('分类父级属于其他家庭')
  if (parent.kind !== kind) throw new Error('分类父级类型不一致')
  if (parent.parent_id) throw new Error('分类最多支持两级')
  if (isLegacyInternalName(parent.name) && !options.allowLegacy) {
    throw new Error('历史分类仅用于保留旧记录，不能新选')
  }
  return row
}

export const addTransaction = async (
  household: Household,
  userId: string,
  input: TransactionInput,
  categories: CategoryRow[],
  tags: TagRow[] = [],
  options: { clientId?: string; occurredAt?: string } = {}
): Promise<string> => {
  const kind = categoryKindForType(input.type)
  validateCategorySelection(categories, input.categoryId, kind, household.id)
  const selectedTags = validateTagIdsForTransaction(tags, input.tagIds ?? [], {
    householdId: household.id
  })

  const today = todayLocal()
  const occurredAt =
    options.occurredAt ??
    (compareDates(input.occurredOn, today) === 0
      ? isoDateTime(new Date())
      : isoDateTime(new Date(`${isoDate(input.occurredOn)}T12:00:00`)))
  const clientId = options.clientId ?? newClientId()

  // Single atomic RPC: the transaction row and its tag links commit or roll
  // back together (0012). p_id makes retrying an offline create idempotent.
  const { error } = await supabase.rpc('create_transaction_with_tags', {
    p_household_id: household.id,
    p_type: input.type,
    p_amount_cents: input.amountCents,
    p_category_id: input.categoryId,
    p_occurred_at: occurredAt,
    p_occurred_on: isoDate(input.occurredOn),
    p_note: input.note,
    p_tag_ids: selectedTags.map((tag) => tag.id),
    p_id: clientId
  })
  if (error) throw new Error(errorMessage(error))
  return clientId
}

export const updateTransaction = async (
  householdId: string,
  transactionId: string,
  input: TransactionInput & { occurredAt: string },
  categories: CategoryRow[],
  originalCategoryId?: string | null,
  tags: TagRow[] = [],
  expectedVersion?: number
): Promise<void> => {
  const kind = categoryKindForType(input.type)
  validateCategorySelection(categories, input.categoryId, kind, householdId, {
    // Editing a historical row without changing its category must keep the
    // legacy leaf instead of forcing a move to a template leaf.
    allowLegacy: Boolean(
      originalCategoryId && originalCategoryId === input.categoryId
    )
  })

  // p_tag_ids = null keeps existing tag links; an array (even empty)
  // replaces them. The server validates archived-tag retention atomically.
  let tagIds: string[] | null = null
  if (input.tagIds !== undefined) {
    const { data: linkRows, error: linkError } = await supabase
      .from('transaction_tags')
      .select('tag_id')
      .eq('transaction_id', transactionId)
    if (linkError) throw new Error(errorMessage(linkError))
    const currentTagIds = ((linkRows ?? []) as any[])
      .map((row) => row.tag_id)
      .filter((value): value is string => typeof value === 'string')
    const selectedTags = validateTagIdsForTransaction(tags, input.tagIds, {
      householdId,
      existingTagIds: currentTagIds
    })
    tagIds = selectedTags.map((tag) => tag.id)
  }

  // Atomic RPC prevents a half-saved row (fields updated, tags stale) and
  // rejects stale writes when another device changed the row first.
  const { error } = await supabase.rpc('update_transaction_with_tags', {
    p_transaction_id: transactionId,
    p_expected_version: expectedVersion ?? null,
    p_type: input.type,
    p_amount_cents: input.amountCents,
    p_category_id: input.categoryId,
    p_occurred_at: input.occurredAt,
    p_occurred_on: isoDate(input.occurredOn),
    p_note: input.note,
    p_tag_ids: tagIds
  })
  if (error) throw new Error(errorMessage(error))
}

export const deleteTransaction = async (id: string): Promise<void> => {
  const { error } = await supabase.rpc('soft_delete_transaction', {
    p_transaction_id: id
  })
  if (error) throw new Error(errorMessage(error))
}

export const restoreTransaction = async (id: string): Promise<void> => {
  const { error } = await supabase.rpc('restore_transaction', {
    p_transaction_id: id
  })
  if (error) throw new Error(errorMessage(error))
}

/**
 * Replays one offline outbox operation against the server RPCs. Network
 * failures throw (caller keeps the op pending); optimistic-lock conflicts
 * return { conflict: true } so the UI can ask the user to overwrite or discard.
 */
export const syncOutboxOp = async (
  op: OutboxOp
): Promise<{ conflict?: boolean }> => {
  if (op.kind === 'create') {
    const payload = op.payload
    if (!payload) throw new Error('离线记录缺少内容')
    const { error } = await supabase.rpc('create_transaction_with_tags', {
      p_household_id: op.householdId,
      p_type: payload.type,
      p_amount_cents: payload.amountCents,
      p_category_id: payload.categoryId,
      p_occurred_at: payload.occurredAt,
      p_occurred_on: isoDate(payload.occurredOn),
      p_note: payload.note,
      p_tag_ids: payload.tagIds,
      p_id: op.transactionId
    })
    if (error) throw new Error(errorMessage(error))
    return {}
  }
  if (op.kind === 'update') {
    const payload = op.payload
    if (!payload) throw new Error('离线修改缺少内容')
    const { error } = await supabase.rpc('update_transaction_with_tags', {
      p_transaction_id: op.transactionId,
      p_expected_version:
        op.force === true ? null : (op.expectedVersion ?? null),
      p_type: payload.type,
      p_amount_cents: payload.amountCents,
      p_category_id: payload.categoryId,
      p_occurred_at: payload.occurredAt,
      p_occurred_on: isoDate(payload.occurredOn),
      p_note: payload.note,
      p_tag_ids: payload.tagIds
    })
    if (error) {
      if (isVersionConflictError(error)) return { conflict: true }
      throw new Error(errorMessage(error))
    }
    return {}
  }
  if (op.kind === 'delete') {
    const { error } = await supabase.rpc('soft_delete_transaction', {
      p_transaction_id: op.transactionId
    })
    if (error) throw new Error(errorMessage(error))
    return {}
  }
  const { error } = await supabase.rpc('restore_transaction', {
    p_transaction_id: op.transactionId
  })
  if (error) throw new Error(errorMessage(error))
  return {}
}

// ---------------------------------------------------------------------------
// Recurring transactions (0014)
// ---------------------------------------------------------------------------

export const loadRecurringData = async (
  householdId: string
): Promise<{ rules: RecurringRule[]; occurrences: RecurringOccurrence[] }> => {
  const [ruleRows, occurrenceRows] = await Promise.all([
    fetchAllPages<any>((from, to) =>
      supabase
        .from('recurring_rules')
        .select(
          'id, household_id, created_by, name, kind, amount_cents, category_id, note, frequency, day_of_month, weekday, month, start_date, end_date, auto_generate, active, created_at'
        )
        .eq('household_id', householdId)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    ),
    fetchAllPages<any>((from, to) =>
      supabase
        .from('recurring_occurrences')
        .select('id, rule_id, occurrence_date, status, transaction_id')
        .eq('household_id', householdId)
        .order('occurrence_date', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to)
    )
  ])
  return {
    rules: ruleRows.map(mapRecurringRuleRow),
    occurrences: occurrenceRows.map(mapRecurringOccurrenceRow)
  }
}

const recurringRuleRow = (input: RecurringRuleInput) => ({
  name: input.name.trim(),
  kind: input.kind,
  amount_cents: input.amountCents,
  category_id: input.categoryId,
  note: input.note.trim(),
  frequency: input.frequency,
  day_of_month:
    input.frequency === 'monthly' || input.frequency === 'yearly'
      ? (input.dayOfMonth ?? 1)
      : null,
  weekday: input.frequency === 'weekly' ? (input.weekday ?? 0) : null,
  month: input.frequency === 'yearly' ? (input.month ?? 1) : null,
  start_date: isoDate(input.startDate),
  end_date: input.endDate ? isoDate(input.endDate) : null,
  auto_generate: input.autoGenerate
})

export const createRecurringRule = async (
  householdId: string,
  input: RecurringRuleInput
): Promise<string> => {
  const { data, error } = await supabase
    .from('recurring_rules')
    .insert({ household_id: householdId, ...recurringRuleRow(input) })
    .select('id')
    .single()
  const row = requireData(data as { id: string } | null, error)
  return row.id
}

export const updateRecurringRule = async (
  ruleId: string,
  input: RecurringRuleInput,
  active: boolean
): Promise<void> => {
  const { data, error } = await supabase
    .from('recurring_rules')
    .update({ ...recurringRuleRow(input), active })
    .eq('id', ruleId)
    .select('id')
  if (error) throw new Error(errorMessage(error))
  if (!data || (Array.isArray(data) && data.length === 0)) {
    throw new Error('没有权限修改该周期规则')
  }
}

export const setRecurringRuleFlags = async (
  ruleId: string,
  flags: { active?: boolean; autoGenerate?: boolean }
): Promise<void> => {
  const patch: Record<string, unknown> = {}
  if (flags.active !== undefined) patch.active = flags.active
  if (flags.autoGenerate !== undefined) patch.auto_generate = flags.autoGenerate
  if (Object.keys(patch).length === 0) return
  const { data, error } = await supabase
    .from('recurring_rules')
    .update(patch)
    .eq('id', ruleId)
    .select('id')
  if (error) throw new Error(errorMessage(error))
  if (!data || (Array.isArray(data) && data.length === 0)) {
    throw new Error('没有权限修改该周期规则')
  }
}

export const deleteRecurringRule = async (ruleId: string): Promise<void> => {
  const { data, error } = await supabase
    .from('recurring_rules')
    .delete()
    .eq('id', ruleId)
    .select('id')
  if (error) throw new Error(errorMessage(error))
  if (!data || (Array.isArray(data) && data.length === 0)) {
    throw new Error('没有权限删除该周期规则')
  }
}

export const materializeRecurringOccurrence = async (
  ruleId: string,
  occurrenceDate: LocalDate
): Promise<{ created: boolean; transactionId?: string | null }> => {
  const { data, error } = await supabase.rpc(
    'materialize_recurring_occurrence',
    {
      p_rule_id: ruleId,
      p_occurrence_date: isoDate(occurrenceDate)
    }
  )
  if (error) throw new Error(errorMessage(error))
  const row = (data ?? {}) as {
    created?: boolean
    transactionId?: string | null
  }
  return { created: row.created === true, transactionId: row.transactionId }
}

export const skipRecurringOccurrence = async (
  ruleId: string,
  occurrenceDate: LocalDate
): Promise<void> => {
  const { error } = await supabase.rpc('skip_recurring_occurrence', {
    p_rule_id: ruleId,
    p_occurrence_date: isoDate(occurrenceDate)
  })
  if (error) throw new Error(errorMessage(error))
}

// ---------------------------------------------------------------------------
// Web Push subscriptions (0014)
// ---------------------------------------------------------------------------

export interface PushSubscriptionInput {
  endpoint: string
  p256dh: string
  auth: string
  userAgent?: string
}

export interface PushSubscriptionRow {
  id: string
  household_id: string
  endpoint: string
}

export const loadPushSubscriptions = async (): Promise<
  PushSubscriptionRow[]
> => {
  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('id, household_id, endpoint')
    .order('created_at')
  if (error) throw new Error(errorMessage(error))
  return ((data ?? []) as any[]).map((row) => ({
    id: row.id,
    household_id: row.household_id,
    endpoint: row.endpoint
  }))
}

export const savePushSubscription = async (
  householdId: string,
  input: PushSubscriptionInput
): Promise<void> => {
  const { error: deleteError } = await supabase
    .from('push_subscriptions')
    .delete()
    .eq('endpoint', input.endpoint)
  if (deleteError) throw new Error(errorMessage(deleteError))
  const { error } = await supabase.from('push_subscriptions').insert({
    household_id: householdId,
    endpoint: input.endpoint,
    p256dh: input.p256dh,
    auth: input.auth,
    user_agent: input.userAgent ?? null
  })
  if (error) throw new Error(errorMessage(error))
}

export const deletePushSubscription = async (
  endpoint: string
): Promise<void> => {
  const { error } = await supabase
    .from('push_subscriptions')
    .delete()
    .eq('endpoint', endpoint)
  if (error) throw new Error(errorMessage(error))
}

export interface BudgetCategoryInput {
  categoryId: string
  cents: number
}

/**
 * Budgets attach to leaves only. Archived/legacy leaves are accepted so an
 * existing plan can be re-saved unchanged, but the UI only offers inputs for
 * active template leaves.
 */
const validateBudgetCategory = (
  categories: CategoryRow[],
  categoryId: string,
  householdId: string
): CategoryRow => {
  const row = categories.find((category) => category.id === categoryId)
  if (!row) throw new Error('预算分类不存在')
  if (row.household_id !== householdId) throw new Error('预算分类属于其他家庭')
  if (row.kind !== 'expense') throw new Error('预算只能使用支出分类')
  if (!row.parent_id) throw new Error('预算必须使用二级分类')
  const parent = categories.find((category) => category.id === row.parent_id)
  if (!parent) throw new Error('预算分类父级不存在')
  if (parent.parent_id) throw new Error('分类最多支持两级')
  return row
}

const isLegacyBudgetLeaf = (
  categories: CategoryRow[],
  row: CategoryRow
): boolean => {
  if (!row.parent_id) return false
  const parent = categories.find((category) => category.id === row.parent_id)
  return Boolean(parent && isLegacyInternalName(parent.name))
}

/** Archived and legacy leaves are read-only: their plans/instances survive. */
const isReadOnlyBudgetLeaf = (
  categories: CategoryRow[],
  row: CategoryRow
): boolean => Boolean(row.archived_at) || isLegacyBudgetLeaf(categories, row)

const isEditableBudgetLeaf = (
  categories: CategoryRow[],
  row: CategoryRow
): boolean =>
  row.kind === 'expense' &&
  Boolean(row.parent_id) &&
  !isReadOnlyBudgetLeaf(categories, row)

const insertPlanRows = async (
  householdId: string,
  userId: string,
  settings: BudgetCycleSettings,
  monthlyTotalCents: number,
  annualTotalCents: number,
  categories: BudgetCategoryInput[],
  allCategories: CategoryRow[],
  editableLeafIds: string[]
) => {
  const today = todayLocal()
  const monthly = monthlyPeriod(today, settings)
  const annual = annualPeriod(today, settings)
  for (const item of categories) {
    validateBudgetCategory(allCategories, item.categoryId, householdId)
  }

  // Totals are replaced. Read-only legacy/archived category plans keep their
  // active state, effective date, amount and current-period instances; only
  // editable leaf plans are deactivated before the new snapshot is inserted.
  const { error: deactivateTotalError } = await supabase
    .from('budget_plans')
    .update({ active: false })
    .eq('household_id', householdId)
    .eq('active', true)
    .in('scope', [DB_SCOPE.monthlyTotal, DB_SCOPE.annualTotal])
  if (deactivateTotalError) {
    throw new Error(errorMessage(deactivateTotalError))
  }

  if (editableLeafIds.length > 0) {
    const { error: deactivateCategoryError } = await supabase
      .from('budget_plans')
      .update({ active: false })
      .eq('household_id', householdId)
      .eq('active', true)
      .eq('scope', DB_SCOPE.monthlyCategory)
      .in('category_id', editableLeafIds)
    if (deactivateCategoryError) {
      throw new Error(errorMessage(deactivateCategoryError))
    }
  }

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
      category_id: item.categoryId,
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
  categories: BudgetCategoryInput[],
  allCategories: CategoryRow[],
  rolloverEnabled = true
): Promise<void> => {
  const monthly = monthlyPeriod(anchor, settings)
  const annual = annualPeriod(anchor, settings)

  // Validate everything before the first write. Read-only legacy/archived
  // entries are validated but excluded from insert/replace below.
  const validated = categories.map((item) => ({
    item,
    row: validateBudgetCategory(allCategories, item.categoryId, household.id)
  }))
  const editable = validated
    .filter(({ row }) => !isReadOnlyBudgetLeaf(allCategories, row))
    .map(({ item }) => item)
  // Delete/replace every editable leaf's current-period instance, not only the
  // ones still carrying an amount, so clearing an input removes its budget.
  const editableLeafIds = allCategories
    .filter((row) => isEditableBudgetLeaf(allCategories, row))
    .map((row) => row.id)

  const { error: householdError } = await supabase
    .from('households')
    .update({
      cycle_start_day: settings.monthlyStartDay,
      annual_start_month: settings.annualStartMonth,
      annual_start_day: settings.annualStartDay,
      category_rollover_enabled: rolloverEnabled
    })
    .eq('id', household.id)
  if (householdError) throw new Error(errorMessage(householdError))

  const monthlyPeriodId = await ensurePeriod(household.id, 'monthly', monthly)
  // Replace the total row and editable leaf rows only. Instances belonging to
  // legacy/archived leaves are left untouched.
  const { error: deleteMonthlyTotalError } = await supabase
    .from('budget_instances')
    .delete()
    .eq('period_id', monthlyPeriodId)
    .eq('scope', DB_SCOPE.monthlyTotal)
  if (deleteMonthlyTotalError) {
    throw new Error(errorMessage(deleteMonthlyTotalError))
  }

  if (editableLeafIds.length > 0) {
    const { error: deleteMonthlyCategoryError } = await supabase
      .from('budget_instances')
      .delete()
      .eq('period_id', monthlyPeriodId)
      .eq('scope', DB_SCOPE.monthlyCategory)
      .in('category_id', editableLeafIds)
    if (deleteMonthlyCategoryError) {
      throw new Error(errorMessage(deleteMonthlyCategoryError))
    }
  }

  const monthlyRows: any[] = [
    {
      period_id: monthlyPeriodId,
      scope: DB_SCOPE.monthlyTotal,
      amount_cents: monthlyTotalCents,
      category_id: null,
      source_plan_id: null
    },
    ...editable.map((item) => ({
      period_id: monthlyPeriodId,
      scope: DB_SCOPE.monthlyCategory,
      category_id: item.categoryId,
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

  const { error: annualError } = await supabase
    .from('budget_instances')
    .insert({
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
    editable,
    allCategories,
    editableLeafIds
  )
}

export interface ArchiveTagDefinition {
  name: string
  emoji: string
  color: string
}

export interface ArchiveJson {
  schemaVersion: number
  exportedAt: string
  plans: any[]
  periods: any[]
  transactions: any[]
  /** Optional top-level tag definitions; omitted by older backups. */
  tags?: ArchiveTagDefinition[]
}

export const exportArchive = async (
  householdId: string
): Promise<ArchiveJson> => {
  const [plans, periods, transactionRows, categories, tags] = await Promise.all(
    [
      fetchAllPages<any>((from, to) =>
        supabase
          .from('budget_plans')
          .select(
            'id, scope, category_id, amount_cents, effective_from, active'
          )
          .eq('household_id', householdId)
          .order('id', { ascending: true })
          .range(from, to)
      ),
      fetchAllPages<any>((from, to) =>
        supabase
          .from('budget_periods')
          .select('id, kind, start_date, end_date')
          .eq('household_id', householdId)
          .order('start_date', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)
      ),
      fetchAllPages<any>((from, to) =>
        supabase
          .from('transactions')
          .select(
            'id, occurred_at, occurred_on, type, amount_cents, category_id, note, created_at'
          )
          .eq('household_id', householdId)
          .is('deleted_at', null)
          .order('occurred_on', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)
      ),
      loadCategories(householdId),
      loadTags(householdId)
    ]
  )

  const categoryNames = new Map(categories.map((row) => [row.id, row.name]))
  const periodIds = (periods as any[]).map((period) => period.id)
  let instanceRows: any[] = []

  for (const periodBatch of chunk(periodIds, 100)) {
    const rows = await fetchAllPages<any>((from, to) =>
      supabase
        .from('budget_instances')
        .select(
          'id, period_id, scope, category_id, amount_cents, source_plan_id'
        )
        .in('period_id', periodBatch)
        .order('id', { ascending: true })
        .range(from, to)
    )
    instanceRows.push(...rows)
  }

  const budgetsByPeriod = new Map<string, any[]>()
  for (const row of instanceRows) {
    const list = budgetsByPeriod.get(row.period_id) ?? []
    list.push(row)
    budgetsByPeriod.set(row.period_id, list)
  }

  const transactionIds = (transactionRows as any[]).map((row) => row.id)
  const tagLinks =
    transactionIds.length > 0
      ? await loadTransactionTagLinks(transactionIds)
      : []
  const tagById = new Map(tags.map((tag) => [tag.id, tag]))
  const tagIdsByTransaction = new Map<string, string[]>()
  for (const link of tagLinks) {
    if (!tagById.has(link.tag_id)) continue
    const list = tagIdsByTransaction.get(link.transaction_id) ?? []
    if (!list.includes(link.tag_id)) list.push(link.tag_id)
    tagIdsByTransaction.set(link.transaction_id, list)
  }

  const localDate = (iso: string) => {
    const date = parseLocalDate(iso)
    return { year: date.year, month: date.month, day: date.day }
  }

  return {
    schemaVersion: 1,
    exportedAt: isoDateTime(new Date()),
    ...(tags.length > 0
      ? {
          // Archive shape only carries name/emoji/color: archived state is not
          // exported. Importing a missing archived tag into a new household
          // recreates it active; if the tag already exists archived in the
          // target household, transaction tag links are skipped on import.
          tags: tags.map((tag) => ({
            name: tag.name,
            emoji: tag.emoji,
            color: tag.color
          }))
        }
      : {}),
    plans: (plans as any[]).map((row) => ({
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
    transactions: transactionRows.map((row) => {
      const tagNames =
        row.type === 'income'
          ? []
          : sortTagsForDisplay(
              tagsForIds(tags, tagIdsByTransaction.get(row.id) ?? [])
            ).map((tag) => tag.name)
      return {
        id: row.id,
        occurredAt: isoDateTime(new Date(row.occurred_at)),
        occurredOn: localDate(row.occurred_on),
        type: row.type,
        amountCents: row.amount_cents,
        category: row.category_id
          ? (categoryNames.get(row.category_id) ?? 'Others')
          : 'Others',
        note: row.note ?? '',
        account: 'Default',
        currency: 'CNY',
        source: 'web',
        createdAt: isoDateTime(new Date(row.created_at)),
        ...(tagNames.length > 0 ? { tags: tagNames } : {})
      }
    })
  }
}

const chunk = <T>(items: T[], size: number): T[][] => {
  const chunks: T[][] = []
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size))
  }
  return chunks
}

export interface ImportResult {
  transactions: number
  plans: number
  periods: number
  /** Rows whose category name was not recognized and used 其他/其他收入. */
  fallbacks: number
  /** Distinct missing tags created (owner/admin only). */
  tagsCreated: number
  /** Distinct existing tags resolved by name (case-insensitive trimmed). */
  tagsResolved: number
  /** Distinct unknown/invalid tags skipped (members cannot create). */
  tagsSkipped: number
}

const loadHouseholdRole = async (
  householdId: string,
  userId: string
): Promise<HouseholdRole | null> => {
  const { data, error } = await supabase
    .from('household_members')
    .select('role, status')
    .eq('household_id', householdId)
    .eq('user_id', userId)
    .eq('status', 'active')
    .maybeSingle()
  if (error) throw new Error(errorMessage(error))
  return ((data as any)?.role ?? null) as HouseholdRole | null
}

export const importArchive = async (
  householdId: string,
  userId: string,
  archive: ArchiveJson
): Promise<ImportResult> => {
  if (archive.schemaVersion !== 1) {
    throw new Error('不支持的备份版本')
  }

  const archiveTransactions = (archive.transactions ?? []) as any[]
  validateImportCounts({
    transactions: archiveTransactions.length,
    plans: Array.isArray(archive.plans) ? archive.plans.length : 0,
    periods: Array.isArray(archive.periods) ? archive.periods.length : 0
  })
  const archiveTagDefinitions = Array.isArray((archive as any).tags)
    ? ((archive as any).tags as any[])
    : []
  const hasTagPayload =
    archiveTagDefinitions.length > 0 ||
    archiveTransactions.some(
      (transaction) =>
        Array.isArray(transaction?.tags) && transaction.tags.length > 0
    )

  // Duplicate transaction ids inside one archive are malformed. Keep one
  // deterministic transaction row (the first occurrence) for the upsert, but
  // merge tag names from every duplicate row in order so no tags are lost:
  // links are deduped by tag id and capped at 5 below. Existing transaction
  // ids are skipped by the upsert (ignoreDuplicates) and their tag links are
  // intentionally not updated; only ids returned as newly inserted receive
  // transaction_tags rows.
  const archiveTransactionId = (transaction: any): string =>
    typeof transaction?.id === 'string'
      ? transaction.id
      : String(transaction?.id ?? '')
  const canonicalTransactions: any[] = []
  const seenArchiveTransactionIds = new Set<string>()
  const archiveTagNamesByTransactionId = new Map<string, unknown[]>()
  for (const transaction of archiveTransactions) {
    const id = archiveTransactionId(transaction)
    if (!seenArchiveTransactionIds.has(id)) {
      seenArchiveTransactionIds.add(id)
      canonicalTransactions.push(transaction)
    }
    if (transaction?.type !== 'income' && Array.isArray(transaction?.tags)) {
      const names = archiveTagNamesByTransactionId.get(id) ?? []
      names.push(...transaction.tags)
      archiveTagNamesByTransactionId.set(id, names)
    }
  }

  // Imports never create taxonomy. Resolve every transaction/budget category
  // before the first write so an unknown name aborts without partial data.
  // Old backups without tags skip tag/membership queries entirely.
  const [categoryRows, existingTags, importerRole] = await Promise.all([
    loadCategories(householdId),
    hasTagPayload ? loadTags(householdId) : Promise.resolve([] as TagRow[]),
    hasTagPayload
      ? loadHouseholdRole(householdId, userId)
      : Promise.resolve(null)
  ])
  const canManageTags = importerRole === 'owner' || importerRole === 'admin'
  const tree = buildCategoryTree(categoryRows)
  const cache = new Map<string, ReturnType<typeof resolveImportCategory>>()
  let fallbacks = 0

  const resolve = (name: string | null | undefined, kind: CategoryKind) => {
    const value = (name ?? '').trim()
    const key = `${kind}:${value}`
    const cached = cache.get(key)
    if (cached) {
      if (cached.fallback) fallbacks += 1
      return cached
    }
    const resolution = resolveImportCategory(value, kind, tree)
    cache.set(key, resolution)
    if (resolution.fallback) fallbacks += 1
    if (!resolution.category) {
      throw new Error(
        `无法解析分类「${value}」，请先执行 0010 迁移或“应用推荐分类”`
      )
    }
    return resolution
  }

  const isCategoryBudgetScope = (scope: unknown) =>
    scope === 'monthlyCategory' || scope === 'monthly_category'

  /**
   * Category-scoped plans/instances must resolve to a real leaf. A missing or
   * unknown category throws here, during the pre-write pass, so a null
   * category_id can never be inserted for category-scoped rows. Null is
   * allowed only for total scopes.
   */
  const resolveBudgetCategory = (
    name: unknown,
    scope: unknown,
    label: string
  ) => {
    if (!isCategoryBudgetScope(scope)) return null
    const value = typeof name === 'string' ? name.trim() : ''
    if (!value) {
      throw new Error(`${label}缺少分类，导入已中止`)
    }
    return resolve(value, 'expense')
  }

  const transactionResolutions = canonicalTransactions.map(
    (transaction: any) => ({
      transaction,
      resolution: resolve(
        transaction.category,
        categoryKindForType(transaction.type)
      )
    })
  )
  const planResolutions = (archive.plans ?? []).map((plan: any) => ({
    plan,
    resolution: resolveBudgetCategory(
      plan.category,
      plan.scope,
      `预算计划 ${plan.id ?? ''}`.trim()
    )
  }))
  const periodResolutions: {
    snapshot: any
    budgets: {
      budget: any
      resolution: ReturnType<typeof resolveImportCategory> | null
    }[]
  }[] = (archive.periods ?? []).map((snapshot: any) => ({
    snapshot,
    budgets: (snapshot.budgets ?? []).map(
      (
        budget: any
      ): {
        budget: any
        resolution: ReturnType<typeof resolveImportCategory> | null
      } => ({
        budget,
        resolution: resolveBudgetCategory(
          budget.category,
          budget.scope,
          `预算分类 ${budget.id ?? ''}`.trim()
        )
      })
    )
  }))

  const transactionRows = transactionResolutions.map(
    ({ transaction, resolution }) => ({
      id: transaction.id,
      household_id: householdId,
      created_by: userId,
      type: transaction.type,
      amount_cents: transaction.amountCents,
      category_id: resolution.category?.id as string,
      occurred_at: isoDateTime(new Date(transaction.occurredAt)),
      occurred_on: `${transaction.occurredOn.year}-${String(
        transaction.occurredOn.month
      ).padStart(
        2,
        '0'
      )}-${String(transaction.occurredOn.day).padStart(2, '0')}`,
      note: transaction.note ?? '',
      visibility: 'household',
      created_at: isoDateTime(new Date(transaction.createdAt))
    })
  )

  let tagsCreated = 0
  let tagsResolved = 0
  let tagsSkipped = 0
  const transactionTagIds = new Map<string, string[]>()

  if (hasTagPayload) {
    const tagMap = new Map<string, TagRow>()
    for (const tag of existingTags) {
      const key = tagNameKey(tag.name)
      if (!tagMap.has(key)) tagMap.set(key, tag)
    }

    // Definitions provide emoji/color for missing tags. Invalid names are
    // ignored here and counted as skipped below when encountered.
    const definitions = new Map<string, SanitizedTagDefinition>()
    for (const rawDefinition of archiveTagDefinitions) {
      if (!rawDefinition || typeof rawDefinition !== 'object') continue
      const sanitized = sanitizeTagDefinition(rawDefinition)
      if (!sanitized) continue
      const key = tagNameKey(sanitized.name)
      if (!definitions.has(key)) definitions.set(key, sanitized)
    }

    const encountered = new Map<string, { name: string; valid: boolean }>()
    const encounter = (raw: unknown) => {
      if (typeof raw !== 'string') return
      const name = normalizeTagName(raw)
      if (!name) return
      const key = tagNameKey(name)
      if (encountered.has(key)) return
      encountered.set(key, { name, valid: validateTagName(name) === null })
    }
    for (const rawDefinition of archiveTagDefinitions) {
      if (rawDefinition && typeof rawDefinition === 'object') {
        encounter((rawDefinition as any).name)
      }
    }
    for (const transaction of archiveTransactions) {
      if (transaction?.type === 'income') continue
      if (!Array.isArray(transaction?.tags)) continue
      for (const raw of transaction.tags) encounter(raw)
    }

    const missing: SanitizedTagDefinition[] = []
    for (const [key, item] of encountered) {
      if (!item.valid) {
        tagsSkipped += 1
        continue
      }
      const existing = tagMap.get(key)
      if (existing) {
        // Archived tags are still resolved by name; they are never attached
        // to newly imported transactions below (the DB trigger requires an
        // active tag for new transaction_tags rows).
        tagsResolved += 1
        continue
      }
      if (!canManageTags) {
        tagsSkipped += 1
        continue
      }
      missing.push(
        definitions.get(key) ?? {
          name: item.name,
          emoji: DEFAULT_TAG_EMOJI,
          color: DEFAULT_TAG_COLOR
        }
      )
    }

    if (missing.length > 0) {
      const maxSortOrder = existingTags.reduce(
        (max, tag) =>
          Math.max(max, Number.isFinite(tag.sort_order) ? tag.sort_order : 0),
        -1
      )
      const rows = missing.map((definition, index) => ({
        household_id: householdId,
        name: definition.name,
        emoji: definition.emoji,
        color: definition.color,
        sort_order: maxSortOrder + 1 + index,
        created_by: userId
      }))
      const { data, error } = await supabase
        .from('tags')
        .insert(rows)
        .select('id, household_id, name, emoji, color, sort_order, archived_at')
      if (error) throw tagMutationError(error)
      const createdRows = (data ?? []) as any[]
      if (createdRows.length !== rows.length) {
        throw new Error('标签创建结果不完整，导入已中止')
      }
      for (const row of createdRows) {
        const tag = mapTagRow(row)
        if (tag.household_id !== householdId) {
          throw new Error('标签所属家庭不一致，导入已中止')
        }
        tagMap.set(tagNameKey(tag.name), tag)
      }
      tagsCreated = createdRows.length
    }

    for (const transaction of canonicalTransactions) {
      if (transaction.type === 'income') continue
      const transactionId = archiveTransactionId(transaction)
      const rawNames = archiveTagNamesByTransactionId.get(transactionId) ?? []
      const ids: string[] = []
      const seenKeys = new Set<string>()
      for (const raw of rawNames) {
        if (typeof raw !== 'string') continue
        const name = normalizeTagName(raw)
        if (!name) continue
        const key = tagNameKey(name)
        if (seenKeys.has(key)) continue
        seenKeys.add(key)
        if (validateTagName(name)) continue
        const tag = tagMap.get(key)
        // Archived tags are resolved by name in the counters above, but never
        // attached to newly imported transactions (the DB trigger requires an
        // active tag for new transaction_tags rows).
        if (!tag || isTagArchived(tag)) continue
        if (!ids.includes(tag.id)) ids.push(tag.id)
      }
      const capped = ids.slice(0, MAX_TAGS_PER_TRANSACTION)
      if (capped.length > 0) transactionTagIds.set(transactionId, capped)
    }
  }

  // Transaction rows + tag links are written in ONE database transaction.
  // Links whose transaction already existed are ignored server-side.
  const tagLinkRows: { transaction_id: string; tag_id: string }[] = []
  const seenTagLinks = new Set<string>()
  for (const [transactionId, tagIds] of transactionTagIds) {
    for (const tagId of tagIds) {
      const linkKey = `${transactionId}:${tagId}`
      if (seenTagLinks.has(linkKey)) continue
      seenTagLinks.add(linkKey)
      tagLinkRows.push({ transaction_id: transactionId, tag_id: tagId })
    }
  }

  let insertedTransactions = 0
  if (transactionRows.length > 0 || tagLinkRows.length > 0) {
    const { data, error } = await supabase.rpc('import_transactions_atomic', {
      p_household_id: householdId,
      p_transactions: transactionRows,
      p_tag_links: tagLinkRows
    })
    if (error) throw new Error(errorMessage(error))
    const result = (data ?? {}) as { inserted?: number }
    insertedTransactions =
      typeof result.inserted === 'number' ? result.inserted : 0
  }

  const planRows = planResolutions.map(({ plan, resolution }) => ({
    id: plan.id,
    household_id: householdId,
    scope: DB_SCOPE[plan.scope as BudgetScope] ?? plan.scope,
    category_id: resolution?.category?.id ?? null,
    amount_cents: plan.amountCents,
    effective_from: `${plan.effectiveFrom.year}-${String(
      plan.effectiveFrom.month
    ).padStart(2, '0')}-${String(plan.effectiveFrom.day).padStart(2, '0')}`,
    active: plan.active,
    created_by: userId
  }))

  const periodPayload = periodResolutions.map(({ snapshot, budgets }) => {
    const period = snapshot.period
    return {
      kind: period.kind,
      start_date: `${period.start.year}-${String(period.start.month).padStart(
        2,
        '0'
      )}-${String(period.start.day).padStart(2, '0')}`,
      end_date: `${period.end.year}-${String(period.end.month).padStart(
        2,
        '0'
      )}-${String(period.end.day).padStart(2, '0')}`,
      budgets: budgets.map(({ budget, resolution }) => ({
        scope: DB_SCOPE[budget.scope as BudgetScope] ?? budget.scope,
        category_id: resolution?.category?.id ?? null,
        amount_cents: budget.amountCents,
        source_plan_id: budget.sourcePlanID ?? null
      }))
    }
  })

  let insertedPlans = 0
  let importedPeriods = 0
  if (planRows.length > 0 || periodPayload.length > 0) {
    const { data, error } = await supabase.rpc('import_budget_atomic', {
      p_household_id: householdId,
      p_plans: planRows,
      p_periods: periodPayload
    })
    if (error) throw new Error(errorMessage(error))
    const result = (data ?? {}) as { plans?: number; periods?: number }
    insertedPlans = typeof result.plans === 'number' ? result.plans : 0
    importedPeriods = typeof result.periods === 'number' ? result.periods : 0
  }

  return {
    transactions: insertedTransactions,
    plans: insertedPlans,
    periods: importedPeriods,
    fallbacks,
    tagsCreated,
    tagsResolved,
    tagsSkipped
  }
}
