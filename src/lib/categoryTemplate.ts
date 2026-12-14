import type { CategoryKind } from './categories'

/**
 * Stable internal names for the shared two-level category template.
 *
 * `display_name` carries the Chinese label. The internal `name` is never shown
 * to users and must stay stable across imports, CSV round-trips and renames.
 * The migration `0009_category_tree.sql` mirrors this file exactly; keep both
 * in sync.
 */
export const TEMPLATE_PARENT_PREFIX = '__tpl.parent.'
export const TEMPLATE_LEAF_PREFIX = '__tpl.leaf.'
export const LEGACY_PARENT_PREFIX = '__system.legacy.'
export const SYSTEM_PREFIX = '__system.'

export interface TemplateLeafDefinition {
  name: string
  displayName: string
  kind: CategoryKind
  icon: string
  color: string
  sortOrder: number
}

export interface TemplateParentDefinition {
  name: string
  displayName: string
  kind: CategoryKind
  icon: string
  color: string
  sortOrder: number
  leaves: TemplateLeafDefinition[]
}

export const EMOJI_PRESETS = [
  '🍚',
  '🍽️',
  '🧋',
  '🍷',
  '🎉',
  '🎁',
  '🧧',
  '🧴',
  '🛋️',
  '🛍️',
  '👗',
  '📱',
  '🚗',
  '🚇',
  '✈️',
  '🏠',
  '💡',
  '🔧',
  '📶',
  '☎️',
  '🔁',
  '💊',
  '🏥',
  '🩺',
  '📚',
  '📖',
  '🎓',
  '🧳',
  '🏨',
  '🎫',
  '✨',
  '💄',
  '💇',
  '🏃',
  '🏋️',
  '👟',
  '🐾',
  '🦴',
  '🐕‍🦺',
  '🍼',
  '🧸',
  '👶',
  '💳',
  '🧾',
  '🏦',
  '🤝',
  '❤️',
  '💰',
  '🏆',
  '📈',
  '💝',
  '↩️',
  '➕',
  '🏷️'
] as const

export const COLOR_PRESETS = [
  '#F3C6C2',
  '#C9D8F0',
  '#F6D7A7',
  '#F7C6C7',
  '#F3D3CF',
  '#BFD2F0',
  '#F6E2A6',
  '#C9D6EF',
  '#BFE0C6',
  '#C8E2EA',
  '#F4C3C3',
  '#F2C9D8',
  '#D9D9CC',
  '#C9E2EA'
] as const

interface ParentSeed {
  slug: string
  displayName: string
  icon: string
  color: string
  leaves: [
    slug: string,
    displayName: string,
    icon: string,
    color: string
  ][]
}

const expenseSeeds: ParentSeed[] = [
  {
    slug: 'dining',
    displayName: '餐饮',
    icon: '🍚',
    color: '#F3C6C2',
    leaves: [
      ['home-cooking', '在家做饭', '🍳', '#F3C6C2'],
      ['eating-out', '外出吃饭', '🍽️', '#F7C6C7'],
      ['drinks', '饮品', '🧋', '#C9D8F0'],
      ['alcohol', '酒类', '🍷', '#F2C9D8']
    ]
  },
  {
    slug: 'social',
    displayName: '人情社交',
    icon: '🎉',
    color: '#F6D7A7',
    leaves: [
      ['hosting', '请客聚餐', '🍻', '#F6D7A7'],
      ['holiday-gifts', '节日礼物', '🎁', '#F3C6C2'],
      ['cash-gifts', '红包礼金', '🧧', '#F7C6C7']
    ]
  },
  {
    slug: 'daily',
    displayName: '生活日用',
    icon: '🧻',
    color: '#F3D3CF',
    leaves: [
      ['consumables', '日用消耗', '🧴', '#F3D3CF'],
      ['home-goods', '家居用品', '🛋️', '#BFE0C6']
    ]
  },
  {
    slug: 'shopping',
    displayName: '购物',
    icon: '🛍️',
    color: '#BFE0C6',
    leaves: [
      ['apparel', '服饰鞋包', '👗', '#C9D6EF'],
      ['electronics', '数码家电', '📱', '#C8E2EA'],
      ['other-shopping', '其他购物', '🛒', '#BFE0C6']
    ]
  },
  {
    slug: 'transport',
    displayName: '交通',
    icon: '🚗',
    color: '#BFD2F0',
    leaves: [
      ['commute', '日常通勤', '🚇', '#BFD2F0'],
      ['long-distance', '长途出行', '✈️', '#C9D8F0'],
      ['travel-fun', '出行娱乐', '🎡', '#F6E2A6']
    ]
  },
  {
    slug: 'housing',
    displayName: '居住',
    icon: '🏠',
    color: '#BFE0C6',
    leaves: [
      ['rent-mortgage', '房租房贷', '🏡', '#BFE0C6'],
      ['utilities', '水电燃气', '💡', '#F6E2A6'],
      ['maintenance', '物业维修', '🔧', '#D9D9CC']
    ]
  },
  {
    slug: 'telecom',
    displayName: '通讯订阅',
    icon: '📶',
    color: '#C8E2EA',
    leaves: [
      ['phone-broadband', '话费宽带', '☎️', '#C8E2EA'],
      ['subscriptions', '会员订阅', '🔁', '#C9D8F0']
    ]
  },
  {
    slug: 'health',
    displayName: '医疗健康',
    icon: '💊',
    color: '#F4C3C3',
    leaves: [
      ['outpatient', '门诊药品', '🏥', '#F4C3C3'],
      ['insurance', '体检保险', '🩺', '#C9E2EA']
    ]
  },
  {
    slug: 'education',
    displayName: '学习教育',
    icon: '📚',
    color: '#C9D8F0',
    leaves: [
      ['books-courses', '书籍课程', '📖', '#C9D8F0'],
      ['tuition', '学费培训', '🎓', '#C9D6EF']
    ]
  },
  {
    slug: 'travel',
    displayName: '旅行住宿',
    icon: '🧳',
    color: '#F6E2A6',
    leaves: [
      ['hotel', '酒店住宿', '🏨', '#F6E2A6'],
      ['tickets', '景点门票', '🎫', '#F3D3CF']
    ]
  },
  {
    slug: 'beauty',
    displayName: '美容个护',
    icon: '✨',
    color: '#F2C9D8',
    leaves: [
      ['skincare', '美容护肤', '💄', '#F2C9D8'],
      ['haircut', '理发美发', '💇', '#F7C6C7']
    ]
  },
  {
    slug: 'fitness',
    displayName: '运动健身',
    icon: '🏃',
    color: '#BFD2F0',
    leaves: [
      ['gym', '健身会员', '🏋️', '#BFD2F0'],
      ['gear', '运动装备', '👟', '#C9D8F0']
    ]
  },
  {
    slug: 'pets',
    displayName: '宠物',
    icon: '🐾',
    color: '#F6D7A7',
    leaves: [
      ['pet-food', '宠物食品', '🦴', '#F6D7A7'],
      ['pet-medical', '宠物医疗', '🐕‍🦺', '#F4C3C3']
    ]
  },
  {
    slug: 'parenting',
    displayName: '育儿母婴',
    icon: '🍼',
    color: '#F3C6C2',
    leaves: [
      ['baby-supplies', '母婴用品', '🧸', '#F3C6C2'],
      ['parenting-edu', '育儿教育', '👶', '#C9D8F0']
    ]
  },
  {
    slug: 'finance',
    displayName: '金融费用',
    icon: '💳',
    color: '#D9D9CC',
    leaves: [
      ['fees', '手续费', '🧾', '#D9D9CC'],
      ['interest-tax', '利息税费', '🏦', '#C9D6EF']
    ]
  },
  {
    slug: 'donation',
    displayName: '捐赠',
    icon: '🤝',
    color: '#F3D3CF',
    leaves: [['donation', '捐赠', '❤️', '#F3D3CF']]
  },
  {
    slug: 'other',
    displayName: '其他',
    icon: '⋯',
    color: '#D9D9CC',
    leaves: [['other-expense', '其他支出', '🏷️', '#D9D9CC']]
  }
]

