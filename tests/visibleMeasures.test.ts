/**
 * Time to first fixation "From when the AOI is visible" and Visible time
 * (design-notes/audit-2026-12-06/interval-measures-decision.md, sections 3
 * and 4, with the owner's answers): visibility of a drawn outline is outside
 * its hidden spans, an outline is present before its first key, a still
 * picture shows every AOI for the whole trial, and a part counted from a file
 * on a video has unknown visibility, which the one per-stimulus gate refuses.
 */
import { describe, expect, it } from 'vitest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getAois, stimulusMedium } from '$lib/data/engine'
import { EventStore } from '$lib/data/events/store'
import { trackOf } from '$lib/data/aois/outlines'
import type { DataType } from '$lib/data/types'
import { query } from '$lib/metrics'
import { aoiVisibility, buildAoiSlots, refusalMessage, unmetNeed } from '$lib/metrics/core/aoiSlots'
import { getRecipe } from '$lib/metrics/core/defineMetric'
import { recipeSupports } from '$lib/metrics/core/validation'
import { instanceNeeds } from '$lib/metrics/filters'
import { createMetricInstance, formatParamReadout, type MetricInstance } from '$lib/metrics/instances'
import { parseMetric } from '$lib/data/analysis/metricWords'
import { tokens } from '$lib/data/analysis/words'
import { metricDetail } from '$lib/data/analysis'
import { makeDataType } from './helpers/dataTypeFixtures'
import { tableOfNames, tableOfRows } from './helpers/libraryTables'
import { aoisFromRows } from './helpers/aoiTable'
import { evidenceOf } from './helpers/evidenceFixtures'
import { box, key } from './helpers/outlines'
import { mediaTable } from './helpers/media'
import { transformDataToScarfPlot } from '$lib/plots/scarf/core/transformer'
import { eventRangeText, resolveRange, type TimeRange } from '$lib/data/engine/timeRange'
import { boundSourceValue, rangeSources, sourceOf, timeAxisQuantity } from '$lib/plots/shared/timeRange'
import { cliRange, cliRangeText, resolveScope } from '../src/cli/query'
import type { Values } from '../src/cli/options'
import { wholeRecording } from '../src/lib/data/engine/timeRange'

const SECOND_US = 1e6
const FIXATION = 0
const SACCADE = 1

// A 20 s screen video (stimulus 0) on a 100 x 100 medium, and a still picture
// (stimulus 1). On the video: Logo (left half) hidden for its first 12 s,
// Banner (right half) likewise, Late (the whole frame) with its only key at
// 12 s and nothing hidden, File counted from the export's marks, and Both, a
// category keeping File and Logo. On the picture: Pic, from the export.
const video = mediaTable([{ stimulus: 0, kind: 'video', name: 'screen.mp4', width: 100, height: 100, frameUs: 10000, lengthUs: 20 * SECOND_US }])
const HIDDEN_TO_12S = [0, 12 * SECOND_US]

/** `fileOutline`: File also has an outline from an AOI file, shown from 5 s, while it still counts the export's marks. */
function dataset(fileOutline = false): DataType {
  const evidence = evidenceOf(
    [
      [
        // P0: a fixation on Late (and File's mark), one in progress when Banner appears, one on Logo, then a saccade.
        [[1000, 1200, FIXATION, 0], [11900, 12300, FIXATION], [14000, 14500, FIXATION], [16000, 16500, SACCADE]],
        // P1: recorded, no fixation.
        [[0, 15000, SACCADE]],
      ],
      [[[500, 900, FIXATION, 0]], [[100, 300, FIXATION, 0]]],
    ],
    [
      [[[60, 50], [75, 50], [25, 50], null], [null]],
      [[[50, 50]], [[50, 50]]],
    ]
  )
  return makeDataType([], {
    stimuli: tableOfRows([['Screen', 'Screen'], ['Picture', 'Picture']]),
    participants: tableOfRows([['P0', 'P0'], ['P1', 'P1']]),
    categories: tableOfNames(['Fixation', 'Saccade'], ['#000000', '#111111']),
    ...aoisFromRows([[['File', 'File', '#0000ff']], [['Pic', 'Pic', '#00ff00']]], [], evidence, {
      catalog: [
        { name: 'File', color: '#0000ff', countBy: 'given' },
        { name: 'Pic', color: '#00ff00', countBy: 'given' },
        { name: 'Logo', color: '#ff0000', countBy: 'outline' },
        { name: 'Banner', color: '#ff8800', countBy: 'outline' },
        { name: 'Late', color: '#8800ff', countBy: 'outline' },
        { name: 'Both', color: '#888888', countBy: 'given', keeps: ['File', 'Logo'] },
      ],
      outlines: {
        0: {
          Logo: [trackOf([key(null, box(25, 50, 50, 100))], HIDDEN_TO_12S)],
          Banner: [trackOf([key(null, box(75, 50, 50, 100))], HIDDEN_TO_12S)],
          Late: [trackOf([key(12 * SECOND_US, box(50, 50, 100, 100))])],
          ...(fileOutline ? { File: [trackOf([key(null, box(50, 50, 100, 100))], [0, 5 * SECOND_US])] } : {}),
        },
      },
    }),
    events: EventStore.empty(),
    media: video,
  })
}

