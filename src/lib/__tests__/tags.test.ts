import { describe, expect, it } from 'vitest'
import {
  MAX_TAGS_PER_TRANSACTION,
  collectTagsInTransactions,
  filterTransactionsByTagIds,
  hasTagNameConflict,
  isTagArchived,
  isTagSelectable,
  parseTagNameList,
  sanitizeTagDefinition,
  selectableTags,
  serializeTagNameList,
  tagNameKey,
  tagSpendingStats,
  tagsForIds,
  toggleTagSelection,
  validateTagColor,
  validateTagEmoji,
  validateTagIdsForTransaction,
  validateTagName
} from '../tags'
import { makeTag, makeTransaction, date } from './fixtures'

const social = makeTag({
  id: 'tag-social',
  name: '社交',
  emoji: '🎉',
  color: '#F6D7A7',
  sort_order: 0
})
const travel = makeTag({
  id: 'tag-travel',
  name: '旅行',
  emoji: '✈️',
  color: '#C9D8F0',
  sort_order: 1
})
const archived = makeTag({
  id: 'tag-old',
  name: '旧标签',
  emoji: '🏷️',
  color: '#D9D9CC',
  sort_order: 2,
  archived_at: '2026-12-01T00:00:00Z'
})

describe('tag validation', () => {
  it('validates trimmed names of 1-20 chars and rejects control chars / semicolons', () => {
    expect(validateTagName(' 社交 ')).toBeNull()
    expect(validateTagName('一'.repeat(20))).toBeNull()
    expect(validateTagName('一'.repeat(21))).toContain('最多 20')
    expect(validateTagName('   ')).toContain('不能为空')
    expect(validateTagName('a;b')).toContain('分号')
    expect(validateTagName('a\nb')).toContain('控制字符')
    expect(validateTagName('a\tb')).toContain('控制字符')
  })

  it('validates emoji and #RRGGBB color presets', () => {
    expect(validateTagEmoji('🏷️')).toBeNull()
    expect(validateTagEmoji('')).toContain('请选择')
    expect(validateTagEmoji('a\nb')).toContain('控制字符')
    expect(validateTagColor('#D9D9CC')).toBeNull()
    expect(validateTagColor('#d9d9cc')).toBeNull()
    expect(validateTagColor('D9D9CC')).toContain('#RRGGBB')
    expect(validateTagColor('#GGGGGG')).toContain('#RRGGBB')
  })

  it('sanitizes archive definitions without writing corrupt tag rows', () => {
    expect(
      sanitizeTagDefinition({
        name: ' 出差 ',
        emoji: '✈️',
        color: '#C9D8F0'
      })
    ).toEqual({ name: '出差', emoji: '✈️', color: '#C9D8F0' })
    expect(
      sanitizeTagDefinition({ name: '报销', emoji: '', color: 'bad' })
    ).toEqual({ name: '报销', emoji: '🏷️', color: '#D9D9CC' })
    expect(sanitizeTagDefinition({ name: 'a;b' })).toBeNull()
    expect(sanitizeTagDefinition({ name: '   ' })).toBeNull()
  })
})

describe('case-insensitive uniqueness', () => {
  it('detects conflicts across active and archived tags, ignoring case/space', () => {
    expect(tagNameKey('  Travel ')).toBe('travel')
    expect(hasTagNameConflict([social, travel], '旅行')).toBe(true)
    expect(hasTagNameConflict([social, travel], ' 旅行 ')).toBe(true)
    expect(hasTagNameConflict([social, travel], '旅行', travel.id)).toBe(false)
    expect(hasTagNameConflict([archived], '旧标签')).toBe(true)
    expect(hasTagNameConflict([social], 'travel')).toBe(false)
  })
})

describe('tag selection and archive semantics', () => {
  it('caps selection at 5 tags', () => {
    const tags = Array.from({ length: 6 }, (_, index) =>
      makeTag({ id: `t${index}`, name: `标签${index}` })
    )
    let ids: string[] = []
    for (let index = 0; index < 5; index += 1) {
      const result = toggleTagSelection(ids, tags[index].id, tags)
      expect(result.changed).toBe(true)
      ids = result.ids
    }
    expect(ids).toHaveLength(MAX_TAGS_PER_TRANSACTION)
    const blocked = toggleTagSelection(ids, tags[5].id, tags)
    expect(blocked.changed).toBe(false)
    expect(blocked.reason).toBe('limit')
    expect(blocked.ids).toEqual(ids)
  })

  it('rejects more than 5 tag ids and deduplicates ids', () => {
    const tags = Array.from({ length: 6 }, (_, index) =>
      makeTag({ id: `t${index}`, name: `标签${index}`, household_id: 'h1' })
    )
    expect(() =>
      validateTagIdsForTransaction(
        tags,
        tags.map((tag) => tag.id),
        { householdId: 'h1' }
      )
    ).toThrow('最多选择 5 个标签')
    expect(
      validateTagIdsForTransaction(
        tags,
        [tags[0].id, tags[0].id, tags[1].id],
        { householdId: 'h1' }
      ).map((tag) => tag.id)
    ).toEqual([tags[0].id, tags[1].id])
  })

  it('only allows active tags for new attachments but keeps existing archived tags on edit', () => {
    expect(isTagArchived(archived)).toBe(true)
    expect(isTagSelectable(archived)).toBe(false)
    expect(selectableTags([social, archived, travel]).map((tag) => tag.id)).toEqual([
      social.id,
      travel.id
    ])
    expect(() =>
      validateTagIdsForTransaction([social, archived], [archived.id], {
        householdId: 'h1'
      })
    ).toThrow('已归档')
    expect(
      validateTagIdsForTransaction([social, archived], [archived.id], {
        householdId: 'h1',
        existingTagIds: [archived.id]
      }).map((tag) => tag.id)
    ).toEqual([archived.id])
    expect(() =>
      validateTagIdsForTransaction([social], [social.id], {
        householdId: 'other-household'
      })
    ).toThrow('其他家庭')
    const toggle = toggleTagSelection([], archived.id, [social, archived])
    expect(toggle.changed).toBe(false)
    expect(toggle.reason).toBe('archived')
  })

  it('resolves selected ids while retaining archived tags for display', () => {
    expect(
      tagsForIds([social, archived, travel], [archived.id, travel.id]).map(
        (tag) => tag.name
      )
    ).toEqual(['旧标签', '旅行'])
  })
})