const incomeSeeds: ParentSeed[] = [
  {
    slug: 'work',
    displayName: '工作收入',
    icon: '💰',
    color: '#BFE0C6',
    leaves: [
      ['salary', '工资', '💰', '#BFE0C6'],
      ['bonus', '奖金', '🏆', '#F6E2A6']
    ]
  },
  {
    slug: 'investment',
    displayName: '理财收入',
    icon: '📈',
    color: '#BFD2F0',
    leaves: [['investment-return', '理财收益', '📈', '#BFD2F0']]
  },
  {
    slug: 'gift-income',
    displayName: '人情收入',
    icon: '🧧',
    color: '#F7C6C7',
    leaves: [
      ['red-packet', '红包', '🧧', '#F7C6C7'],
      ['gift-money', '礼金', '💝', '#F2C9D8']
    ]
  },
  {
    slug: 'other-income',
    displayName: '其他收入',
    icon: '➕',
    color: '#D9D9CC',
    leaves: [
      ['refund', '退款', '↩️', '#C9E2EA'],
      ['other-income-leaf', '其他收入', '➕', '#D9D9CC']
    ]
  }
]

const toParent = (
  seed: ParentSeed,
  kind: CategoryKind,
  sortOrder: number
): TemplateParentDefinition => ({
  name: `${TEMPLATE_PARENT_PREFIX}${seed.slug}`,
  displayName: seed.displayName,
  kind,
  icon: seed.icon,
  color: seed.color,
  sortOrder,
  leaves: seed.leaves.map(([slug, displayName, icon, color], index) => ({
    name: `${TEMPLATE_LEAF_PREFIX}${slug}`,
    displayName,
    kind,
    icon,
    color,
    sortOrder: index
  }))
})

export const templateParents: TemplateParentDefinition[] = [
  ...expenseSeeds.map((seed, index) => toParent(seed, 'expense', index)),
  ...incomeSeeds.map((seed, index) => toParent(seed, 'income', index))
]

export const templateLeaves: TemplateLeafDefinition[] = templateParents.flatMap(
  (parent) => parent.leaves
)

export const fallbackLeafName = (kind: CategoryKind): string =>
  kind === 'income'
    ? `${TEMPLATE_LEAF_PREFIX}other-income-leaf`
    : `${TEMPLATE_LEAF_PREFIX}other-expense`

export const legacyParentName = (kind: CategoryKind): string =>
  `${LEGACY_PARENT_PREFIX}${kind}`

export const isTemplateInternalName = (name: string): boolean =>
  name.startsWith(TEMPLATE_PARENT_PREFIX) || name.startsWith(TEMPLATE_LEAF_PREFIX)

export const isLegacyInternalName = (name: string): boolean =>
  name.startsWith(LEGACY_PARENT_PREFIX)

export const isSystemInternalName = (name: string): boolean =>
  name.startsWith(SYSTEM_PREFIX)
