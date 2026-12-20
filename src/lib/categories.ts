export type CategoryKind = 'expense' | 'income'

export interface CategoryDefinition {
  id: string
  displayName: string
  kind: CategoryKind
  emoji: string
  colorHex: string
  sortOrder: number
}

export const expenseCategories: CategoryDefinition[] = [
  {
    id: 'Dining',
    displayName: '吃饭',
    kind: 'expense',
    emoji: '🍚',
    colorHex: '#F3C6C2',
    sortOrder: 0
  },
  {
    id: 'Beverage',
    displayName: '饮料',
    kind: 'expense',
    emoji: '🧋',
    colorHex: '#C9D8F0',
    sortOrder: 1
  },
  {
    id: 'Fruit',
    displayName: '水果',
    kind: 'expense',
    emoji: '🍎',
    colorHex: '#F6D7A7',
    sortOrder: 2
  },
  {
    id: 'Snack',
    displayName: '零食',
    kind: 'expense',
    emoji: '🍪',
    colorHex: '#F7C6C7',
    sortOrder: 3
  },
  {
    id: 'Daily Use',
    displayName: '日常用品',
    kind: 'expense',
    emoji: '🧻',
    colorHex: '#F3D3CF',
    sortOrder: 4
  },
  {
    id: 'Traffic',
    displayName: '交通',
    kind: 'expense',
    emoji: '🚗',
    colorHex: '#BFD2F0',
    sortOrder: 5
  },
  {
    id: 'Recreation',
    displayName: '娱乐',
    kind: 'expense',
    emoji: '🎮',
    colorHex: '#F6E2A6',
    sortOrder: 6
  },
  {
    id: 'Clothing',
    displayName: '服饰',
    kind: 'expense',
    emoji: '👕',
    colorHex: '#C9D6EF',
    sortOrder: 7
  },
  {
    id: 'Housing',
    displayName: '居住',
    kind: 'expense',
    emoji: '🏠',
    colorHex: '#BFE0C6',
    sortOrder: 8
  },
  {
    id: 'Digital',
    displayName: '数码',
    kind: 'expense',
    emoji: '📱',
    colorHex: '#C8E2EA',
    sortOrder: 9
  },
  {
    id: 'Learn',
    displayName: '学习',
    kind: 'expense',
    emoji: '📚',
    colorHex: '#C9D8F0',
    sortOrder: 10
  },
  {
    id: 'Medicine',
    displayName: '医疗',
    kind: 'expense',
    emoji: '💊',
    colorHex: '#F4C3C3',
    sortOrder: 11
  },
  {
    id: 'Beauty',
    displayName: '美容',
    kind: 'expense',
    emoji: '✨',
    colorHex: '#F2C9D8',
    sortOrder: 12
  },
  {
    id: 'Shopping',
    displayName: '购物',
    kind: 'expense',
    emoji: '🛍️',
    colorHex: '#BFE0C6',
    sortOrder: 13
  },
  {
    id: 'Gift',
    displayName: '礼物',
    kind: 'expense',
    emoji: '🎁',
    colorHex: '#F3C6C2',
    sortOrder: 14
  },
  {
    id: 'Others',
    displayName: '其他',
    kind: 'expense',
    emoji: '⋯',
    colorHex: '#D9D9CC',
    sortOrder: 15
  }
]

export const incomeCategories: CategoryDefinition[] = [
  {
    id: 'Salary',
    displayName: '工资',
    kind: 'income',
    emoji: '💰',
    colorHex: '#BFE0C6',
    sortOrder: 0
  },
  {
    id: 'Bonus',
    displayName: '奖金',
    kind: 'income',
    emoji: '🏆',
    colorHex: '#F6E2A6',
    sortOrder: 1
  },
  {
    id: 'Red Packet',
    displayName: '红包',
    kind: 'income',
    emoji: '🧧',
    colorHex: '#F3C6C2',
    sortOrder: 2
  },
  {
    id: 'Investment',
    displayName: '理财收益',
    kind: 'income',
    emoji: '📈',
    colorHex: '#BFD2F0',
    sortOrder: 3
  },
  {
    id: 'Refund',
    displayName: '退款',
    kind: 'income',
    emoji: '↩️',
    colorHex: '#C9E2EA',
    sortOrder: 4
  },
  {
    id: 'Other Income',
    displayName: '其他收入',
    kind: 'income',
    emoji: '➕',
    colorHex: '#D9D9CC',
    sortOrder: 5
  }
]

export const builtInCategories = [...expenseCategories, ...incomeCategories]

