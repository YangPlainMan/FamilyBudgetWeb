import {
  isArchivedCategory,
  isLegacyLeaf,
  type CategoryTree
} from './categoryTree'

/**
 * Device-local pinned categories. Pins never leave the browser in this
 * milestone, so they are intentionally not backed by a database table.
 */
export const MAX_PINS = 8
export const PINS_KEY_PREFIX = 'familybudget.categoryPins.v1'

export const pinsKey = (userId: string, householdId: string): string =>
  `${PINS_KEY_PREFIX}.${userId}.${householdId}`

const isPinnable = (tree: CategoryTree, id: string): boolean => {
  const row = tree.byId.get(id)
  if (!row) return false
  return (
    Boolean(row.parent_id) &&
    !isArchivedCategory(row) &&
    !isLegacyLeaf(tree, row)
  )
}

/** Keep only ids that still point at active, non-legacy leaves. */
export const prunePins = (
  pins: readonly string[],
  tree: CategoryTree
): string[] => {
  const result: string[] = []
  for (const id of pins) {
    if (!isPinnable(tree, id)) continue
    if (result.includes(id)) continue
    result.push(id)
    if (result.length >= MAX_PINS) break
  }
  return result
}

export interface TogglePinResult {
  pins: string[]
  changed: boolean
  /** Present when the pin could not be added. */
  reason?: 'not-found' | 'limit'
}

export const togglePin = (
  pins: readonly string[],
  id: string,
  tree: CategoryTree
): TogglePinResult => {
  const current = prunePins(pins, tree)
  if (current.includes(id)) {
    return {
      pins: current.filter((value) => value !== id),
      changed: true
    }
  }
  if (!isPinnable(tree, id)) {
    return { pins: current, changed: false, reason: 'not-found' }
  }
  if (current.length >= MAX_PINS) {
    return { pins: current, changed: false, reason: 'limit' }
  }
  return { pins: [...current, id], changed: true }
}

export const readPins = (
  userId: string,
  householdId: string
): string[] => {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(pinsKey(userId, householdId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string')
      : []
  } catch {
    return []
  }
}

export const writePins = (
  userId: string,
  householdId: string,
  pins: readonly string[]
): void => {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(
      pinsKey(userId, householdId),
      JSON.stringify([...pins])
    )
  } catch {
    // Pins are a convenience; ignore private-mode/quota failures.
  }
}

/** Explicit sign-out clears every household's pins for this user. */
export const clearUserPins = (userId: string): void => {
  if (typeof localStorage === 'undefined') return
  const prefix = `${PINS_KEY_PREFIX}.${userId}.`
  try {
    const keys: string[] = []
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index)
      if (key && key.startsWith(prefix)) keys.push(key)
    }
    for (const key of keys) localStorage.removeItem(key)
  } catch {
    // Ignore.
  }
}
