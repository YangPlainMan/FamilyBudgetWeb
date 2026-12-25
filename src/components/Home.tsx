import { useEffect, useMemo, useState } from 'react'
import CategoryGlyph from './CategoryGlyph'
import {
  categoryBudgets as categoryBudgetList,
  categoryKey,
  isBudgetConfigured,
  monthlyTotal,
  projectWithSpending,
  spendingIndex,
  type Budget,
  type BudgetCycleSettings,
  type TransactionRecord
} from '../lib/budget'
import type { MonthData, Household, CategoryRow } from '../lib/data'
import {
  buildCategoryTree,
  categoryDisplayName,
  categoryGroupHasData,
  categoryPath,
  childrenOf,
  isDefaultCollapsedCategory,
  isLegacyParent
} from '../lib/categoryTree'
import { isLegacyInternalName } from '../lib/categoryTemplate'
import {
  daysBetween,
  money,
  moneyWithSign,
  monthTitle,
  todayLocal,
  weekdayLabel,
  shortDateLabel,
  type LocalDate
} from '../lib/date'
import { canonicalId, displayName, emojiFor } from '../lib/categories'
import { netExpenseCents, sumByType } from '../lib/aggregate'
import {
  groupTransactionsByDay,
  transactionTimeLabel
} from '../lib/transactions'
import { AlertIcon, ChevronLeft, ChevronRight, PlusIcon } from './Icons'
import TagChips from './TagChips'
import type { RecurringPendingItem } from '../lib/recurring'
import {
  activityProgress,
  excludeActivityTransactions
} from '../lib/activityBudget'

interface CategoryBudgetEntry {
  budget: Budget
  category: CategoryRow | null
  rollover: import('../lib/data').CategoryRollover | undefined
  availableCents: number
  projectionValue: ReturnType<typeof projectWithSpending>
  ratio: number
  carryover: number
  annualRemaining: number
  configured: boolean
}

interface CategoryBudgetGroup {
  parent: CategoryRow | null
  label: string
  rows: CategoryBudgetEntry[]
  subtotalSpent: number
  subtotalAvailable: number
  hasBudget: boolean
  isOverspentSummary?: boolean
}

interface HomeProps {
  household: Household
  monthData: MonthData
  selected: LocalDate
  settings: BudgetCycleSettings
  isCurrent: boolean
  canGoNext: boolean
  loading?: boolean
  avatarInitial: string
  memberNames: Record<string, string>
  canManageBudgets: boolean
  canEditTransaction: (transaction: TransactionRecord) => boolean
  onEditTransaction: (transaction: TransactionRecord) => void
  onOpenCategory: (budget: Budget) => void
  onPrev: () => void
  onNext: () => void
  onAdd: () => void
  onOpenBudget: () => void
  onOpenStats: () => void
  onOpenDetail: (type: 'expense' | 'income') => void
  onOpenAccount: () => void
  pendingRecurring?: RecurringPendingItem[]
  recurringBusyKey?: string | null
  onConfirmRecurring?: (item: RecurringPendingItem) => void
  onSkipRecurring?: (item: RecurringPendingItem) => void
}

