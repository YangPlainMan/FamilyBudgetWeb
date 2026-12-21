import { useDialogA11y } from '../lib/useDialogA11y'
import { userError } from '../lib/errors'
import { useEffect, useMemo, useState } from 'react'
import { COLOR_PRESETS, EMOJI_PRESETS } from '../lib/categoryTemplate'
import {
  createTag,
  loadTagUsageCounts,
  loadTags,
  updateTag,
  type Household,
  type HouseholdRole,
  type TagRow
} from '../lib/data'
import {
  DEFAULT_TAG_COLOR,
  DEFAULT_TAG_EMOJI,
  TAG_NAME_MAX_LENGTH,
  hasTagNameConflict,
  isTagArchived,
  sortTagsForDisplay,
  tagColor,
  tagEmoji,
  validateTagColor,
  validateTagEmoji,
  validateTagName
} from '../lib/tags'

interface TagSettingsProps {
  household: Household
  userId: string
  role: HouseholdRole
  tags: TagRow[]
  onClose: () => void
  onChanged: () => Promise<void>
}

interface TagDraft {
  id: string
  name: string
  emoji: string
  color: string
}

/**
 * Owner/admin tag management. Tags are household-shared and independent of
 * the category tree. There is no hard delete: archived tags keep history and
 * can be restored; archived names remain reserved by the DB unique index.
 */
