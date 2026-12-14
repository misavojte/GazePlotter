import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Component } from 'svelte'
import {
  highlightMenuItem,
  isOwnedContextMenuState,
  shouldCloseMenuOnAction,
} from '../src/lib/context-menu/behavior'
import { ContextMenuState } from '../src/lib/context-menu/contextMenuState.svelte'

const contextMenuState = new ContextMenuState()
import {
  createMenuComponentItem,
  isMenuComponentItem,
  isMenuFlyoutItem,
  type MenuActionItem,
  type MenuComponentBridgeProps,
  type MenuItem,
} from '../src/lib/context-menu/types'
import {
  createSelectMenuItems,
  getSelectLabel,
  steppedSelectOption,
  createTypeAhead,
  typeAheadMatch,
  typedSelectOption,
  type SelectOption,
} from '../src/lib/shared/components/select'

const mockComponent =
  {} as unknown as Component<Record<string, unknown> & MenuComponentBridgeProps>

describe('select and context-menu primitives', () => {
  beforeEach(() => {
    contextMenuState.reset()
  })

  it('maps select options into highlighted menu items and preserves option actions', () => {
    const calls: string[] = []
    const options: SelectOption[] = [
      {
        label: 'First',
        value: 'first',
        onAction: value => calls.push(`option:${value}`),
      },
      {
        label: 'Second',
        value: 'second',
      },
    ]

    const items = createSelectMenuItems(options, 'second', value =>
      calls.push(`change:${value}`)
    )
    const [firstItem, secondItem] = items as MenuActionItem[]

    expect(firstItem.isHighlighted).toBe(false)
    expect(secondItem.isHighlighted).toBe(true)

    firstItem.onAction?.('ignored')

    expect(calls).toEqual(['change:first', 'option:first'])
    expect(getSelectLabel('second', options)).toBe('Second')
    expect(getSelectLabel('missing', options)).toBe('First')
    expect(getSelectLabel(undefined, [])).toBe('')
  })

  it('keeps menu component items on the flyout path', () => {
    const componentItem = createMenuComponentItem<Record<string, unknown>>({
      label: 'Custom',
      value: 'custom',
      component: mockComponent,
      componentProps: { tone: 'compact' },
    })
    const flyoutItem = {
      label: 'Submenu',
      children: [] satisfies MenuItem[],
    }

    expect(isMenuComponentItem(componentItem)).toBe(true)
    expect(isMenuFlyoutItem(componentItem)).toBe(true)
    expect(isMenuFlyoutItem(flyoutItem)).toBe(true)
  })

  it('tracks menu ownership, highlighting, and close-on-action semantics', () => {
    const ownerId = Symbol('owner')
    const otherOwnerId = Symbol('other-owner')
    const items: MenuItem[] = [
      { label: 'Open', isHighlighted: true },
      { isDivider: true },
      { label: 'Save', closeOnAction: false },
    ]
    const actionItem = items[0] as MenuActionItem
    const stickyItem = items[2] as MenuActionItem
    const submenuItem = {
      label: 'More',
      children: [] satisfies MenuItem[],
    }

    contextMenuState.current = {
      items,
      x: 10,
      y: 20,
      slideFrom: 'top',
      ownerId,
      zIndex: 101,
    }

    expect(isOwnedContextMenuState(ownerId, contextMenuState.current)).toBe(true)
    expect(isOwnedContextMenuState(otherOwnerId, contextMenuState.current)).toBe(
      false
    )

    contextMenuState.clearOwned(otherOwnerId)
    expect(contextMenuState.current?.ownerId).toBe(ownerId)

    highlightMenuItem(items, 'Save')
    expect(actionItem.isHighlighted).toBe(false)
    expect(stickyItem.isHighlighted).toBe(true)

    expect(shouldCloseMenuOnAction(actionItem)).toBe(true)
    expect(shouldCloseMenuOnAction(stickyItem)).toBe(false)
    expect(shouldCloseMenuOnAction(submenuItem)).toBe(false)

    contextMenuState.clearOwned(ownerId)
    expect(contextMenuState.current).toBeNull()
  })
})

