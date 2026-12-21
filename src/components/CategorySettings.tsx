import { useDialogA11y } from '../lib/useDialogA11y'
import { userError } from '../lib/errors'
import { useEffect, useMemo, useState } from 'react'
import CategoryGlyph from './CategoryGlyph'
import type { CategoryKind } from '../lib/categories'
import {
  buildCategoryTree,
  categoryDisplayName,
  categoryIcon,
  isArchivedCategory,
  isDefaultCollapsedCategory,
  isLegacyParent,
  type CategoryTree
} from '../lib/categoryTree'
import { COLOR_PRESETS, EMOJI_PRESETS } from '../lib/categoryTemplate'
import {
  createCategory,
  loadCategories,
  seedDefaultCategories,
  swapCategoryOrder,
  updateCategory,
  type CategoryRow,
  type Household,
  type HouseholdRole
} from '../lib/data'

interface CategorySettingsProps {
  household: Household
  role: HouseholdRole
  categories: CategoryRow[]
  onClose: () => void
  onChanged: () => Promise<void>
}

interface EditDraft {
  id: string
  displayName: string
  icon: string
  color: string
}

const sortOrderForNew = (siblings: CategoryRow[]): number =>
  siblings.reduce(
    (max, row) =>
      Math.max(max, Number.isFinite(row.sort_order) ? row.sort_order : 0),
    -1
  ) + 1

/**
 * Owner/admin category management. Parents and leaves are edited here; the
 * picker/budget pages never create categories. Legacy 未细分 groups are
 * collapsed and read-only, and there is no hard delete.
 */
