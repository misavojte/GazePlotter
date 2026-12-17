/**
 * The AOI overlap rule (design-notes/audit-2026-12-06/overlap-decision.md):
 * RowHits pairs and label on exact Float64 inputs, the per-stimulus overlap
 * pass on real fixtures, the partition predicate and the refusal text.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { CellBlock } from '$lib/data/hits/cellBlock'
import { itemSlotsOf, RowHits, type ItemSlots } from '$lib/data/hits/rowHits'
import { ingest } from '$lib/data/ingest/ingest'
import { getAois } from '$lib/data/engine'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { aoiOverlaps, buildAoiSlots, unmetNeed } from '$lib/metrics/core/aoiSlots'
import { listMetrics } from '$lib/metrics/core/defineMetric'
import { createMetricInstance } from '$lib/metrics/instances'
import { instanceNeeds, type PlotMetricContract } from '$lib/metrics'
import { resolveMetric } from '$lib/plots/shared/metricResolver'
import { refusalPlaceholder } from '$lib/plots/shared/refusalPlaceholder'
import { getTransitionMatrixData } from '$lib/plots/transition-matrix/core/transformer'
import { planAoi } from '$lib/data/aois/plan'
import { makeMultiParticipantEngine, testInstance } from './helpers/testEngine'
import { joinAois } from './helpers/aoiTable'

/** One hit entry: whole when `t0` is omitted. */
type Entry = { item: number; t0?: number; t1?: number }

/** A one-row block holding `entries`. */
function block(entries: Entry[]): CellBlock {
  const n = entries.length
  return {
    rowOffsets: new Uint32Array([0, n]),
    entryItem: Uint32Array.from(entries, e => e.item),
    entryT0: Float64Array.from(entries, e => e.t0 ?? Number.NaN),
    entryT1: Float64Array.from(entries, e => e.t1 ?? Number.NaN),
    state: null,
  }
}

/** Item i counts in slot primary[i]; `keptIn[slot]` adds the categories keeping it. */
const slotsOf = (primary: number[], keptIn: number[][] | null = null): ItemSlots => itemSlotsOf(Int32Array.from(primary), keptIn)

function read(entries: Entry[], map: ItemSlots, u0: number, u1: number): RowHits {
  const rh = new RowHits()
  rh.resolve(block(entries), 0, map, u0, u1, u0, u1)
  return rh
}

const msOf = (rh: RowHits, slot: number) => rh.ms[rh.slots.indexOf(slot)]

