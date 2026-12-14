/**
 * AOI interval rules: a window cuts a moving outline's hit, a missing unit
 * leaves numerator and denominator, AOI order changes no value, and an AOI
 * counts by its own rule only.
 */
import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getAois } from '$lib/data/engine'
import { EventStore } from '$lib/data/events/store'
import { trackOf } from '$lib/data/aois/outlines'
import { planAoi } from '$lib/data/aois/plan'
import { ingest } from '$lib/data/ingest/ingest'
import type { DataType } from '$lib/data/types'
import { query, queryGroup } from '$lib/metrics'
import { listMetrics } from '$lib/metrics/core/defineMetric'
import { unmetNeed } from '$lib/metrics/core/aoiSlots'
import { createMetricInstance, type MetricInstance } from '$lib/metrics/instances'
import { makeDataType } from './helpers/dataTypeFixtures'
import { tableOfNames, tableOfRows } from './helpers/libraryTables'
import { aoisFromRows, joinAois } from './helpers/aoiTable'
import { evidenceOf } from './helpers/evidenceFixtures'
import { box, key } from './helpers/outlines'
import { mediaTable } from './helpers/media'
import { wholeRecording } from '../src/lib/data/engine/timeRange'
import { span } from './helpers/testEngine'
import { sharedRanges } from '../src/lib/data/engine/timeRange'

const SECOND_US = 1e6
const FIXATION = 0
const MARK = 0

/**
 * Stimulus 0, a 100 x 100 picture: Left and Right halves drawn, Mark from the
 * export. P0: Left (marked), a 200 ms fixation with no point (marked, when
 * `missing`), Right, off the picture. P1: Right twice.
 * Stimulus 1, a 2 s video at 10 ms frames: Moving, a 20 px box sliding from
 * x 0 to x 100 over 1 s; Before, hidden from 0.5 s; After, hidden to 0.5 s.
 * P0: centre 0 to 1 s and 1 to 1.2 s. P1: 1 to 1.5 s.
 */
function dataset(missing = true): DataType {
  const picture = [[0, 100, FIXATION, MARK], ...(missing ? [[100, 300, FIXATION, MARK]] : []), [300, 400, FIXATION], [400, 500, FIXATION]]
  const points = [[25, 50], ...(missing ? [null] : []), [75, 50], [150, 50]]
  const evidence = evidenceOf(
    [
      [picture, [[0, 200, FIXATION], [300, 450, FIXATION]]],
      [[[0, 1000, FIXATION], [1000, 1200, FIXATION]], [[1000, 1500, FIXATION]]],
    ],
    [
      [points, [[75, 50], [80, 20]]],
      [[[50, 50], [50, 50]], [[50, 50]]],
    ]
  )
  const hiddenFrom = (us: number) => [us, 2 * SECOND_US]
  return makeDataType([], {
    stimuli: tableOfRows([['Picture', 'Picture'], ['Screen', 'Screen']]),
    participants: tableOfRows([['P0', 'P0'], ['P1', 'P1']]),
    categories: tableOfNames(['Fixation'], ['#000000']),
    ...aoisFromRows([[['Mark', 'Mark', '#0000ff']], []], [], evidence, {
      catalog: [
        { name: 'Mark', color: '#0000ff', countBy: 'given' },
        { name: 'Left', color: '#ff0000', countBy: 'outline' },
        { name: 'Right', color: '#00ff00', countBy: 'outline' },
        { name: 'Moving', color: '#ff8800', countBy: 'outline' },
        { name: 'Before', color: '#8800ff', countBy: 'outline' },
        { name: 'After', color: '#888888', countBy: 'outline' },
      ],
      outlines: {
        0: { Left: [trackOf([key(null, box(25, 50, 50, 100))])], Right: [trackOf([key(null, box(75, 50, 50, 100))])] },
        1: {
          Moving: [trackOf([key(0, box(0, 50, 20, 100)), key(SECOND_US, box(100, 50, 20, 100))])],
          Before: [trackOf([key(null, box(50, 50, 100, 100))], hiddenFrom(SECOND_US / 2))],
          After: [trackOf([key(null, box(50, 50, 100, 100))], [0, SECOND_US / 2])],
        },
      },
    }),
    events: EventStore.empty(),
    media: mediaTable([
      { stimulus: 0, width: 100, height: 100 },
      { stimulus: 1, kind: 'video', name: 'screen.mp4', width: 100, height: 100, frameUs: 10000, lengthUs: 2 * SECOND_US },
    ]),
  })
}