function load(fileOutline = false): DataEngine {
  const engine = new DataEngine()
  engine.loadDataset(dataset(fileOutline))
  return engine
}

const instance = (baseId: string, params: Record<string, unknown> = {}): MetricInstance => {
  const inst = createMetricInstance({ baseId, params, id: `${baseId}-${JSON.stringify(params)}` })
  if (!inst) throw new Error(baseId)
  return inst
}

const ttff = instance('timeToFirstFixation')
const ttffVisible = instance('timeToFirstFixation', { fromVisible: true })
const visibleTime = instance('visibleTime')
const drawn = new Set(['Logo', 'Banner', 'Late'])

/** Per shown AOI name, the participant's value on the stimulus (null: none). */
function byName(engine: DataEngine, inst: MetricInstance, stimulusId: number, participantId: number, narrowing?: Set<string>): Record<string, number | null> {
  const r = query(inst, { engine, stimulusId, participantId, spans: wholeRecording(), aoiSelectionId: narrowing })
  if (r.shape !== 'aoi-vector') throw new Error(`unexpected ${r.shape}`)
  const out: Record<string, number | null> = {}
  getAois(engine, stimulusId, narrowing).forEach((a, i) => (out[a.name] = Number.isFinite(r.values[i]) ? r.values[i] : null))
  return out
}

describe('the TTFF switch, From when the AOI is visible', () => {
  it('is off by default, stored only when on, and shows its chip only when on', () => {
    expect(ttff.params).toEqual({})
    expect(formatParamReadout(ttff)).toEqual([])
    expect(ttffVisible.params).toEqual({ fromVisible: true })
    expect(formatParamReadout(ttffVisible)).toEqual(['from AOI visible'])
    expect(instanceNeeds(ttff)).toEqual([])
    expect(instanceNeeds(ttffVisible)).toEqual(['known-visibility'])
  })

  it('on a still picture gives the same TTFF as off, and is never refused there', () => {
    const engine = load()
    for (const p of [0, 1]) expect(byName(engine, ttffVisible, 1, p)).toEqual(byName(engine, ttff, 1, p))
    expect(byName(engine, ttff, 1, 0)).toEqual({ Pic: 500 })
    expect(unmetNeed(engine, ttffVisible, 1)).toBeNull()
    expect(unmetNeed(engine, visibleTime, 1)).toBeNull()
  })

  it('counts each drawn AOI from when it first became visible', () => {
    const engine = load()
    expect(byName(engine, ttff, 0, 0, drawn)).toEqual({ Logo: 14000, Banner: 11900, Late: 1000 })
    // Logo is hidden 0 to 12 s, so its clock starts at 12 s; Banner's fixation
    // was already on it when it appeared, so 0; Late is visible from 0.
    expect(byName(engine, ttffVisible, 0, 0, drawn)).toEqual({ Logo: 2000, Banner: 0, Late: 1000 })
  })

  it('starts the clock of an AOI hidden 0 to 12 s at 12 s, and of an outline first keyed at 12 s at 0', () => {
    const engine = load()
    const slots = buildAoiSlots(engine, 0, drawn)
    if (!slots) throw new Error('no slots')
    const medium = stimulusMedium(engine, 0)?.medium
    if (medium === undefined) throw new Error('no medium')
    const { spans, unknown } = aoiVisibility(slots, medium)
    const names = getAois(engine, 0, drawn).map(a => a.name)
    const of = (name: string) => {
      const a = names.indexOf(name)
      return Array.from(spans.ms.subarray(spans.offsets[a], spans.offsets[a + 1]))
    }
    expect(unknown.length).toBe(0)
    expect(of('Logo')).toEqual([12000, 20000])
    expect(of('Late')).toEqual([0, 20000])
  })

  it('refuses the extremes across AOIs while on', () => {
    const recipe = getRecipe('timeToFirstFixation')
    if (!recipe) throw new Error('no TTFF')
    const first = { kind: 'aggregate-aoi', reducer: 'min' } as const
    expect(recipeSupports(recipe, first)).toBe(true)
    expect(recipeSupports(recipe, first, { fromVisible: true })).not.toBe(true)
    const parse = (line: string) => parseMetric(tokens(line).slice(1))
    expect(parse('metric t = timeToFirstFixation of lowest aoi')).not.toHaveProperty('error')
    expect(parse('metric t = timeToFirstFixation fromVisible=true of lowest aoi')).toHaveProperty('error')
    expect(parse('metric t = timeToFirstFixation fromVisible=true')).not.toHaveProperty('error')
  })
})

