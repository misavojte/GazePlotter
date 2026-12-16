import { describe, expect, it } from 'vitest'
import { createFixture, FIXTURE_IDS } from './helpers/aoiLibraryFixture'
import {
  afterDraw,
  afterUndraw,
  canOutline,
  canSeparate,
  copyBlock,
  copyTargets,
  countsState,
  newAoiBlock,
  redrawBlock,
  sketch,
  withCorner,
  withCornerAgain,
  withoutCorner,
  withTool,
  isOn,
  leavesWith,
  type Task,
} from '../src/lib/prepare/aoi-library/steps'
import { noticeStudyOf } from '../src/lib/data/library/commands'
import { renameByPattern } from '../src/lib/data/library/namedItems'
import { AoiLibraryUi } from '../src/lib/prepare/aoi-library/ui.svelte'
import type { Notices } from '../src/lib/prepare/kit/libraryUi.svelte'
import type { ToastAction } from '../src/lib/toaster/types'
import { HistoryRouter, HistoryScope } from '../src/lib/workspace/commands/historyRouter.svelte'
import { clock, count } from '../src/lib/data/library/format'
import { AOI_PALETTE as PALETTE } from '../src/lib/color/palettes'
import { colorName, NOTICE, noGazeFileWords, notCountedWords, noticeOf, outlineEditStatus, outlineEditVerb, outlineName, REFUSE, ruleName } from '../src/lib/data/library/words'
import { cornerCountAt, hiddenSpanAt, hideFrom, isShownAt, isStill, keyOf, shapeAt, showFrom, shownSpanAt, stillTrack, timedKeys, UNTIL_END_US } from '../src/lib/data/aois/outlines'
import type { LibraryCommand, OutlineEdit, Outcome, PlanCommand } from '../src/lib/prepare/aoi-library/libraryData'
import type { OutlineShape } from '../src/lib/data/types'
import type { Track } from '../src/lib/data/hits/types'
import { box as boxShape, edit, plain } from './helpers/outlines'
import { StepPlace } from '$lib/shared/components/steps/StepFlow.svelte'

const rect = boxShape(100, 100, 80, 60)

function context(stimulus: number | null) {
  const data = createFixture()
  const stimuli = data.stimuli()
  return { data, here: stimuli.find(s => s.id === stimulus) ?? null, aois: data.items(), stimuli }
}

function aoiNamed(aois: ReturnType<ReturnType<typeof createFixture>['items']>, name: string) {
  const aoi = aois.find(a => a.name === name)
  if (!aoi) throw new Error(`fixture lacks ${name}`)
  return aoi
}

type Fixture = ReturnType<typeof createFixture>

/** What a command says once applied: its notice, "shown: <Undo verb>" when it raises none, or why it was refused. */
function said(data: Fixture, command: LibraryCommand): string {
  const study = noticeStudyOf({ aois: data.items(), stimuli: data.stimuli() })
  // Read before the change, as the library reads it.
  const notice = noticeOf(data.named(command), study)
  const outcome: Outcome = data.apply(command)
  if (!outcome.ok) return `refused: ${outcome.reason}`
  return notice ?? `shown: ${outcome.undoLabel}`
}

/** The row id of an AOI name. */
function row(data: Pick<Fixture, 'items'>, name: string): number {
  return aoiNamed(data.items(), name).id
}

/** A fresh fixture gives every AOI the same row id, so commands by id can be written once. */
const fresh = createFixture()

describe('New AOI', () => {
  const task = (stimulus: number | null): Extract<Task, { kind: 'new-aoi' }> => ({ kind: 'new-aoi', stimulus, name: 'Sign', aoi: null, place: new StepPlace(), ...sketch('box') })

  it('holds no outline: drawing records the step and names the AOI; Undo of it returns to Draw, kept for Redo', () => {
    const drawn = afterDraw(task(0), { step: 7, aoi: 'Sign', part: 0 })
    expect(drawn.drawn).toEqual({ step: 7, aoi: 'Sign', part: 0 })
    expect(drawn.aoi).toBe('Sign')
    const undrawn = afterUndraw(drawn)
    expect(undrawn.drawn).toBeNull()
    expect(undrawn.undrawn).toEqual({ step: 7, aoi: 'Sign', part: 0 })
    expect(undrawn.aoi).toBeNull()
    expect(afterDraw(undrawn, { step: 7, aoi: 'Sign', part: 0 }).undrawn).toBeNull()
  })

  it('polygon corners are steps of the task: undone newest first, redone, dropped by another shape', () => {
    let t = withCorner(withCorner(withTool(task(0), 'polygon'), 1, 2), 3, 4)
    expect(t.corners).toEqual([1, 2, 3, 4])
    t = withoutCorner(t)
    expect(t.corners).toEqual([1, 2])
    expect(t.undone).toEqual([3, 4])
    t = withCornerAgain(t)
    expect(t.corners).toEqual([1, 2, 3, 4])
    expect(withCorner(withoutCorner(t), 9, 9).undone).toEqual([])
    const box = withTool(t, 'box')
    expect(box.tool).toBe('box')
    expect(box.corners).toEqual([])
  })

  it('asks for a stimulus under All stimuli, and refuses a stimulus without a picture', () => {
    expect(newAoiBlock(null)).toBe('pick-stimulus')
    expect(newAoiBlock(context(FIXTURE_IDS.INTRO).here)).toBe('no-picture')
    expect(newAoiBlock(context(0).here)).toBeNull()
  })
})