export default function TagSettings({
  household,
  userId,
  role,
  tags,
  onClose,
  onChanged
}: TagSettingsProps) {
  const dialogRef = useDialogA11y(onClose)
  const canManage = role === 'owner' || role === 'admin'
  const [rows, setRows] = useState<TagRow[]>(tags)
  const [loading, setLoading] = useState(tags.length === 0)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [retryTick, setRetryTick] = useState(0)
  const [success, setSuccess] = useState<string | null>(null)
  const [usage, setUsage] = useState<Record<string, number>>({})
  const [newName, setNewName] = useState('')
  const [newEmoji, setNewEmoji] = useState<string>(DEFAULT_TAG_EMOJI)
  const [newColor, setNewColor] = useState<string>(DEFAULT_TAG_COLOR)
  const [draft, setDraft] = useState<TagDraft | null>(null)

  useEffect(() => {
    let canceled = false
    if (tags.length > 0) {
      setRows(tags)
      setLoading(false)
      return () => {
        canceled = true
      }
    }

    // An empty prop can mean "not loaded yet" or a household with zero tags.
    setLoading(true)
    setLoadFailed(false)
    setError(null)
    ;(async () => {
      try {
        const next = await loadTags(household.id)
        if (!canceled) {
          setRows(next)
          setLoadFailed(false)
          setLoading(false)
        }
      } catch (err) {
        if (!canceled) {
          setError(userError(err))
          setLoadFailed(true)
          setLoading(false)
        }
      }
    })()

    return () => {
      canceled = true
    }
  }, [tags, household.id, retryTick])

  // Refetch counts whenever rows change (load, tag mutation reload, or a
  // parent refresh/realtime update delivering a fresh tags prop) so link
  // changes made while this page is open are reflected.
  useEffect(() => {
    let canceled = false
    if (rows.length === 0) {
      setUsage({})
      return () => {
        canceled = true
      }
    }
    void loadTagUsageCounts(rows.map((row) => row.id))
      .then((counts) => {
        if (!canceled) setUsage(counts)
      })
      .catch(() => {
        // Usage counts are optional; management must still work.
      })
    return () => {
      canceled = true
    }
  }, [rows])

  const ordered = useMemo(() => sortTagsForDisplay(rows), [rows])
  const activeRows = useMemo(
    () => ordered.filter((row) => !isTagArchived(row)),
    [ordered]
  )
  const archivedRows = useMemo(() => ordered.filter(isTagArchived), [ordered])

  const reload = async () => {
    const next = await loadTags(household.id)
    setRows(next)
    setLoading(false)
    await onChanged()
  }

  const run = async (
    key: string,
    action: () => Promise<void>,
    message: string
  ): Promise<boolean> => {
    setBusy(key)
    setError(null)
    setSuccess(null)
    try {
      await action()
      await reload()
      setSuccess(message)
      return true
    } catch (err) {
      setError(userError(err))
      return false
    } finally {
      setBusy(null)
    }
  }

  const validationError = (
    name: string,
    emoji: string,
    color: string,
    exceptId?: string
  ): string | null => {
    const nameError = validateTagName(name)
    if (nameError) return nameError
    const emojiError = validateTagEmoji(emoji)
    if (emojiError) return emojiError
    const colorError = validateTagColor(color)
    if (colorError) return colorError
    if (hasTagNameConflict(rows, name, exceptId)) {
      return '同一家庭已有同名标签（不区分大小写）'
    }
    return null
  }

  const addTag = async () => {
    const problem = validationError(newName, newEmoji, newColor)
    if (problem) {
      setError(problem)
      return
    }
    const sortOrder =
      rows.reduce(
        (max, row) =>
          Math.max(max, Number.isFinite(row.sort_order) ? row.sort_order : 0),
        -1
      ) + 1
    const ok = await run(
      'add',
      () =>
        createTag(household.id, userId, {
          name: newName,
          emoji: newEmoji,
          color: newColor,
          sortOrder
        }),
      '已添加标签'
    )
    if (ok) setNewName('')
  }

  const saveDraft = async () => {
    if (!draft) return
    const problem = validationError(
      draft.name,
      draft.emoji,
      draft.color,
      draft.id
    )
    if (problem) {
      setError(problem)
      return
    }
    const ok = await run(
      `edit-${draft.id}`,
      () =>
        updateTag(draft.id, {
          name: draft.name,
          emoji: draft.emoji,
          color: draft.color
        }),
      '已保存标签修改'
    )
    if (ok) setDraft(null)
  }

  const toggleArchive = async (row: TagRow) => {
    const archiving = !row.archived_at
    if (
      archiving &&
      !window.confirm(
        `归档标签「${row.name}」？已有流水上的标签会保留，归档后不能新选。`
      )
    ) {
      return
    }
    await run(
      `archive-${row.id}`,
      () =>
        updateTag(row.id, {
          archivedAt: archiving ? new Date().toISOString() : null
        }),
      archiving ? '已归档标签' : '已恢复标签'
    )
  }

  if (!canManage) {
    return (
      <div
        className="modal-page"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="标签管理"
      >
        <div className="modal-header">
          <span className="modal-title">标签管理</span>
          <button className="text-button accent" onClick={onClose}>
            关闭
          </button>
        </div>
        <div className="modal-body">
          <p className="muted">只有所有者/管理员可以管理家庭标签。</p>
        </div>
      </div>
    )
  }

  const renderRow = (row: TagRow) => (
    <div key={row.id} className="tag-manage-block">
      <div className="tag-manage-row">
        <span className="emoji-bubble" style={{ background: tagColor(row) }}>
          {tagEmoji(row)}
        </span>
        <div className="tag-manage-main">
          <span className="tag-manage-name">
            {row.name}
            {row.archived_at ? '（已归档）' : ''}
          </span>
          <span className="muted small">使用中 {usage[row.id] ?? 0} 笔</span>
        </div>
        <span className="tag-manage-actions">
          <button
            type="button"
            className="mini-button"
            onClick={() =>
              setDraft({
                id: row.id,
                name: row.name,
                emoji: tagEmoji(row),
                color: tagColor(row)
              })
            }
            disabled={busy !== null}
          >
            编辑
          </button>
          <button
            type="button"
            className="mini-button"
            onClick={() => void toggleArchive(row)}
            disabled={busy !== null}
          >
            {row.archived_at ? '恢复' : '归档'}
          </button>
        </span>
      </div>
      {draft?.id === row.id && (
        <div className="category-edit-form tag-edit-form">
          <input
            value={draft.name}
            onChange={(event) =>
              setDraft({ ...draft, name: event.target.value })
            }
            placeholder="标签名称"
            aria-label="标签名称"
          />
          <TagStylePicker
            emoji={draft.emoji}
            color={draft.color}
            onEmoji={(emoji) => setDraft({ ...draft, emoji })}
            onColor={(color) => setDraft({ ...draft, color })}
          />
          <div className="tag-edit-actions">
            <button
              type="button"
              className="mini-button accent"
              onClick={() => void saveDraft()}
              disabled={busy !== null || !draft.name.trim()}
            >
              保存
            </button>
            <button
              type="button"
              className="mini-button"
              onClick={() => setDraft(null)}
              disabled={busy !== null}
            >
              取消
            </button>
          </div>
        </div>
      )}
    </div>
  )

  return (
    <div
      className="modal-page"
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="标签管理"
    >
      <div className="modal-header">
        <button className="text-button" onClick={onClose}>
          关闭
        </button>
        <span className="modal-title">标签管理</span>
        <span className="text-button" aria-hidden="true" />
      </div>

      <div
        className="modal-body category-settings tag-settings"
        aria-busy={loading}
      >
        <p className="muted small">
          标签为家庭共享，独立于分类体系，可用于社交、节日、出差、旅行、报销等交叉标记。
          每笔流水最多 5 个标签；名称 1-{TAG_NAME_MAX_LENGTH}{' '}
          字，同一家庭内不区分大小写唯一
          （已归档名称也保留）。仅所有者/管理员可新增、编辑、归档或恢复，不能删除。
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
                  onClick={() => setRetryTick((value) => value + 1)}
                >
                  重试
                </button>
              </>
            )}
          </div>
        )}
        {success && <div className="alert success">{success}</div>}

        <section className="panel">
          <h2 className="section-title">新增标签</h2>
          <div className="category-form tag-form">
            <input
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              placeholder={`标签名称（1-${TAG_NAME_MAX_LENGTH} 字）`}
              aria-label="新标签名称"
            />
            <TagStylePicker
              emoji={newEmoji}
              color={newColor}
              onEmoji={setNewEmoji}
              onColor={setNewColor}
            />
            <button
              type="button"
              className="primary-button"
              onClick={() => void addTag()}
              disabled={busy !== null || loading || !newName.trim()}
            >
              {busy === 'add' ? '添加中…' : '添加标签'}
            </button>
          </div>
        </section>

        {loading ? (
          <p className="muted" role="status">
            加载中…
          </p>
        ) : rows.length === 0 && loadFailed ? null : rows.length === 0 ? (
          <section className="panel">
            <p className="muted">还没有标签。可以在上方添加第一个标签。</p>
          </section>
        ) : (
          <>
            <section className="panel">
              <h2 className="section-title">使用中的标签</h2>
              {activeRows.length === 0 ? (
                <p className="muted small">没有使用中的标签。</p>
              ) : (
                <div className="tag-manage-list">
                  {activeRows.map(renderRow)}
                </div>
              )}
            </section>

            {archivedRows.length > 0 && (
              <section className="panel">
                <h2 className="section-title">已归档</h2>
                <p className="muted small">
                  已归档标签不会出现在新选择列表中；历史流水仍会显示，可随时恢复。
                </p>
                <div className="tag-manage-list">
                  {archivedRows.map(renderRow)}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function TagStylePicker({
  emoji,
  color,
  onEmoji,
  onColor
}: {
  emoji: string
  color: string
  onEmoji: (value: string) => void
  onColor: (value: string) => void
}) {
  const emojiOptions = (EMOJI_PRESETS as readonly string[]).includes(emoji)
    ? EMOJI_PRESETS
    : [emoji, ...EMOJI_PRESETS]
  const colorOptions = (COLOR_PRESETS as readonly string[]).includes(color)
    ? COLOR_PRESETS
    : [color, ...COLOR_PRESETS]
  return (
    <span className="style-picker">
      <select
        value={emoji}
        onChange={(event) => onEmoji(event.target.value)}
        aria-label="标签图标"
      >
        {emojiOptions.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
      <select
        value={color}
        onChange={(event) => onColor(event.target.value)}
        aria-label="标签颜色"
      >
        {colorOptions.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
      <span
        className="style-swatch"
        style={{ background: color }}
        aria-hidden="true"
      />
    </span>
  )
}
