import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  createRecurringRule,
  deleteRecurringRule,
  loadRecurringData,
  setRecurringRuleFlags,
  updateRecurringRule,
  type CategoryRow,
  type Household
} from '../lib/data'
import {
  describeRecurringSchedule,
  nextRecurringDate,
  pendingRecurringOccurrences,
  type RecurringFrequency,
  type RecurringKind,
  type RecurringOccurrence,
  type RecurringRule,
  type RecurringRuleInput
} from '../lib/recurring'
import {
  centsFromInput,
  isoDate,
  money,
  parseDateInput,
  todayLocal,
  weekdayLabel,
  shortDateLabel,
  type LocalDate
} from '../lib/date'
import { categoryDisplayName } from '../lib/categoryTree'
import { isLegacyInternalName } from '../lib/categoryTemplate'
import { useDialogA11y } from '../lib/useDialogA11y'
import { userError } from '../lib/errors'

interface RecurringPageProps {
  household: Household
  categories: CategoryRow[]
  onClose: () => void
  onChanged: () => Promise<void> | void
}

interface FormState {
  name: string
  kind: RecurringKind
  amount: string
  categoryId: string
  note: string
  frequency: RecurringFrequency
  dayOfMonth: string
  weekday: string
  month: string
  startDate: string
  endDate: string
  autoGenerate: boolean
  active: boolean
}

const emptyForm = (): FormState => {
  const today = todayLocal()
  return {
    name: '',
    kind: 'expense',
    amount: '',
    categoryId: '',
    note: '',
    frequency: 'monthly',
    dayOfMonth: String(today.day),
    weekday: '1',
    month: String(today.month),
    startDate: isoDate(today),
    endDate: '',
    autoGenerate: false,
    active: true
  }
}

