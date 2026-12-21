import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  createActivity,
  deleteActivity,
  loadActivities,
  setActivityArchived,
  updateActivity,
  type Household
} from '../lib/data'
import type { TagRow } from '../lib/tags'
import {
  activityProgress,
  type Activity,
  type ActivityInput
} from '../lib/activityBudget'
import {
  centsFromInput,
  isoDate,
  money,
  moneyWithSign,
  parseDateInput,
  shortDateLabel,
  todayLocal
} from '../lib/date'
import { useDialogA11y } from '../lib/useDialogA11y'
import { userError } from '../lib/errors'

interface ActivityPageProps {
  household: Household
  tags: TagRow[]
  onClose: () => void
  onChanged: () => Promise<void> | void
}

interface FormState {
  name: string
  budget: string
  tagId: string
  startDate: string
  endDate: string
  includeInDailyBudget: boolean
}

const emptyForm = (): FormState => {
  const today = todayLocal()
  return {
    name: '',
    budget: '',
    tagId: '',
    startDate: isoDate(today),
    endDate: isoDate(today),
    includeInDailyBudget: false
  }
}

export default function ActivityPage({
  household,
  tags,
  onClose,
  onChanged
}: ActivityPageProps) {
  const dialogRef = useDialogA11y(onClose)
  const [activities, setActivities] = useState<Activity[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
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
      setActivities(await loadActivities(household.id))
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

  const activeTags = useMemo(
    () => tags.filter((tag) => !tag.archived_at),
    [tags]
  )
  const tagById = useMemo(
    () => new Map(tags.map((tag) => [tag.id, tag])),
    [tags]
  )

  const resetForm = () => {
    setEditingId(null)
    setForm(emptyForm())
  }

  const startEdit = (activity: Activity) => {
    setEditingId(activity.id)
    setForm({
      name: activity.name,
      budget: (activity.budgetCents / 100).toFixed(2),
      tagId: activity.tagId,
      startDate: isoDate(activity.startDate),
      endDate: isoDate(activity.endDate),
      includeInDailyBudget: activity.includeInDailyBudget
    })
    setError(null)
    setSuccess(null)
  }

  const buildInput = (): ActivityInput | null => {
    const name = form.name.trim()
    if (!name) {
      setError('请填写活动名称')
      return null
    }
    const budgetCents = centsFromInput(form.budget)
    if (!budgetCents || budgetCents <= 0) {
      setError('请输入有效的活动预算金额')
      return null
    }
    if (!form.tagId) {
      setError('请选择关联标签')
      return null
    }
    const startDate = parseDateInput(form.startDate)
    const endDate = parseDateInput(form.endDate)
    if (!startDate || !endDate) {
      setError('请选择有效的开始和结束日期')
      return null
    }
    if (isoDate(endDate) < isoDate(startDate)) {
      setError('结束日期不能早于开始日期')
      return null
    }
    return {
      name,
      budgetCents,
      tagId: form.tagId,
      startDate,
      endDate,
      includeInDailyBudget: form.includeInDailyBudget
    }
  }

  const save = async () => {
    setBusy(true)
    setError(null)
    setSuccess(null)
    try {
      const input = buildInput()
      if (!input) return
      if (editingId) {
        await updateActivity(editingId, input)
        setSuccess('已保存活动预算')
      } else {
        await createActivity(household.id, input)
        setSuccess('已创建活动预算')
      }
      resetForm()
      await reload()
      setTick((value) => value + 1)
      await onChanged()
    } catch (err) {
      setError(userError(err))
    } finally {
      setBusy(false)
    }
  }

  const toggleArchived = async (activity: Activity) => {
    setBusy(true)
    setError(null)
    setSuccess(null)
    try {
      await setActivityArchived(activity.id, !activity.archivedAt)
      await reload()
      await onChanged()
    } catch (err) {
      setError(userError(err))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (activity: Activity) => {
    if (
      !window.confirm(
        `确定删除活动预算「${activity.name}」吗？已记录的流水和标签不会被删除。`
      )
    ) {
      return
    }
    setBusy(true)
    setError(null)
    setSuccess(null)
    try {
      await deleteActivity(activity.id)
      if (editingId === activity.id) resetForm()
      await reload()
      await onChanged()
    } catch (err) {
      setError(userError(err))
    } finally {
      setBusy(false)
    }
  }

  const activeActivities = activities.filter((activity) => !activity.archivedAt)
  const archivedActivities = activities.filter(
    (activity) => activity.archivedAt
  )

  const renderActivity = (activity: Activity) => {
    const progress = activityProgress(activity)
    const tag = tagById.get(activity.tagId)
    const status =
      progress.overspentCents > 0
        ? 'status-overspent'
        : progress.ratio >= 0.8
          ? 'status-warning'
          : 'status-healthy'
    return (
      <div
        className={`panel recurring-rule activity-item ${activity.archivedAt ? 'paused' : ''}`}
        key={`${activity.id}-${tick}`}
      >
        <div className="recurring-rule-head">
          <strong>
            {tag?.emoji ?? '🎯'} {activity.name}
          </strong>
          <span className={progress.overspentCents > 0 ? 'expense' : 'income'}>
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
        <p className="muted small">
          预算 ¥{money(activity.budgetCents)} · 已花{' '}
          {moneyWithSign(progress.spentCents)} ·{' '}
          {shortDateLabel(activity.startDate)} –{' '}
          {shortDateLabel(activity.endDate)}
          {tag ? ` · 标签「${tag.name}」` : ''}
          {activity.includeInDailyBudget
            ? ' · 计入日常预算'
            : ' · 独立于日常预算'}
        </p>
        <div className="recurring-rule-actions">
          <button
            type="button"
            className="text-button accent"
            disabled={busy}
            onClick={() => startEdit(activity)}
          >
            编辑
          </button>
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => void toggleArchived(activity)}
          >
            {activity.archivedAt ? '恢复' : '归档'}
          </button>
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => void remove(activity)}
          >
            删除
          </button>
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
      aria-label="活动预算"
    >
      <div className="modal-header">
        <button className="text-button accent" onClick={onClose}>
          关闭
        </button>
        <span className="modal-title">活动预算</span>
        <button
          type="button"
          className="text-button accent"
          disabled={busy}
          onClick={() => void save()}
        >
          {busy ? '保存中…' : editingId ? '保存修改' : '添加活动'}
        </button>
      </div>
      <div className="modal-body recurring-settings" aria-busy={loading}>
        <p className="muted small">
          活动预算用于过年回家、旅行、装修等一次性集中支出：
          给活动设置预算和起止日期，并绑定一个标签（例如「2027春节回家」）；
          记账时给流水打上该标签，就会自动计入活动进度。
          「独立于日常预算」开启时，这些流水不占用日常月度/年度分类预算，
          但仍保留在实际支出统计和流水列表中。需要新标签请先到「账户 →
          标签管理」创建。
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
            {editingId ? '编辑活动预算' : '新增活动预算'}
          </h2>
          <div className="recurring-form">
            <div className="form-row">
              <label>活动名称</label>
              <input
                aria-label="活动名称"
                value={form.name}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    name: event.target.value
                  }))
                }
                placeholder="如：2027 春节回家"
                maxLength={40}
              />
            </div>
            <div className="form-row">
              <label>活动预算</label>
              <input
                aria-label="活动预算金额"
                inputMode="decimal"
                value={form.budget}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    budget: event.target.value
                  }))
                }
                placeholder="0.00"
              />
            </div>
            <div className="form-row">
              <label>关联标签</label>
              <select
                aria-label="活动关联标签"
                value={form.tagId}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    tagId: event.target.value
                  }))
                }
              >
                <option value="">选择标签</option>
                {tags.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.emoji} {tag.name}
                    {tag.archived_at ? '（已归档）' : ''}
                  </option>
                ))}
              </select>
            </div>
            {activeTags.length === 0 && (
              <p className="muted small">
                还没有可用标签，请先到「账户 → 标签管理」创建标签。
              </p>
            )}
            <div className="form-row">
              <label>开始日期</label>
              <input
                aria-label="活动开始日期"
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
              <label>结束日期</label>
              <input
                aria-label="活动结束日期"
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
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={form.includeInDailyBudget}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    includeInDailyBudget: event.target.checked
                  }))
                }
              />
              同时计入日常月度/年度预算（默认关闭 = 独立模式）
            </label>
            {editingId && (
              <button
                type="button"
                className="text-button"
                onClick={resetForm}
                disabled={busy}
              >
                取消编辑
              </button>
            )}
          </div>
        </section>

        <section className="panel">
          <h2 className="section-title">进行中的活动</h2>
          {loading ? (
            <p className="muted" role="status">
              加载中…
            </p>
          ) : activeActivities.length === 0 &&
            loadFailed ? null : activeActivities.length === 0 ? (
            <p className="muted">还没有进行中的活动预算。</p>
          ) : (
            <div className="recurring-rule-list">
              {activeActivities.map(renderActivity)}
            </div>
          )}
        </section>

        {archivedActivities.length > 0 && (
          <section className="panel">
            <h2 className="section-title">已归档的活动</h2>
            <div className="recurring-rule-list">
              {archivedActivities.map(renderActivity)}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
