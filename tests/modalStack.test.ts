import { describe, expect, it } from 'vitest'
import { ModalState } from '$lib/modals/modalState.svelte'
import { defineModal } from '$lib/modals/defineModal'
import { createRawSnippet } from 'svelte'
import FieldGrid from '$lib/modals/shared/components/FieldGrid.svelte'

// The dialog stack: `open` starts a new stack, `push` sits over the dialog in
// front, and closing returns to the dialog below as it was.

const titled = (title: string) => defineModal<typeof FieldGrid, unknown>({ component: FieldGrid, title })
const props = { children: createRawSnippet(() => ({ render: () => '<p></p>' })) }
const titles = (modals: ModalState) => modals.stack.map(entry => entry.definition.title)

describe('dialog stack', () => {
  it('open replaces every dialog, each resolving null', async () => {
    const modals = new ModalState()
    const first = modals.open(titled('A'), props)
    const second = modals.push(titled('B'), props)
    void modals.open(titled('C'), props)
    expect(titles(modals)).toEqual(['C'])
    expect(await first).toBe(null)
    expect(await second).toBe(null)
  })

  it('push sits over the front dialog; finishing it returns there with its answer', async () => {
    const modals = new ModalState()
    const library = modals.open(titled('Library'), props)
    const below = modals.stack[0]
    const question = modals.push(titled('Question'), props)
    expect(titles(modals)).toEqual(['Library', 'Question'])
    modals.finish('yes')
    expect(await question).toBe('yes')
    expect(titles(modals)).toEqual(['Library'])
    expect(modals.activeModal).toBe(below)
    modals.close()
    expect(await library).toBe(null)
  })

  it('closeAbove keeps the first dialogs and closes the rest, front first', async () => {
    const modals = new ModalState()
    const order: string[] = []
    for (const title of ['A', 'B', 'C']) void modals.push(titled(title), props).then(() => order.push(title))
    modals.closeAbove(1)
    expect(titles(modals)).toEqual(['A'])
    await Promise.resolve()
    expect(order).toEqual(['C', 'B'])
    modals.closeAbove(0)
    expect(modals.stack).toEqual([])
  })
})