function load(missing = true): DataEngine {
  const engine = new DataEngine()
  engine.loadDataset(dataset(missing))
  return engine
}

const instance = (baseId: string): MetricInstance => {
  const inst = createMetricInstance({ baseId, id: baseId })
  if (!inst) throw new Error(baseId)
  return inst
}

type Values = Record<string, number | null>

/** Values by AOI name, plus No AOI, Outside and any (null: none). */
function byName(engine: DataEngine, baseId: string, stimulusId: number, participantId: number, shown: Set<string>, spans = wholeRecording()): Values {
  const r = query(instance(baseId), { engine, stimulusId, participantId, aoiSelectionId: shown, spans })
  if (r.shape !== 'aoi-vector') throw new Error(`unexpected ${r.shape}`)
  const out: Values = {}
  const value = (v: number) => (Number.isFinite(v) ? v : null)
  getAois(engine, stimulusId, shown).forEach((a, i) => (out[a.name] = value(r.values[i])))
  out['No AOI'] = value(r.values[r.slots.noAoiSlot])
  if (r.slots.entries.includes(r.slots.outsideSlot)) out.Outside = value(r.values[r.slots.outsideSlot])
  out.any = value(r.values[r.slots.anyFixationSlot])
  return out
}

const SIDES = new Set(['Left', 'Right'])
const MOVING = new Set(['Moving'])
const HANDOVER = new Set(['Before', 'After'])

describe('a fixation on a moving outline, cut by a time window', () => {
  // Judged per frame with half-open edges, the hit runs 410 to 610 ms.
  it('counts the 200 ms the outline covers, unwindowed', () => {
    const engine = load()
    expect(byName(engine, 'absoluteTime', 1, 0, MOVING)).toEqual({ Moving: 200, 'No AOI': 1000, Outside: 0, any: 1200 })
  })

  it('takes only the covered part inside the window, never the whole fixation', () => {
    const engine = load()
    expect(byName(engine, 'absoluteTime', 1, 0, MOVING, span(0, 500))).toEqual({ Moving: 90, 'No AOI': 410, Outside: 0, any: 500 })
    expect(byName(engine, 'absoluteTime', 1, 0, MOVING, span(500, 1000))).toEqual({ Moving: 110, 'No AOI': 390, Outside: 0, any: 500 })
    expect(byName(engine, 'absoluteTime', 1, 0, MOVING, span(200, 600))).toEqual({ Moving: 190, 'No AOI': 210, Outside: 0, any: 400 })
    expect(byName(engine, 'relativeTime', 1, 0, MOVING, span(0, 500)).Moving).toBe(18)
  })

  it('splits the covered time between adjacent windows without loss', () => {
    const engine = load()
    const whole = byName(engine, 'absoluteTime', 1, 0, MOVING, span(0, 1000))
    const first = byName(engine, 'absoluteTime', 1, 0, MOVING, span(0, 450))
    const second = byName(engine, 'absoluteTime', 1, 0, MOVING, span(450, 1000))
    for (const name of ['Moving', 'No AOI', 'any']) expect((first[name] ?? 0) + (second[name] ?? 0)).toBe(whole[name])
  })

  it('reads the fixation as not on the outline in a window the outline never covers', () => {
    const engine = load()
    expect(byName(engine, 'absoluteTime', 1, 0, MOVING, span(615, 1000)).Moving).toBe(0)
    expect(byName(engine, 'fixated', 1, 0, MOVING, span(615, 1000)).Moving).toBe(0)
    expect(byName(engine, 'fixated', 1, 0, MOVING, span(0, 450)).Moving).toBe(100)
  })
})