describe('RowHits pairs and label', () => {
  // Two items, A (slot 0) and B (slot 1).
  const AB = slotsOf([0, 1])

  it('two marks of one AOI: one slot, the union of time, no pair', () => {
    const rh = read([{ item: 0, t0: 10.1, t1: 40.3 }, { item: 1, t0: 30.2, t1: 70.7 }], slotsOf([0, 0]), 0, 100)
    expect(rh.count).toBe(1)
    expect(rh.ms[0]).toBe(70.7 - 10.1)
    expect(rh.pairs).toEqual([])
    expect(rh.label).toBe(0)
  })

  it('two whole marks of one AOI: one slot, no pair', () => {
    const rh = read([{ item: 0 }, { item: 1 }], slotsOf([0, 0]), 0, 100)
    expect(rh.count).toBe(1)
    expect(rh.pairs).toEqual([])
    expect(rh.label).toBe(0)
  })

  it('an exact split on fractional times is not overlap; the longer piece is the label', () => {
    const t0 = 1000.1234567
    const t1 = 1033.4567891
    const t2 = 1100.9876543
    const rh = read([{ item: 0, t0, t1 }, { item: 1, t0: t1, t1: t2 }], AB, t0, t2)
    expect(rh.pairs).toEqual([])
    expect(rh.label).toBe(1)
  })

  it('a split into equal pieces goes to the piece that starts first, whatever the slot or entry order', () => {
    const [t0, t1, t2] = [0.5, 50.75, 101]
    expect(read([{ item: 0, t0, t1 }, { item: 1, t0: t1, t1: t2 }], AB, t0, t2).label).toBe(0)
    expect(read([{ item: 1, t0: t1, t1: t2 }, { item: 0, t0, t1 }], AB, t0, t2).label).toBe(0)
    // Slot numbers swapped: the earlier piece is now slot 1.
    expect(read([{ item: 1, t0, t1 }, { item: 0, t0: t1, t1: t2 }], AB, t0, t2).label).toBe(1)
    expect(read([{ item: 0, t0: t1, t1: t2 }, { item: 1, t0, t1 }], AB, t0, t2).label).toBe(1)
  })

  it('swapping the slot numbers of A and B changes no label', () => {
    const BA = slotsOf([1, 0])
    const cases: Entry[][] = [
      [{ item: 0, t0: 0, t1: 60 }, { item: 1, t0: 60, t1: 100 }],
      [{ item: 0, t0: 0, t1: 40 }, { item: 1, t0: 40, t1: 100 }],
      [{ item: 0, t0: 0, t1: 50 }, { item: 1, t0: 50, t1: 100 }],
      [{ item: 1, t0: 0, t1: 50 }, { item: 0, t0: 50, t1: 100 }],
    ]
    for (const entries of cases) {
      const ab = read(entries, AB, 0, 100).label
      const ba = read(entries, BA, 0, 100).label
      // Item i is slot i under AB and slot 1 - i under BA: the label names the same item.
      expect(ab).toBeGreaterThanOrEqual(0)
      expect(1 - ba).toBe(ab)
    }
  })

  it('a whole A and a whole B pair', () => {
    const rh = read([{ item: 1 }, { item: 0 }], AB, 0, 100)
    expect(rh.pairs).toEqual([0, 1])
  })

  it('a whole A and a partial B pair', () => {
    const rh = read([{ item: 0 }, { item: 1, t0: 99.999, t1: 100 }], AB, 0, 100)
    expect(rh.pairs).toEqual([0, 1])
  })

  it('partials that intersect by one microsecond pair', () => {
    const rh = read([{ item: 0, t0: 0, t1: 50.001 }, { item: 1, t0: 50, t1: 100 }], AB, 0, 100)
    expect(rh.pairs).toEqual([0, 1])
  })

  it('a kept part counts in its category too, which is a pair', () => {
    // Slot 0 is a category keeping slot 1.
    const kept = slotsOf([1], [[], [0]])
    expect(read([{ item: 0 }], kept, 0, 100).pairs).toEqual([0, 1])
    expect(read([{ item: 0, t0: 20, t1: 30 }], kept, 0, 100).pairs).toEqual([0, 1])
  })

  it('a split beside a true overlap names only the overlapping pair', () => {
    // A then B abut; C overlaps B only.
    const rh = read([{ item: 0, t0: 0, t1: 40 }, { item: 1, t0: 40, t1: 100 }, { item: 2, t0: 70, t1: 90 }], slotsOf([0, 1, 2]), 0, 100)
    expect(rh.pairs).toEqual([1, 2])
  })

  it('No AOI is the label only when strictly longer', () => {
    const A = slotsOf([0])
    const short = read([{ item: 0, t0: 0, t1: 10 }], A, 0, 100)
    expect(short.restMs).toBe(90)
    expect(short.label).toBe(-1)
    const even = read([{ item: 0, t0: 0, t1: 50 }], A, 0, 100)
    expect(msOf(even, 0)).toBe(50)
    expect(even.restMs).toBe(50)
    expect(even.label).toBe(0)
  })
})

/** The contract of the transition matrix. */
const PAIR_MATRIX = { outputShape: 'aoi-pair-matrix', windowing: 'forbidden', crossParticipant: 'reduce' } as const satisfies PlotMetricContract

