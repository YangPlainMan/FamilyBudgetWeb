import { useDialogA11y } from '../lib/useDialogA11y'
import { useEffect, useMemo, useRef, useState } from 'react'
import CategoryGlyph from './CategoryGlyph'
import { canonicalId } from '../lib/categories'
import {
  buildCategoryTree,
  categoryDisplayName,
  isArchivedCategory,
  isDefaultCollapsedCategory,
  isLegacyLeaf,
  selectableLeaves
} from '../lib/categoryTree'
import {
  categoryBudgets,
  monthlyTotal as snapshotTotal,
  annualTotal as snapshotAnnual,
  validateCycleSettings,
  type BudgetCycleSettings
} from '../lib/budget'
import { centsFromInput, money, todayLocal } from '../lib/date'
import { userError } from '../lib/errors'
import {
  loadMonth,
  saveBudget,
  settingsFromHousehold,
  type CategoryRow,
  type Household,
  type HouseholdRole
} from '../lib/data'

interface BudgetSettingsProps {
  household: Household
  role: HouseholdRole
  userId: string
  categories: CategoryRow[]
  onClose: () => void
  onSaved: () => void
}

const followKey = 'budget.followsCategorySum'

interface BudgetLeafGroup {
  parent: CategoryRow | null
  label: string
  legacy: boolean
  leaves: CategoryRow[]
}

