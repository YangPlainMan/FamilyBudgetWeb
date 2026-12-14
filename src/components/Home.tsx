import { useMemo } from 'react'
import {
  categoryBudgets as categoryBudgetList,
  monthlyTotal,
  projectWithSpending,
  spendingIndex,
  type Budget,
  type BudgetCycleSettings,
  type TransactionRecord
} from '../lib/budget'
import type { MonthData, Household } from '../lib/data'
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
import {
  canonicalId,
  definitionFor,
  displayName,
  emojiFor
} from '../lib/categories'
import { netExpenseCents, sumByType } from '../lib/aggregate'
import {
  groupTransactionsByDay,
  transactionTimeLabel
} from '../lib/transactions'
import { ChevronLeft, ChevronRight, PlusIcon } from './Icons'

interface HomeProps {
  household: Household
  monthData: MonthData
  selected: LocalDate
  settings: BudgetCycleSettings
  isCurrent: boolean
  canGoNext: boolean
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
}

export default function Home({
  household,
  monthData,
  selected,
  settings,
  isCurrent,
  canGoNext,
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
  onOpenAccount
}: HomeProps) {
  const period = monthData.monthly?.period

  // Build the spending index once; every budget row reuses it instead of
  // rescanning the month. Opening/closing modals re-renders Home, but these
  // memos keep the derived values stable while the inputs are unchanged.
  const spending = useMemo(
    () => spendingIndex(monthData.transactions, period),
    [monthData.transactions, period]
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
  const categories = useMemo(
    () =>
      categoryBudgetList(monthData.monthly)
        .filter((budget) => Boolean(budget.category) && budget.amountCents > 0)
        .sort((left, right) => {
          // Largest category budgets first; the fixed-height scroll box shows
          // the top rows without pushing the transaction list far down.
          if (left.amountCents !== right.amountCents) {
            return right.amountCents - left.amountCents
          }
          const leftOrder = definitionFor(left.category ?? '')?.sortOrder ?? 999
          const rightOrder = definitionFor(right.category ?? '')?.sortOrder ?? 999
          return leftOrder - rightOrder
        }),
    [monthData.monthly]
  )
  const categoryRows = useMemo(
    () =>
      categories.map((budget) => {
        const rollover =
          monthData.rollovers?.[canonicalId(budget.category ?? '')]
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
          rollover,
          availableCents,
          projectionValue,
          ratio,
          carryover: rollover?.carryoverCents ?? 0,
          annualRemaining: rollover?.annualRemainingCents ?? 0
        }
      }),
    [categories, monthData.rollovers, spending]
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

  return (
    <div className="home">
      <header className="topbar">
        <button className="avatar" onClick={onOpenAccount} aria-label="账户">
          {avatarInitial}
        </button>
      </header>

      <div className="month-header">
        <button
          className="round-button"
          onClick={onPrev}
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
          disabled={!canGoNext}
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

      {categoryRows.length > 0 && (
        <section className="panel">
          <div className="section-heading">
            <h2 className="section-title">分类预算</h2>
            <span className="section-hint">
              {categoryRows.length} 项
              {categoryRows.length > 5 ? ' · 上下滑动' : ' · 按金额排序'}
            </span>
          </div>
          <div
            className="category-budget-list"
            tabIndex={0}
            aria-label="分类预算列表，可上下滑动查看"
          >
            {categoryRows.map(
              ({
                budget,
                rollover,
                availableCents,
                projectionValue,
                ratio,
                carryover,
                annualRemaining
              }) => (
                <button
                  type="button"
                  className="category-budget-row"
                  key={budget.id}
                  onClick={() => onOpenCategory(budget)}
                  aria-label={`查看${displayName(
                    budget.category ?? ''
                  )}明细`}
                >
                  <span className="emoji-bubble">
                    {emojiFor(budget.category ?? '')}
                  </span>
                  <div className="category-budget-body">
                    <div className="category-budget-line">
                      <span>{displayName(budget.category ?? '')}</span>
                      <span className="muted">
                        {moneyWithSign(projectionValue.spentCents)} / ¥
                        {money(availableCents)}
                      </span>
                    </div>
                    <div className="progress-track small">
                      <div
                        className={`progress-fill status-${projectionValue.status}`}
                        style={{ width: `${ratio * 100}%` }}
                      />
                    </div>
                    {rollover && (
                      <div
                        className={`category-budget-rollover ${
                          carryover < 0 || annualRemaining < 0
                            ? 'negative'
                            : ''
                        }`}
                      >
                        结转 {carryover >= 0 ? '+' : '-'}¥
                        {money(Math.abs(carryover))} ·{' '}
                        {annualRemaining >= 0
                          ? `年度剩 ¥${money(annualRemaining)}`
                          : `年度超 ¥${money(-annualRemaining)}`}
                      </div>
                    )}
                  </div>
                  <span className="row-chevron">›</span>
                </button>
              )
            )}
          </div>
        </section>
      )}

      <section className="records">
        <h2 className="section-title">本月记录</h2>
        {dayGroups.length === 0 ? (
          <p className="muted">还没有记账记录</p>
        ) : (
          dayGroups.map((group) => {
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
                    const positive =
                      transaction.type === 'income' || refund
                    const content = (
                      <>
                        <span className="emoji-bubble">
                          {emojiFor(transaction.category)}
                        </span>
                        <div className="transaction-main">
                          <span>{displayName(transaction.category)}</span>
                          <span className="muted small">
                            {transactionTimeLabel(transaction.occurredAt)}
                            {transaction.createdBy &&
                            memberNames[transaction.createdBy]
                              ? ` · ${memberNames[transaction.createdBy]}`
                              : ''}
                          </span>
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
          })
        )}
      </section>

      <button className="fab" onClick={onAdd} aria-label="记一笔">
        <PlusIcon />
      </button>
    </div>
  )
}
