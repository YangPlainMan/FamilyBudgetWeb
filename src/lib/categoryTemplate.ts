import type { CategoryKind } from './categories'

/**
 * Stable internal names for the shared two-level category template.
 *
 * `display_name` carries the Chinese label. The internal `name` is never shown
 * to users and must stay stable across imports, CSV round-trips and renames.
 * The migration `0010_category_v2.sql` mirrors this file exactly; keep both
 * in sync. Names whose meaning/parent changed in v2 use a fresh slug so an
 * old 0009 row can never be confused with a final v2 row on a re-run.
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
  defaultCollapsed: boolean
  leaves: TemplateLeafDefinition[]
}

export const EMOJI_PRESETS = [
  '🍚',
  '🍳',
  '🍽️',
  '🧋',
  '🍷',
  '🍻',
  '🎉',
  '🎁',
  '🧧',
  '🧴',
  '🛋️',
  '🧻',
  '🛍️',
  '👗',
  '📱',
  '💻',
  '🚗',
  '🚇',
  '✈️',
  '🏠',
  '🏡',
  '💡',
  '🔧',
  '📶',
  '☎️',
  '🔁',
  '💊',
  '🏥',
  '🩺',
  '🛌',
  '📚',
  '📖',
  '🎓',
  '🧳',
  '🏨',
  '🎫',
  '🎮',
  '🧩',
  '🎬',
  '🎡',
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
  '🏷️',
  '⋯'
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
  defaultCollapsed?: boolean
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
    slug: 'daily-life',
    displayName: '日用生活',
    icon: '🧻',
    color: '#F3D3CF',
    leaves: [
      ['daily-home', '日用家居', '🧴', '#F3D3CF'],
      ['clothing', '服饰', '👗', '#C9D6EF'],
      ['digital', '数码', '📱', '#C8E2EA'],
      ['beauty-hair', '美容理发', '💇', '#F2C9D8']
    ]
  },
  {
    slug: 'housing',
    displayName: '居住',
    icon: '🏠',
    color: '#BFE0C6',
    leaves: [
      ['rent-mortgage', '房租房贷', '🏡', '#BFE0C6'],
      ['utilities-property', '水电物业', '💡', '#F6E2A6'],
      ['communications', '通讯', '📶', '#C8E2EA']
    ]
  },
  {
    slug: 'transport',
    displayName: '交通',
    icon: '🚗',
    color: '#BFD2F0',
    leaves: [
      ['commute', '日常通勤', '🚇', '#BFD2F0'],
      ['long-distance', '长途出行', '✈️', '#C9D8F0']
    ]
  },
  {
    slug: 'leisure',
    displayName: '休闲娱乐',
    icon: '🎮',
    color: '#F6E2A6',
    leaves: [
      ['games-media', '游戏影音', '🎮', '#F6E2A6'],
      ['leisure-activities', '休闲活动', '🎡', '#F7C6C7'],
      ['lodging', '酒店住宿', '🏨', '#F6E2A6'],
      ['attractions', '景点门票', '🎫', '#F3D3CF']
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
    slug: 'wellness',
    displayName: '健康',
    icon: '💊',
    color: '#F4C3C3',
    leaves: [
      ['clinic', '门诊体检', '🏥', '#F4C3C3'],
      ['medical-insurance', '医疗保险', '🩺', '#C9E2EA'],
      ['hospital', '住院', '🛌', '#F4C3C3'],
      ['fitness', '运动健身', '🏃', '#BFD2F0']
    ]
  },
  {
    slug: 'learning',
    displayName: '学习',
    icon: '📚',
    color: '#C9D8F0',
    leaves: [
      ['books', '书籍课程', '📖', '#C9D8F0'],
      ['training', '学费培训', '🎓', '#C9D6EF']
    ]
  },
  {
    slug: 'subscriptions',
    displayName: '订阅会员',
    icon: '🔁',
    color: '#C8E2EA',
    leaves: [
      ['video-music', '视频音乐', '🎬', '#C9D8F0'],
      ['software', '软件工具', '💻', '#C8E2EA'],
      ['other-subscription', '其他订阅', '🔁', '#D9D9CC']
    ]
  },
  {
    slug: 'other',
    displayName: '其他',
    icon: '⋯',
    color: '#D9D9CC',
    leaves: [['other-expense', '其他支出', '🏷️', '#D9D9CC']]
  },
  {
    slug: 'other-life',
    displayName: '其他生活',
    icon: '🧩',
    color: '#F2C9D8',
    defaultCollapsed: true,
    leaves: [
      ['pet', '宠物', '🐾', '#F6D7A7'],
      ['parenting', '育儿', '🍼', '#F3C6C2'],
      ['finance-fees', '金融费用', '💳', '#D9D9CC'],
      ['charity', '捐赠', '❤️', '#F3D3CF']
    ]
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
  defaultCollapsed: seed.defaultCollapsed === true,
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

/**
 * Old 0009 template leaves that were renamed/merged/moved in v2. Import and
 * CSV resolution may only use these when the target is unambiguous; an old
 * name without an entry (for example `__tpl.leaf.other-shopping`) falls back to
 * 其他支出/其他收入 with a reported count instead of guessing.
 *
 * Both the old stable internal name and the old display name are accepted.
 * Parent display/internal names are intentionally absent: imports may only
 * target leaves, and a parent label such as 宠物 must keep resolving to a
 * legacy leaf when one exists.
 */