describe('Visible time', () => {
  it('is how long each AOI was visible while the participant was recorded, also without fixations', () => {
    const engine = load()
    // P0 is recorded to 16.5 s, P1 to 15 s.
    expect(byName(engine, visibleTime, 0, 0, drawn)).toEqual({ Logo: 4500, Banner: 4500, Late: 16500 })
    expect(byName(engine, visibleTime, 0, 1, drawn)).toEqual({ Logo: 3000, Banner: 3000, Late: 15000 })
  })

  it('equals Trial duration on a still picture', () => {
    const engine = load()
    const trial = instance('trialDuration')
    for (const p of [0, 1]) {
      const r = query(trial, { engine, stimulusId: 1, participantId: p, spans: wholeRecording() })
      expect(byName(engine, visibleTime, 1, p).Pic).toBe(r.shape === 'scalar' ? r.value : NaN)
    }
  })

  it('is not a starter and is never windowed', () => {
    expect(createMetricInstance({ baseId: 'visibleTime' })?.params).toEqual({})
    expect(getRecipe('visibleTime')?.supportsWindowing).toBe(false)
    expect(metricDetail('visibleTime')?.needs).toEqual(['known-visibility'])
    expect(metricDetail('timeToFirstFixation')?.params[0]).toMatchObject({ id: 'fromVisible', default: false, whenTrue: { needs: ['known-visibility'] } })
  })
})

describe('visibility from an AOI file', () => {
  it('an AOI counting the export marks takes its shown time from its outlines there', () => {
    const engine = load(true)
    const slots = buildAoiSlots(engine, 0)
    const medium = stimulusMedium(engine, 0)?.medium
    if (!slots || medium === undefined) throw new Error('no slots')
    const { spans, unknown } = aoiVisibility(slots, medium)
    const a = getAois(engine, 0).findIndex(x => x.name === 'File')
    expect(Array.from(unknown)).not.toContain(a)
    expect(Array.from(spans.ms.subarray(spans.offsets[a], spans.offsets[a + 1]))).toEqual([5000, 20000])
  })

  it('an AOI keeping it is known once it has outlines, and unknown without them', () => {
    const both = new Set(['Both', 'Logo'])
    expect(unmetNeed(load(false), visibleTime, 0, both)).not.toBeNull()
    const engine = load(true)
    expect(unmetNeed(engine, visibleTime, 0, both)).toBeNull()
    const slots = buildAoiSlots(engine, 0, both)
    const medium = stimulusMedium(engine, 0)?.medium
    if (!slots || medium === undefined) throw new Error('no slots')
    const { spans } = aoiVisibility(slots, medium)
    const a = getAois(engine, 0, both).findIndex(x => x.name === 'Both')
    // File's outlines from 5 s, Logo's from 12 s: Both shows from 5 s.
    expect(Array.from(spans.ms.subarray(spans.offsets[a], spans.offsets[a + 1]))).toEqual([5000, 20000])
  })
})

describe('the Scarf rows of when each AOI is shown', () => {
  it('draws a Shown row for each AOI hidden for part of the video, none for one shown throughout or one nobody can say', () => {
    const engine = load()
    const data = transformDataToScarfPlot(engine, 0, [0, 1], { stimulusId: 0, timeline: 'absolute' })
    expect(data.stylingAndLegend.shown.map(s => s.name)).toEqual(['Logo', 'Banner'])
    expect(data.legendData.groups.map(g => g.title)).toContain('Shown')
    expect(data.isOverlay).toBe(true)
    // Each participant's Logo strip starts at 12 s, on their own row's scale.
    const base = data.stylingAndLegend.aoi.length + data.stylingAndLegend.category.length + data.stylingAndLegend.event.length
    const logo = data.visualEventBuckets[base]
    expect(logo.length).toBe(2 * 5)
    expect(Array.from({ length: 2 }, (_, i) => logo[i * 5 + 1]).sort()).toEqual([0, 1])
  })

  it('has no Shown rows on the ordinal timeline, which has no time', () => {
    const data = transformDataToScarfPlot(load(), 0, [0, 1], { stimulusId: 0, timeline: 'ordinal' })
    expect(data.stylingAndLegend.shown).toEqual([])
  })
})