export default function RecurringPage({
  household,
  categories,
  onClose,
  onChanged
}: RecurringPageProps) {
  const dialogRef = useDialogA11y(onClose)
  const [rules, setRules] = useState<RecurringRule[]>([])
  const [occurrences, setOccurrences] = useState<RecurringOccurrence[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [success, setSuccess] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [tick, setTick] = useState(0)

  const reload = useCallback(async () => {
    setLoading(true)
    setLoadFailed(false)
    try {
      const next = await loadRecurringData(household.id)
      setRules(next.rules)
      setOccurrences(next.occurrences)
      setError(null)
      setLoadFailed(false)
    } catch (err) {
      setError(userError(err))
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [household.id])

  useEffect(() => {
    void reload()
  }, [reload])

  const leafCategories = useMemo(() => {
    const byId = new Map(categories.map((row) => [row.id, row]))
    return categories
      .filter(
        (row) =>
          row.parent_id &&
          !row.archived_at &&
          !isLegacyInternalName(row.name) &&
          byId.has(row.parent_id)
      )
      .map((row) => {
        const parent = byId.get(row.parent_id!)
        return {
          row,
          kind: row.kind,
          label: `${row.kind === 'income' ? '收入' : '支出'} · ${
            parent ? categoryDisplayName(parent) : ''
          } / ${categoryDisplayName(row)}`
        }
      })
      .sort((left, right) => left.label.localeCompare(right.label, 'zh-CN'))
  }, [categories])

  const formCategories = leafCategories.filter(
    (item) => item.kind === form.kind
  )

  const pending = useMemo(
    () => pendingRecurringOccurrences(rules, occurrences, todayLocal()),
    [rules, occurrences]
  )

  const resetForm = () => {
    setEditingId(null)
    setForm(emptyForm())
  }

  const startEdit = (rule: RecurringRule) => {
    setEditingId(rule.id)
    setForm({
      name: rule.name,
      kind: rule.kind,
      amount: (rule.amountCents / 100).toFixed(2),
      categoryId: rule.categoryId,
      note: rule.note,
      frequency: rule.frequency,
      dayOfMonth: String(rule.dayOfMonth ?? 1),
      weekday: String(rule.weekday ?? 1),
      month: String(rule.month ?? 1),
      startDate: isoDate(rule.startDate),
      endDate: rule.endDate ? isoDate(rule.endDate) : '',
      autoGenerate: rule.autoGenerate,
      active: rule.active
    })
    setError(null)
    setSuccess(null)
  }

  const buildInput = (): RecurringRuleInput | null => {
    const name = form.name.trim()
    if (!name) {
      setError('请填写周期规则名称')
      return null
    }
    const amountCents = centsFromInput(form.amount)
    if (!amountCents || amountCents <= 0) {
      setError('请输入有效金额')
      return null
    }
    if (!form.categoryId) {
      setError('请选择分类')
      return null
    }
    const startDate = parseDateInput(form.startDate)
    if (!startDate) {
      setError('请选择有效的开始日期')
      return null
    }
    const endDate = form.endDate ? parseDateInput(form.endDate) : null
    if (form.endDate && !endDate) {
      setError('结束日期无效')
      return null
    }
    if (
      endDate &&
      `${endDate.year}-${endDate.month}-${endDate.day}` <
        `${startDate.year}-${startDate.month}-${startDate.day}`
    ) {
      setError('结束日期不能早于开始日期')
      return null
    }
    const dayOfMonth = Number(form.dayOfMonth)
    const weekday = Number(form.weekday)
    const month = Number(form.month)
    if (
      (form.frequency === 'monthly' || form.frequency === 'yearly') &&
      (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31)
    ) {
      setError('日期必须在 1–31 之间')
      return null
    }
    if (
      form.frequency === 'weekly' &&
      (!Number.isInteger(weekday) || weekday < 0 || weekday > 6)
    ) {
      setError('请选择星期')
      return null
    }
    if (
      form.frequency === 'yearly' &&
      (!Number.isInteger(month) || month < 1 || month > 12)
    ) {
      setError('月份必须在 1–12 之间')
      return null
    }
    return {
      name,
      kind: form.kind,
      amountCents,
      categoryId: form.categoryId,
      note: form.note.trim(),
      frequency: form.frequency,
      dayOfMonth:
        form.frequency === 'monthly' || form.frequency === 'yearly'
          ? dayOfMonth
          : null,
      weekday: form.frequency === 'weekly' ? weekday : null,
      month: form.frequency === 'yearly' ? month : null,
      startDate,
      endDate,
      autoGenerate: form.autoGenerate
    }
  }

  const save = async () => {
    if (busy) return
    setBusy('save')
    setError(null)
    setSuccess(null)
    try {
      const input = buildInput()
      if (!input) return
      if (editingId) {
        await updateRecurringRule(editingId, input, form.active)
        setSuccess('已保存周期规则')
      } else {
        await createRecurringRule(household.id, input)
        setSuccess('已新增周期规则')
      }
      resetForm()
      await reload()
      setTick((value) => value + 1)
      await onChanged()
    } catch (err) {
      setError(userError(err))
    } finally {
      setBusy(null)
    }
  }

  const toggleActive = async (rule: RecurringRule) => {
    if (busy) return
    setBusy(`active-${rule.id}`)
    setError(null)
    setSuccess(null)
    try {
      await setRecurringRuleFlags(rule.id, { active: !rule.active })
      await reload()
      await onChanged()
      setSuccess(rule.active ? '已暂停周期规则' : '已启用周期规则')
    } catch (err) {
      setError(userError(err))
    } finally {
      setBusy(null)
    }
  }

  const toggleAuto = async (rule: RecurringRule) => {
    if (busy) return
    setBusy(`auto-${rule.id}`)
    setError(null)
    setSuccess(null)
    try {
      await setRecurringRuleFlags(rule.id, {
        autoGenerate: !rule.autoGenerate
      })
      await reload()
      await onChanged()
      setSuccess(rule.autoGenerate ? '已改为需确认' : '已改为自动记账')
    } catch (err) {
      setError(userError(err))
    } finally {
      setBusy(null)
    }
  }

  const remove = async (rule: RecurringRule) => {
    if (busy) return
    if (
      !window.confirm(
        `确定删除周期规则「${rule.name}」吗？已生成的流水会保留。`
      )
    ) {
      return
    }
    setBusy(`delete-${rule.id}`)
    setError(null)
    setSuccess(null)
    try {
      await deleteRecurringRule(rule.id)
      if (editingId === rule.id) resetForm()
      await reload()
      await onChanged()
      setSuccess('已删除周期规则')
    } catch (err) {
      setError(userError(err))
    } finally {
      setBusy(null)
    }
  }

  const today = todayLocal()
  const pendingCounts = new Map<string, number>()
  for (const item of pending) {
    pendingCounts.set(item.rule.id, (pendingCounts.get(item.rule.id) ?? 0) + 1)
  }

  return (
    <div
      className="modal-page"
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="周期交易"
    >
      <div className="modal-header">
        <button className="text-button accent" onClick={onClose}>
          关闭
        </button>
        <span className="modal-title">周期交易</span>
        <button
          className="text-button accent"
          disabled={busy !== null}
          onClick={() => void save()}
        >
          {busy === 'save' ? '保存中…' : editingId ? '保存修改' : '添加规则'}
        </button>
      </div>
      <div className="modal-body recurring-settings" aria-busy={loading}>
        <p className="muted small">
          周期规则用于房租、订阅、工资等固定收支。开启「自动记账」后，到期会在打开应用时自动生成流水；
          关闭时首页会显示「待确认的周期记账」，由你决定记账或跳过。所有日期按自然月计算，月底自动顺延到当月最后一天。
        </p>
        {error && (
          <div className="alert error" role="alert">
            <span>{error}</span>
            {!loading && loadFailed && (
              <>
                {' '}
                <button
                  type="button"
                  className="text-button accent"
                  onClick={() => void reload()}
                >
                  重试
                </button>
              </>
            )}
          </div>
        )}
        {success && (
          <div className="alert success" role="status">
            {success}
          </div>
        )}

        <section className="panel">
          <h2 className="section-title">
            {editingId ? '编辑周期规则' : '新增周期规则'}
          </h2>
          <div className="recurring-form">
            <div className="form-row">
              <label>名称</label>
              <input
                aria-label="规则名称"
                value={form.name}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    name: event.target.value
                  }))
                }
                placeholder="如：房租、视频会员、工资"
                maxLength={40}
              />
            </div>
            <div className="form-row">
              <label>类型</label>
              <select
                aria-label="收支类型"
                value={form.kind}
                onChange={(event) => {
                  const kind = event.target.value as RecurringKind
                  setForm((current) => ({
                    ...current,
                    kind,
                    categoryId: ''
                  }))
                }}
              >
                <option value="expense">支出</option>
                <option value="income">收入</option>
              </select>
            </div>
            <div className="form-row">
              <label>金额</label>
              <input
                aria-label="规则金额"
                inputMode="decimal"
                value={form.amount}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    amount: event.target.value
                  }))
                }
                placeholder="0.00"
              />
            </div>
            <div className="form-row">
              <label>分类</label>
              <select
                aria-label="规则分类"
                value={form.categoryId}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    categoryId: event.target.value
                  }))
                }
              >
                <option value="">选择分类</option>
                {formCategories.map((item) => (
                  <option key={item.row.id} value={item.row.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-row">
              <label>频率</label>
              <select
                aria-label="周期频率"
                value={form.frequency}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    frequency: event.target.value as RecurringFrequency
                  }))
                }
              >
                <option value="monthly">每月</option>
                <option value="weekly">每周</option>
                <option value="yearly">每年</option>
                <option value="daily">每天</option>
              </select>
            </div>
            {form.frequency === 'monthly' && (
              <div className="form-row">
                <label>每月几号</label>
                <input
                  aria-label="每月几号"
                  type="number"
                  min={1}
                  max={31}
                  value={form.dayOfMonth}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      dayOfMonth: event.target.value
                    }))
                  }
                />
              </div>
            )}
            {form.frequency === 'weekly' && (
              <div className="form-row">
                <label>星期</label>
                <select
                  aria-label="星期"
                  value={form.weekday}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      weekday: event.target.value
                    }))
                  }
                >
                  {[0, 1, 2, 3, 4, 5, 6].map((day) => (
                    <option key={day} value={String(day)}>
                      {weekdayLabel({ year: 2024, month: 1, day: 7 + day })}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {form.frequency === 'yearly' && (
              <div className="form-row">
                <label>月份</label>
                <input
                  aria-label="每年月份"
                  type="number"
                  min={1}
                  max={12}
                  value={form.month}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      month: event.target.value
                    }))
                  }
                />
              </div>
            )}
            {form.frequency === 'yearly' && (
              <div className="form-row">
                <label>日期</label>
                <input
                  aria-label="每年日期"
                  type="number"
                  min={1}
                  max={31}
                  value={form.dayOfMonth}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      dayOfMonth: event.target.value
                    }))
                  }
                />
              </div>
            )}
            <div className="form-row">
              <label>开始日期</label>
              <input
                aria-label="开始日期"
                type="date"
                value={form.startDate}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    startDate: event.target.value
                  }))
                }
              />
            </div>
            <div className="form-row">
              <label>结束日期（可选）</label>
              <input
                aria-label="结束日期"
                type="date"
                value={form.endDate}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    endDate: event.target.value
                  }))
                }
              />
            </div>
            <div className="form-row">
              <label>备注（可选）</label>
              <input
                aria-label="规则备注"
                value={form.note}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    note: event.target.value
                  }))
                }
                maxLength={2000}
              />
            </div>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={form.autoGenerate}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    autoGenerate: event.target.checked
                  }))
                }
              />
              到期自动记账（关闭则首页提示确认）
            </label>
            {editingId && (
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      active: event.target.checked
                    }))
                  }
                />
                启用此规则
              </label>
            )}
            {editingId && (
              <button
                type="button"
                className="text-button"
                onClick={resetForm}
                disabled={busy !== null}
              >
                取消编辑
              </button>
            )}
          </div>
        </section>

        <section className="panel">
          <h2 className="section-title">已有周期规则</h2>
          {loading ? (
            <p className="muted" role="status">
              加载中…
            </p>
          ) : rules.length === 0 && loadFailed ? null : rules.length === 0 ? (
            <p className="muted">还没有周期规则。</p>
          ) : (
            <div className="recurring-rule-list">
              {rules.map((rule) => {
                const category = categories.find(
                  (row) => row.id === rule.categoryId
                )
                const next = nextRecurringDate(rule, today)
                const waiting = pendingCounts.get(rule.id) ?? 0
                return (
                  <div
                    className={`panel recurring-rule ${rule.active ? '' : 'paused'}`}
                    key={`${rule.id}-${tick}`}
                  >
                    <div className="recurring-rule-head">
                      <strong>{rule.name}</strong>
                      <span
                        className={
                          rule.kind === 'income' ? 'income' : 'expense'
                        }
                      >
                        {rule.kind === 'income' ? '+' : '-'}¥
                        {money(rule.amountCents)}
                      </span>
                    </div>
                    <p className="muted small">
                      {describeRecurringSchedule(rule)}
                      {category ? ` · ${categoryDisplayName(category)}` : ''}
                      {rule.note ? ` · ${rule.note}` : ''}
                    </p>
                    <p className="muted small">
                      开始 {shortDateLabel(rule.startDate)}
                      {rule.endDate
                        ? ` · 结束 ${shortDateLabel(rule.endDate)}`
                        : ''}
                      {next ? ` · 下次 ${shortDateLabel(next)}` : ''}
                      {rule.autoGenerate ? ' · 自动记账' : ' · 需确认'}
                      {!rule.active ? ' · 已暂停' : ''}
                      {waiting > 0 ? ` · 待处理 ${waiting} 条` : ''}
                    </p>
                    <div className="recurring-rule-actions">
                      <button
                        type="button"
                        className="text-button accent"
                        disabled={busy !== null}
                        onClick={() => startEdit(rule)}
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        className="text-button"
                        disabled={busy !== null}
                        onClick={() => void toggleAuto(rule)}
                      >
                        {busy === `auto-${rule.id}`
                          ? '处理中…'
                          : rule.autoGenerate
                            ? '改为需确认'
                            : '改为自动记账'}
                      </button>
                      <button
                        type="button"
                        className="text-button"
                        disabled={busy !== null}
                        onClick={() => void toggleActive(rule)}
                      >
                        {busy === `active-${rule.id}`
                          ? '处理中…'
                          : rule.active
                            ? '暂停'
                            : '启用'}
                      </button>
                      <button
                        type="button"
                        className="text-button"
                        disabled={busy !== null}
                        onClick={() => void remove(rule)}
                      >
                        {busy === `delete-${rule.id}` ? '删除中…' : '删除'}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
