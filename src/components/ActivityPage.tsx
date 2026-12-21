import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  createActivity,
  createTag,
  deleteActivity,
  loadActivities,
  setActivityArchived,
  updateActivity,
  type Household,
  type HouseholdRole
} from '../lib/data'
import {
  DEFAULT_TAG_COLOR,
  DEFAULT_TAG_EMOJI,
  TAG_NAME_MAX_LENGTH,
  hasTagNameConflict,
  sortTagsForDisplay,
  validateTagColor,
  validateTagEmoji,
  validateTagName,
  type TagRow
} from '../lib/tags'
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
import TagStylePicker from './TagStylePicker'

interface ActivityPageProps {
  household: Household
  userId: string
  role: HouseholdRole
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
  userId,
  role,
  tags,
  onClose,
  onChanged
}: ActivityPageProps) {
  const dialogRef = useDialogA11y(onClose)
  const canManageTags = role === 'owner' || role === 'admin'
  const [activities, setActivities] = useState<Activity[]>([])
  const [tagOptions, setTagOptions] = useState<TagRow[]>(tags)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [showTagCreator, setShowTagCreator] = useState(false)
  const [newTagName, setNewTagName] = useState('')
  const [newTagEmoji, setNewTagEmoji] = useState<string>(DEFAULT_TAG_EMOJI)
  const [newTagColor, setNewTagColor] = useState<string>(DEFAULT_TAG_COLOR)
  const [tagBusy, setTagBusy] = useState(false)
  const [tagError, setTagError] = useState<string | null>(null)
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

  useEffect(() => {
    setTagOptions(tags)
  }, [tags])

  const activeTags = useMemo(
    () => tagOptions.filter((tag) => !tag.archived_at),
    [tagOptions]
  )
  const tagById = useMemo(
    () => new Map(tagOptions.map((tag) => [tag.id, tag])),
    [tagOptions]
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
    if (busy) return
    setBusy('save')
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
      setBusy(null)
    }
  }

  const toggleArchived = async (activity: Activity) => {
    if (busy) return
    const key = `archive-${activity.id}`
    setBusy(key)
    setError(null)
    setSuccess(null)
    try {
      await setActivityArchived(activity.id, !activity.archivedAt)
      await reload()
      await onChanged()
      setSuccess(activity.archivedAt ? '已恢复活动预算' : '已归档活动预算')
    } catch (err) {
      setError(userError(err))
    } finally {
      setBusy(null)
    }
  }

  const remove = async (activity: Activity) => {
    if (busy) return
    if (
      !window.confirm(
        `确定删除活动预算「${activity.name}」吗？已记录的流水和标签不会被删除。`
      )
    ) {
      return
    }
    const key = `remove-${activity.id}`
    setBusy(key)
    setError(null)
    setSuccess(null)
    try {
      await deleteActivity(activity.id)
      if (editingId === activity.id) resetForm()
      await reload()
      await onChanged()
      setSuccess('已删除活动预算')
    } catch (err) {
      setError(userError(err))
    } finally {
      setBusy(null)
    }
  }

  const createQuickTag = async () => {
    if (!canManageTags || tagBusy) return
    const name = newTagName.trim()
    const nameError = validateTagName(name)
    if (nameError) {
      setTagError(nameError)
      return
    }
    const emojiError = validateTagEmoji(newTagEmoji)
    if (emojiError) {
      setTagError(emojiError)
      return
    }
    const colorError = validateTagColor(newTagColor)
    if (colorError) {
      setTagError(colorError)
      return
    }
    if (hasTagNameConflict(tagOptions, name)) {
      setTagError('同一家庭已有同名标签（不区分大小写）')
      return
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setTagError('当前处于离线状态，联网后才能新建标签')
      return
    }
    setTagBusy(true)
    setTagError(null)
    try {
      const sortOrder =
        tagOptions.reduce(
          (max, row) =>
            Math.max(max, Number.isFinite(row.sort_order) ? row.sort_order : 0),
          -1
        ) + 1
      const created = await createTag(household.id, userId, {
        name,
        emoji: newTagEmoji,
        color: newTagColor,
        sortOrder
      })
      setTagOptions((current) => sortTagsForDisplay([...current, created]))
      setForm((current) => ({ ...current, tagId: created.id }))
      setShowTagCreator(false)
      setNewTagName('')
      setNewTagEmoji(DEFAULT_TAG_EMOJI)
      setNewTagColor(DEFAULT_TAG_COLOR)
      setError(null)
      setSuccess(`已创建标签「${created.name}」并选中`)
      await onChanged()
    } catch (err) {
      setTagError(userError(err))
    } finally {
      setTagBusy(false)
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
            disabled={busy !== null}
            onClick={() => startEdit(activity)}
          >
            编辑
          </button>
          <button
            type="button"
            className="text-button"
            disabled={busy !== null}
            onClick={() => void toggleArchived(activity)}
          >
            {busy === `archive-${activity.id}`
              ? '处理中…'
              : activity.archivedAt
                ? '恢复'
                : '归档'}
          </button>
          <button
            type="button"
            className="text-button"
            disabled={busy !== null}
            onClick={() => void remove(activity)}
          >
            {busy === `remove-${activity.id}` ? '删除中…' : '删除'}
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
          disabled={busy !== null || loading}
          onClick={() => void save()}
        >
          {busy === 'save' ? '保存中…' : editingId ? '保存修改' : '添加活动'}
        </button>
      </div>
      <div className="modal-body recurring-settings" aria-busy={loading}>
        <p className="muted small">
          活动预算用于过年回家、旅行、装修等一次性集中支出：
          给活动设置预算和起止日期，并绑定一个标签（例如「2027春节回家」）；
          记账时给流水打上该标签，就会自动计入活动进度。
          「独立于日常预算」开启时，这些流水不占用日常月度/年度分类预算，
          但仍保留在实际支出统计和流水列表中。所有者/管理员可在「关联标签」
          处直接新建标签并自动选中。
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
                onChange={(event) => {
                  if (event.target.value === '__new_tag__') {
                    setShowTagCreator(true)
                    setTagError(null)
                    return
                  }
                  setForm((current) => ({
                    ...current,
                    tagId: event.target.value
                  }))
                }}
              >
                <option value="">选择标签</option>
                {tagOptions.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.emoji} {tag.name}
                    {tag.archived_at ? '（已归档）' : ''}
                  </option>
                ))}
                {canManageTags && (
                  <option value="__new_tag__">＋ 新建标签…</option>
                )}
              </select>
            </div>
            {canManageTags && (
              <button
                type="button"
                className="wide-button create-tag-toggle"
                aria-expanded={showTagCreator}
                onClick={() => {
                  setShowTagCreator((value) => !value)
                  setTagError(null)
                }}
              >
                {showTagCreator ? '收起新建标签' : '＋ 新建标签'}
              </button>
            )}
            {showTagCreator && canManageTags && (
              <div className="tag-quick-create panel">
                <div className="form-row">
                  <label>新标签名称</label>
                  <input
                    aria-label="新标签名称"
                    value={newTagName}
                    maxLength={TAG_NAME_MAX_LENGTH}
                    onChange={(event) => {
                      setNewTagName(event.target.value)
                      setTagError(null)
                    }}
                    placeholder={`标签名称（1-${TAG_NAME_MAX_LENGTH} 字）`}
                  />
                </div>
                <div className="form-row">
                  <label>图标与颜色</label>
                  <TagStylePicker
                    emoji={newTagEmoji}
                    color={newTagColor}
                    onEmoji={setNewTagEmoji}
                    onColor={setNewTagColor}
                  />
                </div>
                {tagError && (
                  <div className="alert error" role="alert">
                    {tagError}
                  </div>
                )}
                <div className="tag-quick-create-actions">
                  <button
                    type="button"
                    className="text-button accent"
                    disabled={tagBusy || !newTagName.trim()}
                    onClick={() => void createQuickTag()}
                  >
                    {tagBusy ? '创建中…' : '创建并选中'}
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    disabled={tagBusy}
                    onClick={() => {
                      setShowTagCreator(false)
                      setNewTagName('')
                      setTagError(null)
                    }}
                  >
                    取消
                  </button>
                </div>
                <p className="muted small">
                  标签为家庭共享，创建后会立即选中，并同步到标签管理和记账页。
                </p>
              </div>
            )}
            {activeTags.length === 0 && (
              <p className="muted small">
                {canManageTags
                  ? '还没有可用标签，可点击「＋ 新建标签」创建。'
                  : '还没有可用标签，请联系所有者/管理员创建标签。'}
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
                disabled={busy !== null}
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