describe('instanceNeeds', () => {
  it('lists partition exactly for the transition, rqa-aoi and scanpath categories', () => {
    const expected: Record<string, boolean> = {
      binary: false,
      counts: false,
      duration: false,
      events: false,
      'eye-movement': false,
      spatial: false,
      ttf: false,
      transition: true,
      'rqa-aoi': true,
      scanpath: true,
    }
    const seen = new Set<string>()
    for (const metric of listMetrics()) {
      const inst = createMetricInstance({ baseId: metric.meta.id })
      if (!inst) continue
      seen.add(metric.meta.category)
      expect(instanceNeeds(inst).includes('partition'), metric.meta.id).toBe(expected[metric.meta.category])
    }
    // A new category must be placed in this matrix on purpose.
    expect([...seen].sort()).toEqual(Object.keys(expected).sort())
  })
})

const staticFile = async (name: string) => new File([await readFile(resolve(__dirname, '../static/data', name))], name)
const PROMPTS = { prompts: { 'begaze-eye': 'right' } }

/** The overlaps of a shown set as "A & B" (in list order) to fixations, most first. */
function namedOverlaps(engine: DataEngine, stimulus: number, selection: number | undefined): [string, number][] {
  const slots = buildAoiSlots(engine, stimulus, selection)
  if (!slots) throw new Error('no slots')
  const names = getAois(engine, stimulus, selection).map(a => a.name)
  const o = aoiOverlaps(slots)
  const out: [string, number][] = []
  for (let i = 0; i < o.length; i += 3) out.push([`${names[o[i]]} & ${names[o[i + 1]]}`, o[i + 2]])
  return out
}

/** The item ids of the stimuli, by name. */
function stimuliByName(engine: DataEngine): Map<string, number> {
  const meta = engine.metadata
  const cells = engine.cells
  if (!meta || !cells) throw new Error('no dataset')
  const out = new Map<string, number>()
  for (let s = 0; s < meta.stimuli.partIds; s++) if (cells.stimulusOf(s) === s) out.set(meta.stimuli.itemName[s], s)
  return out
}