export default function CategorySettings({
  household,
  role,
  categories,
  onClose,
  onChanged
}: CategorySettingsProps) {
  const dialogRef = useDialogA11y(onClose)
  const canManage = role === 'owner' || role === 'admin'
  const [rows, setRows] = useState<CategoryRow[]>(categories)
  const [loading, setLoading] = useState(!categories.length)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [retryTick, setRetryTick] = useState(0)
  const [success, setSuccess] = useState<string | null>(null)
  const [draft, setDraft] = useState<EditDraft | null>(null)
  const [newKind, setNewKind] = useState<CategoryKind>('expense')
  const [newParentName, setNewParentName] = useState('')
  const [newLeafName, setNewLeafName] = useState('')
  const [newLeafParent, setNewLeafParent] = useState('')
  const [newEmoji, setNewEmoji] = useState<string>(EMOJI_PRESETS[0])
  const [newColor, setNewColor] = useState<string>(COLOR_PRESETS[0])
  // Session-only: 其他生活 starts collapsed; expanding does not persist.
  const [expandedParents, setExpandedParents] = useState<string[]>([])

  const tree = useMemo(() => buildCategoryTree(rows), [rows])

  useEffect(() => {
    let canceled = false
    if (categories.length > 0) {
      setRows(categories)
      setLoading(false)
      return () => {
        canceled = true
      }
    }

    // An empty prop can mean "not loaded yet" or a household with zero
    // categories. Always fetch once so the page cannot stay on 加载中 forever.
    setLoading(true)
    setLoadFailed(false)
    setError(null)
    ;(async () => {
      try {
        const next = await loadCategories(household.id)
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
  }, [categories, household.id, retryTick])

  const reload = async () => {
    const next = await loadCategories(household.id)
    setRows(next)
    setLoading(false)
    await onChanged()
  }

  const run = async (
    key: string,
    action: () => Promise<unknown>,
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

  const rootsFor = (kind: CategoryKind, treeValue: CategoryTree) =>
    treeValue.roots
      .filter((row) => row.kind === kind)
      .sort((left, right) => left.sort_order - right.sort_order)

  const childrenFor = (parentId: string, treeValue: CategoryTree) =>
    (treeValue.childrenByParent.get(parentId) ?? []).sort(
      (left, right) => left.sort_order - right.sort_order
    )

  const visibleParents = useMemo(
    () =>
      (['expense', 'income'] as CategoryKind[]).map((kind) => ({
        kind,
        parents: rootsFor(kind, tree).filter((row) => !isLegacyParent(row))
      })),
    [tree]
  )

  const legacyGroups = useMemo(
    () =>
      (['expense', 'income'] as CategoryKind[]).map((kind) => ({
        kind,
        parent:
          tree.roots.find((row) => row.kind === kind && isLegacyParent(row)) ??
          null,
        leaves: tree.leaves
          .filter(
            (row) =>
              row.kind === kind &&
              tree.byId
                .get(row.parent_id as string)
                ?.name.startsWith('__system.legacy.')
          )
          .sort((left, right) => left.sort_order - right.sort_order)
      })),
    [tree]
  )

  const activeParents = (kind: CategoryKind) =>
    rootsFor(kind, tree).filter(
      (row) => !isLegacyParent(row) && !isArchivedCategory(row)
    )

  /**
   * Sibling display names are unique in the UI only (the migration keeps the
   * existing household_id+name constraint because legacy labels may collide).
   */
  const duplicateName = (
    siblings: CategoryRow[],
    name: string,
    exceptId?: string
  ) =>
    siblings.some(
      (row) =>
        row.id !== exceptId && categoryDisplayName(row).trim() === name.trim()
    )

  const addParent = async () => {
    const siblings = rootsFor(newKind, tree).filter(
      (row) => !isLegacyParent(row)
    )
    if (duplicateName(siblings, newParentName)) {
      setError('同一级已有同名分类')
      return
    }
    const ok = await run(
      'add-parent',
      () =>
        createCategory(household.id, {
          displayName: newParentName,
          kind: newKind,
          parentId: null,
          icon: newEmoji,
          color: newColor,
          sortOrder: sortOrderForNew(siblings)
        }),
      '已添加父分类'
    )
    if (ok) setNewParentName('')
  }

  const addLeaf = async () => {
    if (!newLeafParent) {
      setError('请选择父分类')
      return
    }
    const parent = tree.byId.get(newLeafParent)
    if (!parent) {
      setError('父分类不存在')
      return
    }
    const siblings = childrenFor(parent.id, tree)
    if (duplicateName(siblings, newLeafName)) {
      setError('同一级已有同名分类')
      return
    }
    const ok = await run(
      'add-leaf',
      () =>
        createCategory(household.id, {
          displayName: newLeafName,
          kind: parent.kind,
          parentId: parent.id,
          icon: newEmoji,
          color: newColor,
          sortOrder: sortOrderForNew(siblings)
        }),
      '已添加二级分类'
    )
    if (ok) setNewLeafName('')
  }

  const saveDraft = async () => {
    if (!draft) return
    const row = tree.byId.get(draft.id)
    if (!row) return
    const siblings = row.parent_id
      ? childrenFor(row.parent_id, tree)
      : rootsFor(row.kind, tree)
    if (duplicateName(siblings, draft.displayName, row.id)) {
      setError('同一级已有同名分类')
      return
    }
    const ok = await run(
      `edit-${draft.id}`,
      () =>
        updateCategory(draft.id, {
          displayName: draft.displayName,
          icon: draft.icon,
          color: draft.color
        }),
      '已保存分类修改'
    )
    if (ok) setDraft(null)
  }

  const toggleArchive = async (row: CategoryRow) => {
    const archiving = !row.archived_at
    if (
      archiving &&
      !window.confirm(
        `归档分类「${categoryDisplayName(row)}」？历史流水和预算会保留。`
      )
    ) {
      return
    }
    await run(
      `archive-${row.id}`,
      () =>
        updateCategory(row.id, {
          archivedAt: archiving ? new Date().toISOString() : null
        }),
      archiving ? '已归档分类' : '已恢复分类'
    )
  }

  const toggleExpanded = (parentId: string) => {
    setExpandedParents((current) =>
      current.includes(parentId)
        ? current.filter((id) => id !== parentId)
        : [...current, parentId]
    )
  }

  const move = async (
    row: CategoryRow,
    siblings: CategoryRow[],
    direction: -1 | 1
  ) => {
    const index = siblings.findIndex((item) => item.id === row.id)
    const other = siblings[index + direction]
    if (!other) return
    await run(
      `move-${row.id}`,
      () =>
        swapCategoryOrder(
          { id: row.id, sortOrder: row.sort_order },
          { id: other.id, sortOrder: other.sort_order }
        ),
      '已调整顺序'
    )
  }

  if (!canManage) {
    return (
      <div
        className="modal-page"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="分类管理"
      >
        <div className="modal-header">
          <span className="modal-title">分类管理</span>
          <button className="text-button accent" onClick={onClose}>
            关闭
          </button>
        </div>
        <div className="modal-body">
          <p className="muted">只有所有者/管理员可以管理家庭分类。</p>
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
      aria-label="分类管理"
    >
      <div className="modal-header">
        <button className="text-button" onClick={onClose}>
          关闭
        </button>
        <span className="modal-title">分类管理</span>
        <button
          className="text-button accent"
          onClick={() =>
            void run(
              'seed',
              () => seedDefaultCategories(household.id),
              '已应用推荐分类（只补充缺失项）'
            )
          }
          disabled={busy !== null}
        >
          {busy === 'seed' ? '应用中…' : '应用推荐分类'}
        </button>
      </div>

      <div className="modal-body category-settings" aria-busy={loading}>
        <p className="muted small">
          分类为家庭共享，父子两级。父分类只用于汇总，记账和预算只能选择二级分类；
          最多置顶 8 个常用分类保存在本机。删除请使用归档，历史数据不会改写。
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
        {success && (
          <div className="alert success" role="status">
            {success}
          </div>
        )}

        {loading ? (
          <p className="muted" role="status">
            加载中…
          </p>
        ) : rows.length === 0 && loadFailed ? null : rows.length === 0 ? (
          <section className="panel">
            <p className="muted">还没有分类。可以先“应用推荐分类”。</p>
          </section>
        ) : (
          <>
            <section className="panel">
              <h2 className="section-title">新增父分类</h2>
              <div className="category-form">
                <select
                  aria-label="分类类型"
                  value={newKind}
                  onChange={(event) =>
                    setNewKind(event.target.value as CategoryKind)
                  }
                >
                  <option value="expense">支出</option>
                  <option value="income">收入</option>
                </select>
                <input
                  value={newParentName}
                  onChange={(event) => setNewParentName(event.target.value)}
                  placeholder="父分类名称，如 餐饮"
                />
                <StylePicker
                  emoji={newEmoji}
                  color={newColor}
                  onEmoji={setNewEmoji}
                  onColor={setNewColor}
                />
                <button
                  className="primary-button"
                  onClick={() => void addParent()}
                  disabled={busy !== null || loading || !newParentName.trim()}
                >
                  {busy === 'add-parent' ? '添加中…' : '添加父分类'}
                </button>
              </div>
            </section>

            <section className="panel">
              <h2 className="section-title">新增二级分类</h2>
              <div className="category-form">
                <select
                  aria-label="选择父分类"
                  value={newLeafParent}
                  onChange={(event) => setNewLeafParent(event.target.value)}
                >
                  <option value="">选择父分类</option>
                  {(['expense', 'income'] as CategoryKind[]).flatMap((kind) =>
                    activeParents(kind).map((parent) => (
                      <option key={parent.id} value={parent.id}>
                        {kind === 'expense' ? '支出' : '收入'} ·{' '}
                        {categoryDisplayName(parent)}
                      </option>
                    ))
                  )}
                </select>
                <input
                  value={newLeafName}
                  onChange={(event) => setNewLeafName(event.target.value)}
                  placeholder="二级分类名称，如 在家做饭"
                />
                <StylePicker
                  emoji={newEmoji}
                  color={newColor}
                  onEmoji={setNewEmoji}
                  onColor={setNewColor}
                />
                <button
                  className="primary-button"
                  onClick={() => void addLeaf()}
                  disabled={
                    busy !== null || !newLeafName.trim() || !newLeafParent
                  }
                >
                  {busy === 'add-leaf' ? '添加中…' : '添加二级分类'}
                </button>
              </div>
            </section>

            {visibleParents.map(({ kind, parents }) => (
              <section className="panel" key={kind}>
                <h2 className="section-title">
                  {kind === 'expense' ? '支出分类' : '收入分类'}
                </h2>
                {parents.length === 0 && (
                  <p className="muted small">还没有父分类。</p>
                )}
                {parents.map((parent) => {
                  const siblings = rootsFor(kind, tree).filter(
                    (row) => !isLegacyParent(row)
                  )
                  const leaves = childrenFor(parent.id, tree)
                  const collapsible = isDefaultCollapsedCategory(parent)
                  const expanded =
                    !collapsible || expandedParents.includes(parent.id)
                  return (
                    <div className="category-parent-block" key={parent.id}>
                      <CategoryRowControls
                        row={parent}
                        tree={tree}
                        siblings={siblings}
                        isParent
                        busy={busy}
                        onEdit={() =>
                          setDraft({
                            id: parent.id,
                            displayName: categoryDisplayName(parent),
                            icon: categoryIcon(parent),
                            color: parent.color || COLOR_PRESETS[0]
                          })
                        }
                        onArchive={() => void toggleArchive(parent)}
                        onMove={(direction) =>
                          void move(parent, siblings, direction)
                        }
                      />
                      {draft?.id === parent.id && (
                        <EditForm
                          draft={draft}
                          onChange={setDraft}
                          onSave={() => void saveDraft()}
                          onCancel={() => setDraft(null)}
                          busy={busy !== null}
                        />
                      )}
                      {collapsible && (
                        <button
                          type="button"
                          className="category-collapse-toggle"
                          aria-expanded={expanded}
                          onClick={() => toggleExpanded(parent.id)}
                        >
                          {expanded
                            ? '收起二级分类'
                            : `展开 ${leaves.length} 个二级分类`}
                        </button>
                      )}
                      {expanded && (
                        <div className="category-leaf-list">
                          {leaves.map((leaf) => (
                            <div key={leaf.id}>
                              <CategoryRowControls
                                row={leaf}
                                tree={tree}
                                siblings={leaves}
                                isParent={false}
                                busy={busy}
                                onEdit={() =>
                                  setDraft({
                                    id: leaf.id,
                                    displayName: categoryDisplayName(leaf),
                                    icon: categoryIcon(leaf),
                                    color: leaf.color || COLOR_PRESETS[0]
                                  })
                                }
                                onArchive={() => void toggleArchive(leaf)}
                                onMove={(direction) =>
                                  void move(leaf, leaves, direction)
                                }
                              />
                              {draft?.id === leaf.id && (
                                <EditForm
                                  draft={draft}
                                  onChange={setDraft}
                                  onSave={() => void saveDraft()}
                                  onCancel={() => setDraft(null)}
                                  busy={busy !== null}
                                />
                              )}
                            </div>
                          ))}
                          {leaves.length === 0 && (
                            <p className="muted small">
                              这个父分类还没有二级分类。
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </section>
            ))}

            {legacyGroups.map(
              ({ kind, parent, leaves }) =>
                parent && (
                  <details className="panel legacy-category-block" key={kind}>
                    <summary>
                      未细分（{kind === 'expense' ? '支出' : '收入'}）·
                      {leaves.length} 个历史分类 · 只读
                    </summary>
                    <p className="muted small">
                      迁移前的分类都归到这里，名称和流水/预算关联保持原样。
                      历史分类不能改名、移动或新增子分类。
                    </p>
                    <div className="legacy-category-list">
                      {leaves.map((leaf) => (
                        <div className="legacy-category-row" key={leaf.id}>
                          <CategoryGlyph row={leaf} />
                          <span>{categoryDisplayName(leaf)}</span>
                          <span className="muted small">
                            {leaf.archived_at ? '已归档' : '只读'}
                          </span>
                        </div>
                      ))}
                      {leaves.length === 0 && (
                        <p className="muted small">没有历史分类。</p>
                      )}
                    </div>
                  </details>
                )
            )}
          </>
        )}
      </div>
    </div>
  )
}

function CategoryRowControls({
  row,
  tree,
  siblings,
  isParent,
  busy,
  onEdit,
  onArchive,
  onMove
}: {
  row: CategoryRow
  tree: CategoryTree
  siblings: CategoryRow[]
  isParent: boolean
  busy: string | null
  onEdit: () => void
  onArchive: () => void
  onMove: (direction: -1 | 1) => void
}) {
  const index = siblings.findIndex((item) => item.id === row.id)
  const immutable =
    row.name.startsWith('__system.legacy.') ||
    tree.byId.get(row.parent_id as string)?.name.startsWith('__system.legacy.')
  const disabled = busy !== null

  return (
    <div className={`category-manage-row ${isParent ? 'parent' : ''}`}>
      <CategoryGlyph row={row} />
      <span className="category-manage-name">
        {categoryDisplayName(row)}
        {row.archived_at ? '（已归档）' : ''}
      </span>
      {immutable ? (
        <span className="muted small">只读</span>
      ) : (
        <span className="category-manage-actions">
          <button
            type="button"
            className="mini-button"
            onClick={() => onMove(-1)}
            disabled={disabled || index <= 0}
            aria-label="上移"
          >
            ↑
          </button>
          <button
            type="button"
            className="mini-button"
            onClick={() => onMove(1)}
            disabled={disabled || index < 0 || index >= siblings.length - 1}
            aria-label="下移"
          >
            ↓
          </button>
          <button
            type="button"
            className="mini-button"
            onClick={onEdit}
            disabled={disabled}
          >
            改名
          </button>
          <button
            type="button"
            className="mini-button"
            onClick={onArchive}
            disabled={disabled}
          >
            {busy === `archive-${row.id}`
              ? row.archived_at
                ? '恢复中…'
                : '归档中…'
              : row.archived_at
                ? '恢复'
                : '归档'}
          </button>
        </span>
      )}
    </div>
  )
}

function EditForm({
  draft,
  onChange,
  onSave,
  onCancel,
  busy
}: {
  draft: EditDraft
  onChange: (draft: EditDraft) => void
  onSave: () => void
  onCancel: () => void
  busy: boolean
}) {
  return (
    <div className="category-edit-form">
      <input
        value={draft.displayName}
        onChange={(event) =>
          onChange({ ...draft, displayName: event.target.value })
        }
        placeholder="分类名称"
      />
      <StylePicker
        emoji={draft.icon}
        color={draft.color}
        onEmoji={(icon) => onChange({ ...draft, icon })}
        onColor={(color) => onChange({ ...draft, color })}
      />
      <button
        type="button"
        className="mini-button accent"
        onClick={onSave}
        disabled={busy || !draft.displayName.trim()}
      >
        {busy ? '保存中…' : '保存'}
      </button>
      <button
        type="button"
        className="mini-button"
        onClick={onCancel}
        disabled={busy}
      >
        取消
      </button>
    </div>
  )
}

function StylePicker({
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
  return (
    <span className="style-picker">
      <select
        value={emoji}
        onChange={(event) => onEmoji(event.target.value)}
        aria-label="图标"
      >
        {EMOJI_PRESETS.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
      <select
        value={color}
        onChange={(event) => onColor(event.target.value)}
        aria-label="颜色"
      >
        {COLOR_PRESETS.map((value) => (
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