describe('the counting rule', () => {
  it('offers both rules at once; counting outlines, the AOI is not on a stimulus left undrawn', () => {
    const { aois, stimuli } = context(0)
    const women = aoiNamed(aois, 'Women faces')
    const faces = countsState(women, stimuli)
    if (faces.kind !== 'choice') throw new Error('no choice')
    expect(faces.current).toBe('given')
    expect(faces.undrawn).toEqual(women.stimuli.filter(s => !women.outlined.includes(s)))
    expect(faces.undrawn.length).toBeGreaterThan(0)
    const undrawn = faces.undrawn[0]
    expect(isOn(women, undrawn)).toBe(true)
    expect(isOn({ ...women, countBy: 'outline' }, undrawn)).toBe(false)
    expect(isOn({ ...women, countBy: 'outline' }, women.outlined[0])).toBe(true)
  })

  it('a drawn AOI counts only inside its outlines; an AOI with no outline shows no choice', () => {
    const { aois, stimuli } = context(0)
    expect(countsState(aoiNamed(aois, 'Cart button'), stimuli)).toEqual({ kind: 'outlines-only' })
    expect(countsState({ ...aoiNamed(aois, 'Women faces'), outlined: [] }, stimuli)).toEqual({ kind: 'file-only' })
  })

  it('switching the rule commits with its reach, and undo names it', () => {
    const { data } = context(0)
    expect(said(data, { kind: 'setCountBy', aoi: 'Product A', countBy: 'outline' })).toBe('shown: Counting switch')
    expect(aoiNamed(data.items(), 'Product A').countBy).toBe('outline')
    expect(data.history.undo()?.label).toBe('Counting switch')
    expect(aoiNamed(data.items(), 'Product A').countBy).toBe('given')
  })
})

describe('Copy and Separate', () => {
  it('Copy offers every other stimulus of the same kind, with an outline of the AOI there or not', () => {
    const { data, aois, stimuli } = context(0)
    const outlinesOf = (s: number, aoi: string) => data.outlines(s, aoi)
    const { fits, there, leftOut } = copyTargets(aoiNamed(aois, 'Logo'), 0, 0, stimuli, outlinesOf)
    expect(fits).toHaveLength(26)
    expect(fits).not.toContain(FIXTURE_IDS.VIDEO)
    expect(there.size).toBe(0)
    expect(leftOut.map(s => s.id)).toEqual([FIXTURE_IDS.INTRO, FIXTURE_IDS.NO_GAZE])
    expect(copyTargets(aoiNamed(aois, 'Product A'), 0, 0, stimuli, outlinesOf).fits).toEqual(fits)
    expect(copyBlock(aoiNamed(aois, 'Product A'), 0, 0, stimuli, outlinesOf)).toBeNull()
    // A video outline has no other video of the same size and length to go to.
    expect(copyBlock(aoiNamed(aois, 'Popup'), FIXTURE_IDS.VIDEO, 0, stimuli, outlinesOf)).toBe('no-fit')
  })

  it('Copy only adds: a stimulus that has the outline is listed as there and refused when ticked, Undo takes back what it added', () => {
    const data = createFixture()
    const outlines = (s: number) => data.outlines(s, 'Product A')
    const there = () => copyTargets(aoiNamed(data.items(), 'Product A'), 0, 0, data.stimuli(), (s, aoi) => data.outlines(s, aoi)).there
    const before = [1, 2, 3].map(s => outlines(s).length)
    expect(said(data, { kind: 'copyOutline', aoi: 'Product A', from: 0, part: 0, to: [1, 2] })).toBe('Outline 1 copied to 2 stimuli.')
    expect([...there()]).toEqual([1, 2])
    // A tick always means a change: one that has it already is refused, and nothing is recorded.
    const steps = data.history.undoLabel()
    expect(said(data, { kind: 'copyOutline', aoi: 'Product A', from: 0, part: 0, to: [1, 2, 3] })).toBe('refused: Those stimuli have this outline already.')
    expect(said(data, { kind: 'copyOutline', aoi: 'Product A', from: 0, part: 0, to: [2, 3] })).toBe('refused: That stimulus has this outline already.')
    expect(data.history.undoLabel()).toBe(steps)
    expect(said(data, { kind: 'copyOutline', aoi: 'Product A', from: 0, part: 0, to: [3] })).toBe('Outline 1 copied to 1 stimulus.')
    expect([1, 2, 3].map(s => outlines(s).length)).toEqual(before.map(n => n + 1))
    expect(outlines(3).at(-1)).toBe(outlines(0)[0])
    data.history.undo()
    expect([1, 2, 3].map(s => outlines(s).length)).toEqual([before[0] + 1, before[1] + 1, before[2]])
    data.history.undo()
    expect([1, 2, 3].map(s => outlines(s).length)).toEqual(before)
  })

  it('an AOI drawn on one stimulus copies to every other stimulus of the same size', () => {
    const { data, aois, stimuli } = context(0)
    const outlinesOf = (s: number, aoi: string) => data.outlines(s, aoi)
    const cart = copyTargets(aoiNamed(aois, 'Cart button'), 0, 0, stimuli, outlinesOf)
    expect(cart.fits).toEqual(copyTargets(aoiNamed(aois, 'Logo'), 0, 0, stimuli, outlinesOf).fits)
    expect(cart.fits).not.toContain(FIXTURE_IDS.VIDEO)
    expect(cart.leftOut).toEqual([])
    expect(copyBlock(aoiNamed(aois, 'Cart button'), 0, 0, stimuli, outlinesOf)).toBeNull()
  })

  it('Separate is offered only when the AOI is here and on another stimulus', () => {
    const { aois, here } = context(0)
    expect(canSeparate(aoiNamed(aois, 'Logo'), here)).toBe(true)
    expect(canSeparate(aoiNamed(aois, 'Cart button'), here)).toBe(false)
    expect(canSeparate(aoiNamed(aois, 'Logo'), null)).toBe(false)
  })
})