describe('a time range while an AOI is shown', () => {
  const whileShown = (name: string): TimeRange => ({ startEvent: name, startShown: true, endEvent: name, endShown: true, endPoint: 'end' })

  it('offers each AOI hidden for part of the video as a source, never one shown throughout', () => {
    const r = rangeSources(load(), [0])
    expect(r.options.map(o => o.label)).toEqual(['Time', 'Logo shown', 'Banner shown'])
    expect(r).toMatchObject({ hasAnchors: true, note: null })
    expect(sourceOf(r.options[1].value)).toEqual({ name: 'Logo', shown: true, endOf: false })
  })

  it("is each participant's own shown span, cut to their recording", () => {
    const engine = load()
    // Logo shows from 12 s to the video's end (20 s); P0's last record ends at 16.5 s.
    expect(resolveRange(engine, 0, 0, whileShown('Logo'))).toMatchObject({ ok: true, spans: Float64Array.of(12000, 16500) })
    expect(resolveRange(engine, 0, 1, whileShown('Logo'))).toMatchObject({ ok: true, spans: Float64Array.of(12000, 15000) })
    // On a picture an AOI shows the whole trial.
    expect(resolveRange(engine, 1, 0, whileShown('Pic'))).toMatchObject({ ok: true, spans: Float64Array.of(0, 900) })
  })

  it('names the AOI as shown, and never reads an event of that name', () => {
    const engine = load()
    expect(resolveRange(engine, 0, 0, { startEvent: 'Nope', startShown: true })).toEqual({ ok: false, reason: 'no Nope shown' })
    expect(resolveRange(engine, 0, 0, { startEvent: 'Logo' })).toEqual({ ok: false, reason: 'no Logo' })
    expect(eventRangeText(whileShown('Logo'))).toBe('t ∈ 1st Logo shown')
    expect(eventRangeText({ startEvent: 'Logo', startShown: true, startPoint: 'end' })).toBe('t ≥ end of Logo shown')
    expect(timeAxisQuantity({ timelineStartEvent: 'Logo', timelineStartShown: true })).toBe('Time from Logo shown / ms')
    // An event and an AOI of one name are two sources: no "during" across them.
    expect(boundSourceValue({ ...whileShown('Logo'), endShown: undefined }, 'end')).toBe('Logo')
    expect(sourceOf(boundSourceValue(whileShown('Logo'), 'end'))).toEqual({ name: 'Logo', shown: true, endOf: true })
  })

  it('is named on the command line as the codebook names it', () => {
    const io = { stdout: () => {}, stderr: () => {} }
    const scope = (start: string, end?: string) => {
      const unmatched: string[] = []
      const values = { start, during: [], ...(end ? { end } : {}) } as Partial<Values> as Values
      return { unmatched, ...resolveScope(load(), values, cliRange(values, io), unmatched) }
    }
    const during = scope('Logo shown', 'Logo shown:end')
    expect(during.unmatched).toEqual([])
    expect(during.ranges).toMatchObject([{ startEvent: 'Logo', startShown: true, endEvent: 'Logo', endShown: true, endPoint: 'end' }])
    expect(cliRangeText(during.ranges[0])).toBe('t ∈ 1st Logo shown')
    // Late shows throughout: nothing to count from, and the names that are offered.
    expect(scope('Late shown').unmatched).toEqual([expect.stringMatching(/^--start: no event Late shown\..*Logo shown/)])
  })
})

describe('the one per-stimulus gate, for visibility', () => {
  it('refuses a video AOI counted from the file, naming it', () => {
    const engine = load()
    const only = new Set(['File'])
    for (const inst of [ttffVisible, visibleTime]) {
      const refusal = unmetNeed(engine, inst, 0, only)
      expect(refusal?.need).toBe('known-visibility')
      if (refusal) expect(refusalMessage(refusal, ['File'], null)).toBe('When File is visible on this stimulus is not known: it counts marks from a file and has no outline here. Only outlines, drawn or from an AOI file, say when an AOI is visible.')
    }
    // Off, the switch needs nothing.
    expect(unmetNeed(engine, ttff, 0, only)).toBeNull()
    // Without the file AOI, drawn outlines say when.
    expect(unmetNeed(engine, visibleTime, 0, drawn)).toBeNull()
    // Unknown is never 0: no value at all.
    expect(byName(engine, visibleTime, 0, 0, only)).toEqual({ File: null })
  })

  it('refuses an AOI that counts drawn and file parts together', () => {
    const engine = load()
    const both = new Set(['Both', 'Logo'])
    const refusal = unmetNeed(engine, visibleTime, 0, both)
    const names = getAois(engine, 0, both).map(a => a.name)
    expect(refusal?.need === 'known-visibility' ? Array.from(refusal.unknown, slot => names[slot]) : null).toEqual(['Both'])
  })
})
