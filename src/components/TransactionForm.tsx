import { useDialogA11y } from '../lib/useDialogA11y'
import { userError } from '../lib/errors'
import { isVersionConflictError } from '../lib/outbox'
import { useEffect, useMemo, useRef, useState } from 'react'
import CategoryGlyph from './CategoryGlyph'
import type { CategoryKind } from '../lib/categories'
import type { CategoryRow, TagRow } from '../lib/data'
import {
  transactionTypeOptions,
  type TransactionInput,
  type TransactionRecord,
  type TransactionType
} from '../lib/budget'
import {
  MAX_TAGS_PER_TRANSACTION,
  selectableTags,
  tagColor,
  tagEmoji,
  tagsForIds,
  toggleTagSelection
} from '../lib/tags'
import {
  buildCategoryTree,
  categoryDisplayName,
  categoryPath,
  initialCategorySelection,
  isDefaultCollapsedCategory,
  isLegacyLeaf,
  selectableGroups,
  selectableLeaves
} from '../lib/categoryTree'
import { prunePins, readPins, togglePin, writePins } from '../lib/categoryPins'
import {
  centsFromInput,
  isoDate,
  money,
  parseDateInput,
  todayLocal
} from '../lib/date'

interface TransactionFormProps {
  title: string
  categories: CategoryRow[]
  tags: TagRow[]
  userId: string
  householdId: string
  /** Present when editing an existing transaction. */
  initial?: TransactionRecord
  onSave: (
    input: TransactionInput,
    options?: { force?: boolean }
  ) => Promise<void>
  onDelete?: () => Promise<void>
  onDiscardConflict?: () => Promise<void> | void
  onClose: () => void
}

const kindForType = (type: TransactionType): CategoryKind =>
  type === 'income' ? 'income' : 'expense'

/**
 * Shared add/edit transaction form. Categories are selected by UUID from the
 * two-level tree; parents are headings only. The form never creates a category
 * and never silently swaps an existing legacy category for a template leaf.
 */