describe('Move an outline', () => {
  it('moves the outline itself, keyframes and hidden spans too, into a new AOI; one Undo puts it back', () => {
    const data = createFixture()
    const video = FIXTURE_IDS.VIDEO
    const before = data.outlines(video, 'Popup')
    const outline = before[0]
    expect(timedKeys(outline)).toBeGreaterThan(1)
    expect(said(data, { kind: 'moveOutline', aoi: 'Popup', stimulus: video, part: 0, to: 'Sign' })).toBe('shown: Move')
    expect(data.outlines(video, 'Popup')).toEqual(before.slice(1))
    expect(data.outlines(video, 'Sign')).toEqual([outline])
    expect(data.outlines(video, 'Sign')[0]).toBe(outline)
    expect(aoiNamed(data.items(), 'Sign').countBy).toBe('outline')
    expect(data.history.undo()?.label).toBe('Move')
    expect(data.outlines(video, 'Popup')).toEqual(before)
    expect(data.items().some(a => a.name === 'Sign')).toBe(false)
  })

  it('into another AOI it goes after the outlines there, and the AOI it left is off the stimulus when that was its last', () => {
    const data = createFixture()
    const cart = aoiNamed(data.items(), 'Cart button')
    const outline = data.outlines(0, 'Cart button')[0]
    const logo = data.outlines(0, 'Logo').length
    expect(leavesWith(cart, data.outlines(0, 'Cart button').length)).toBe(true)
    expect(data.preview({ kind: 'moveOutline', aoi: 'Cart button', stimulus: 0, part: 0, to: 'Logo' })).toMatchObject({ ok: true, focus: { screen: { kind: 'aoi', name: 'Logo' }, stimulus: 0, selected: logo } })
    expect(said(data, { kind: 'moveOutline', aoi: 'Cart button', stimulus: 0, part: 0, to: 'Logo' })).toBe('shown: Move')
    expect(data.outlines(0, 'Logo')).toHaveLength(logo + 1)
    expect(data.outlines(0, 'Logo').at(-1)).toBe(outline)
    expect(data.outlines(0, 'Cart button')).toEqual([])
  })

  it('an AOI with another outline there, or counting its file marks, stays on the stimulus', () => {
    const { aois } = context(0)
    expect(leavesWith(aoiNamed(aois, 'Cart button'), 2)).toBe(false)
    expect(leavesWith({ ...aoiNamed(aois, 'Cart button'), countBy: 'given' }, 1)).toBe(false)
  })

  it('refuses its own AOI, no name and a taken name', () => {
    const data = createFixture()
    const move = (to: string) => said(data, { kind: 'moveOutline', aoi: 'Cart button', stimulus: 0, part: 0, to })
    expect(move('cart BUTTON')).toBe('refused: Outline 1 is in Cart button already.')
    expect(move(' ')).toBe(`refused: ${REFUSE.noName}`)
    expect(data.history.undoHead()).toBe(null)
  })
})

describe('commands on the study: preview equals the result', () => {
  const commands: LibraryCommand[] = [
    { kind: 'deleteAoi', aoi: 'Product A' },
    { kind: 'join', ids: [row(fresh, 'Header banner')], into: row(fresh, 'Logo') },
    { kind: 'movePart', part: 'logo', from: 'Logo', to: 'logo' },
    { kind: 'movePart', part: 'logo', from: 'Logo', to: 'Brand' },
    { kind: 'separate', aoi: 'Logo', stimulus: 10, name: 'Logo Shelf 11' },
    { kind: 'setCountBy', aoi: 'Product A', countBy: 'outline' },
    { kind: 'copyOutline', aoi: 'Product A', from: 0, part: 0, to: [] },
    { kind: 'copyOutline', aoi: 'Cart button', from: 0, part: 0, to: [1, 2] },
    { kind: 'copyOutline', aoi: 'Popup', from: FIXTURE_IDS.VIDEO, part: 0, to: [] },
    { kind: 'moveOutline', aoi: 'Cart button', stimulus: 0, part: 0, to: 'Logo' },
    { kind: 'moveOutline', aoi: 'Popup', stimulus: FIXTURE_IDS.VIDEO, part: 0, to: 'Sign' },
    { kind: 'reorder', ids: [row(fresh, 'Header banner'), row(fresh, 'Logo')] },
    { kind: 'rename-names', find: 'Price *', to: 'Product *' },
  ]
  for (const command of commands) {
    it(`${command.kind}: the preview is the outcome`, () => {
      const data = createFixture()
      const preview = data.preview(command)
      const version = data.version
      expect(data.version).toBe(version)
      expect(data.apply(command)).toEqual(preview)
    })
  }

  it('a refusal changes nothing and adds no undo step', () => {
    const data = createFixture()
    expect(said(data, { kind: 'rename', id: row(data, 'Logo'), to: 'Product A' })).toBe('refused: Product A is taken.')
    expect(data.history.undoHead()).toBe(null)
  })

  it('NOTICE: changes visible on their object say nothing; what leaves the view says six words or fewer', () => {
    const silent: PlanCommand['kind'][] = ['create', 'addOutline', 'moveOutline', 'rename', 'recolor', 'reorder', 'setCountBy', 'selection', 'renameNoAoi']
    for (const kind of silent) expect(NOTICE[kind], kind).toBeNull()
    const cases: [PlanCommand, string][] = [
      [{ kind: 'deleteAoi', aoi: 'Product A' }, 'Product A deleted.'],
      [{ kind: 'join', aois: ['Header banner'], into: 'Logo' }, 'Header banner joined into Logo.'],
      [{ kind: 'movePart', part: 'logo', from: 'Logo', to: 'Brand' }, 'Moved logo to Brand.'],
      [{ kind: 'separate', aoi: 'Logo', stimulus: 10, name: 'Logo 11' }, 'Logo 11 created on Shelf 11.'],
      [{ kind: 'copyOutline', aoi: 'Product A', from: 0, part: 0, to: [1, 2] }, 'Outline 1 copied to 2 stimuli.'],
      [{ kind: 'rename-names', find: 'Price *', to: '*' }, '8 AOIs renamed.'],
      [{ kind: 'rename-names', find: 'Price *', to: 'Product *' }, '8 AOIs renamed into 8.'],
      [{ kind: 'editOutline', aoi: 'Logo', stimulus: 0, part: 0, edit: { kind: 'remove' } }, 'Outline 1 deleted.'],
      [{ kind: 'editOutline', aoi: 'Logo', stimulus: 0, part: 0, edit: { kind: 'shape', timeUs: 0, shape: rect, wholeVideo: true } }, 'Moved for the whole video.'],
    ]
    const data = createFixture()
    const study = noticeStudyOf({ aois: data.items(), stimuli: data.stimuli() })
    for (const [command, text] of cases) {
      expect(noticeOf(command, study)).toBe(text)
      expect(text.split(' ').length, text).toBeLessThanOrEqual(6)
    }
    const quiet: OutlineEdit[] = [
      { kind: 'shape', timeUs: 0, shape: rect, wholeVideo: false },
      { kind: 'keyframe', timeUs: 1, shape: null },
      { kind: 'hide', timeUs: 0, toUs: 5 },
      { kind: 'redraw', outline: stillTrack(rect) },
    ]
    for (const quietEdit of quiet) expect(noticeOf({ kind: 'editOutline', aoi: 'Logo', stimulus: 0, part: 0, edit: quietEdit }, study)).toBeNull()
  })

  it('names match by nameKey: a rename follows on every stimulus, Undo returns to the old name', () => {
    const data = createFixture()
    expect(said(data, { kind: 'rename', id: row(data, 'Logo'), to: 'Brand logo' })).toBe('shown: Rename')
    expect(data.outlines(0, 'Brand logo')).toHaveLength(1)
    expect(data.outlines(0, ' brand LOGO ')).toHaveLength(1)
    const back = data.history.undo()
    expect(back?.focus != null ? data.focusOf(back.focus)?.screen : null).toEqual({ kind: 'aoi', name: 'Logo' })
  })

  it('imported names the AOI is made from sum to its study fixations', () => {
    const data = createFixture()
    const rows = data.parts('Logo')
    // 30 people look once at the logo on each stimulus a name is on: 'Logo' on 10 shelves, the intro, the video and Shelf 29.
    expect(Object.fromEntries(rows.map(r => [r.name, r.fixations]))).toEqual({ Logo: 13 * 30, logo: 10 * 30, Logo_1: 7 * 30 })
    expect(rows.reduce((n, r) => n + r.fixations, 0)).toBe(data.numbers(null).aois.get('Logo')?.fixations)
  })

  it('automatic colours are the palette colour least used in the study', () => {
    const data = createFixture()
    const uses = (color: string) => data.items().filter(a => a.color === color).length
    for (let i = 0; i < 8; i++) {
      const color = data.newColor()
      expect(PALETTE.some(p => p.color === color)).toBe(true)
      expect(uses(color)).toBe(Math.min(...PALETTE.map(p => uses(p.color))))
      data.apply({ kind: 'create', name: `New ${i}`, stimulus: 0, part: stillTrack(rect) })
      expect(aoiNamed(data.items(), `New ${i}`).color).toBe(color)
    }
  })
})