describe('a missing unit leaves numerator and denominator', () => {
  // P0's fixation with no point is in no slot, "any" included.
  it('is in no slot of the outline AOIs', () => {
    const engine = load()
    expect(byName(engine, 'absoluteTime', 0, 0, SIDES)).toEqual({ Left: 100, Right: 100, 'No AOI': 0, Outside: 100, any: 300 })
    expect(byName(engine, 'fixationCount', 0, 0, SIDES)).toEqual({ Left: 1, Right: 1, 'No AOI': 0, Outside: 1, any: 3 })
    const shares = byName(engine, 'relativeTime', 0, 0, SIDES)
    expect((shares.Left ?? 0) + (shares.Right ?? 0) + (shares['No AOI'] ?? 0) + (shares.Outside ?? 0)).toBeCloseTo(100, 9)
  })

  it('gives every measure the values it has without that fixation', () => {
    const withMissing = load(true)
    const without = load(false)
    for (const id of ['absoluteTime', 'relativeTime', 'fixationCount', 'fixated', 'visitCount', 'visitDuration', 'firstFixationDuration']) {
      expect(byName(withMissing, id, 0, 0, SIDES), id).toEqual(byName(without, id, 0, 0, SIDES))
    }
  })

  it('still counts for an AOI counted from the export, which needs no gaze point', () => {
    const engine = load()
    expect(byName(engine, 'absoluteTime', 0, 0, new Set(['Mark'])).Mark).toBe(300)
  })
})

/** Every metric's values on the stimulus, keyed by AOI name; refusals included. */
function everyValue(engine: DataEngine, stimulusId: number, shown?: Set<string>): Record<string, number | null | string> {
  const meta = engine.metadata
  if (!meta) throw new Error('no dataset')
  const names = getAois(engine, stimulusId, shown).map(a => a.name)
  const out: Record<string, number | null | string> = {}
  const value = (v: number) => (Number.isFinite(v) ? v : null)
  const participants = Array.from({ length: meta.participants.partIds }, (_, p) => p)
  for (const metric of listMetrics()) {
    const inst = createMetricInstance({ baseId: metric.meta.id, id: metric.meta.id })
    if (!inst) continue
    const id = inst.baseId
    const refusal = unmetNeed(engine, inst, stimulusId, shown)
    if (refusal) {
      out[`${id}|refused`] = refusal.need
      continue
    }
    if (metric.meta.rawShape === 'participant-pair-matrix') {
      const r = queryGroup(inst, { engine, stimulusId, ranges: sharedRanges(participants), range: {}, aoiSelectionId: shown })
      if (r.shape === 'participant-pair-matrix') r.matrix.forEach((v, i) => (out[`${id}|${i}`] = value(v)))
      continue
    }
    for (const p of participants) {
      const r = query(inst, { engine, stimulusId, participantId: p, spans: wholeRecording(), aoiSelectionId: shown })
      const slotName = (slot: number, slots: { noAoiSlot: number; outsideSlot: number; anyFixationSlot: number }) =>
        slot === slots.noAoiSlot ? 'No AOI' : slot === slots.outsideSlot ? 'Outside' : slot === slots.anyFixationSlot ? 'any' : names[slot]
      if (r.shape === 'scalar') out[`${id}|${p}`] = value(r.value)
      else if (r.shape === 'aoi-vector') r.values.forEach((v, slot) => (out[`${id}|${p}|${slotName(slot, r.slots)}`] = value(v)))
      else if (r.shape === 'aoi-pair-matrix') {
        for (let i = 0; i < r.size; i++) {
          for (let j = 0; j < r.size; j++) out[`${id}|${p}|${slotName(i, r.slots)}>${slotName(j, r.slots)}`] = value(r.matrix[i * r.size + j])
        }
      } else if (r.shape === 'category-vector' || r.shape === 'event-vector') r.values.forEach((v, i) => (out[`${id}|${p}|${i}`] = value(v)))
    }
  }
  return out
}