export default function BudgetSettings({
  household,
  role,
  userId,
  categories,
  onClose,
  onSaved
}: BudgetSettingsProps) {
  const dialogRef = useDialogA11y(onClose)
  const canManage = role === 'owner' || role === 'admin'
  const tree = useMemo(() => buildCategoryTree(categories), [categories])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [errorTick, setErrorTick] = useState(0)
  const [loadFailed, setLoadFailed] = useState(false)
  const [retryTick, setRetryTick] = useState(0)
  const errorRef = useRef<HTMLDivElement | null>(null)
  const [monthlyTotal, setMonthlyTotal] = useState('0.00')
  const [annualTotal, setAnnualTotal] = useState('0.00')
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [settings, setSettings] = useState<BudgetCycleSettings>(
    settingsFromHousehold(household)
  )
  const [follow, setFollow] = useState(() => {
    const stored = localStorage.getItem(followKey)
    return stored === null ? true : stored === '1'
  })
  const [rolloverEnabled, setRolloverEnabled] = useState(
    household.category_rollover_enabled !== false
  )
  // Follow mode only rewrites the totals after the user edits a category or
  // toggles the switch. Opening and saving without edits must keep the saved
  // annual budget intact.
  const [totalsDirty, setTotalsDirty] = useState(false)
  // Session-only expand state for collapsed-by-default groups (其他生活).
  const [expandedGroups, setExpandedGroups] = useState<string[]>([])

  const editableLeaves = useMemo(
    () => selectableLeaves(tree, 'expense'),
    [tree]
  )
  const editableIds = useMemo(
    () => new Set(editableLeaves.map((leaf) => leaf.id)),
    [editableLeaves]
  )
  // Archived and legacy leaves are read-only but stay in the totals and in the
  // saved list, so existing plans/instances are not silently deleted.
  const readOnlyLeaves = useMemo(
    () =>
      tree.leaves.filter(
        (row) =>
          row.kind === 'expense' &&
          !editableIds.has(row.id) &&
          (isArchivedCategory(row) || isLegacyLeaf(tree, row))
      ),
    [tree, editableIds]
  )
  const groups = useMemo<BudgetLeafGroup[]>(() => {
    const byParent = new Map<string, BudgetLeafGroup>()
    for (const leaf of [...editableLeaves, ...readOnlyLeaves]) {
      const parent = leaf.parent_id
        ? (tree.byId.get(leaf.parent_id) ?? null)
        : null
      const key = parent?.id ?? '__unknown__'
      const group =
        byParent.get(key) ??
        ({
          parent,
          label: parent ? categoryDisplayName(parent) : '其他',
          legacy: Boolean(parent?.name.startsWith('__system.legacy.')),
          leaves: []
        } satisfies BudgetLeafGroup)
      group.leaves.push(leaf)
      byParent.set(key, group)
    }

    return [...byParent.values()]
      .map((group) => ({
        ...group,
        leaves: group.leaves.sort(
          (left, right) => left.sort_order - right.sort_order
        )
      }))
      .sort((left, right) => {
        if (left.legacy !== right.legacy) return left.legacy ? 1 : -1
        const leftOrder = left.parent?.sort_order ?? 999
        const rightOrder = right.parent?.sort_order ?? 999
        if (leftOrder !== rightOrder) return leftOrder - rightOrder
        return left.label.localeCompare(right.label, 'zh-CN')
      })
  }, [editableLeaves, readOnlyLeaves, tree])

  useEffect(() => {
    let canceled = false
    if (!canManage) {
      setLoading(false)
      return
    }
    setLoading(true)
    setLoadFailed(false)
    setError(null)
    ;(async () => {
      try {
        // includeAnnual is required here: without it the annual snapshot is
        // never loaded and the field always shows 0.00.
        const data = await loadMonth(household, todayLocal(), {
          includeAnnual: true
        })
        if (canceled) return
        setLoadFailed(false)
        const total = snapshotTotal(data.monthly)
        const annual = snapshotAnnual(data.annual)
        const loadedSettings = settingsFromHousehold(household)
        setSettings(loadedSettings)
        setMonthlyTotal(total ? money(total.amountCents) : '0.00')
        setAnnualTotal(annual ? money(annual.amountCents) : '0.00')
        setTotalsDirty(false)

        const nextAmounts: Record<string, string> = {}
        for (const budget of categoryBudgets(data.monthly)) {
          const categoryId =
            budget.categoryId ??
            tree.rows.find(
              (row) => row.name === canonicalId(budget.category ?? '')
            )?.id
          if (!categoryId) continue
          nextAmounts[categoryId] = money(budget.amountCents)
        }
        setAmounts(nextAmounts)
      } catch (err) {
        if (!canceled) {
          setError(userError(err))
          setLoadFailed(true)
        }
      } finally {
        if (!canceled) setLoading(false)
      }
    })()
    return () => {
      canceled = true
    }
  }, [household, canManage, retryTick])

  useEffect(() => {
    if (!error || loadFailed) return
    errorRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [error, errorTick, loadFailed])

  const showError = (message: string) => {
    setError(message)
    setErrorTick((value) => value + 1)
  }

  const clearError = () => {
    setError(null)
  }

  const sumCents = () =>
    Object.values(amounts)
      .map(centsFromInput)
      .filter((value): value is number => value !== null)
      .reduce((total, value) => total + value, 0)

  const updateAmount = (id: string, value: string) => {
    const next = { ...amounts, [id]: value }
    setAmounts(next)
    clearError()
    if (!follow) return
    setTotalsDirty(true)
    const sum = Object.values(next)
      .map(centsFromInput)
      .filter((item): item is number => item !== null)
      .reduce((total, item) => total + item, 0)
    if (sum > 0) {
      setMonthlyTotal(money(sum))
      setAnnualTotal(money(sum * 12))
    }
  }

  const toggleFollow = (enabled: boolean) => {
    setFollow(enabled)
    setTotalsDirty(true)
    clearError()
    localStorage.setItem(followKey, enabled ? '1' : '0')
    if (enabled) {
      const sum = sumCents()
      if (sum > 0) {
        setMonthlyTotal(money(sum))
        setAnnualTotal(money(sum * 12))
      }
    }
  }

  const save = async () => {
    const cycleError = validateCycleSettings(settings)
    if (cycleError) {
      showError(cycleError)
      return
    }

    const parsedMonthly = centsFromInput(monthlyTotal)
    const parsedAnnual = centsFromInput(annualTotal)
    if (parsedMonthly === null || parsedAnnual === null) {
      showError('请输入有效金额')
      return
    }

    const categoryList: { categoryId: string; cents: number }[] = []
    for (const [categoryId, value] of Object.entries(amounts)) {
      if (value === undefined || value.trim() === '') continue
      const cents = centsFromInput(value)
      if (cents === null) {
        const label = tree.byId.get(categoryId)?.display_name ?? '分类'
        showError(`分类「${label}」金额无效`)
        return
      }
      if (cents > 0) {
        categoryList.push({ categoryId, cents })
      }
    }

    const sum = categoryList.reduce((total, item) => total + item.cents, 0)
    const deriveFromCategories = follow && totalsDirty && sum > 0
    const monthly = deriveFromCategories ? sum : parsedMonthly
    const annual = deriveFromCategories ? sum * 12 : parsedAnnual
    if (sum > monthly) {
      showError(
        `分类预算合计 ¥${money(sum)} 超过月度总预算 ¥${money(
          monthly
        )}，请调低分类预算或提高月度总预算`
      )
      return
    }

    setBusy(true)
    setError(null)
    try {
      await saveBudget(
        household,
        userId,
        {
          monthlyStartDay: settings.monthlyStartDay,
          annualStartMonth: settings.annualStartMonth,
          annualStartDay: settings.annualStartDay
        },
        todayLocal(),
        monthly,
        annual,
        categoryList,
        categories,
        rolloverEnabled
      )
      onSaved()
    } catch (err) {
      showError(userError(err))
      setBusy(false)
    }
  }

  const groupSubtotal = (group: BudgetLeafGroup) =>
    group.leaves.reduce(
      (total, leaf) => total + (centsFromInput(amounts[leaf.id] ?? '') ?? 0),
      0
    )

  const toggleGroup = (id: string) => {
    setExpandedGroups((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id]
    )
  }

  const categorySumCents = sumCents()
  const parsedMonthlyCents = centsFromInput(monthlyTotal)
  const overMonthlyCents =
    parsedMonthlyCents !== null && categorySumCents > parsedMonthlyCents
      ? categorySumCents - parsedMonthlyCents
      : 0

  if (!canManage) {
    return (
      <div
        className="modal-page"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="预算设置"
      >
        <div className="modal-header">
          <span className="modal-title">预算设置</span>
          <button className="text-button accent" onClick={onClose}>
            关闭
          </button>
        </div>
        <div className="modal-body">
          <p className="muted">只有所有者/管理员可以修改家庭预算。</p>
        </div>
      </div>
    )
  }

  return (
    <div
      className="modal-page"
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="预算设置"
    >
      <div className="modal-header">
        <button className="text-button" onClick={onClose} disabled={busy}>
          取消
        </button>
        <span className="modal-title">预算设置</span>
        <button
          className="text-button accent"
          onClick={save}
          disabled={busy || loading}
        >
          {busy ? '保存中…' : '保存'}
        </button>
      </div>

      {loading ? (
        <div className="modal-body" aria-busy="true">
          <p className="muted" role="status">
            加载中…
          </p>
        </div>
      ) : loadFailed ? (
        <div className="modal-body">
          <div className="alert error" role="alert">
            <span>{error ?? '加载预算失败'}</span>{' '}
            <button
              type="button"
              className="text-button accent"
              onClick={() => setRetryTick((value) => value + 1)}
            >
              重试
            </button>
          </div>
        </div>
      ) : (
        <div className="modal-body">
          <p className="muted small">
            修改的是本月预算；历史月份的快照不会被回写。
          </p>

          {error && (
            <div
              ref={errorRef}
              className="alert error budget-error"
              role="alert"
              tabIndex={-1}
            >
              {error}
            </div>
          )}

          <section className="panel">
            <div className="switch-row">
              <div>
                <strong>总预算跟随分类合计</strong>
                <p className="muted small">
                  开启后，月度总预算 = 分类合计，年度总预算 = 月度总预算 × 12。
                </p>
              </div>
              <button
                type="button"
                className={`switch ${follow ? 'on' : ''}`}
                onClick={() => toggleFollow(!follow)}
                aria-pressed={follow}
                aria-label="总预算跟随分类合计"
              >
                <span />
              </button>
            </div>

            <div className="switch-row budget-rollover-switch">
              <div>
                <strong>分类预算结转</strong>
                <p className="muted small">
                  开启后，上月没花完的预算结余可结转到下月，上月超支会减少下月可用；
                  关闭后每月按基准预算重新开始，年度统计仍保留。
                </p>
              </div>
              <button
                type="button"
                className={`switch ${rolloverEnabled ? 'on' : ''}`}
                onClick={() => {
                  setRolloverEnabled((value) => !value)
                  clearError()
                }}
                aria-pressed={rolloverEnabled}
                aria-label="分类预算结转"
              >
                <span />
              </button>
            </div>

            <div className="form-row">
              <label>月度总预算</label>
              <input
                inputMode="decimal"
                value={monthlyTotal}
                onChange={(event) => {
                  setMonthlyTotal(event.target.value)
                  clearError()
                }}
                disabled={follow}
              />
            </div>
            <div className="form-row">
              <label>年度总预算</label>
              <input
                inputMode="decimal"
                value={annualTotal}
                onChange={(event) => {
                  setAnnualTotal(event.target.value)
                  clearError()
                }}
                disabled={follow}
              />
            </div>
          </section>

          <section className="panel">
            <h2 className="section-title">账单周期</h2>
            <div className="form-row">
              <label>每月起始日</label>
              <input
                type="number"
                min={1}
                max={31}
                value={settings.monthlyStartDay}
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    monthlyStartDay: Number(event.target.value)
                  })
                }
              />
            </div>
            <div className="form-row">
              <label>年度起始月</label>
              <input
                type="number"
                min={1}
                max={12}
                value={settings.annualStartMonth}
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    annualStartMonth: Number(event.target.value)
                  })
                }
              />
            </div>
            <div className="form-row">
              <label>年度起始日</label>
              <input
                type="number"
                min={1}
                max={31}
                value={settings.annualStartDay}
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    annualStartDay: Number(event.target.value)
                  })
                }
              />
            </div>
          </section>

          <section className="panel">
            <div className="section-heading">
              <h2 className="section-title">分类预算</h2>
              <span
                className={
                  overMonthlyCents > 0 ? 'budget-sum-warning' : 'muted small'
                }
              >
                合计 ¥{money(categorySumCents)}
                {overMonthlyCents > 0
                  ? ` · 超出月度总预算 ¥${money(overMonthlyCents)}`
                  : ''}
              </span>
            </div>
            <p className="muted small budget-rollover-note">
              预算只能设置在二级分类上；父分类金额为子分类自动合计。
              每个分类按「月度预算 ×
              12」作为年度封顶。本月没花完的额度会自动结转到下个月；全年合计不会超过年度预算。
              历史分类与已归档分类的预算只读，但仍计入合计与校验。
            </p>
            <div className="budget-category-list">
              {groups.map((group) => {
                const collapsible = isDefaultCollapsedCategory(group.parent)
                const expanded =
                  !collapsible ||
                  (group.parent
                    ? expandedGroups.includes(group.parent.id)
                    : false)
                return (
                  <div
                    className="budget-category-group"
                    key={group.parent?.id ?? group.label}
                  >
                    {collapsible && group.parent ? (
                      <button
                        type="button"
                        className="budget-category-parent budget-category-toggle"
                        aria-expanded={expanded}
                        onClick={() => toggleGroup(group.parent!.id)}
                      >
                        <span>
                          <CategoryGlyph row={group.parent} inline />{' '}
                          {group.label}
                          {group.legacy ? '（历史）' : ''}
                        </span>
                        <span className="muted small">
                          合计 ¥{money(groupSubtotal(group))} ·{' '}
                          {expanded ? '收起' : '展开'}
                        </span>
                      </button>
                    ) : (
                      <div className="budget-category-parent">
                        <span>
                          {group.parent ? (
                            <CategoryGlyph row={group.parent} inline />
                          ) : (
                            <span aria-hidden="true">🏷️</span>
                          )}{' '}
                          {group.label}
                          {group.legacy ? '（历史）' : ''}
                        </span>
                        <span className="muted small">
                          合计 ¥{money(groupSubtotal(group))}
                        </span>
                      </div>
                    )}
                    {expanded &&
                      group.leaves.map((leaf) => {
                        const editable = editableIds.has(leaf.id)
                        return (
                          <div className="budget-category-row" key={leaf.id}>
                            <CategoryGlyph row={leaf} />
                            <span className="budget-category-name">
                              {categoryDisplayName(leaf)}
                              {leaf.archived_at ? '（已归档）' : ''}
                              {isLegacyLeaf(tree, leaf) ? '（历史）' : ''}
                            </span>
                            {editable ? (
                              <input
                                className="budget-input"
                                inputMode="decimal"
                                placeholder="未设置"
                                value={amounts[leaf.id] ?? ''}
                                onChange={(event) =>
                                  updateAmount(leaf.id, event.target.value)
                                }
                              />
                            ) : (
                              <span className="budget-readonly">
                                ¥
                                {money(
                                  centsFromInput(amounts[leaf.id] ?? '') ?? 0
                                )}
                              </span>
                            )}
                          </div>
                        )
                      })}
                  </div>
                )
              })}
              {groups.length === 0 && (
                <p className="muted small">
                  还没有可选分类，请先在分类管理中应用推荐分类。
                </p>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