describe('words', () => {
  it('the vocabulary: rule names verbatim, capitalised colour names and outlines, one keyframe order, undo by verb', () => {
    expect(ruleName('given', 'Tobii')).toBe('Marked in your Tobii file')
    expect(ruleName('outline', 'Tobii')).toBe('Inside the outlines drawn here')
    expect(ruleName('given', null)).toBe('Marked in your imported file')
    expect(notCountedWords('Popup', 'Tobii')).toBe('Not counted: Popup counts its Tobii marks.')
    expect(notCountedWords('Popup', null)).toBe('Not counted: Popup counts its file marks.')
    expect(colorName(PALETTE[0].color)).toMatch(/^[A-Z]/)
    expect(outlineName(0)).toBe('Outline 1')
    expect(outlineEditStatus({ kind: 'keyframe', timeUs: 7_120_000, shape: null })).toBe('Keyframe saved at 0:07.120.')
    expect(outlineEditStatus({ kind: 'remove-keyframe', timeUs: 9_400_000 })).toBe('Keyframe deleted at 0:09.400.')
    expect(outlineEditStatus({ kind: 'show', timeUs: 12_000_000, toUs: 30_000_000 })).toBe('Shown from 0:12.000 to 0:30.000.')
    expect(outlineEditVerb({ kind: 'move-keyframe', fromUs: 0, timeUs: 40_000 })).toBe('Move keyframe')
    expect(outlineEditVerb({ kind: 'remove' })).toBe('Delete outline')
  })

  it('numbers use a no-break space that shows in small type', () => {
    expect(count(1156)).toBe('1\u00a0156')
  })
})

describe('outline time: hide and show keep the other hidden spans', () => {
  const box: OutlineShape = boxShape(0, 0, 10, 10)
  const popup = (): Track => ({ ...stillTrack(box), hidden: Float64Array.of(30_000_000, 36_000_000) })
  const hide = (p: Track, us: number) => edit(p, hideFrom(p, us))
  const show = (p: Track, us: number) => edit(p, showFrom(p, us))
  const cases: { name: string; run: (p: Track) => Track; hidden: number[] }[] = [
    { name: 'Hide from here before a hidden span ends at its start and keeps it', run: p => hide(p, 5_000_000), hidden: [5_000_000, 30_000_000, 30_000_000, 36_000_000] },
    { name: 'then Show from here shows only inside its own span', run: p => show(hide(p, 5_000_000), 12_000_000), hidden: [5_000_000, 12_000_000, 30_000_000, 36_000_000] },
    { name: 'Show from here inside the later span leaves the earlier one', run: p => show(hide(p, 5_000_000), 32_000_000), hidden: [5_000_000, 30_000_000, 30_000_000, 32_000_000] },
    { name: 'Hide from here after the last span hides to the end', run: p => hide(p, 40_000_000), hidden: [30_000_000, 36_000_000, 40_000_000, UNTIL_END_US] },
    { name: 'Show from here at a span start shows that span only', run: p => show(p, 30_000_000), hidden: [] },
  ]
  for (const c of cases) {
    it(c.name, () => {
      expect(Array.from(c.run(popup()).hidden)).toEqual(c.hidden)
    })
  }

  it('the span ends the toasts state', () => {
    const hidden = hide(popup(), 5_000_000)
    expect(hiddenSpanAt(hidden.hidden, 5_000_000)).toEqual([5_000_000, 30_000_000])
    expect(shownSpanAt(show(hidden, 12_000_000).hidden, 12_000_000)).toEqual([12_000_000, 30_000_000])
    expect(isShownAt(hidden.hidden, 33_000_000)).toBe(false)
  })
})