export const categoriesForKind = (kind: CategoryKind) =>
  kind === 'expense' ? expenseCategories : incomeCategories

export interface CategorySourceRow {
  name: string
  kind: CategoryKind
  icon: string | null
}

const normalize = (value: string) => value.trim().toLowerCase()

const aliasMap: Record<string, string> = {
  'eating out': 'Dining',
  'eat out': 'Dining',
  外出吃饭: 'Dining',
  吃饭: 'Dining',
  餐费: 'Dining',
  餐饮: 'Dining',
  'daily use': 'Daily Use',
  daily: 'Daily Use',
  日用品: 'Daily Use',
  日常: 'Daily Use',
  traffic: 'Traffic',
  transport: 'Traffic',
  car: 'Traffic',
  汽车: 'Traffic',
  打车: 'Traffic',
  地铁: 'Traffic',
  公交: 'Traffic',
  recreation: 'Recreation',
  entertainment: 'Recreation',
  game: 'Recreation',
  娱乐: 'Recreation',
  游戏: 'Recreation',
  fruit: 'Fruit',
  水果: 'Fruit',
  vegetable: 'Fruit',
  蔬菜: 'Fruit',
  snack: 'Snack',
  零食: 'Snack',
  beverage: 'Beverage',
  drink: 'Beverage',
  wine: 'Beverage',
  酒: 'Beverage',
  饮料: 'Beverage',
  clothing: 'Clothing',
  clothes: 'Clothing',
  衣服: 'Clothing',
  服饰: 'Clothing',
  housing: 'Housing',
  house: 'Housing',
  rent: 'Housing',
  房租: 'Housing',
  住房: 'Housing',
  居住: 'Housing',
  digital: 'Digital',
  数码: 'Digital',
  电子产品: 'Digital',
  learn: 'Learn',
  learning: 'Learn',
  study: 'Learn',
  学习: 'Learn',
  education: 'Learn',
  medicine: 'Medicine',
  medical: 'Medicine',
  医疗: 'Medicine',
  药: 'Medicine',
  beauty: 'Beauty',
  美容: 'Beauty',
  化妆品: 'Beauty',
  shopping: 'Shopping',
  购物: 'Shopping',
  gift: 'Gift',
  礼物: 'Gift',
  others: 'Others',
  other: 'Others',
  其他: 'Others',
  salary: 'Salary',
  工资: 'Salary',
  薪水: 'Salary',
  bonus: 'Bonus',
  奖金: 'Bonus',
  'red packet': 'Red Packet',
  redpacket: 'Red Packet',
  红包: 'Red Packet',
  investment: 'Investment',
  理财: 'Investment',
  理财收益: 'Investment',
  refund: 'Refund',
  退款: 'Refund',
  'other income': 'Other Income',
  其他收入: 'Other Income'
}

// Built once at module load so hot paths never scan `builtInCategories`.
const definitionById = new Map<string, CategoryDefinition>(
  builtInCategories.map((category) => [category.id, category])
)

const definitionByNormalizedKey = new Map<string, CategoryDefinition>()
for (const category of builtInCategories) {
  definitionByNormalizedKey.set(normalize(category.id), category)
  definitionByNormalizedKey.set(normalize(category.displayName), category)
}

export const canonicalId = (stored: string): string => {
  const key = normalize(stored)
  if (!key) return stored
  const direct = definitionByNormalizedKey.get(key)
  if (direct) return direct.id
  return aliasMap[key] ?? stored.trim()
}

export const definitionFor = (stored: string): CategoryDefinition | undefined =>
  definitionById.get(canonicalId(stored))

export const displayName = (stored: string): string =>
  definitionFor(stored)?.displayName ?? stored

export const emojiFor = (stored: string): string =>
  definitionFor(stored)?.emoji ?? '🏷️'

export const colorFor = (stored: string): string =>
  definitionFor(stored)?.colorHex ?? '#E8E8D8'

/// Built-in categories plus user/imported categories of the same kind.
export const categoryOptions = (
  custom: CategorySourceRow[],
  kind: CategoryKind
): CategoryDefinition[] => {
  const base = categoriesForKind(kind)
  const known = new Set(base.map((category) => category.id))
  const extras = custom
    .filter((row) => row.kind === kind && !known.has(canonicalId(row.name)))
    .map((row) => ({
      id: canonicalId(row.name),
      displayName: displayName(row.name),
      kind,
      emoji: row.icon || emojiFor(row.name),
      colorHex: colorFor(row.name),
      sortOrder: 1000
    }))
  return [...base, ...extras]
}
