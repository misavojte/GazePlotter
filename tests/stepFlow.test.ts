import { describe, expect, it } from 'vitest'
import { canFinish, nextOpen, reachable, rowOf } from '$lib/shared/components/steps/flow'
import { pickAnswer, pickStep, pickToggle, pickView, selectionOn, selectionToggle } from '$lib/shared/components/steps/pick'
import type { Step } from '$lib/shared/components/steps/step'

const step = (id: string, over: Partial<Step> = {}): Step => ({ id, title: id, answer: null, missing: null, ...over })
const none = new Set<string>()

describe('the step flow', () => {
  it('a task opens at its first step that needs the person, passing over good defaults', () => {
    const steps = [step('name', { answer: 'Selection 3', skip: true }), step('pick', { missing: 'Tick one.' }), step('check', { check: true })]
    expect(nextOpen(steps, none)).toBe('pick')
    expect(rowOf(steps[0], 'pick', none)).toBe('done')
    expect(rowOf(steps[2], 'pick', none)).toBe('todo')
  })

  it('an export, every step a default, opens folded and can finish at once', () => {
    const steps = [step('stimuli', { answer: 'All 4', skip: true }), step('file', { answer: 'One CSV file', skip: true })]
    expect(nextOpen(steps, none)).toBeNull()
    expect(steps.map(s => rowOf(s, null, none))).toEqual(['done', 'done'])
    expect(canFinish(steps, null)).toBe(true)
  })

  it('a step filled by default but never seen opens anyway (found pairs to look at)', () => {
    const steps = [step('endings', { answer: '-0 and -1, 3 pairs' }), step('check', { check: true })]
    expect(nextOpen(steps, none)).toBe('endings')
    expect(nextOpen(steps, new Set(['endings']))).toBe('check')
  })

  it('Next returns to the first step still needing the person, then Check', () => {
    const steps = [step('a', { missing: 'Pick.' }), step('b', { answer: 'x' }), step('check', { check: true })]
    // Jumped ahead to b and left it: a still needs the person.
    expect(nextOpen(steps, new Set(['b']))).toBe('a')
  })

  it('a step ahead stays quiet whatever it lacks; one the person left lacking shows the problem and blocks the commit', () => {
    const steps = [step('participants', { missing: 'Tick at least one participant.', skip: true })]
    expect(rowOf(steps[0], null, none)).toBe('todo')
    expect(rowOf(steps[0], null, new Set(['participants']))).toBe('problem')
    expect(canFinish(steps, null)).toBe(false)
  })

  it('a step ahead can be gone to directly once every step before it is fine', () => {
    const steps = [step('method', { answer: 'By name' }), step('endings', { missing: 'Type both endings.' }), step('names'), step('check', { check: true })]
    expect(reachable(steps, 'endings')).toBe(true)
    expect(reachable(steps, 'names')).toBe(false)
    expect(reachable(steps, 'check')).toBe(false)
    expect(reachable([steps[0], step('names'), steps[3]], 'check')).toBe(true)
  })

  it('a flow with a Check can finish only while Check is open', () => {
    const steps = [step('a', { answer: 'x' }), step('check', { check: true })]
    expect(canFinish(steps, 'a')).toBe(false)
    expect(canFinish(steps, 'check')).toBe(true)
  })
})

describe('picking several', () => {
  const items = [
    { key: 'fix', name: 'Fixation' },
    { key: 'sac', name: 'Saccade' },
    { key: 'blink', name: 'Blink', reason: 'Not in this file' },
  ]
  const justFixations = { id: 1, name: 'Just fixations', members: ['fix'] }

  it('a chip picks its members, and unpicks them once all are picked', () => {
    const on = selectionToggle(items, [], { id: 2, name: 'Both', members: ['fix', 'sac'] })
    expect(on).toEqual(['fix', 'sac'])
    expect(selectionOn(items, { id: 2, name: 'Both', members: ['fix', 'sac'] }, on)).toBe(true)
    // A member that cannot be picked never keeps a chip off.
    expect(selectionOn(items, { id: 4, name: 'With blink', members: ['fix', 'blink'] }, ['fix'])).toBe(true)
    expect(selectionToggle(items, on, { id: 2, name: 'Both', members: ['fix', 'sac'] })).toEqual([])
  })

  it('an item that cannot be picked never is', () => {
    expect(pickToggle(items, [], ['blink', 'fix'], true)).toEqual(['fix'])
  })

  it('answers with the name, the selection, All or a count', () => {
    expect(pickAnswer(items, [])).toBeNull()
    expect(pickAnswer(items, ['sac'])).toBe('Saccade')
    expect(pickAnswer(items, ['fix', 'sac'])).toBe('All 2')
    expect(pickAnswer([{ key: 'only', name: 'Shelf' }], ['only'])).toBe('Shelf')
    expect(pickAnswer([...items, { key: 'x', name: 'X' }], ['fix', 'sac'])).toBe('2 of 3')
    expect(pickAnswer([...items, { key: 'x', name: 'X' }], ['fix', 'x'], [{ id: 3, name: 'Mine', members: ['fix', 'x'] }])).toBe('Mine, 2')
    expect(pickAnswer(items, ['fix'], [justFixations])).toBe('Fixation')
  })

  it('a row set apart stays ticked and tickable, but All, the count and the answer pass it by', () => {
    const withGone = [{ key: 'a', name: 'Anna' }, { key: 'b', name: 'Ben' }, { key: 'gone', name: 'Cleo', faded: 'Not in this study' }]
    const view = pickView(withGone, ['a', 'b', 'gone'], '')
    expect(view.countLine).toBe('2 of 2 picked')
    expect(view.open).toEqual(['a', 'b'])
    expect(view.all).toMatchObject({ checked: true, mixed: false })
    // All off leaves it; unticking it alone drops it.
    expect(pickToggle(withGone, ['a', 'b', 'gone'], view.open, false)).toEqual(['gone'])
    expect(pickToggle(withGone, ['a', 'b', 'gone'], ['gone'], false)).toEqual(['a', 'b'])
    expect(pickAnswer(withGone, ['a', 'b', 'gone'])).toBe('All 2')
    expect(pickStep({ id: 'p', title: 'People', one: 'participant' }, withGone, ['gone']).missing).toBe('Tick at least one participant.')
  })

  it('a pick step is missing while nothing is picked', () => {
    expect(pickStep({ id: 'p', title: 'Participants', one: 'participant' }, items, []).missing).toBe('Tick at least one participant.')
    expect(pickStep({ id: 'p', title: 'Participants', one: 'participant', skip: true }, items, ['fix'])).toMatchObject({ missing: null, answer: 'Fixation', skip: true })
  })
})