describe('no gaze X and Y (ledger 14x)', () => {
  it('a stimulus without gaze X and Y carries no outline; its marks still count, resolved before gaze', () => {
    const data = createFixture()
    const blind = data.stimuli().find(s => s.id === FIXTURE_IDS.NO_GAZE)
    expect(blind?.hasGazePositions).toBe(false)
    expect(canOutline(blind ?? null)).toBe(false)
    expect(canOutline(data.stimuli().find(s => s.id === 0) ?? null)).toBe(true)
    expect(data.numbers(FIXTURE_IDS.NO_GAZE).aois.get('Logo')?.fixations).toBe(30)
    expect(data.fixations(FIXTURE_IDS.NO_GAZE).count).toBe(0)
  })

  it('a file without gaze X and Y anywhere: no outlines, and no "Inside the outlines" choice', () => {
    const data = createFixture(false)
    expect(data.stimuli().some(s => canOutline(s))).toBe(false)
    expect(data.items().every(a => a.outlined.length === 0 && a.countBy === 'given')).toBe(true)
    for (const aoi of data.items()) expect(countsState(aoi, data.stimuli()).kind).not.toBe('choice')
    // Even an outline left in a workspace offers no choice where nothing can carry one.
    expect(countsState({ ...aoiNamed(data.items(), 'Logo'), outlined: [0] }, data.stimuli())).toEqual({ kind: 'file-only' })
    expect(data.numbers(null).aois.get('Logo')?.fixations ?? 0).toBeGreaterThan(0)
  })

  it('the band names the missing columns', () => {
    expect(noGazeFileWords('Tobii')).toEqual({
      fact: 'No gaze X and Y in this file, so outlines cannot be checked or counted.',
      step: 'Export with the Fixation point X and Y columns.',
    })
    expect(noGazeFileWords(null).step).toBe('Export with the fixation X and Y columns.')
  })
})

describe('Advanced: rename or join by name (ledger 14w)', () => {
  it('a pattern matches whole names, renames, joins and says what it leaves unchanged; * stands for any text, case ignored', () => {
    const aois = createFixture().items()
    expect(renameByPattern(aois, 'Price', '').moves).toEqual([])
    const strip = renameByPattern(aois, 'price *', '*')
    expect(strip.renamed).toHaveLength(8)
    expect(strip.renamed[0]).toEqual({ from: 'Price A', to: 'A' })
    expect(strip.joined).toEqual([])
    const join = renameByPattern(aois, 'Price *', 'Product *')
    expect(join.renamed).toEqual([])
    expect(join.joined[0]).toEqual({ into: 'Product A', from: ['Price A'] })
    expect(join.joined.reduce((n, g) => n + g.from.length, 0)).toBe(8)
    const star = renameByPattern(aois, 'Product *', 'Item *')
    expect(star.renamed.map(r => r.to)).toContain('Item A')
    expect(renameByPattern(aois, 'Logo*', 'Logo').unchanged).toEqual([{ name: 'Logo', reason: 'its name stays the same' }])
    expect(renameByPattern(aois, 'Cart button', '').unchanged).toEqual([{ name: 'Cart button', reason: 'it would have no name' }])
  })

  it('the commit is one undo step', () => {
    const data = createFixture()
    data.apply({ kind: 'rename-names', find: 'Price *', to: 'Product *' })
    expect(data.items().some(a => a.name.startsWith('Price'))).toBe(false)
    expect(data.history.undoLabel()).toBe('Undo rename or join')
    data.history.undo()
    expect(data.items().filter(a => a.name.startsWith('Price'))).toHaveLength(8)
  })
})

