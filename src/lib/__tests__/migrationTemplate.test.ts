import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  COLOR_PRESETS,
  EMOJI_PRESETS,
  fallbackLeafName,
  legacyTemplateLeafAliases,
  templateLeaves,
  templateParents
} from '../categoryTemplate'

const sql = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/0010_category_v2.sql'),
  'utf8'
)

interface SqlTemplateRow {
  name: string
  kind: string
  parentName: string | null
  icon: string
  displayName: string
  color: string
  sortOrder: number
  collapsed: boolean
}

interface SqlOldParentDefault {
  oldName: string
  kind: string
  icon: string
  displayName: string
  color: string
  sortOrder: number
}

const templatePattern =
  /\('(__tpl\.(?:parent|leaf)\.[^']+)',\s*'([^']*)',\s*(?:'([^']*)'|null),\s*'([^']*)',\s*'([^']+)',\s*'(#[0-9A-Fa-f]{6})',\s*(\d+),\s*(true|false)\)/g

const parseRows = (text: string = sql): SqlTemplateRow[] => {
  const rows: SqlTemplateRow[] = []
  for (const match of text.matchAll(templatePattern)) {
    rows.push({
      name: match[1],
      kind: match[2],
      parentName: match[3] ?? null,
      icon: match[4],
      displayName: match[5],
      color: match[6],
      sortOrder: Number(match[7]),
      collapsed: match[8] === 'true'
    })
  }
  return rows
}

const sliceBetween = (startMarker: string, endMarker: string): string => {
  const start = sql.indexOf(startMarker)
  const end = sql.indexOf(endMarker, start)
  if (start < 0 || end < 0) {
    throw new Error(`missing SQL markers: ${startMarker} / ${endMarker}`)
  }
  return sql.slice(start, end)
}

const finalBlock = sliceBetween(
  'insert into _category_v2_final',
  'create temporary table _category_v2_map'
)
const rpcBlock = sliceBetween(
  'create or replace function public.seed_default_categories',
  'revoke all on function public.seed_default_categories'
)
const oldParentDefaultsBlock = sliceBetween(
  'insert into _category_v2_old_parent_defaults',
  '-- 4. Preflight counts'
)
const oldParentDefaultsPattern =
  /\('(__tpl\.parent\.[^']+)',\s*'([^']*)',\s*'([^']*)',\s*'([^']+)',\s*'(#[0-9A-Fa-f]{6})',\s*(\d+)\)/g
const oldParentDefaults: SqlOldParentDefault[] = [
  ...oldParentDefaultsBlock.matchAll(oldParentDefaultsPattern)
].map((match) => ({
  oldName: match[1],
  kind: match[2],
  icon: match[3],
  displayName: match[4],
  color: match[5],
  sortOrder: Number(match[6])
}))

const parents = new Map(templateParents.map((row) => [row.name, row]))
const leaves = new Map(templateLeaves.map((row) => [row.name, row]))
const leafParents = new Map<string, string>()
for (const parent of templateParents) {
  for (const leaf of parent.leaves) leafParents.set(leaf.name, parent.name)
}

const compareRowsToTemplate = (label: string, blockRows: SqlTemplateRow[]) => {
  const byName = new Map(blockRows.map((row) => [row.name, row]))
  expect(byName.size, `${label} unique rows`).toBe(blockRows.length)
  expect(byName.size, `${label} row count`).toBe(
    templateParents.length + templateLeaves.length
  )

  // No unknown/extraneous rows in this block.
  expect(
    blockRows.every((row) => parents.has(row.name) || leaves.has(row.name)),
    `${label} unknown row`
  ).toBe(true)

  for (const parent of templateParents) {
    const row = byName.get(parent.name)
    expect(row, `${label} missing ${parent.name}`).toBeTruthy()
    if (!row) continue
    expect(row.kind, `${label} ${row.name} kind`).toBe(parent.kind)
    expect(row.parentName, `${label} ${row.name} parent`).toBeNull()
    expect(row.icon, `${label} ${row.name} icon`).toBe(parent.icon)
    expect(row.displayName, `${label} ${row.name}`).toBe(parent.displayName)
    expect(row.color, `${label} ${row.name}`).toBe(parent.color)
    expect(row.sortOrder, `${label} ${row.name}`).toBe(parent.sortOrder)
    expect(row.collapsed, `${label} ${row.name} collapsed`).toBe(
      parent.defaultCollapsed
    )
  }

  for (const leaf of templateLeaves) {
    const row = byName.get(leaf.name)
    expect(row, `${label} missing ${leaf.name}`).toBeTruthy()
    if (!row) continue
    expect(row.kind, `${label} ${row.name} kind`).toBe(leaf.kind)
    expect(row.parentName, `${label} ${row.name} parent`).toBe(
      leafParents.get(leaf.name)
    )
    expect(row.icon, `${label} ${row.name} icon`).toBe(leaf.icon)
    expect(row.displayName, `${label} ${row.name}`).toBe(leaf.displayName)
    expect(row.color, `${label} ${row.name}`).toBe(leaf.color)
    expect(row.sortOrder, `${label} ${row.name}`).toBe(leaf.sortOrder)
    expect(row.collapsed, `${label} ${row.name} collapsed`).toBe(false)
  }
}

describe('0010 migration template parity', () => {
  const allRows = parseRows()
  const rows = [...new Map(allRows.map((row) => [row.name, row])).values()]

  it('matches the TypeScript template in both the final block and the RPC', () => {
    compareRowsToTemplate('_category_v2_final', parseRows(finalBlock))
    compareRowsToTemplate('RPC', parseRows(rpcBlock))
  })

  it('contains every parent and leaf from the TypeScript template', () => {
    const names = new Set(rows.map((row) => row.name))
    for (const parent of templateParents) {
      expect(names.has(parent.name), parent.name).toBe(true)
    }
    for (const leaf of templateLeaves) {
      expect(names.has(leaf.name), leaf.name).toBe(true)
    }
  })

  it('has the approved expense 11/34 and income 4/7 counts', () => {
    const expenseParents = templateParents.filter(
      (row) => row.kind === 'expense'
    )
    const incomeParents = templateParents.filter((row) => row.kind === 'income')
    expect(expenseParents).toHaveLength(11)
    expect(incomeParents).toHaveLength(4)
    expect(
      expenseParents.reduce((sum, row) => sum + row.leaves.length, 0)
    ).toBe(34)
    expect(
      incomeParents.reduce((sum, row) => sum + row.leaves.length, 0)
    ).toBe(7)
    expect(templateLeaves).toHaveLength(41)
    expect(templateParents).toHaveLength(15)
  })

  it('keeps at most four active leaves per parent and unique names', () => {
    for (const parent of templateParents) {
      expect(parent.leaves.length, parent.name).toBeLessThanOrEqual(4)
      expect(parent.leaves.length, parent.name).toBeGreaterThan(0)
    }
    const names = [
      ...templateParents.map((row) => row.name),
      ...templateLeaves.map((row) => row.name)
    ]
    expect(new Set(names).size).toBe(names.length)
    expect(
      templateParents.every(
        (parent) =>
          parent.name.startsWith('__tpl.parent.') &&
          parent.leaves.every(
            (leaf) =>
              leaf.name.startsWith('__tpl.leaf.') &&
              leaf.kind === parent.kind
          )
      )
    ).toBe(true)
  })

  it('has an emoji and color preset for every template row', () => {
    for (const row of [...templateParents, ...templateLeaves]) {
      expect(EMOJI_PRESETS as readonly string[], row.name).toContain(row.icon)
      expect(COLOR_PRESETS as readonly string[], row.name).toContain(row.color)
    }
  })

  it('marks only 其他生活 as collapsed by default', () => {
    const collapsed = templateParents.filter((row) => row.defaultCollapsed)
    expect(collapsed.map((row) => row.displayName)).toEqual(['其他生活'])
    expect(collapsed[0].leaves.map((leaf) => leaf.displayName)).toEqual([
      '宠物',
      '育儿',
      '金融费用',
      '捐赠'
    ])
  })

  it('keeps the income template unchanged from 0009', () => {
    const income = templateParents.filter((row) => row.kind === 'income')
    expect(
      income.map((row) => [
        row.displayName,
        row.leaves.map((leaf) => leaf.displayName)
      ])
    ).toEqual([
      ['工作收入', ['工资', '奖金']],
      ['理财收入', ['理财收益']],
      ['人情收入', ['红包', '礼金']],
      ['其他收入', ['退款', '其他收入']]
    ])
  })

  it('keeps the import fallbacks on 其他支出 / 其他收入', () => {
    expect(fallbackLeafName('expense')).toBe('__tpl.leaf.other-expense')
    expect(fallbackLeafName('income')).toBe('__tpl.leaf.other-income-leaf')
    expect(
      leaves.get(fallbackLeafName('expense'))?.displayName
    ).toBe('其他支出')
    expect(
      leaves.get(fallbackLeafName('income'))?.displayName
    ).toBe('其他收入')
  })

  it('lists each row exactly twice (migration + RPC) with no stray names', () => {
    const counts = new Map<string, number>()
    for (const row of allRows) {
      counts.set(row.name, (counts.get(row.name) ?? 0) + 1)
    }
    expect(allRows.length).toBe(
      (templateParents.length + templateLeaves.length) * 2
    )
    for (const [name, count] of counts) {
      expect(count, name).toBe(2)
    }
    expect(
      [...counts.keys()].every(
        (name) => parents.has(name) || leaves.has(name)
      )
    ).toBe(true)
  })

  it('normalizes retained final-name parents to v2 sort_order without clobbering user order', () => {
    // Final v2 order differs from 0009 only for these retained parents.
    expect(parents.get('__tpl.parent.social')?.sortOrder).toBe(5)
    expect(parents.get('__tpl.parent.housing')?.sortOrder).toBe(2)
    expect(parents.get('__tpl.parent.transport')?.sortOrder).toBe(3)
    expect(parents.get('__tpl.parent.other')?.sortOrder).toBe(9)

    const oldByName = new Map(
      oldParentDefaults.map((row) => [row.oldName, row])
    )
    expect(oldParentDefaults).toHaveLength(21)
    expect(oldByName.get('__tpl.parent.social')?.sortOrder).toBe(1)
    expect(oldByName.get('__tpl.parent.housing')?.sortOrder).toBe(5)
    expect(oldByName.get('__tpl.parent.transport')?.sortOrder).toBe(4)
    expect(oldByName.get('__tpl.parent.other')?.sortOrder).toBe(16)

    const differingRetained = oldParentDefaults
      .filter((oldRow) => parents.has(oldRow.oldName))
      .filter((oldRow) => {
        const finalRow = parents.get(oldRow.oldName)
        if (!finalRow) return false
        return (
          oldRow.sortOrder !== finalRow.sortOrder ||
          oldRow.icon !== finalRow.icon ||
          oldRow.displayName !== finalRow.displayName ||
          oldRow.color !== finalRow.color
        )
      })
      .map((row) => row.oldName)
      .sort()
    expect(differingRetained).toEqual([
      '__tpl.parent.housing',
      '__tpl.parent.other',
      '__tpl.parent.social',
      '__tpl.parent.transport'
    ])

    // The migration normalizes each field only while it still equals 0009.
    expect(sql).toContain('_category_v2_old_parent_defaults')
    expect(sql).toContain(
      'when c.sort_order = o.sort_order then f.sort_order'
    )
    expect(sql).toContain(
      'when c.display_name is not distinct from o.display_name then f.display_name'
    )
    expect(sql).toContain('when c.icon is not distinct from o.icon then f.icon')
    expect(sql).toContain(
      'when c.color is not distinct from o.color then f.color'
    )
    // New households and migrated households use the same final order.
    expect(
      templateParents
        .filter((row) => row.kind === 'expense')
        .map((row) => [row.name, row.sortOrder])
    ).toEqual([
      ['__tpl.parent.dining', 0],
      ['__tpl.parent.daily-life', 1],
      ['__tpl.parent.housing', 2],
      ['__tpl.parent.transport', 3],
      ['__tpl.parent.leisure', 4],
      ['__tpl.parent.social', 5],
      ['__tpl.parent.wellness', 6],
      ['__tpl.parent.learning', 7],
      ['__tpl.parent.subscriptions', 8],
      ['__tpl.parent.other', 9],
      ['__tpl.parent.other-life', 10]
    ])
  })

  it('expresses referenced-row preservation and abort rules', () => {
    expect(sql).toContain('_category_v2_obsolete')
    expect(sql).toContain('direct_refs')
    expect(sql).toContain('protected_children')
    expect(sql).toContain('public.transactions')
    expect(sql).toContain('public.budget_plans')
    expect(sql).toContain('public.budget_instances')
    expect(sql).toContain('不存在唯一的新分类继任者')
    expect(sql).toContain('会合并到同一个新分类')
    expect(sql).toContain('default_collapsed')
    expect(sql).toContain('categories_tree_guard')
    expect(sql).toContain(
      'alter table public.categories\n  add column if not exists default_collapsed'
    )
    // `_` in `__tpl.%` must not be a LIKE wildcard.
    expect(sql).not.toContain("like '__tpl.%'")
    expect(sql).toContain("left(c.name, 6) = '__tpl.'")
    // No destructive statements against existing objects.
    expect(sql).not.toMatch(/\bdrop\s+(table|column|policy|trigger|function)\b/i)
    expect(sql).not.toMatch(/\btruncate\b/i)
    expect(sql).not.toMatch(/disable\s+row\s+level\s+security/i)
    // 0009 is kept; the new script is additive.
    expect(sql).toContain('0009_category_tree.sql')
  })

  it('routes unambiguous old names and leaves 其他购物 unresolved', () => {
    expect(
      legacyTemplateLeafAliases['__tpl.leaf.consumables']
    ).toBe('__tpl.leaf.daily-home')
    expect(
      legacyTemplateLeafAliases['__tpl.leaf.home-goods']
    ).toBe('__tpl.leaf.daily-home')
    expect(legacyTemplateLeafAliases['日用消耗']).toBe(
      '__tpl.leaf.daily-home'
    )
    expect(legacyTemplateLeafAliases['服饰鞋包']).toBe('__tpl.leaf.clothing')
    expect(legacyTemplateLeafAliases['other-shopping']).toBeUndefined()
    expect(legacyTemplateLeafAliases['__tpl.leaf.other-shopping']).toBeUndefined()
    expect(legacyTemplateLeafAliases['其他购物']).toBeUndefined()
    // Parent labels must not be import aliases; 宠物 can still resolve to a
    // legacy leaf named 宠物.
    expect(legacyTemplateLeafAliases['宠物']).toBeUndefined()
  })
})
