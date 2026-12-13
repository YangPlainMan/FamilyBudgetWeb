import { useEffect, useMemo, useState } from 'react'
import {
  canonicalId,
  categoriesForKind as builtInForKind,
  colorFor,
  displayName,
  emojiFor,
  type CategoryDefinition
} from '../lib/categories'
import {
  categoryBudgets,
  monthlyTotal as snapshotTotal,
  annualTotal as snapshotAnnual,
  type BudgetCycleSettings
} from '../lib/budget'
import {
  centsFromInput,
  money,
  todayLocal
} from '../lib/date'
import {
  loadMonth,
  saveBudget,
  settingsFromHousehold,
  type CategoryRow,
  type Household
} from '../lib/data'

interface BudgetSettingsProps {
  household: Household
  userId: string
  categories: CategoryRow[]
  onClose: () => void
  onSaved: () => void
}

const followKey = 'budget.followsCategorySum'

const categoryOptions = (categories: CategoryRow[]): CategoryDefinition[] => {
  const base = builtInForKind('expense')
  const known = new Set(base.map((category) => category.id))
  const extras = categories
    .filter(
      (row) => row.kind === 'expense' && !known.has(canonicalId(row.name))
    )
    .map((row) => ({
      id: canonicalId(row.name),
      displayName: displayName(row.name),
      kind: 'expense' as const,
      emoji: row.icon || emojiFor(row.name),
      colorHex: colorFor(row.name),
      sortOrder: 1000
    }))
  return [...base, ...extras]
}

export default function BudgetSettings({
  household,
  userId,
  categories,
  onClose,
  onSaved
}: BudgetSettingsProps) {
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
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

  const options = useMemo(() => categoryOptions(categories), [categories])

  useEffect(() => {
    let canceled = false
    ;(async () => {
      try {
        const data = await loadMonth(household, todayLocal())
        if (canceled) return
        const total = snapshotTotal(data.monthly)
        const annual = snapshotAnnual(data.annual)
        const loadedSettings = settingsFromHousehold(household)
        setSettings(loadedSettings)
        setMonthlyTotal(total ? money(total.amountCents) : '0.00')
        setAnnualTotal(annual ? money(annual.amountCents) : '0.00')

        const nextAmounts: Record<string, string> = {}
        for (const budget of categoryBudgets(data.monthly)) {
          if (!budget.category) continue
          nextAmounts[canonicalId(budget.category)] = money(budget.amountCents)
        }
        setAmounts(nextAmounts)

        const followed = localStorage.getItem(followKey) !== '0'
        if (followed) {
          const sum = Object.values(nextAmounts)
            .map(centsFromInput)
            .filter((value): value is number => value !== null)
            .reduce((total, value) => total + value, 0)
          if (sum > 0) {
            setMonthlyTotal(money(sum))
            setAnnualTotal(money(sum * 12))
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        if (!canceled) setLoading(false)
      }
    })()
    return () => {
      canceled = true
    }
  }, [household])

  const sumCents = () =>
    Object.values(amounts)
      .map(centsFromInput)
      .filter((value): value is number => value !== null)
      .reduce((total, value) => total + value, 0)

  const updateAmount = (id: string, value: string) => {
    const next = { ...amounts, [id]: value }
    setAmounts(next)
    if (!follow) return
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
    const parsedMonthly = centsFromInput(monthlyTotal)
    const parsedAnnual = centsFromInput(annualTotal)
    if (parsedMonthly === null || parsedAnnual === null) {
      setError('请输入有效金额')
      return
    }

    const categoryList: { name: string; cents: number }[] = []
    for (const option of options) {
      const value = amounts[option.id]
      if (value === undefined || value.trim() === '') continue
      const cents = centsFromInput(value)
      if (cents === null) {
        setError(`分类「${option.displayName}」金额无效`)
        return
      }
      if (cents > 0) {
        categoryList.push({ name: option.id, cents })
      }
    }

    const sum = categoryList.reduce((total, item) => total + item.cents, 0)
    const monthly = follow && sum > 0 ? sum : parsedMonthly
    const annual = follow && sum > 0 ? sum * 12 : parsedAnnual
    if (!follow && sum > monthly) {
      setError('分类预算总和不能超过月度总预算')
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
        categoryList
      )
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }

  return (
    <div className="modal-page">
      <div className="modal-header">
        <button className="text-button" onClick={onClose}>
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
        <div className="modal-body">
          <p className="muted">加载中…</p>
        </div>
      ) : (
        <div className="modal-body">
          <p className="muted small">修改的是本月预算；历史月份的快照不会被回写。</p>

          <section className="panel">
            <div className="switch-row">
              <div>
                <strong>总预算跟随分类合计</strong>
                <p className="muted small">
                  开启后，月度总预算 = 分类合计，年度总预算 = 月度总预算 × 12。
                </p>
              </div>
              <button
                className={`switch ${follow ? 'on' : ''}`}
                onClick={() => toggleFollow(!follow)}
                aria-pressed={follow}
              >
                <span />
              </button>
            </div>

            <div className="form-row">
              <label>月度总预算</label>
              <input
                inputMode="decimal"
                value={monthlyTotal}
                onChange={(event) => setMonthlyTotal(event.target.value)}
                disabled={follow}
              />
            </div>
            <div className="form-row">
              <label>年度总预算</label>
              <input
                inputMode="decimal"
                value={annualTotal}
                onChange={(event) => setAnnualTotal(event.target.value)}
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
              <span className="muted small">
                合计 ¥{money(sumCents())}
              </span>
            </div>
            <p className="muted small budget-rollover-note">
              每个分类按「月度预算 × 12」作为年度封顶。本月没花完的额度会自动结转到下个月；全年合计不会超过年度预算。
            </p>
            <div className="budget-category-list">
              {options.map((option) => (
                <div className="budget-category-row" key={option.id}>
                  <span
                    className="emoji-bubble"
                    style={{ background: option.colorHex }}
                  >
                    {option.emoji}
                  </span>
                  <span className="budget-category-name">
                    {option.displayName}
                  </span>
                  <input
                    className="budget-input"
                    inputMode="decimal"
                    placeholder="未设置"
                    value={amounts[option.id] ?? ''}
                    onChange={(event) =>
                      updateAmount(option.id, event.target.value)
                    }
                  />
                </div>
              ))}
            </div>
          </section>

          {error && <div className="alert error">{error}</div>}
        </div>
      )}
    </div>
  )
}