export default function TransactionForm({
  title,
  categories,
  tags,
  userId,
  householdId,
  initial,
  onSave,
  onDelete,
  onDiscardConflict,
  onClose
}: TransactionFormProps) {
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState(false)
  const dialogRef = useDialogA11y(() => {
    if (!busy) onClose()
  })
  const scrollerRef = useRef<HTMLDivElement>(null)
  const amountRef = useRef<HTMLInputElement>(null)
  const scrollSelectedRef = useRef<(behavior?: ScrollBehavior) => void>(
    () => {}
  )
  // iOS Safari/PWA: when the soft keyboard opens, visualViewport shrinks while
  // the layout viewport (and a fixed 100dvh modal) stays full-height. Safari
  // pans the visual viewport to reveal the amount input, pushing the sticky
  // header (取消/记一笔/保存) off-screen. Size the modal to the visible visual
  // viewport so both the header and the amount sheet stay on screen.
  useEffect(() => {
    const vv = window.visualViewport
    const el = dialogRef.current
    if (!vv || !el) return
    const sync = () => {
      const height = Math.max(0, Math.min(vv.height, window.innerHeight))
      el.style.height = `${height}px`
      el.style.top = `${Math.max(0, vv.offsetTop)}px`
      el.style.bottom = 'auto'
      // Keyboard shrank the scroll area: bring the selected category back
      // into view while the amount input is focused.
      if (document.activeElement === amountRef.current) {
        requestAnimationFrame(() => scrollSelectedRef.current('auto'))
      }
    }
    const reset = () => {
      el.style.height = ''
      el.style.top = ''
      el.style.bottom = ''
    }
    sync()
    vv.addEventListener('resize', sync)
    vv.addEventListener('scroll', sync)
    window.addEventListener('orientationchange', sync)
    return () => {
      vv.removeEventListener('resize', sync)
      vv.removeEventListener('scroll', sync)
      window.removeEventListener('orientationchange', sync)
      reset()
    }
  }, [dialogRef])
  const tree = useMemo(() => buildCategoryTree(categories), [categories])
  const [type, setType] = useState<TransactionType>(initial?.type ?? 'expense')
  const [amount, setAmount] = useState(
    initial ? money(initial.amountCents) : ''
  )
  const [categoryId, setCategoryId] = useState(() =>
    initialCategorySelection(tree, initial)
  )
  const [note, setNote] = useState(initial?.note ?? '')
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>(() =>
    initial?.type === 'income' ? [] : (initial?.tags ?? []).map((tag) => tag.id)
  )
  const [dateValue, setDateValue] = useState(
    isoDate(initial?.occurredOn ?? todayLocal())
  )
  const [error, setError] = useState<string | null>(null)
  const [pins, setPins] = useState<string[]>(() =>
    readPins(userId, householdId)
  )
  // Session-only expand state for collapsed-by-default groups (其他生活).
  // Nothing is persisted; closing the form restores the default.
  const [expandedGroups, setExpandedGroups] = useState<string[]>([])

  // Scroll the category list so the selected tile is visible (centred when
  // out of view). Uses scrollTop on our own scroller instead of
  // scrollIntoView, which could also pan iOS' visual viewport.
  const scrollSelectedIntoView = (behavior: ScrollBehavior = 'smooth') => {
    const scroller = scrollerRef.current
    if (!scroller || !categoryId) return
    const tiles = Array.from(
      scroller.querySelectorAll<HTMLElement>('.category-tile')
    ).filter((el) => el.dataset.categoryId === categoryId)
    // Prefer the tile in the main groups list (last match) over 常用.
    const tile = tiles[tiles.length - 1]
    if (!tile) return
    const box = scroller.getBoundingClientRect()
    const rect = tile.getBoundingClientRect()
    const margin = 12
    if (rect.top >= box.top + margin && rect.bottom <= box.bottom - margin) {
      return
    }
    const top =
      scroller.scrollTop +
      (rect.top - box.top) -
      (scroller.clientHeight - rect.height) / 2
    scroller.scrollTo({ top: Math.max(0, top), behavior })
  }
  scrollSelectedRef.current = scrollSelectedIntoView

  useEffect(() => {
    const row = categoryId ? tree.byId.get(categoryId) : null
    const parent = row?.parent_id ? tree.byId.get(row.parent_id) : null
    if (
      parent &&
      isDefaultCollapsedCategory(parent) &&
      !expandedGroups.includes(parent.id)
    ) {
      setExpandedGroups((prev) =>
        prev.includes(parent.id) ? prev : [...prev, parent.id]
      )
    }
    const raf = requestAnimationFrame(() => {
      scrollSelectedIntoView('smooth')
      requestAnimationFrame(() => scrollSelectedIntoView('auto'))
    })
    return () => cancelAnimationFrame(raf)
  }, [categoryId]) // eslint-disable-line react-hooks/exhaustive-deps

  const kind = kindForType(type)
  const leaves = useMemo(() => selectableLeaves(tree, kind), [tree, kind])
  const groups = useMemo(() => selectableGroups(tree, kind), [tree, kind])
  const originalCategoryId = useMemo(() => {
    if (initial?.categoryId) return initial.categoryId
    const name = (initial?.category ?? '').trim()
    if (!name) return null
    return (
      tree.rows.find(
        (row) =>
          Boolean(row.parent_id) &&
          (row.name === name || (row.display_name ?? '').trim() === name)
      )?.id ?? null
    )
  }, [initial, tree])
  const current = tree.byId.get(categoryId) ?? null
  const currentIsLegacy = current ? isLegacyLeaf(tree, current) : false
  const keepLegacy = Boolean(
    current &&
    currentIsLegacy &&
    originalCategoryId === current.id &&
    current.kind === kind
  )
  const pickerTags = useMemo(() => selectableTags(tags), [tags])
  const selectedTags = useMemo(() => {
    const resolved = tagsForIds(tags, selectedTagIds)
    if (resolved.length === selectedTagIds.length) return resolved
    const fallback = new Map((initial?.tags ?? []).map((tag) => [tag.id, tag]))
    return selectedTagIds
      .map((id) => resolved.find((tag) => tag.id === id) ?? fallback.get(id))
      .filter((tag): tag is TagRow => Boolean(tag))
  }, [tags, selectedTagIds, initial?.tags])
  const tagsAtLimit = selectedTagIds.length >= MAX_TAGS_PER_TRANSACTION

  const toggleTag = (tagId: string) => {
    const result = toggleTagSelection(selectedTagIds, tagId, tags)
    if (!result.changed) {
      if (result.reason === 'limit') {
        setError(`每笔流水最多选择 ${MAX_TAGS_PER_TRANSACTION} 个标签`)
      } else if (result.reason === 'archived') {
        setError('该标签已归档，不能用于新记录')
      }
      return
    }
    setSelectedTagIds(result.ids)
    setError(null)
  }

  const removeTag = (tagId: string) => {
    setSelectedTagIds((currentIds) => currentIds.filter((id) => id !== tagId))
  }

  const pinnedLeaves = useMemo(
    () =>
      prunePins(pins, tree)
        .map((id) => tree.byId.get(id))
        .filter((row): row is CategoryRow => Boolean(row && row.kind === kind)),
    [pins, tree, kind]
  )

  useEffect(() => {
    // Never wipe stored pins while the category tree is still empty/loading.
    if (tree.rows.length === 0) return
    const pruned = prunePins(pins, tree)
    if (pruned.join('|') !== pins.join('|')) {
      setPins(pruned)
      writePins(userId, householdId, pruned)
    }
  }, [pins, tree, userId, householdId])

  const changeType = (next: TransactionType) => {
    setType(next)
    if (next === 'income') {
      // Tags only apply to the expense side; clear any expense selections
      // when switching to 收入.
      setSelectedTagIds([])
      setError(null)
    }
    const nextKind = kindForType(next)
    const row = tree.byId.get(categoryId)
    const preserveLegacy = Boolean(
      row &&
      row.kind === nextKind &&
      originalCategoryId === row.id &&
      isLegacyLeaf(tree, row)
    )
    if (
      !row ||
      row.kind !== nextKind ||
      row.archived_at ||
      (isLegacyLeaf(tree, row) && !preserveLegacy)
    ) {
      // Do not auto-pick a different category on type switch; require a
      // deliberate selection so entries are never filed silently.
      setCategoryId('')
    }
  }

  const toggleGroup = (id: string) => {
    setExpandedGroups((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id]
    )
  }

  const togglePinned = (id: string) => {
    const result = togglePin(pins, id, tree)
    if (!result.changed && result.reason === 'limit') {
      setError('最多置顶 8 个常用分类')
      return
    }
    if (result.changed) {
      setPins(result.pins)
      writePins(userId, householdId, result.pins)
      setError(null)
    }
  }

  const submit = async (force = false) => {
    const cents = centsFromInput(amount)
    if (!cents || cents <= 0) {
      setError('请输入有效金额')
      return
    }
    const occurredOn = parseDateInput(dateValue)
    if (!occurredOn) {
      setError('请选择有效日期')
      return
    }
    if (!categoryId) {
      setError('请选择分类')
      return
    }
    // A legacy category is only allowed when it is the original unchanged one.
    if (currentIsLegacy && !keepLegacy) {
      setError('历史分类仅用于保留旧记录，请选择新的二级分类')
      return
    }
    setBusy(true)
    setError(null)
    setConflict(false)
    try {
      await onSave(
        {
          type,
          amountCents: cents,
          categoryId,
          note: note.trim(),
          occurredOn,
          tagIds: type === 'income' ? [] : selectedTagIds
        },
        { force }
      )
    } catch (err) {
      const message = userError(err)
      setError(message)
      setConflict(
        isVersionConflictError(err) || /已在其他设备被修改/.test(message)
      )
      setBusy(false)
    }
  }

  const discardConflict = async () => {
    setBusy(true)
    setError(null)
    try {
      if (onDiscardConflict) await onDiscardConflict()
      else onClose()
    } catch (err) {
      setError(userError(err))
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!onDelete) return
    if (!window.confirm('确定删除这笔流水吗？')) return
    setBusy(true)
    setError(null)
    try {
      await onDelete()
    } catch (err) {
      setError(userError(err))
      setBusy(false)
    }
  }

  return (
    <div
      className="modal-page edit-page"
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="记一笔 / 编辑流水"
    >
      <div className="modal-header">
        <button className="text-button" onClick={onClose} disabled={busy}>
          取消
        </button>
        <span className="modal-title">{title}</span>
        <button
          className="text-button accent"
          onClick={() => void submit(false)}
          disabled={busy}
        >
          {busy ? '保存中…' : '保存'}
        </button>
      </div>

      <div className="modal-body edit-body">
        <div className="edit-scroll" ref={scrollerRef}>
          <div className="segmented">
            {transactionTypeOptions.map((option) => (
              <button
                key={option.value}
                className={type === option.value ? 'active' : ''}
                onClick={() => changeType(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>

          {type !== 'income' && (
            <section className="picker-section tag-picker-section">
              <span className="picker-heading">
                标签（已选 {selectedTagIds.length}/{MAX_TAGS_PER_TRANSACTION}）
              </span>
              {selectedTags.length > 0 ? (
                <div className="tag-selected-list">
                  {selectedTags.map((tag) => (
                    <span
                      key={tag.id}
                      className={`tag-select-chip ${
                        tag.archived_at ? 'archived' : ''
                      }`}
                      style={{ background: tagColor(tag) }}
                    >
                      <span aria-hidden="true">{tagEmoji(tag)}</span>
                      <span className="tag-chip-name">
                        {tag.name}
                        {tag.archived_at ? '（已归档）' : ''}
                      </span>
                      <button
                        type="button"
                        className="tag-remove-button"
                        aria-label={`移除标签 ${tag.name}`}
                        onClick={() => removeTag(tag.id)}
                        disabled={busy}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="muted small">未选择标签</p>
              )}

              {pickerTags.length > 0 ? (
                <div className="tag-picker-grid">
                  {pickerTags.map((tag) => {
                    const selected = selectedTagIds.includes(tag.id)
                    const disabled = busy || (!selected && tagsAtLimit)
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        className={`tag-option ${selected ? 'selected' : ''}`}
                        aria-pressed={selected}
                        disabled={disabled}
                        onClick={() => toggleTag(tag.id)}
                        style={
                          selected ? { background: tagColor(tag) } : undefined
                        }
                      >
                        <span aria-hidden="true">{tagEmoji(tag)}</span>
                        <span className="tag-chip-name">{tag.name}</span>
                      </button>
                    )
                  })}
                </div>
              ) : (
                <p className="muted small">
                  还没有可用标签，请让所有者/管理员在「标签管理」中添加。
                </p>
              )}
              <p className="muted small tag-limit-hint">
                {tagsAtLimit
                  ? `已选 ${selectedTagIds.length}/${MAX_TAGS_PER_TRANSACTION} 个标签，已达到上限`
                  : `最多选择 ${MAX_TAGS_PER_TRANSACTION} 个标签；归档标签保留在已选列表中但不能新选`}
              </p>
            </section>
          )}

          {pinnedLeaves.length > 0 && (
            <section className="picker-section">
              <span className="picker-heading">常用</span>
              <div className="category-grid compact">
                {pinnedLeaves.map((leaf) => (
                  <CategoryTile
                    key={leaf.id}
                    row={leaf}
                    selected={leaf.id === categoryId}
                    pinned
                    onSelect={() => setCategoryId(leaf.id)}
                    onTogglePin={() => togglePinned(leaf.id)}
                  />
                ))}
              </div>
            </section>
          )}

          {keepLegacy && current && (
            <section className="picker-section">
              <span className="picker-heading">历史分类</span>
              <div className="category-grid compact">
                <CategoryTile
                  row={current}
                  selected
                  pinned={false}
                  onSelect={() => undefined}
                  onTogglePin={() => undefined}
                />
              </div>
            </section>
          )}

          {groups.map((group) => {
            const collapsible = isDefaultCollapsedCategory(group.parent)
            const expanded =
              !collapsible || expandedGroups.includes(group.parent.id)
            return (
              <section className="picker-section" key={group.parent.id}>
                {collapsible ? (
                  <button
                    type="button"
                    className="picker-heading picker-collapsible-heading"
                    aria-expanded={expanded}
                    onClick={() => toggleGroup(group.parent.id)}
                  >
                    <CategoryGlyph row={group.parent} inline />
                    <span>{categoryDisplayName(group.parent)}</span>
                    <span className="picker-collapse-hint">
                      {expanded ? '收起' : `展开 ${group.leaves.length} 项`}
                    </span>
                  </button>
                ) : (
                  <span className="picker-heading">
                    <CategoryGlyph row={group.parent} inline />{' '}
                    {categoryDisplayName(group.parent)}
                  </span>
                )}
                {expanded && (
                  <div className="category-grid compact">
                    {group.leaves.map((leaf) => (
                      <CategoryTile
                        key={leaf.id}
                        row={leaf}
                        selected={leaf.id === categoryId}
                        pinned={pins.includes(leaf.id)}
                        onSelect={() => setCategoryId(leaf.id)}
                        onTogglePin={() => togglePinned(leaf.id)}
                      />
                    ))}
                  </div>
                )}
              </section>
            )
          })}

          {leaves.length === 0 && (
            <p className="muted small">
              还没有可选分类，请让所有者/管理员先在分类管理中添加。
            </p>
          )}
        </div>

        <div className="edit-sheet">
          {current ? (
            <p
              className="picker-selected sheet-selected"
              title={categoryPath(tree, current)}
            >
              已选：{categoryPath(tree, current)}
              {currentIsLegacy ? '（历史分类）' : ''}
            </p>
          ) : (
            <p className="picker-selected sheet-selected muted">请选择分类</p>
          )}
          <div className="amount-field edit-amount">
            <span className="currency">¥</span>
            <input
              ref={amountRef}
              inputMode="decimal"
              maxLength={12}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              onFocus={() => {
                window.setTimeout(() => scrollSelectedRef.current('auto'), 280)
              }}
              placeholder="金额"
            />
          </div>

          <div className="form-row edit-form-row">
            <label>日期</label>
            <input
              type="date"
              value={dateValue}
              onChange={(event) => setDateValue(event.target.value)}
            />
          </div>

          <div className="form-row edit-form-row">
            <label>备注</label>
            <input
              value={note}
              maxLength={2000}
              onChange={(event) => setNote(event.target.value)}
              placeholder="可选"
            />
          </div>

          {onDelete && (
            <button
              className="danger-wide edit-delete"
              onClick={() => void remove()}
              disabled={busy}
            >
              删除这笔流水
            </button>
          )}

          {error && (
            <div className="alert error" role="alert">
              <span>{error}</span>
              {conflict && (
                <div className="conflict-actions">
                  <button
                    type="button"
                    className="text-button accent"
                    disabled={busy}
                    onClick={() => void submit(true)}
                  >
                    用我的覆盖
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    onClick={() => void discardConflict()}
                  >
                    放弃我的修改
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function CategoryTile({
  row,
  selected,
  pinned,
  onSelect,
  onTogglePin
}: {
  row: CategoryRow
  selected: boolean
  pinned: boolean
  onSelect: () => void
  onTogglePin: () => void
}) {
  const timer = useRef<number | null>(null)
  const suppressClick = useRef(false)

  const clearTimer = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
  }

  const startLongPress = () => {
    clearTimer()
    suppressClick.current = false
    timer.current = window.setTimeout(() => {
      suppressClick.current = true
      onTogglePin()
    }, 500)
  }

  return (
    <div
      className={`category-tile ${selected ? 'selected' : ''}`}
      data-category-id={row.id}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      onPointerDown={startLongPress}
      onPointerUp={clearTimer}
      onPointerLeave={clearTimer}
      onPointerCancel={clearTimer}
      onContextMenu={(event) => {
        event.preventDefault()
        onTogglePin()
      }}
      onClick={() => {
        if (suppressClick.current) {
          suppressClick.current = false
          return
        }
        onSelect()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect()
        }
      }}
    >
      <CategoryGlyph row={row} large />
      <span className="category-tile-name">{categoryDisplayName(row)}</span>
      <button
        type="button"
        className={`pin-button ${pinned ? 'pinned' : ''}`}
        aria-label={pinned ? '取消常用' : '设为常用'}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation()
          onTogglePin()
        }}
      >
        {pinned ? '★' : '☆'}
      </button>
    </div>
  )
}