describe('the overlap pass on real fixtures', () => {
  let etvis: DataEngine
  let etvis26: DataEngine
  beforeAll(async () => {
    etvis = (await ingest([await staticFile('etvis.json')], PROMPTS)).engine
    etvis26 = (await ingest([await staticFile('etvis26.json')], PROMPTS)).engine
  }, 60_000)

  it('etvis: Legend and Visualization share 6 fixations on Task5, no other stimulus overlaps', () => {
    for (const [name, s] of stimuliByName(etvis)) {
      expect(namedOverlaps(etvis, s, undefined), name).toEqual(name === 'Task5' ? [['Legend & Visualization', 6]] : [])
    }
  })

  it('etvis26: every AOI shown gives the seven pairs of the fact check', () => {
    const [s] = [...stimuliByName(etvis26).values()]
    const pairs = namedOverlaps(etvis26, s, undefined)
    const key = (p: string) => p.split(' & ').sort().join(' & ')
    expect(pairs.map(([p, n]) => [key(p), n])).toEqual([
      ['All & Target', 266],
      ['All & L Bright.', 179],
      ['All & L Target', 99],
      ['All & L Darker', 62],
      ['All & Darkest', 16],
      ['All & Brightest', 13],
      ['L Darker & L Target', 2],
    ])
  })

  it('etvis26: the migrated selection still overlaps on L Darker and L Target, 2', () => {
    const [s] = [...stimuliByName(etvis26).values()]
    const selection = etvis26.metadata?.aois.selections?.find(x => x.name === 'Migrated visibility')
    expect(selection).toBeDefined()
    const pairs = namedOverlaps(etvis26, s, selection?.id)
    expect(pairs.map(([p, n]) => [p.split(' & ').sort().join(' & '), n])).toEqual([['L Darker & L Target', 2]])
  })

  it('an AOI kept in another pairs with it on each of its fixations: the pass passes over no such row', () => {
    const task1 = stimuliByName(etvis).get('Task1') ?? -1
    const slots = buildAoiSlots(etvis, task1, undefined)
    if (!slots) throw new Error('no slots')
    expect(aoiOverlaps(slots)).toHaveLength(0)
    // Every item of slot 0 also counts in slot 1, as an AOI keeping it does: one hit entry, two slots.
    const { start, slots: of } = slots.itemToSlot
    const lists = Array.from({ length: start.length - 1 }, (_, i) => {
      const list = Array.from(of.subarray(start[i], start[i + 1]))
      return list.includes(0) && !list.includes(1) ? [...list, 1] : list
    })
    const itemToSlot: ItemSlots = {
      start: Uint32Array.from([0, ...lists.map((_, i) => lists.slice(0, i + 1).flat().length)]),
      slots: Int32Array.from(lists.flat()),
      judgesPoints: slots.itemToSlot.judgesPoints,
    }
    // An id of no AOI gives the remapped set a key of its own.
    const kept = { ...slots, itemToSlot, aoiLookup: new Map([...slots.aoiLookup, [-1, slots.aoiLookup.size]]) }
    // The oracle: every row read, nothing passed over.
    const counts = new Map<string, number>()
    const rh = new RowHits()
    const { cells, hits } = slots
    for (const p of cells.participantItems) {
      const b = hits.block(task1, p)
      if (!b) continue
      const r0 = cells.rowStart(task1, p)
      const { startIndex, endIndex } = cells.fixationRange(task1, p)
      for (let f = startIndex; f < endIndex; f++) {
        const row = cells.fixationIndex[f]
        rh.resolve(b, row - r0, itemToSlot, cells.startMs[row], cells.endMs[row], cells.startMs[row], cells.endMs[row])
        for (let k = 0; k < rh.pairs.length; k += 2) {
          const key = `${rh.pairs[k]}-${rh.pairs[k + 1]}`
          counts.set(key, (counts.get(key) ?? 0) + 1)
        }
      }
    }
    expect(counts.get('0-1')).toBeGreaterThan(0)
    const o = aoiOverlaps(kept)
    const got = new Map<string, number>()
    for (let i = 0; i < o.length; i += 3) got.set(`${o[i]}-${o[i + 1]}`, o[i + 2])
    expect(got).toEqual(counts)
  })

  it('the overlaps are computed once per stimulus and shown set, and survive a new AOI list of the same AOIs', () => {
    const [s] = [...stimuliByName(etvis26).values()]
    const slots = buildAoiSlots(etvis26, s, undefined)
    if (!slots) throw new Error('no slots')
    const first = aoiOverlaps(slots)
    expect(aoiOverlaps(slots)).toBe(first)
    // A colour or name edit renews the AOI list (and so the slots): the same AOIs keep their answer.
    expect(aoiOverlaps({ ...slots, aoiLookup: new Map(slots.aoiLookup) })).toBe(first)
  })

  it('a transition metric resolves, and is refused on an overlapping set and passed on a partition', () => {
    const transition = listMetrics().find(m => m.meta.category === 'transition')
    const inst = transition && createMetricInstance({ baseId: transition.meta.id, id: 'overlap-test' })
    if (!inst) throw new Error('no transition metric')
    const resolved = resolveMetric({
      engine: { metadata: { metricInstances: [inst] }, studyBits: etvis.studyBits },
      id: inst.id,
      contract: PAIR_MATRIX,
    })
    if (!resolved.ok) throw new Error('the transition metric does not resolve')
    const stimuli = stimuliByName(etvis)
    const refused = unmetNeed(etvis, resolved.instance, stimuli.get('Task5') ?? -1)
    expect(refused?.need === 'partition' ? Array.from(refused.overlaps).slice(2) : null).toEqual([6])
    expect(unmetNeed(etvis, resolved.instance, stimuli.get('Task1') ?? -1)).toBeNull()
  })

  it('the refusal names the pair and one step', () => {
    const task5 = stimuliByName(etvis).get('Task5') ?? -1
    const slots = buildAoiSlots(etvis, task5, undefined)
    if (!slots) throw new Error('no slots')
    const names = getAois(etvis, task5).map(a => a.name)
    const [a, b] = Array.from(aoiOverlaps(slots)).map(i => names[i])
    expect(refusalPlaceholder({ engine: etvis, stimulusId: task5, aoiSelectionId: undefined, refusal: { need: 'partition', overlaps: aoiOverlaps(slots) }, step: null })).toEqual({
      message: `${a} and ${b} share 6 fixations. This plot needs one AOI per fixation.`,
      steps: ['Show them in separate plots with a selection'],
    })
    expect([a, b].sort()).toEqual(['Legend', 'Visualization'])

    const [s] = [...stimuliByName(etvis26).values()]
    const all = buildAoiSlots(etvis26, s, undefined)
    if (!all) throw new Error('no slots')
    const content = refusalPlaceholder({
      engine: etvis26,
      stimulusId: s,
      aoiSelectionId: undefined,
      refusal: { need: 'partition', overlaps: aoiOverlaps(all) },
      step: 'Switch Layout to Ridgeline or Heatmap',
    })
    expect(typeof content === 'string' ? content : content.message).toBe(
      // Pairs are named in the AOI list order, where All comes last on this stimulus.
      'Target and All share 266 fixations, as do 6 more pairs. This plot needs one AOI per fixation.'
    )
    expect(typeof content === 'string' ? [] : content.steps).toEqual(['Switch Layout to Ridgeline or Heatmap'])
  })

  it('with several pairs, the step is the same: separate plots with a selection', () => {
    const [s] = [...stimuliByName(etvis26).values()]
    const all = buildAoiSlots(etvis26, s, undefined)
    if (!all) throw new Error('no slots')
    const content = refusalPlaceholder({ engine: etvis26, stimulusId: s, aoiSelectionId: undefined, refusal: { need: 'partition', overlaps: aoiOverlaps(all) }, step: null })
    expect(typeof content === 'string' ? [] : content.steps).toEqual([
      'Show them in separate plots with a selection',
    ])
  })
})