describe('steppedSelectOption', () => {
  const options = [
    { label: 'A', value: 'a' },
    { label: 'B', value: 'b', disabled: true },
    { label: 'C', value: 'c' },
    { label: 'D', value: 'd', children: [] },
  ]

  it('steps to the neighbouring enabled option without wrapping', () => {
    expect(steppedSelectOption(options, 'a', 1)?.value).toBe('c')
    expect(steppedSelectOption(options, 'c', -1)?.value).toBe('a')
    expect(steppedSelectOption(options, 'c', 1)).toBeNull()
    expect(steppedSelectOption(options, 'a', -1)).toBeNull()
  })

  it('enters from either end when nothing matches (Mixed)', () => {
    expect(steppedSelectOption(options, '', 1)?.value).toBe('a')
    expect(steppedSelectOption(options, '', -1)?.value).toBe('c')
  })
})

describe('typeAheadMatch', () => {
  const items = ['P1', 'P2', 'Q1', 'P10']
  const match = (current: number, typed: string) =>
    typeAheadMatch(items, current, typed, s => s)

  it('moves past the current item for a fresh letter', () => {
    expect(match(0, 'p')).toBe('P2')
    expect(match(3, 'p')).toBe('P1')
  })

  it('stays on the current item for a longer prefix', () => {
    expect(match(0, 'p1')).toBe('P1')
    expect(match(0, 'p10')).toBe('P10')
  })

  it('starts from the top with no current item', () => {
    expect(match(-1, 'p')).toBe('P1')
    expect(match(-1, 'p1')).toBe('P1')
  })

  it('returns null when nothing matches', () => {
    expect(match(0, 'z')).toBeNull()
  })
})

describe('createTypeAhead', () => {
  afterEach(() => vi.useRealTimers())

  it('extends the prefix at 599 ms and starts over at 600 ms', () => {
    vi.useFakeTimers()
    const typeAhead = createTypeAhead()
    expect(typeAhead('P')).toBe('p')
    vi.advanceTimersByTime(599)
    expect(typeAhead('4')).toBe('p4')
    vi.advanceTimersByTime(600)
    expect(typeAhead('P')).toBe('p')
  })
})

describe('typedSelectOption', () => {
  const options = [
    { label: 'P1', value: '1' },
    { label: 'P2', value: '2' },
    { label: 'Q1', value: '3', disabled: true },
    { label: 'P10', value: '4' },
  ]

  it('cycles with a repeated letter and narrows with a longer prefix', () => {
    expect(typedSelectOption(options, '1', 'p')?.value).toBe('2')
    expect(typedSelectOption(options, '4', 'p')?.value).toBe('1')
    expect(typedSelectOption(options, '1', 'p1')?.value).toBe('1')
    expect(typedSelectOption(options, '1', 'p10')?.value).toBe('4')
  })

  it('skips disabled options and reports no match', () => {
    expect(typedSelectOption(options, '1', 'q')).toBeNull()
    expect(typedSelectOption(options, '1', '?')).toBeNull()
  })
})

describe('the muted text at a row end', () => {
  // A lasting event shows its typical duration; "12 s" must never be stepped or typed to.
  const options: SelectOption[] = [
    { label: 'Time', value: '' },
    { label: 'Task 1', value: 't1', aside: '12 s' },
    { label: 'Task 2', value: 't2', aside: '1 s' },
    { label: 'Response', value: 'r' },
  ]

  it('is never what type-ahead matches', () => {
    expect(typedSelectOption(options, '', '1')).toBeNull()
    expect(typedSelectOption(options, '', '12 s')).toBeNull()
    expect(typedSelectOption(options, '', 'task 1')?.value).toBe('t1')
    expect(typedSelectOption(options, 't2', 'r')?.value).toBe('r')
  })

  it('leaves arrow stepping in option order', () => {
    expect(steppedSelectOption(options, '', 1)?.value).toBe('t1')
    expect(steppedSelectOption(options, 't1', 1)?.value).toBe('t2')
    expect(steppedSelectOption(options, 'r', -1)?.value).toBe('t2')
  })
})