function reverseOrder(engine: DataEngine): void {
  const meta = engine.metadata
  if (!meta) throw new Error('no dataset')
  const before = meta.aois.list.map(e => e.name)
  engine.applyAoiEdit(planAoi(meta, [{ type: 'aoi.order', names: [...before].reverse() }]).edit)
  expect(engine.metadata?.aois.list.map(e => e.name)).toEqual([...before].reverse())
}

describe('no number depends on display order', () => {
  it('gives a fixation shared equally by two AOIs to the one entered first, in either order', () => {
    const engine = load()
    // 0.5 s on Before, then 0.5 s on After: a tie, so Before labels it.
    const transitions = (e: DataEngine) => {
      const r = query(instance('transitionCount'), { engine: e, stimulusId: 1, participantId: 0, spans: wholeRecording(), aoiSelectionId: HANDOVER })
      if (r.shape !== 'aoi-pair-matrix') throw new Error(`unexpected ${r.shape}`)
      const names = getAois(e, 1, HANDOVER).map(a => a.name)
      return { BeforeToAfter: r.matrix[names.indexOf('Before') * r.size + names.indexOf('After')], AfterToBefore: r.matrix[names.indexOf('After') * r.size + names.indexOf('Before')] }
    }
    expect(unmetNeed(engine, instance('transitionCount'), 1, HANDOVER)).toBeNull()
    expect(transitions(engine)).toEqual({ BeforeToAfter: 1, AfterToBefore: 0 })
    reverseOrder(engine)
    expect(transitions(engine)).toEqual({ BeforeToAfter: 1, AfterToBefore: 0 })
  })

  it('changes no value of any metric on the fixture when the AOI order is reversed', () => {
    const engine = load()
    const views: [number, Set<string> | undefined][] = [[0, undefined], [0, SIDES], [1, undefined], [1, MOVING], [1, HANDOVER]]
    const before = views.map(([s, shown]) => everyValue(engine, s, shown))
    reverseOrder(engine)
    views.forEach(([s, shown], i) => expect(everyValue(engine, s, shown), `stimulus ${s} ${shown ? [...shown] : 'all'}`).toEqual(before[i]))
  })

  it('changes no value of any metric on the demo study when the AOI order is reversed', async () => {
    const file = new File([await readFile(resolve(__dirname, '../static/data/demo.json'))], 'demo.json')
    const { engine } = await ingest([file])
    const stimuli = engine.metadata?.stimuli.partIds ?? 0
    expect(stimuli).toBeGreaterThan(0)
    const before = Array.from({ length: stimuli }, (_, s) => everyValue(engine, s))
    reverseOrder(engine)
    for (let s = 0; s < stimuli; s++) expect(everyValue(engine, s), `stimulus ${s}`).toEqual(before[s])
  }, 120_000)
})

describe('one rule per number', () => {
  it('a drawn AOI joined into one counted from the export adds nothing to it', () => {
    const engine = load()
    const mark = new Set(['Mark'])
    const before = byName(engine, 'absoluteTime', 0, 1, mark)
    expect(before.Mark).toBe(0)
    joinAois(engine, ['Right'], 'Mark')
    expect(engine.metadata?.aois.list.find(e => e.name === 'Mark')?.countBy).toBe('given')
    expect(byName(engine, 'absoluteTime', 0, 1, mark)).toEqual(before)
  })

  it('an AOI counted from the export joined into a drawn one adds nothing to it', () => {
    const engine = load()
    const left = new Set(['Left'])
    const before = byName(engine, 'absoluteTime', 0, 0, left)
    // The export would add the 200 ms marked fixation with no point.
    expect(before.Left).toBe(100)
    joinAois(engine, ['Mark'], 'Left')
    expect(engine.metadata?.aois.list.find(e => e.name === 'Left')?.countBy).toBe('outline')
    expect(byName(engine, 'absoluteTime', 0, 0, left)).toEqual(before)
  })
})
