import type {
  MenuActionItem,
  MenuComponentItem,
  MenuItem,
  MenuSubMenuItem,
} from '$lib/context-menu'

type SelectMenuItem = MenuActionItem | MenuSubMenuItem | MenuComponentItem

export type SelectOption = SelectMenuItem & {
  label: string
  value: string
}

export type SelectChangeEvent = CustomEvent<string | string[]>

export function createSelectChangeEvent(value: string): CustomEvent<string>
export function createSelectChangeEvent(
  value: readonly string[]
): CustomEvent<string[]>
export function createSelectChangeEvent(
  value: string | readonly string[]
): SelectChangeEvent {
  const detail: string | string[] =
    typeof value === 'string' ? value : [...value]
  return new CustomEvent<string | string[]>('change', { detail })
}

/**
 * Map a list of select options into menu items. Multi-select items keep the
 * menu open on click (toggle); single-select items close on click. The leading
 * radio/checkbox affordance is rendered by ContextMenu based on the menu's
 * `selectionMode`; this helper does not set per-item indicators.
 */
export function createSelectMenuItems(
  optionList: readonly SelectOption[],
  selection: string | readonly string[] | undefined,
  handleSelectionChange: (value: string) => void
): MenuItem[] {
  const isMulti = Array.isArray(selection)
  const selectedSet = isMulti ? new Set(selection) : null
  return optionList.map(option => ({
    ...option,
    closeOnAction: !isMulti,
    onAction: () => {
      handleSelectionChange(option.value)
      option.onAction?.(option.value)
    },
    isHighlighted: isMulti
      ? selectedSet!.has(option.value)
      : option.value === selection,
  }))
}

/**
 * The option Up/Down on a closed single select moves to, as a native select
 * does: the neighbour among plain enabled options, no wrap. From no match
 * (Mixed, placeholder) Down starts at the first and Up at the last.
 */
const pickable = (optionList: readonly SelectOption[]) =>
  optionList.filter(
    o => !o.disabled && !('children' in o) && !('component' in o && o.component)
  )

export function steppedSelectOption(
  optionList: readonly SelectOption[],
  selection: string,
  direction: 1 | -1
): SelectOption | null {
  const steppable = pickable(optionList)
  const index = steppable.findIndex(o => o.value === selection)
  if (index === -1) return steppable.at(direction === 1 ? 0 : -1) ?? null
  return steppable[index + direction] ?? null
}

const TYPE_AHEAD_MS = 600

/** Keys typed within 600 ms of each other spell one prefix; returns the lowercase prefix so far. */
export function createTypeAhead(): (key: string) => string {
  let typed = ''
  let typedAt = -Infinity
  return key => {
    const now = Date.now()
    typed = (now - typedAt < TYPE_AHEAD_MS ? typed : '') + key.toLowerCase()
    typedAt = now
    return typed
  }
}

/**
 * The first item whose label starts with the typed prefix, searching after the
 * current item for a fresh single letter (so repeating "p" cycles the P items)
 * and from it for a longer prefix.
 */
export function typeAheadMatch<T>(
  items: readonly T[],
  currentIndex: number,
  typed: string,
  label: (item: T) => string
): T | null {
  const from = typed.length === 1 ? currentIndex + 1 : Math.max(currentIndex, 0)
  const ordered = [...items.slice(from), ...items.slice(0, from)]
  return ordered.find(i => label(i).toLowerCase().startsWith(typed)) ?? null
}

/** The option typing on a closed single select picks, as in the open menu. */
export function typedSelectOption(
  optionList: readonly SelectOption[],
  selection: string,
  typed: string
): SelectOption | null {
  const options = pickable(optionList)
  const index = options.findIndex(o => o.value === selection)
  return typeAheadMatch(options, index, typed, o => o.label)
}

/**
 * Compute the trigger label for either single- or multi-select state.
 * - Single: matched option's label, else `placeholder`, else first option label.
 * - Multi: "Label A, Label B" for ≤2 selected, "{N} selected" for 3+, else placeholder.
 */
export function getSelectLabel(
  selection: string | readonly string[] | undefined,
  optionList: readonly SelectOption[],
  placeholder?: string
): string {
  if (Array.isArray(selection)) {
    const matched = optionList.filter(o => selection.includes(o.value))
    if (matched.length === 0) return placeholder ?? 'None selected'
    if (matched.length === 1) return matched[0].label
    return `${matched[0].label} + ${matched.length - 1}`
  }
  const single = optionList.find(o => o.value === selection)
  if (single) return single.label
  if (placeholder) return placeholder
  return optionList[0]?.label ?? ''
}

/** True when the current selection does not correspond to any visible option. */
export function isSelectionEmpty(
  selection: string | readonly string[] | undefined,
  optionList: readonly SelectOption[]
): boolean {
  if (Array.isArray(selection)) {
    return !selection.some(v => optionList.some(o => o.value === v))
  }
  return !optionList.some(o => o.value === selection)
}