export const legacyTemplateLeafAliases: Record<string, string> = {
  // old stable names
  '__tpl.leaf.consumables': `${TEMPLATE_LEAF_PREFIX}daily-home`,
  '__tpl.leaf.home-goods': `${TEMPLATE_LEAF_PREFIX}daily-home`,
  '__tpl.leaf.apparel': `${TEMPLATE_LEAF_PREFIX}clothing`,
  '__tpl.leaf.electronics': `${TEMPLATE_LEAF_PREFIX}digital`,
  '__tpl.leaf.travel-fun': `${TEMPLATE_LEAF_PREFIX}leisure-activities`,
  '__tpl.leaf.utilities': `${TEMPLATE_LEAF_PREFIX}utilities-property`,
  '__tpl.leaf.maintenance': `${TEMPLATE_LEAF_PREFIX}utilities-property`,
  '__tpl.leaf.phone-broadband': `${TEMPLATE_LEAF_PREFIX}communications`,
  '__tpl.leaf.subscriptions': `${TEMPLATE_LEAF_PREFIX}other-subscription`,
  '__tpl.leaf.outpatient': `${TEMPLATE_LEAF_PREFIX}clinic`,
  '__tpl.leaf.insurance': `${TEMPLATE_LEAF_PREFIX}medical-insurance`,
  '__tpl.leaf.books-courses': `${TEMPLATE_LEAF_PREFIX}books`,
  '__tpl.leaf.tuition': `${TEMPLATE_LEAF_PREFIX}training`,
  '__tpl.leaf.hotel': `${TEMPLATE_LEAF_PREFIX}lodging`,
  '__tpl.leaf.tickets': `${TEMPLATE_LEAF_PREFIX}attractions`,
  '__tpl.leaf.skincare': `${TEMPLATE_LEAF_PREFIX}beauty-hair`,
  '__tpl.leaf.haircut': `${TEMPLATE_LEAF_PREFIX}beauty-hair`,
  '__tpl.leaf.gym': `${TEMPLATE_LEAF_PREFIX}fitness`,
  '__tpl.leaf.gear': `${TEMPLATE_LEAF_PREFIX}fitness`,
  '__tpl.leaf.pet-food': `${TEMPLATE_LEAF_PREFIX}pet`,
  '__tpl.leaf.pet-medical': `${TEMPLATE_LEAF_PREFIX}pet`,
  '__tpl.leaf.baby-supplies': `${TEMPLATE_LEAF_PREFIX}parenting`,
  '__tpl.leaf.parenting-edu': `${TEMPLATE_LEAF_PREFIX}parenting`,
  '__tpl.leaf.fees': `${TEMPLATE_LEAF_PREFIX}finance-fees`,
  '__tpl.leaf.interest-tax': `${TEMPLATE_LEAF_PREFIX}finance-fees`,
  '__tpl.leaf.donation': `${TEMPLATE_LEAF_PREFIX}charity`,
  // old display names
  日用消耗: `${TEMPLATE_LEAF_PREFIX}daily-home`,
  家居用品: `${TEMPLATE_LEAF_PREFIX}daily-home`,
  服饰鞋包: `${TEMPLATE_LEAF_PREFIX}clothing`,
  数码家电: `${TEMPLATE_LEAF_PREFIX}digital`,
  出行娱乐: `${TEMPLATE_LEAF_PREFIX}leisure-activities`,
  水电燃气: `${TEMPLATE_LEAF_PREFIX}utilities-property`,
  物业维修: `${TEMPLATE_LEAF_PREFIX}utilities-property`,
  话费宽带: `${TEMPLATE_LEAF_PREFIX}communications`,
  会员订阅: `${TEMPLATE_LEAF_PREFIX}other-subscription`,
  门诊药品: `${TEMPLATE_LEAF_PREFIX}clinic`,
  体检保险: `${TEMPLATE_LEAF_PREFIX}medical-insurance`,
  书籍课程: `${TEMPLATE_LEAF_PREFIX}books`,
  学费培训: `${TEMPLATE_LEAF_PREFIX}training`,
  酒店住宿: `${TEMPLATE_LEAF_PREFIX}lodging`,
  景点门票: `${TEMPLATE_LEAF_PREFIX}attractions`,
  美容护肤: `${TEMPLATE_LEAF_PREFIX}beauty-hair`,
  理发美发: `${TEMPLATE_LEAF_PREFIX}beauty-hair`,
  健身会员: `${TEMPLATE_LEAF_PREFIX}fitness`,
  运动装备: `${TEMPLATE_LEAF_PREFIX}fitness`,
  宠物食品: `${TEMPLATE_LEAF_PREFIX}pet`,
  宠物医疗: `${TEMPLATE_LEAF_PREFIX}pet`,
  母婴用品: `${TEMPLATE_LEAF_PREFIX}parenting`,
  育儿教育: `${TEMPLATE_LEAF_PREFIX}parenting`,
  手续费: `${TEMPLATE_LEAF_PREFIX}finance-fees`,
  利息税费: `${TEMPLATE_LEAF_PREFIX}finance-fees`,
  捐赠: `${TEMPLATE_LEAF_PREFIX}charity`
}