describe('the overlap pass on a study that changes', () => {
  const STIM = 1
  // AOI 1 and AOI 2 share one fixation of each participant; P1 is outside the plot's participant selection.
  const studyOf = () =>
    makeMultiParticipantEngine([[[0, 100, 0, 1, 2], [100, 200, 0, 1]], [[0, 100, 0, 1, 2]]], {
      participantsSelections: [{ id: 1, name: 'Only P0', members: [0] }],
    })
  const overlapsOf = (engine: DataEngine) => {
    const slots = buildAoiSlots(engine, STIM)
    if (!slots) throw new Error('no slots')
    return aoiOverlaps(slots)
  }

  it('counts every participant, whatever the plot filters', () => {
    const engine = studyOf()
    expect(Array.from(overlapsOf(engine))).toEqual([0, 1, 2])
    const inst = testInstance('transitionCount', { kind: 'identity-aoi-pair-matrix' }, { id: 'tc' })
    engine.metadata?.metricInstances.push(inst)
    // The plot shows only P0, yet the refusal counts P1's shared fixation too.
    const data = getTransitionMatrixData(engine, STIM, { participantSelectionId: 1 }, inst.id)
    const refusal = data.refusal
    expect(typeof refusal === 'object' ? refusal.message : refusal).toBe('AOI 1 and AOI 2 share 2 fixations. This plot needs one AOI per fixation.')
  })

  it('a colour edit keeps the answer without a new pass; a Join recomputes it', () => {
    const engine = studyOf()
    const cells = engine.cells
    const meta = engine.metadata
    if (!cells || !meta) throw new Error('no data')
    const first = overlapsOf(engine)
    const spy = vi.spyOn(cells, 'fixationRange')
    const aoi = meta.aois.list[0]
    engine.applyAoiEdit(planAoi(meta, [{ type: 'aoi.put', put: [{ name: aoi.name, color: '#ff00ff', countBy: aoi.countBy }], remove: [] }]).edit)
    expect(overlapsOf(engine)).toBe(first)
    expect(spy).not.toHaveBeenCalled()

    // Joined, the two marks are one AOI: one AOI held twice is not overlap.
    joinAois(engine, ['AOI 2'], 'AOI 1')
    expect(Array.from(overlapsOf(engine))).toEqual([])
  })
})