describe('the library speaks through the app Toaster, rarely (ledger 14y)', () => {
  function mount(scope: number | null = 0) {
    const said: { id: number; kind: 'warning' | 'success'; text: string; action: ToastAction | undefined }[] = []
    let next = 0
    const add = (kind: 'warning' | 'success') => (text: string, action?: ToastAction) => {
      said.push({ id: ++next, kind, text, action })
      return next
    }
    const notices: Notices = {
      addWarning: add('warning'),
      addSuccess: add('success'),
      remove: (id: number) => {
        const at = said.findIndex(s => s.id === id)
        if (at >= 0) said.splice(at, 1)
      },
      lift: null,
    }
    const ui = new AoiLibraryUi(createFixture(), scope, notices)
    // Its dialog is in front: a toast's Undo goes through the router to this library.
    const router = new HistoryRouter(new HistoryScope(ui.history.stepper), { activeModal: { id: 1 } }, () => false)
    router.place(1, ui.history)
    return { ui, said }
  }

  it('edits on their object raise nothing; a delete raises its notice with an Undo that works only while newest', () => {
    const { ui, said } = mount()
    ui.run({ kind: 'rename', id: row(ui.data, 'Logo'), to: 'Brand' })
    ui.run({ kind: 'recolor', aoi: 'Brand', color: '#123456' })
    ui.run({ kind: 'setCountBy', aoi: 'Product A', countBy: 'outline' })
    expect(said).toEqual([])
    ui.run({ kind: 'deleteAoi', aoi: 'Price A' })
    expect(said.map(s => s.text)).toEqual(['Price A deleted.'])
    const undo = said[0].action
    expect(undo?.label).toBe('Undo')
    expect(undo?.isAvailable?.()).toBe(true)
    ui.run({ kind: 'recolor', aoi: 'Brand', color: '#654321' })
    expect(undo?.isAvailable?.()).toBe(false)
  })

  it("the toast's Undo takes its step back; a refusal is a warning", () => {
    const { ui, said } = mount()
    ui.run({ kind: 'deleteAoi', aoi: 'Price A' })
    expect(said.map(s => s.text)).toEqual(['Price A deleted.'])
    said[0].action?.onAction()
    expect(ui.aoiNamed('Price A')).not.toBeNull()
    said.length = 0
    ui.run({ kind: 'rename', id: row(ui.data, 'Logo'), to: 'Product A' })
    expect(said.map(s => [s.kind, s.text, s.action])).toEqual([['warning', 'Product A is taken.', undefined]])
  })

  it('Cancel says nothing', () => {
    const { ui, said } = mount()
    ui.newAoi(0)
    ui.cancelTask()
    expect(ui.task).toBeNull()
    expect(said).toEqual([])
  })

  /** New AOI "Sign" on `stimulus`, drawn as `rect`. */
  function drawSign(ui: AoiLibraryUi, stimulus = 0) {
    ui.newAoi(stimulus)
    ui.pickTool(ui.sketchTask ?? fail(), 'box')
    ui.nameNew('Sign')
    expect(ui.draw(rect)).toBe(true)
  }
  const fail = (): never => {
    throw new Error('no drawing task')
  }

  it('drawing commits the outline at once: the AOI exists, selected, and the task stays open', () => {
    const { ui } = mount()
    drawSign(ui)
    expect(ui.aoiNamed('Sign')).not.toBeNull()
    expect(ui.data.outlines(0, 'Sign')).toHaveLength(1)
    expect(ui.sketchTask?.drawn?.aoi).toBe('Sign')
    expect(ui.selected).toBe(0)
  })

  it('Undo inside a task stops at its start: never a step from before it', () => {
    const { ui } = mount()
    ui.run({ kind: 'recolor', aoi: 'Logo', color: PALETTE[5].color })
    ui.newAoi(0)
    expect(ui.history.canUndo).toBe(false)
    ui.history.undo()
    expect(ui.aoiNamed('Logo')?.color).toBe(PALETTE[5].color)
    expect(ui.task).not.toBeNull()
  })

  it('Undo of the draw step returns to Draw with nothing drawn; Redo draws it again', () => {
    const { ui } = mount()
    drawSign(ui)
    ui.history.undo()
    expect(ui.aoiNamed('Sign')).toBeNull()
    expect(ui.sketchTask?.drawn).toBeNull()
    expect(ui.task).not.toBeNull()
    expect(ui.history.canUndo).toBe(false)
    expect(ui.history.canRedo).toBe(true)
    ui.history.redo()
    expect(ui.aoiNamed('Sign')).not.toBeNull()
    expect(ui.sketchTask?.drawn?.aoi).toBe('Sign')
    expect(ui.selected).toBe(0)
  })

  it('every edit in a drawing task is one undo step: keyframes on a video', () => {
    const { ui } = mount(FIXTURE_IDS.VIDEO)
    drawSign(ui, FIXTURE_IDS.VIDEO)
    const key = (frames: number, shape: OutlineShape | null) =>
      ui.run({ kind: 'editOutline', aoi: 'Sign', stimulus: FIXTURE_IDS.VIDEO, part: 0, edit: { kind: 'keyframe', timeUs: frames * FIXTURE_IDS.FRAME_US, shape } }, { stay: true })
    expect(key(0, null).ok).toBe(true)
    expect(key(10, boxShape(150, 120, 80, 60)).ok).toBe(true)
    expect(key(20, boxShape(200, 140, 80, 60)).ok).toBe(true)
    const keys = () => timedKeys(ui.data.outlines(FIXTURE_IDS.VIDEO, 'Sign')[0])
    expect(keys()).toBe(3)
    ui.history.undo()
    expect(keys()).toBe(2)
    ui.history.undo()
    expect(keys()).toBe(1)
    ui.history.redo()
    expect(keys()).toBe(2)
    expect(ui.task).not.toBeNull()
  })

  it('Cancel takes back every step the task made; one Redo brings them all again', () => {
    const { ui } = mount()
    drawSign(ui)
    ui.run({ kind: 'editOutline', aoi: 'Sign', stimulus: 0, part: 0, edit: { kind: 'shape', timeUs: 0, shape: boxShape(140, 100, 80, 60), wholeVideo: false } }, { stay: true })
    ui.cancelTask()
    expect(ui.task).toBeNull()
    expect(ui.aoiNamed('Sign')).toBeNull()
    expect(ui.history.canRedo).toBe(true)
    ui.history.redo()
    expect(ui.history.canRedo).toBe(false)
    expect(plain(ui.data.outlines(0, 'Sign')[0])).toEqual(plain(stillTrack(boxShape(140, 100, 80, 60))))
  })

  it('polygon corners undo one by one before the outline exists; three close it', () => {
    const { ui } = mount()
    ui.newAoi(0)
    ui.pickTool(ui.sketchTask ?? fail(), 'polygon')
    ui.nameNew('Sign')
    ui.placeCorner(100, 100)
    ui.placeCorner(200, 100)
    ui.placeCorner(150, 180)
    expect(ui.history.undoLabel).toBe('Undo place corner')
    ui.history.undo()
    expect(ui.sketchTask?.corners).toEqual([100, 100, 200, 100])
    ui.history.redo()
    expect(ui.sketchTask?.corners).toHaveLength(6)
    expect(ui.closePolygon()).toBe(true)
    expect(ui.data.outlines(0, 'Sign')[0].kind).toBe('polygon')
  })

  it('Redraw replaces a still outline, its hidden spans kept; never one hidden at the playhead, never a moving one', () => {
    const { ui, said } = mount(FIXTURE_IDS.VIDEO)
    const video = FIXTURE_IDS.VIDEO
    const frame = FIXTURE_IDS.FRAME_US
    drawSign(ui, video)
    ui.finishTask()
    const put = (edit: OutlineEdit) => ui.run({ kind: 'editOutline', aoi: 'Sign', stimulus: video, part: 0, edit }, { stay: true })
    const outline = () => ui.data.outlines(video, 'Sign')[0]
    expect(put({ kind: 'hide', timeUs: 10 * frame, toUs: 20 * frame }).ok).toBe(true)
    const hidden = Array.from(outline().hidden)
    expect(redrawBlock(outline(), 15 * frame)).toBe('hidden')
    expect(redrawBlock(outline(), 0)).toBeNull()

    // Hidden at the playhead: refused with its reason, no task.
    ui.player.seek(15 * frame)
    ui.addOutline('Sign', video, 0)
    expect(ui.task).toBeNull()
    expect(said.at(-1)?.text).toBe(REFUSE.hiddenHere(clock(15 * frame)))

    // Shown: the task opens; a draw after the playhead moved into the hidden span is refused too.
    ui.player.seek(0)
    ui.addOutline('Sign', video, 0)
    expect(ui.sketchTask?.kind).toBe('outline')
    ui.player.seek(15 * frame)
    expect(ui.draw(boxShape(300, 200, 40, 40))).toBe(false)
    ui.player.seek(0)
    expect(ui.draw(boxShape(300, 200, 40, 40))).toBe(true)
    expect(isStill(outline())).toBe(true)
    expect(keyOf(outline(), 0).shape).toEqual(boxShape(300, 200, 40, 40))
    expect(Array.from(outline().hidden)).toEqual(hidden)
    ui.finishTask()

    // Moving: no redraw at all; its handles key it at the playhead.
    expect(put({ kind: 'keyframe', timeUs: 0, shape: null }).ok).toBe(true)
    expect(redrawBlock(outline(), 0)).toBe('moving')
    const before = said.length
    ui.addOutline('Sign', video, 0)
    expect(ui.task).toBeNull()
    expect(said).toHaveLength(before)
  })

  it('a polygon corner dragged at the playhead keys that frame: same corners in every key, gliding kept', () => {
    const { ui } = mount(FIXTURE_IDS.VIDEO)
    const video = FIXTURE_IDS.VIDEO
    const frame = FIXTURE_IDS.FRAME_US
    ui.newAoi(video)
    ui.pickTool(ui.sketchTask ?? fail(), 'polygon')
    ui.nameNew('Sign')
    ui.placeCorner(100, 100)
    ui.placeCorner(200, 100)
    ui.placeCorner(150, 180)
    expect(ui.closePolygon()).toBe(true)
    ui.finishTask()
    const outline = () => ui.data.outlines(video, 'Sign')[0]
    const put = (edit: OutlineEdit) => ui.run({ kind: 'editOutline', aoi: 'Sign', stimulus: video, part: 0, edit }, { stay: true })
    expect(put({ kind: 'keyframe', timeUs: 0, shape: null }).ok).toBe(true)
    const first = shapeAt(outline(), 0)
    if (first.kind !== 'polygon') throw new Error('not a polygon')
    expect(put({ kind: 'keyframe', timeUs: 20 * frame, shape: { ...first, points: first.points.map(n => n + 40) } }).ok).toBe(true)

    // Between the two keys, a corner dragged: the playhead's frame gains a key with that shape.
    ui.player.seek(10 * frame)
    const here = shapeAt(outline(), 10 * frame)
    if (here.kind !== 'polygon') throw new Error('not a polygon')
    const dragged: OutlineShape = { ...here, points: [here.points[0] + 7, here.points[1] - 3, ...here.points.slice(2)] }
    expect(ui.reshape('Sign', 0, dragged)).toBe(true)
    expect(Array.from(outline().keyTimeUs)).toEqual([0, 10 * frame, 20 * frame])
    expect(keyOf(outline(), 1).shape).toEqual(dragged)
    expect([0, 1, 2].map(k => keyOf(outline(), k).interpolation)).toEqual(['linear', 'linear', 'linear'])
    expect([0, 10, 20].map(f => cornerCountAt(outline(), f * frame))).toEqual([3, 3, 3])

    // A corner added at the playhead goes into every key it glides through: no jump.
    expect(ui.editOutline('Sign', 0, { kind: 'add-corner', timeUs: 10 * frame, index: 1, along: 0.5, shape: null })).toBe(true)
    expect([0, 10, 20].map(f => cornerCountAt(outline(), f * frame))).toEqual([4, 4, 4])
  })

  it('Done keeps every step and opens the AOI with its outline selected', () => {
    const { ui } = mount()
    drawSign(ui)
    ui.finishTask()
    expect(ui.task).toBeNull()
    expect(ui.openAoi?.name).toBe('Sign')
    expect(ui.selected).toBe(0)
    expect(ui.history.canUndo).toBe(true)
  })

  it('a Counted by door opens the AOI page with its counting rule open: the drawing Check\'s and an outline page\'s', () => {
    const { ui } = mount()
    drawSign(ui)
    ui.finishTask(true)
    expect(ui.task).toBeNull()
    expect(ui.openAoi?.name).toBe('Sign')
    expect(ui.ruleOpen).toBe(ui.rowOf('Sign'))
    // Leaving the page closes it: another AOI's page opens with its rule closed.
    ui.closePage()
    expect(ui.ruleOpen).toBeNull()
    const logo = ui.rowOf('Logo') ?? -1
    ui.open(logo)
    ui.pick(0)
    ui.toRule()
    expect(ui.outlinePage).toBe(false)
    expect(ui.openAoi?.name).toBe('Logo')
    expect(ui.ruleOpen).toBe(logo)
  })

  it('the picture rings what the running task\'s Check previews, only while its Check is open', () => {
    const { ui } = mount(10)
    const place = new StepPlace()
    ui.start({ kind: 'separate', aoi: 'Logo', stimulus: 10, name: 'Logo 11', suggested: 'Logo 11', place })
    const command: LibraryCommand = { kind: 'separate', aoi: 'Logo', stimulus: 10, name: 'Logo 11' }
    expect(ui.taskCommand).toEqual(command)
    const preview = ui.data.preview(command)
    if (!preview.ok) throw new Error('refused')
    expect(preview.effect.keys.gained.length + preview.effect.keys.lost.length).toBeGreaterThan(0)
    place.open = 'name'
    expect(ui.rings).toBeNull()
    place.open = 'check'
    expect([...(ui.rings?.gained ?? [])]).toEqual([...new Set(preview.effect.keys.gained)])
    expect([...(ui.rings?.lost ?? [])]).toEqual([...new Set(preview.effect.keys.lost)])
    ui.cancelTask()
    expect(ui.rings).toBeNull()
  })

  it('Esc goes one level up and lets the dialog close only from the list', () => {
    const { ui } = mount()
    const logo = ui.rowOf('Logo') ?? -1
    ui.open(logo)
    ui.pick(0)
    expect(ui.escape()).toBe(true)
    expect(ui.outlinePage).toBe(false)
    expect(ui.selected).toBeNull()
    expect(ui.escape()).toBe(true)
    expect(ui.pageOpen).toBe(false)
    expect(ui.escape()).toBe(false)
    ui.selections.show(1)
    expect(ui.escape()).toBe(true)
    expect(ui.selections.openId).toBeNull()
    expect(ui.escape()).toBe(false)
  })

  it('Undo and Redo land where the change is: its AOI, its stimulus and the time it was made at', () => {
    const { ui } = mount(FIXTURE_IDS.VIDEO)
    drawSign(ui, FIXTURE_IDS.VIDEO)
    ui.finishTask()
    const at = 10 * FIXTURE_IDS.FRAME_US
    expect(ui.run({ kind: 'editOutline', aoi: 'Sign', stimulus: FIXTURE_IDS.VIDEO, part: 0, edit: { kind: 'keyframe', timeUs: at, shape: boxShape(150, 120, 80, 60) } }, { stay: true }).ok).toBe(true)
    // The user's own switch starts at 0:00; the page goes back to the list.
    ui.follow(0)
    ui.closePage()
    ui.follow(FIXTURE_IDS.VIDEO)
    expect(ui.player.us).toBe(0)
    ui.follow(0)
    ui.history.undo()
    expect(ui.scope).toBe(FIXTURE_IDS.VIDEO)
    expect(ui.player.us).toBe(at)
    expect(ui.openAoi?.name).toBe('Sign')
    expect(ui.selected).toBe(0)
    ui.player.seek(0)
    ui.history.redo()
    expect(ui.player.us).toBe(at)
  })

  it("a still outline's edit seeks nowhere on Undo and Redo; one that hides a span is bound to time and seeks", () => {
    const { ui } = mount(FIXTURE_IDS.VIDEO)
    drawSign(ui, FIXTURE_IDS.VIDEO)
    ui.finishTask()
    const at = 10 * FIXTURE_IDS.FRAME_US
    const later = 20 * FIXTURE_IDS.FRAME_US
    expect(ui.run({ kind: 'editOutline', aoi: 'Sign', stimulus: FIXTURE_IDS.VIDEO, part: 0, edit: { kind: 'shape', timeUs: at, shape: boxShape(150, 120, 80, 60), wholeVideo: true } }, { stay: true }).ok).toBe(true)
    ui.player.seek(later)
    ui.history.undo()
    expect(ui.player.us).toBe(later)
    ui.history.redo()
    expect(ui.player.us).toBe(later)
    expect(ui.run({ kind: 'editOutline', aoi: 'Sign', stimulus: FIXTURE_IDS.VIDEO, part: 0, edit: { kind: 'hide', timeUs: at, toUs: UNTIL_END_US } }, { stay: true }).ok).toBe(true)
    ui.player.seek(later)
    ui.history.undo()
    expect(ui.player.us).toBe(at)
  })

  it('a gesture holds Undo and Redo off, and Esc cancels the gesture only', () => {
    const { ui } = mount()
    ui.open(ui.rowOf('Logo') ?? -1)
    ui.run({ kind: 'recolor', aoi: 'Logo', color: PALETTE[5].color }, { stay: true })
    let cancelled = 0
    const end = ui.grab(() => cancelled++)
    expect(ui.history.canUndo).toBe(false)
    ui.history.undo()
    expect(ui.aoiNamed('Logo')?.color).toBe(PALETTE[5].color)
    expect(ui.escape()).toBe(true)
    expect(cancelled).toBe(1)
    expect(ui.pageOpen).toBe(true)
    expect(ui.history.canUndo).toBe(true)
    end()
    expect(ui.history.canUndo).toBe(true)
    // Released without Esc: nothing is cancelled, the next Esc climbs a level.
    ui.grab(() => cancelled++)()
    expect(ui.escape()).toBe(true)
    expect(cancelled).toBe(1)
    expect(ui.pageOpen).toBe(false)
  })

  it('a page whose AOI is gone goes back to the list; Undo brings the AOI back on its own row there', () => {
    const { ui } = mount()
    const logo = ui.rowOf('Logo') ?? -1
    ui.open(logo)
    ui.run({ kind: 'deleteAoi', aoi: 'Logo' })
    expect(ui.openAoi).toBeNull()
    expect(ui.pageOpen).toBe(false)
    ui.history.undo()
    expect(ui.rowOf('Logo')).toBe(logo)
    // The list shows its row: the page stays closed and was let go, so it does not reopen by itself.
    expect(ui.pageOpen).toBe(false)
    expect(ui.picked).toBeNull()
  })

  it('a drawing task begins its own steps; another task leaves history off', () => {
    const { ui } = mount()
    ui.run({ kind: 'recolor', aoi: 'Logo', color: PALETTE[5].color })
    ui.start({ kind: 'copy', aoi: 'Logo', from: 0, participant: null, part: 0, ticked: [], place: new StepPlace() })
    expect(ui.history.canUndo).toBe(false)
    ui.leaveTask()
    expect(ui.history.canUndo).toBe(true)
    drawSign(ui)
    // Opening a row leaves the task: Undo walks the whole run again.
    ui.open(ui.rowOf('Logo') ?? -1)
    expect(ui.task).toBeNull()
    expect(ui.history.undoLabel).toBe('Undo new AOI')
  })
})
