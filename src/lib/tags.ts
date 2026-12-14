import type { TransactionRecord } from './budget'
import { expenseSideAmount } from './aggregate'

export interface TagRow {
  id: string
  household_id: string
  name: string
  emoji: string
  color: string
  sort_order: number
  archived_at: string | null
}

export const MAX_TAGS_PER_TRANSACTION = 5
export const TAG_NAME_MAX_LENGTH = 20
export const TAG_EMOJI_MAX_LENGTH = 16
export const DEFAULT_TAG_EMOJI = '🏷️'
export const DEFAULT_TAG_COLOR = '#D9D9CC'
export const TAG_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/

const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/

export const normalizeTagName = (name: string): string => name.trim()

/** Case-insensitive, trimmed comparison key used for household uniqueness. */
export const tagNameKey = (name: string): string =>
  normalizeTagName(name).toLowerCase()

export const tagNameLength = (name: string): number => [
  ...normalizeTagName(name)
].length

export const validateTagName = (raw: string): string | null => {
  const name = normalizeTagName(raw ?? '')
  if (!name) return '标签名称不能为空'
  if (tagNameLength(name) > TAG_NAME_MAX_LENGTH) {
    return `标签名称最多 ${TAG_NAME_MAX_LENGTH} 个字符`
  }
  if (CONTROL_CHARS.test(name)) {
    return '标签名称不能包含控制字符'
  }
  if (name.includes(';')) {
    return '标签名称不能包含分号（;）'
  }
  return null
}

export const validateTagEmoji = (raw: string): string | null => {
  const emoji = (raw ?? '').trim()
  if (!emoji) return '请选择标签图标'
  if ([...emoji].length > TAG_EMOJI_MAX_LENGTH) return '标签图标过长'
  if (CONTROL_CHARS.test(emoji)) return '标签图标不能包含控制字符'
  return null
}

export const validateTagColor = (raw: string): string | null =>
  TAG_COLOR_PATTERN.test((raw ?? '').trim())
    ? null
    : '标签颜色必须是 #RRGGBB 格式'

export const tagEmoji = (tag: Pick<TagRow, 'emoji'>): string =>
  (tag.emoji ?? '').trim() || DEFAULT_TAG_EMOJI

export const tagColor = (tag: Pick<TagRow, 'color'>): string =>
  TAG_COLOR_PATTERN.test((tag.color ?? '').trim())
    ? tag.color.trim()
    : DEFAULT_TAG_COLOR

export const isTagArchived = (tag: Pick<TagRow, 'archived_at'>): boolean =>
  Boolean(tag.archived_at)

export const isTagSelectable = (tag: Pick<TagRow, 'archived_at'>): boolean =>
  !tag.archived_at

/** Active tags first, then archived; each group ordered by sort_order/name. */
export const compareTags = (left: TagRow, right: TagRow): number => {
  const leftArchived = isTagArchived(left) ? 1 : 0
  const rightArchived = isTagArchived(right) ? 1 : 0
  if (leftArchived !== rightArchived) return leftArchived - rightArchived
  const leftOrder = Number.isFinite(left.sort_order) ? left.sort_order : 0
  const rightOrder = Number.isFinite(right.sort_order) ? right.sort_order : 0
  if (leftOrder !== rightOrder) return leftOrder - rightOrder
  return normalizeTagName(left.name).localeCompare(
    normalizeTagName(right.name),
    'zh-CN'
  )
}

export const sortTagsForDisplay = (
  tags: readonly TagRow[]
): TagRow[] => [...tags].sort(compareTags)

/** Tags that may be newly attached to a transaction (archived excluded). */
export const selectableTags = (tags: readonly TagRow[]): TagRow[] =>
  sortTagsForDisplay(tags.filter(isTagSelectable))

/** Resolve ids to tag rows in the given id order, skipping unknown ids. */
export const tagsForIds = (
  tags: readonly TagRow[],
  ids: readonly string[]
): TagRow[] => {
  const byId = new Map(tags.map((tag) => [tag.id, tag]))
  return ids
    .map((id) => byId.get(id))
    .filter((tag): tag is TagRow => Boolean(tag))
}

/** Case-insensitive uniqueness across all tags, archived rows included. */
export const hasTagNameConflict = (
  tags: readonly TagRow[],
  name: string,
  exceptId?: string
): boolean => {
  const key = tagNameKey(name)
  if (!key) return false
  return tags.some(
    (tag) => tag.id !== exceptId && tagNameKey(tag.name) === key
  )
}

export interface TagToggleResult {
  ids: string[]
  changed: boolean
  reason?: 'limit' | 'archived' | 'not-found'
}

export const toggleTagSelection = (
  selectedIds: readonly string[],
  tagId: string,
  allTags: readonly TagRow[]
): TagToggleResult => {
  if (selectedIds.includes(tagId)) {
    return {
      ids: selectedIds.filter((id) => id !== tagId),
      changed: true
    }
  }
  const tag = allTags.find((row) => row.id === tagId)
  if (!tag) {
    return { ids: [...selectedIds], changed: false, reason: 'not-found' }
  }
  if (isTagArchived(tag)) {
    return { ids: [...selectedIds], changed: false, reason: 'archived' }
  }
  if (selectedIds.length >= MAX_TAGS_PER_TRANSACTION) {
    return { ids: [...selectedIds], changed: false, reason: 'limit' }
  }
  return { ids: [...selectedIds, tagId], changed: true }
}