export default function Home({
  household,
  monthData,
  selected,
  settings,
  isCurrent,
  canGoNext,
  loading = false,
  avatarInitial,
  memberNames,
  canManageBudgets,
  canEditTransaction,
  onEditTransaction,
  onOpenCategory,
  onPrev,
  onNext,
  onAdd,
  onOpenBudget,
  onOpenStats,
  onOpenDetail,
  onOpenAccount,
  pendingRecurring = [],
  recurringBusyKey = null,
  onConfirmRecurring,
  onSkipRecurring
}: HomeProps) {
  const period = monthData.monthly?.period
  const activities = useMemo(
    () => monthData.activities ?? [],
    [monthData.activities]
  )
  const activeActivities = activities.filter((activity) => !activity.archivedAt)
  // Independent activity budgets do not consume daily monthly/category
  // budgets; the transaction list and summary cards below still show the
  // complete actual spending.
  const budgetTransactions = useMemo(
    () => excludeActivityTransactions(monthData.transactions, activities),
    [monthData.transactions, activities]
  )

  // Build the spending index once; every budget row reuses it instead of
  // rescanning the month. Opening/closing modals re-renders Home, but these
  // memos keep the derived values stable while the inputs are unchanged.
  const spending = useMemo(
    () => spendingIndex(budgetTransactions, period),
    [budgetTransactions, period]
  )
  const totalBudget = useMemo(
    () => monthlyTotal(monthData.monthly),
    [monthData.monthly]
  )
  const projection = useMemo(
    () => (totalBudget ? projectWithSpending(totalBudget, spending) : null),
    [totalBudget, spending]
  )
  const expenseCents = useMemo(
    () => netExpenseCents(monthData.transactions),
    [monthData.transactions]
  )
  const incomeCents = useMemo(
    () => sumByType(monthData.transactions, 'income'),
    [monthData.transactions]
  )
  const tree = useMemo(
    () => buildCategoryTree(monthData.categories),
    [monthData.categories]
  )
  // Group leaf budgets under their parent heading. Parent rows are never
  // budgeted; the heading subtotal is derived and read-only.
  const categoryGroups = useMemo<CategoryBudgetGroup[]>(() => {
    const entryFor = (budget: Budget): CategoryBudgetEntry => {
      const category =
        (budget.categoryId ? tree.byId.get(budget.categoryId) : null) ??
        tree.rows.find(
          (row) => row.name === canonicalId(budget.category ?? '')
        ) ??
        null
      const rollover =
        monthData.rollovers?.[categoryKey(budget.categoryId, budget.category)]
      const configured = isBudgetConfigured(budget, rollover)
      const availableCents = Math.max(
        0,
        rollover?.monthlyAvailableCents ?? budget.amountCents
      )
      const projectionValue = projectWithSpending(
        { ...budget, amountCents: availableCents },
        spending
      )
      const ratio =
        availableCents > 0
          ? Math.min(1, projectionValue.spentCents / availableCents)
          : 0
      return {
        budget,
        category,
        rollover,
        availableCents,
        projectionValue,
        ratio,
        carryover: rollover?.carryoverCents ?? 0,
        annualRemaining: rollover?.annualRemainingCents ?? 0,
        configured
      }
    }

    const mappedBudgetEntries: CategoryBudgetEntry[] = categoryBudgetList(
      monthData.monthly
    )
      .filter(
        (budget) =>
          Boolean(budget.categoryId || budget.category) &&
          budget.amountCents > 0
      )
      .map(entryFor)
    const budgetAmounts = new Map<string, number>()
    for (const entry of mappedBudgetEntries) {
      const id = entry.category?.id
      if (id && entry.budget.amountCents > 0) {
        budgetAmounts.set(id, entry.budget.amountCents)
      }
    }

    // 其他生活 is visible only when categoryGroupHasData says at least one
    // leaf has a positive budget or non-zero net spend. Budget rows cover the
    // first case; spend-only rows surface a spent but unbudgeted leaf.
    const collapsedGroups = tree.roots
      .filter(
        (parent) =>
          parent.kind === 'expense' &&
          isDefaultCollapsedCategory(parent) &&
          !isLegacyParent(parent)
      )
      .map((parent) => ({
        parent,
        leaves: childrenOf(tree, parent.id, { includeArchived: true }).filter(
          (leaf) => leaf.kind === 'expense' && !isLegacyInternalName(leaf.name)
        )
      }))
      .filter((group) => group.leaves.length > 0)
    const collapsedParentIds = new Set(
      collapsedGroups.map((group) => group.parent.id)
    )
    const visibleCollapsedParentIds = new Set(
      collapsedGroups
        .filter((group) =>
          categoryGroupHasData(group, {
            budgetAmounts,
            netSpend: spending.byCategory
          })
        )
        .map((group) => group.parent.id)
    )
    const budgetEntries = mappedBudgetEntries.filter((entry) => {
      const parentId = entry.category?.parent_id
      return (
        !parentId ||
        !collapsedParentIds.has(parentId) ||
        visibleCollapsedParentIds.has(parentId)
      )
    })
    const budgetedIds = new Set(
      budgetEntries
        .map((entry) => entry.category?.id)
        .filter((id): id is string => Boolean(id))
    )
    const spendOnlyEntries: CategoryBudgetEntry[] =
      period && visibleCollapsedParentIds.size > 0
        ? tree.leaves
            .filter(
              (leaf) =>
                leaf.kind === 'expense' &&
                Boolean(leaf.parent_id) &&
                visibleCollapsedParentIds.has(leaf.parent_id as string) &&
                !budgetedIds.has(leaf.id) &&
                !isLegacyInternalName(leaf.name) &&
                (spending.byCategory.get(leaf.id) ?? 0) !== 0
            )
            .map((leaf) =>
              entryFor({
                id: `spend:${leaf.id}`,
                scope: 'monthlyCategory',
                period,
                category: leaf.name,
                categoryId: leaf.id,
                amountCents: 0
              })
            )
        : []

    const entries = [...budgetEntries, ...spendOnlyEntries]

    const groups = new Map<string, CategoryBudgetGroup>()
    for (const entry of entries) {
      const parent = entry.category?.parent_id
        ? (tree.byId.get(entry.category.parent_id) ?? null)
        : null
      const key = parent?.id ?? '__unknown__'
      const group =
        groups.get(key) ??
        ({
          parent,
          label: parent ? categoryDisplayName(parent) : '其他',
          rows: [],
          subtotalSpent: 0,
          subtotalAvailable: 0,
          hasBudget: false
        } satisfies CategoryBudgetGroup)
      group.rows.push(entry)
      group.subtotalSpent += entry.projectionValue.spentCents
      group.subtotalAvailable += entry.availableCents
      group.hasBudget = group.hasBudget || entry.configured
      groups.set(key, group)
    }

    for (const group of groups.values()) {
      group.rows.sort((left, right) => {
        if (left.budget.amountCents !== right.budget.amountCents) {
          return right.budget.amountCents - left.budget.amountCents
        }
        return (
          (left.category?.sort_order ?? 999) -
          (right.category?.sort_order ?? 999)
        )
      })
    }

    return [...groups.values()].sort((left, right) => {
      const leftLegacy = left.parent ? isLegacyParent(left.parent) : false
      const rightLegacy = right.parent ? isLegacyParent(right.parent) : false
      if (leftLegacy !== rightLegacy) return leftLegacy ? 1 : -1
      const leftOrder = left.parent?.sort_order ?? 999
      const rightOrder = right.parent?.sort_order ?? 999
      if (leftOrder !== rightOrder) return leftOrder - rightOrder
      return left.label.localeCompare(right.label, 'zh-CN')
    })
  }, [monthData.monthly, monthData.rollovers, spending, tree, period])
  const overspentEntries = useMemo(() => {
    const seen = new Set<string>()
    const entries: CategoryBudgetEntry[] = []
    for (const group of categoryGroups) {
      for (const entry of group.rows) {
        if (
          !entry.configured ||
          entry.projectionValue.status !== 'overspent' ||
          entry.projectionValue.overspentCents <= 0
        ) {
          continue
        }
        const key = entry.category?.id ?? entry.budget.id
        if (seen.has(key)) continue
        seen.add(key)
        entries.push(entry)
      }
    }
    return entries.sort(
      (left, right) =>
        right.projectionValue.overspentCents -
          left.projectionValue.overspentCents ||
        (left.category
          ? categoryDisplayName(left.category)
          : (left.budget.category ?? '')
        ).localeCompare(
          right.category
            ? categoryDisplayName(right.category)
            : (right.budget.category ?? ''),
          'zh-CN'
        )
    )
  }, [categoryGroups])

  const displayGroups = useMemo(() => {
    if (overspentEntries.length === 0) return categoryGroups
    const overspentKeys = new Set(
      overspentEntries.map((entry) => entry.category?.id ?? entry.budget.id)
    )
    const remainingGroups = categoryGroups
      .map((group) => {
        const rows = group.rows.filter(
          (entry) => !overspentKeys.has(entry.category?.id ?? entry.budget.id)
        )
        if (rows.length === 0) return null
        if (rows.length === group.rows.length) return group
        return {
          ...group,
          rows,
          subtotalSpent: rows.reduce(
            (total, entry) => total + entry.projectionValue.spentCents,
            0
          ),
          subtotalAvailable: rows.reduce(
            (total, entry) => total + entry.availableCents,
            0
          ),
          hasBudget: rows.some((entry) => entry.configured)
        }
      })
      .filter((group): group is CategoryBudgetGroup => Boolean(group))
    const overspentGroup: CategoryBudgetGroup = {
      parent: null,
      label: '超支项',
      rows: overspentEntries,
      subtotalSpent: overspentEntries.reduce(
        (total, entry) => total + entry.projectionValue.spentCents,
        0
      ),
      subtotalAvailable: overspentEntries.reduce(
        (total, entry) => total + entry.availableCents,
        0
      ),
      hasBudget: true,
      isOverspentSummary: true
    }
    return [overspentGroup, ...remainingGroups]
  }, [categoryGroups, overspentEntries])

  const overspentTotalCents = useMemo(
    () =>
      overspentEntries.reduce(
        (total, entry) => total + entry.projectionValue.overspentCents,
        0
      ),
    [overspentEntries]
  )

  const daysLeft = useMemo(
    () =>
      period && isCurrent
        ? Math.max(0, daysBetween(todayLocal(), period.end))
        : 0,
    [period, isCurrent]
  )
  const dailyAvailable = useMemo(
    () =>
      projection && daysLeft > 0
        ? Math.max(0, Math.floor(projection.remainingCents / daysLeft))
        : 0,
    [projection, daysLeft]
  )
  const groups = useMemo(
    () => groupTransactionsByDay(monthData.transactions),
    [monthData.transactions]
  )
  const dayGroups = useMemo(
    () =>
      groups.map((group) => ({
        ...group,
        expenseCents: netExpenseCents(group.items),
        incomeCents: sumByType(group.items, 'income')
      })),
    [groups]
  )
  const title = isCurrent ? '本月' : `${selected.month}月`
  const signedMoney = (cents: number) =>
    `${cents >= 0 ? '+' : '-'}¥${money(Math.abs(cents))}`
  const RECORDS_PAGE_SIZE = 20
  const [visibleDayCount, setVisibleDayCount] = useState(RECORDS_PAGE_SIZE)
  const periodKey = period
    ? `${period.start.year}-${period.start.month}-${period.start.day}`
    : `${selected.year}-${selected.month}-${selected.day}`
  useEffect(() => {
    setVisibleDayCount(RECORDS_PAGE_SIZE)
  }, [periodKey])
  const visibleDayGroups = dayGroups.slice(0, visibleDayCount)
  const remainingDays = dayGroups.length - visibleDayGroups.length

  return (
    <div className="home" aria-busy={loading}>
      <header className="topbar">
        <button className="avatar" onClick={onOpenAccount} aria-label="账户">
          {avatarInitial}
        </button>
      </header>

      <div className="month-header">
        <button
          className="round-button"
          onClick={onPrev}
          disabled={loading}
          aria-label="上个月"
        >
          <ChevronLeft />
        </button>
        <div className="month-title">
          <span className="month-subtitle">{monthTitle(selected)}</span>
          <span className="month-big">
            {title}
            <span className="month-underline" />
          </span>
        </div>
        <button
          className="round-button"
          onClick={onNext}
          disabled={loading || !canGoNext}
          aria-label="下个月"
        >
          <ChevronRight />
        </button>
      </div>

      <div className="budget-card">
        <button
          type="button"
          className="budget-card-main"
          onClick={onOpenStats}
          aria-label="查看分类统计"
        >
          {projection ? (
            <>
              <div className="budget-top">
                <span className="card-label">剩余</span>
                <span
                  className={`budget-remaining ${
                    projection.status === 'overspent' ? 'negative' : ''
                  }`}
                >
                  ¥{money(projection.remainingCents)}
                </span>
              </div>
              <div className="progress-track">
                <div
                  className={`progress-fill status-${projection.status}`}
                  style={{ width: `${projection.availableRatio * 100}%` }}
                />
              </div>
              <div className="budget-meta">
                <span>预算 ¥{money(projection.budget.amountCents)}</span>
                <span>已花 {moneyWithSign(projection.spentCents)}</span>
              </div>
              {isCurrent && (
                <div className="budget-meta">
                  <span>日均可用 ¥{money(dailyAvailable)}</span>
                  <span>还剩 {daysLeft} 天</span>
                </div>
              )}
              {projection.overspentCents > 0 && (
                <div className="budget-over">
                  已超支 ¥{money(projection.overspentCents)}
                </div>
              )}
            </>
          ) : (
            <div className="budget-empty">
              <span>
                {isCurrent ? '还没有设置月度预算' : '该月没有预算记录'}
              </span>
            </div>
          )}
        </button>
        {canManageBudgets ? (
          <button
            type="button"
            className="budget-edit-hint"
            onClick={onOpenBudget}
          >
            {projection ? '修改预算 ›' : '点按设置预算 ›'}
          </button>
        ) : (
          <span className="budget-edit-hint">仅所有者/管理员可修改预算</span>
        )}
      </div>

      <div className="summary-grid">
        <button
          type="button"
          className="summary-card"
          aria-label="查看支出明细"
          onClick={() => onOpenDetail('expense')}
        >
          <span className="summary-amount expense">
            {moneyWithSign(expenseCents)}
          </span>
          <span className="summary-label">支出</span>
        </button>
        <button
          type="button"
          className="summary-card"
          aria-label="查看收入明细"
          onClick={() => onOpenDetail('income')}
        >
          <span className="summary-amount income">¥{money(incomeCents)}</span>
          <span className="summary-label">收入</span>
        </button>
      </div>

      {activeActivities.length > 0 && (
        <section className="panel activity-list" aria-label="活动专项预算">
          <div className="section-heading">
            <h2 className="section-title">活动专项预算</h2>
            <span className="section-hint">独立于日常预算</span>
          </div>
          {activeActivities.map((activity) => {
            const progress = activityProgress(activity)
            const tag = (monthData.tags ?? []).find(
              (item) => item.id === activity.tagId
            )
            const status =
              progress.overspentCents > 0
                ? 'status-overspent'
                : progress.ratio >= 0.8
                  ? 'status-warning'
                  : 'status-healthy'
            return (
              <div className="activity-card" key={activity.id}>
                <div className="recurring-pending-row activity-head">
                  <div className="recurring-pending-main">
                    <strong>
                      {tag?.emoji ?? '🎯'} {activity.name}
                    </strong>
                    <span className="muted small">
                      {shortDateLabel(activity.startDate)} –{' '}
                      {shortDateLabel(activity.endDate)}
                      {tag ? ` · 标签「${tag.name}」` : ''}
                    </span>
                  </div>
                  <span
                    className={
                      progress.overspentCents > 0 ? 'expense' : 'income'
                    }
                  >
                    {progress.overspentCents > 0
                      ? `超支 ¥${money(progress.overspentCents)}`
                      : `剩余 ¥${money(progress.remainingCents)}`}
                  </span>
                </div>
                <div className="progress-track">
                  <div
                    className={`progress-fill ${status}`}
                    style={{ width: `${progress.ratio * 100}%` }}
                  />
                </div>
                <div className="budget-meta">
                  <span>活动预算 ¥{money(activity.budgetCents)}</span>
                  <span>已花 {moneyWithSign(progress.spentCents)}</span>
                </div>
              </div>
            )
          })}
        </section>
      )}

      {pendingRecurring.length > 0 && (
        <section
          className="panel recurring-pending"
          aria-label="待确认的周期记账"
        >
          <div className="section-heading">
            <h2 className="section-title">待确认的周期记账</h2>
            <span className="section-hint">{pendingRecurring.length} 条</span>
          </div>
          {pendingRecurring.map((item) => {
            const busyKey = `${item.rule.id}:${item.date.year}-${item.date.month}-${item.date.day}`
            const busy = recurringBusyKey === busyKey
            return (
              <div className="recurring-pending-row" key={busyKey}>
                <div className="recurring-pending-main">
                  <strong>{item.rule.name}</strong>
                  <span className="muted small">
                    {item.rule.kind === 'income' ? '收入' : '支出'} ·{' '}
                    {shortDateLabel(item.date)} · ¥
                    {money(item.rule.amountCents)}
                  </span>
                </div>
                <div className="recurring-pending-actions">
                  <button
                    type="button"
                    className="text-button accent"
                    disabled={busy}
                    onClick={() => onConfirmRecurring?.(item)}
                  >
                    记入账本
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    onClick={() => onSkipRecurring?.(item)}
                  >
                    跳过
                  </button>
                </div>
              </div>
            )
          })}
        </section>
      )}

      {displayGroups.length > 0 && (
        <section className="panel">
          <div className="section-heading">
            <h2 className="section-title">分类预算</h2>
            <span className="section-hint">
              共{' '}
              {categoryGroups.reduce(
                (total, group) => total + group.rows.length,
                0
              )}{' '}
              项 · 上下滑动
            </span>
          </div>
          <div
            className="category-budget-list"
            tabIndex={0}
            aria-label="分类预算列表，按父分类分组，可上下滑动查看"
          >
            {displayGroups.map((group) => (
              <div
                className={`category-budget-group ${
                  group.isOverspentSummary ? 'overspent-group' : ''
                }`}
                key={
                  group.isOverspentSummary
                    ? '__overspent__'
                    : (group.parent?.id ?? group.label)
                }
              >
                <div
                  className={`category-budget-parent ${
                    group.isOverspentSummary ? 'overspent-parent' : ''
                  }`}
                >
                  <span>
                    {group.isOverspentSummary ? (
                      <span
                        className="category-glyph-inline overspent-glyph"
                        aria-hidden="true"
                      >
                        <AlertIcon size={14} />
                      </span>
                    ) : group.parent ? (
                      <CategoryGlyph row={group.parent} inline />
                    ) : (
                      <span aria-hidden="true">🏷️</span>
                    )}{' '}
                    {group.label}
                    {group.isOverspentSummary
                      ? `（${group.rows.length}）`
                      : group.parent && isLegacyParent(group.parent)
                        ? '（历史）'
                        : ''}
                  </span>
                  <span
                    className={
                      group.isOverspentSummary
                        ? 'overspent-amount'
                        : 'muted small'
                    }
                  >
                    {group.isOverspentSummary
                      ? `超支 ¥${money(overspentTotalCents)}`
                      : (() => {
                          const remaining =
                            group.subtotalAvailable - group.subtotalSpent
                          const remainingLabel =
                            remaining < 0
                              ? `-¥${money(-remaining)}`
                              : `¥${money(remaining)}`
                          return `${moneyWithSign(group.subtotalSpent)}${
                            group.hasBudget
                              ? ` / ${remainingLabel}`
                              : ' · 未设置预算'
                          }`
                        })()}
                  </span>
                </div>
                {group.rows.map(
                  ({
                    budget,
                    category,
                    rollover,
                    projectionValue,
                    ratio,
                    carryover,
                    annualRemaining,
                    configured
                  }) => (
                    <button
                      type="button"
                      className="category-budget-row"
                      key={budget.id}
                      onClick={() => onOpenCategory(budget)}
                      aria-label={`查看${
                        category
                          ? categoryDisplayName(category)
                          : displayName(budget.category ?? '')
                      }明细`}
                    >
                      {category ? (
                        <CategoryGlyph row={category} />
                      ) : (
                        <CategoryGlyph
                          emoji={emojiFor(budget.category ?? '')}
                        />
                      )}
                      <div className="category-budget-body">
                        <div className="category-budget-line">
                          <span>
                            {category
                              ? categoryDisplayName(category)
                              : displayName(budget.category ?? '')}
                          </span>
                          <span className="muted category-budget-usage">
                            {configured
                              ? `本月已花 ${moneyWithSign(
                                  projectionValue.spentCents
                                )} / 本月可用 ${
                                  projectionValue.remainingCents < 0
                                    ? `-¥${money(-projectionValue.remainingCents)}`
                                    : `¥${money(projectionValue.remainingCents)}`
                                }`
                              : `${moneyWithSign(
                                  projectionValue.spentCents
                                )} · 未设置预算`}
                          </span>
                        </div>
                        {configured && (
                          <div className="progress-track small">
                            <div
                              className={`progress-fill status-${projectionValue.status}`}
                              style={{ width: `${ratio * 100}%` }}
                            />
                          </div>
                        )}
                        {configured && rollover && (
                          <div className="category-budget-rollover">
                            {carryover !== 0 && (
                              <span
                                className={`rollover-badge ${
                                  carryover > 0 ? 'positive' : 'negative'
                                }`}
                              >
                                {carryover > 0
                                  ? rollover.monthsElapsed > 1
                                    ? '累计结余'
                                    : '上月结余'
                                  : rollover.monthsElapsed > 1
                                    ? '累计超支'
                                    : '上月超支'}{' '}
                                {signedMoney(carryover)}
                              </span>
                            )}
                            <span className="rollover-annual">
                              {annualRemaining >= 0
                                ? `年度剩 ¥${money(annualRemaining)}`
                                : `年度超 ¥${money(-annualRemaining)}`}
                            </span>
                          </div>
                        )}
                      </div>
                      <span className="row-chevron">›</span>
                    </button>
                  )
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="records">
        <h2 className="section-title">本月记录</h2>
        {dayGroups.length === 0 ? (
          <p className="muted">还没有记账记录</p>
        ) : (
          <>
            {visibleDayGroups.map((group) => {
              return (
                <div className="day-group" key={group.key}>
                  <div className="day-header">
                    <span>
                      {shortDateLabel(group.date)} {weekdayLabel(group.date)}
                    </span>
                    <span className="day-totals">
                      <span className="expense">
                        ↑ {moneyWithSign(group.expenseCents)}
                      </span>
                      <span className="income">
                        ↓ {money(group.incomeCents)}
                      </span>
                    </span>
                  </div>
                  <div className="day-card">
                    {group.items.map((transaction) => {
                      const editable = canEditTransaction(transaction)
                      const refund = transaction.type === 'refund'
                      const transfer = transaction.type === 'transfer'
                      const positive = transaction.type === 'income' || refund
                      const categoryRow = transaction.categoryId
                        ? (tree.byId.get(transaction.categoryId) ?? null)
                        : null
                      const content = (
                        <>
                          {categoryRow ? (
                            <CategoryGlyph row={categoryRow} />
                          ) : (
                            <CategoryGlyph
                              emoji={emojiFor(transaction.category)}
                            />
                          )}
                          <div className="transaction-main">
                            <span>
                              {categoryRow
                                ? categoryPath(tree, categoryRow)
                                : displayName(transaction.category)}
                            </span>
                            <span className="muted small">
                              {transactionTimeLabel(transaction.occurredAt)}
                              {transaction.createdBy &&
                              memberNames[transaction.createdBy]
                                ? ` · ${memberNames[transaction.createdBy]}`
                                : ''}
                              {transaction.pending ? ' · 待同步' : ''}
                            </span>
                            {transaction.type !== 'income' && (
                              <TagChips
                                tags={transaction.tags ?? []}
                                limit={2}
                                compact
                              />
                            )}
                          </div>
                          <span
                            className={`transaction-amount ${
                              positive ? 'income' : transfer ? 'transfer' : ''
                            }`}
                          >
                            {positive ? '+' : transfer ? '' : '-'}¥
                            {money(transaction.amountCents)}
                          </span>
                          {editable && <span className="row-chevron">›</span>}
                        </>
                      )

                      return editable ? (
                        <button
                          className="transaction-row editable"
                          key={transaction.id}
                          onClick={() => onEditTransaction(transaction)}
                        >
                          {content}
                        </button>
                      ) : (
                        <div className="transaction-row" key={transaction.id}>
                          {content}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
            {remainingDays > 0 && (
              <button
                type="button"
                className="text-button accent load-more-button"
                onClick={() =>
                  setVisibleDayCount((count) => count + RECORDS_PAGE_SIZE)
                }
              >
                显示更多（剩余 {remainingDays} 天）
              </button>
            )}
          </>
        )}
      </section>

      <button className="fab" onClick={onAdd} aria-label="记一笔">
        <PlusIcon />
      </button>
    </div>
  )
}
