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
  resolve(process.cwd(), 'supabase/migrations/0015_category_v3.sql'),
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

const templatePattern =
  /\('(__tpl\.(?:parent|leaf)\.[^']+)',\s*'([^']*)',\s*(?:'([^']*)'|null),\s*'([^']*)',\s*'([^']+)',\s*'(#[0-9A-Fa-f]{6})',\s*(\d+),\s*(true|false)\)/g

const parseRows = (): SqlTemplateRow[] => {
  const rows: SqlTemplateRow[] = []
  for (const match of sql.matchAll(templatePattern)) {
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

const parents = new Map(templateParents.map((row) => [row.name, row]))
const leaves = new Map(templateLeaves.map((row) => [row.name, row]))
const leafParents = new Map<string, string>()
for (const parent of templateParents) {
  for (const leaf of parent.leaves) leafParents.set(leaf.name, parent.name)
}

const allRows = parseRows()
const uniqueRows = [...new Map(allRows.map((row) => [row.name, row])).values()]
const byName = new Map(uniqueRows.map((row) => [row.name, row]))

describe('0015 v3 migration template parity', () => {
  it('matches the TypeScript template in every VALUES block (temp table + RPC parents/leaves)', () => {
    expect(uniqueRows).toHaveLength(
      templateParents.length + templateLeaves.length
    )
    expect(allRows).toHaveLength(uniqueRows.length * 3)

    for (const parent of templateParents) {
      const row = byName.get(parent.name)
      expect(row, `missing ${parent.name}`).toBeTruthy()
      if (!row) continue
      expect(row.kind).toBe(parent.kind)
      expect(row.parentName).toBeNull()
      expect(row.icon).toBe(parent.icon)
      expect(row.displayName).toBe(parent.displayName)
      expect(row.color).toBe(parent.color)
      expect(row.sortOrder).toBe(parent.sortOrder)
      expect(row.collapsed).toBe(parent.defaultCollapsed)
    }
    for (const leaf of templateLeaves) {
      const row = byName.get(leaf.name)
      expect(row, `missing ${leaf.name}`).toBeTruthy()
      if (!row) continue
      expect(row.kind).toBe(leaf.kind)
      expect(row.parentName).toBe(leafParents.get(leaf.name))
      expect(row.icon).toBe(leaf.icon)
      expect(row.displayName).toBe(leaf.displayName)
      expect(row.color).toBe(leaf.color)
      expect(row.sortOrder).toBe(leaf.sortOrder)
      expect(row.collapsed).toBe(false)
    }
    const counts = new Map<string, number>()
    for (const row of allRows) {
      counts.set(row.name, (counts.get(row.name) ?? 0) + 1)
    }
    for (const [name, count] of counts) expect(count, name).toBe(3)
  })

  it('uses the approved v3 counts: expense 10 parents / 41 leaves, income 4/7', () => {
    const expenseParents = templateParents.filter(
      (row) => row.kind === 'expense'
    )
    const incomeParents = templateParents.filter((row) => row.kind === 'income')
    expect(expenseParents).toHaveLength(10)
    expect(incomeParents).toHaveLength(4)
    expect(
      expenseParents.reduce((sum, row) => sum + row.leaves.length, 0)
    ).toBe(41)
    expect(incomeParents.reduce((sum, row) => sum + row.leaves.length, 0)).toBe(
      7
    )
    expect(templateLeaves).toHaveLength(48)
    expect(templateParents).toHaveLength(14)
  })

  it('keeps the approved v3 parent order and food leaves', () => {
    expect(
      templateParents
        .filter((row) => row.kind === 'expense')
        .map((row) => [row.displayName, row.sortOrder])
    ).toEqual([
      ['食品烟酒', 0],
      ['衣着', 1],
      ['居住', 2],
      ['生活用品及服务', 3],
      ['交通通信', 4],
      ['教育文化娱乐', 5],
      ['医疗保健', 6],
      ['人情往来', 7],
      ['订阅会员', 8],
      ['其他用品及服务', 9]
    ])
    const food = parents.get('__tpl.parent.food')
    expect(food?.leaves.map((leaf) => leaf.displayName)).toEqual([
      '在家做饭',
      '水果',
      '零食',
      '饮料',
      '酒类',
      '外出吃饭（含外卖）'
    ])
    const wellness = parents.get('__tpl.parent.wellness')
    expect(wellness?.leaves.map((leaf) => leaf.displayName)).toEqual([
      '门诊购药',
      '体检保健',
      '住院医疗',
      '医疗保险'
    ])
  })

  it('marks only 其他用品及服务 as collapsed by default', () => {
    const collapsed = templateParents.filter((row) => row.defaultCollapsed)
    expect(collapsed.map((row) => row.displayName)).toEqual(['其他用品及服务'])
    expect(collapsed[0].leaves.map((leaf) => leaf.displayName)).toEqual([
      '宠物',
      '育儿',
      '金融费用',
      '捐赠',
      '其他支出'
    ])
  })

  it('keeps the income template and import fallbacks', () => {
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
    expect(fallbackLeafName('expense')).toBe('__tpl.leaf.other-expense')
    expect(fallbackLeafName('income')).toBe('__tpl.leaf.other-income-leaf')
    expect(leaves.get(fallbackLeafName('expense'))?.displayName).toBe(
      '其他支出'
    )
  })

  it('has a unique row set, valid presets and legacy aliases pointing at real leaves', () => {
    const names = [...parents.keys(), ...leaves.keys()]
    expect(new Set(names).size).toBe(names.length)
    for (const row of [...templateParents, ...templateLeaves]) {
      expect(EMOJI_PRESETS as readonly string[], row.name).toContain(row.icon)
      expect(COLOR_PRESETS as readonly string[], row.name).toContain(row.color)
    }
    for (const [alias, target] of Object.entries(legacyTemplateLeafAliases)) {
      expect(leaves.has(target), `${alias} -> ${target}`).toBe(true)
    }
  })

  it('renames/moves the old v2 template parents while preserving stable leaf names', () => {
    expect(sql).toContain("set name = '__tpl.parent.food'")
    expect(sql).toContain("set name = '__tpl.parent.attire'")
    expect(sql).toContain("where c.name = '__tpl.parent.dining'")
    expect(sql).toContain("where c.name = '__tpl.parent.learning'")
    expect(leaves.has('__tpl.leaf.other-expense')).toBe(true)
    expect(leafParents.get('__tpl.leaf.other-expense')).toBe(
      '__tpl.parent.other-life'
    )
  })
})