/**
 * Validate the tag ids attached to a transaction. New attachments must be
 * active tags from the same household; archived tags are only allowed when
 * they are already attached to the edited transaction (`existingTagIds`).
 */
export const validateTagIdsForTransaction = (
  allTags: readonly TagRow[],
  tagIds: readonly string[],
  options: { householdId?: string; existingTagIds?: readonly string[] } = {}
): TagRow[] => {
  const uniqueIds = [...new Set(tagIds)]
  if (uniqueIds.length > MAX_TAGS_PER_TRANSACTION) {
    throw new Error(
      `每笔流水最多选择 ${MAX_TAGS_PER_TRANSACTION} 个标签`
    )
  }
  const byId = new Map(allTags.map((tag) => [tag.id, tag]))
  const existing = new Set(options.existingTagIds ?? [])
  return uniqueIds.map((id) => {
    const tag = byId.get(id)
    if (!tag) throw new Error('标签不存在')
    if (options.householdId && tag.household_id !== options.householdId) {
      throw new Error('标签属于其他家庭')
    }
    if (isTagArchived(tag) && !existing.has(tag.id)) {
      throw new Error('该标签已归档，不能用于新记录')
    }
    return tag
  })
}

/** Tags present on the given transactions, active first then archived. */
export const collectTagsInTransactions = (
  transactions: readonly TransactionRecord[]
): TagRow[] => {
  const byId = new Map<string, TagRow>()
  for (const transaction of transactions) {
    for (const tag of transaction.tags ?? []) {
      if (!byId.has(tag.id)) byId.set(tag.id, tag)
    }
  }
  return sortTagsForDisplay([...byId.values()])
}

/** Multi-select tag filter is OR: match any selected tag; empty means all. */
export const filterTransactionsByTagIds = <T extends TransactionRecord>(
  transactions: readonly T[],
  selectedTagIds: readonly string[]
): T[] => {
  if (selectedTagIds.length === 0) return [...transactions]
  const selected = new Set(selectedTagIds)
  return transactions.filter((transaction) =>
    (transaction.tags ?? []).some((tag) => selected.has(tag.id))
  )
}

export interface TagSpendingStat {
  tag: TagRow
  /** Net expense = expense − refund; income and transfers are excluded. */
  netExpenseCents: number
  /** Number of expense/refund transactions carrying this tag. */
  count: number
}

/**
 * Per-tag spending for the Stats tag view. A transaction with multiple tags
 * contributes its net amount to every tag, so tag totals may overlap.
 * Archived tags are included whenever transactions carry them.
 */
export const tagSpendingStats = (
  transactions: readonly TransactionRecord[]
): TagSpendingStat[] => {
  const stats = new Map<string, TagSpendingStat>()

  for (const transaction of transactions) {
    if (transaction.type !== 'expense' && transaction.type !== 'refund') {
      continue
    }
    const signed = expenseSideAmount(transaction)
    const seen = new Set<string>()
    for (const tag of transaction.tags ?? []) {
      if (seen.has(tag.id)) continue
      seen.add(tag.id)
      const existing = stats.get(tag.id)
      if (existing) {
        existing.netExpenseCents += signed
        existing.count += 1
      } else {
        stats.set(tag.id, {
          tag,
          netExpenseCents: signed,
          count: 1
        })
      }
    }
  }

  return [...stats.values()].sort((left, right) => {
    if (left.netExpenseCents !== right.netExpenseCents) {
      return right.netExpenseCents - left.netExpenseCents
    }
    if (left.count !== right.count) return right.count - left.count
    return normalizeTagName(left.tag.name).localeCompare(
      normalizeTagName(right.tag.name),
      'zh-CN'
    )
  })
}

/** Split a CSV Tags cell (semicolon-separated) into trimmed unique names. */
export const parseTagNameList = (raw: string | null | undefined): string[] => {
  if (!raw) return []
  const result: string[] = []
  const seen = new Set<string>()
  for (const part of raw.split(';')) {
    const name = normalizeTagName(part)
    if (!name) continue
    const key = tagNameKey(name)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(name)
  }
  return result
}

export const serializeTagNameList = (
  names: readonly string[] | null | undefined
): string => parseTagNameList((names ?? []).join(';')).join(';')

export interface TagDefinitionInput {
  name?: unknown
  emoji?: unknown
  color?: unknown
}

export interface SanitizedTagDefinition {
  name: string
  emoji: string
  color: string
}

/**
 * Normalize an archive/CSV tag definition before writing. Invalid names are
 * rejected (returns null); missing or malformed emoji/color fall back to the
 * defaults so an import can never write a corrupt tag row.
 */
export const sanitizeTagDefinition = (
  input: TagDefinitionInput
): SanitizedTagDefinition | null => {
  const rawName = typeof input.name === 'string' ? input.name : ''
  if (validateTagName(rawName)) return null
  const name = normalizeTagName(rawName)
  const rawEmoji = typeof input.emoji === 'string' ? input.emoji.trim() : ''
  const emoji =
    rawEmoji && !validateTagEmoji(rawEmoji) ? rawEmoji : DEFAULT_TAG_EMOJI
  const rawColor = typeof input.color === 'string' ? input.color.trim() : ''
  const color =
    rawColor && !validateTagColor(rawColor) ? rawColor : DEFAULT_TAG_COLOR
  return { name, emoji, color }
}