const taggedTransactions = [
  makeTransaction({
    id: 'tx-1',
    type: 'expense',
    amountCents: 1000,
    category: 'Dining',
    occurredOn: date(2026, 12, 1),
    tags: [social, travel]
  }),
  makeTransaction({
    id: 'tx-2',
    type: 'refund',
    amountCents: 300,
    category: 'Dining',
    occurredOn: date(2026, 12, 2),
    tags: [social]
  }),
  makeTransaction({
    id: 'tx-3',
    type: 'income',
    amountCents: 5000,
    category: 'Salary',
    occurredOn: date(2026, 12, 3),
    tags: [travel]
  }),
  makeTransaction({
    id: 'tx-4',
    type: 'transfer',
    amountCents: 2000,
    category: 'Others',
    occurredOn: date(2026, 12, 4),
    tags: [archived]
  }),
  makeTransaction({
    id: 'tx-5',
    type: 'expense',
    amountCents: 250,
    category: 'Fruit',
    occurredOn: date(2026, 12, 5),
    tags: [archived]
  })
]

describe('tag filtering OR logic', () => {
  it('returns all rows with no selection and matches any selected tag', () => {
    expect(
      filterTransactionsByTagIds(taggedTransactions, []).map((tx) => tx.id)
    ).toEqual(['tx-1', 'tx-2', 'tx-3', 'tx-4', 'tx-5'])
    expect(
      filterTransactionsByTagIds(taggedTransactions, [social.id]).map(
        (tx) => tx.id
      )
    ).toEqual(['tx-1', 'tx-2'])
    expect(
      filterTransactionsByTagIds(taggedTransactions, [social.id, travel.id]).map(
        (tx) => tx.id
      )
    ).toEqual(['tx-1', 'tx-2', 'tx-3'])
    expect(
      filterTransactionsByTagIds(taggedTransactions, [travel.id, archived.id]).map(
        (tx) => tx.id
      )
    ).toEqual(['tx-1', 'tx-3', 'tx-4', 'tx-5'])
  })

  it('collects only tags present in the list, active first then archived', () => {
    expect(
      collectTagsInTransactions(taggedTransactions).map((tag) => tag.id)
    ).toEqual([social.id, travel.id, archived.id])
    expect(collectTagsInTransactions([])).toEqual([])
  })
})

describe('tag statistics aggregation', () => {
  it('nets refunds, excludes income/transfer, includes archived tags and overlap', () => {
    const stats = tagSpendingStats(taggedTransactions)
    const byId = new Map(stats.map((stat) => [stat.tag.id, stat]))
    expect(stats.map((stat) => stat.tag.id)).toEqual([
      travel.id,
      social.id,
      archived.id
    ])
    expect(byId.get(social.id)).toMatchObject({
      netExpenseCents: 700,
      count: 2
    })
    expect(byId.get(travel.id)).toMatchObject({
      netExpenseCents: 1000,
      count: 1
    })
    expect(byId.get(archived.id)).toMatchObject({
      netExpenseCents: 250,
      count: 1
    })
    // tx-1 contributes 1000 to both 社交 and 旅行, so tag totals overlap.
    const tagTotal = stats.reduce((sum, stat) => sum + stat.netExpenseCents, 0)
    expect(tagTotal).toBe(1950)
    expect(tagTotal).toBeGreaterThan(700 + 250)
  })

  it('returns no stats when only income/transfer/no tags exist', () => {
    const stats = tagSpendingStats([
      makeTransaction({
        type: 'income',
        amountCents: 5000,
        category: 'Salary',
        occurredOn: date(2026, 12, 1),
        tags: [social]
      }),
      makeTransaction({
        type: 'transfer',
        amountCents: 1000,
        category: 'Others',
        occurredOn: date(2026, 12, 2),
        tags: [travel]
      }),
      makeTransaction({
        type: 'expense',
        amountCents: 100,
        category: 'Dining',
        occurredOn: date(2026, 12, 3)
      })
    ])
    expect(stats).toEqual([])
  })
})

describe('tag name list serialization', () => {
  it('parses semicolon-separated names with trimming and dedupe', () => {
    expect(parseTagNameList('社交; 旅行 ;; 社交 ;')).toEqual(['社交', '旅行'])
    expect(parseTagNameList('')).toEqual([])
    expect(serializeTagNameList([' 社交 ', '旅行', '社交'])).toBe('社交;旅行')
    expect(serializeTagNameList([])).toBe('')
  })
})
