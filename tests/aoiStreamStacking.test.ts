/**
 * AOI Timeline under the AOI overlap rule
 * (design-notes/audit-2026-12-06/overlap-decision.md): Stream and Distribution
 * stack only time on a partition, and refuse counts, intensive metrics and
 * overlapping shown AOIs with the Layout step. Ridgeline and Heatmap draw
 * every metric, overlap or not, with the values they always had.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { plotView } from '$lib/plots/definePlot'
import { resolve } from 'node:path'
import { makeTestEngine } from './helpers/testEngine'
import { createDefaultMetricInstances } from '$lib/metrics/instances'
import { getAoiStreamPlotData, listEntries } from '$lib/plots/aoi-stream/core/transformer'
import { prepare } from '$lib/plots/aoi-stream/core/scenePrepare'
import { aoiStreamSceneKit } from '$lib/plots/aoi-stream/core/sceneKit'
import { isRefusal } from '$lib/render/chrome/placeholder'
import { createTypesetter, openFont } from '$lib/render/text/font'
import { aoiStreamInput } from '$lib/plots/aoi-stream/core/view'
import { aoiStreamPlotDefinition } from '$lib/plots/aoi-stream/definition'
import type { AoiStreamPlotSettings } from '$lib/plots/aoi-stream/types'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { ingest } from '$lib/data/ingest/ingest'
import { highlightRef } from '$lib/data/highlightRef'

const aoi = (id: number) => highlightRef('aoi', id)

type Alignment = NonNullable<AoiStreamPlotSettings['alignment']>
const STACKED: Alignment[] = ['stream', 'distribution']
const SEPARATE: Alignment[] = ['ridgeline', 'heatmap']
const LAYOUT_STEP = 'Switch Layout to Ridgeline or Heatmap'

const run = (engine: DataEngine, metric: string, alignment: Alignment, stimulusId = STIM) =>
  getAoiStreamPlotData(engine, {
    stimulusId,
    metricInstanceIds: [`${metric}-aoi-windowed-500`],
    alignment,
    timelineMin: 0,
    timelineMax: 1000,
  })

/** First bin of each series, by label. */
const firstBin = (data: ReturnType<typeof run>) => Object.fromEntries(data.series.map(s => [s.label, s.values[0]]))

/**
 * The helper's stimulus with AOI 1 and AOI 2; rows are [start, end, category,
 * ...AOIs]. Each recording ends with No AOI to 1000 ms, so it covers both
 * 500 ms windows (a window past a recording's end is left out).
 */
const STIM = 1
const engineOf = (rows: number[][]) => makeTestEngine([[], [rows]], { metricInstances: createDefaultMetricInstances() })
// AOI 1 then AOI 2, one fixation each: a partition.
const partition = () => engineOf([[0, 100, 0, 1], [100, 300, 0, 2], [300, 1000, 0]])
// The first fixation is in AOI 1 and AOI 2 at once: they share one fixation.
const overlapping = () => engineOf([[0, 100, 0, 1, 2], [100, 300, 0, 2], [300, 1000, 0]])

describe('AOI Timeline stacking', () => {
  it.each(STACKED)('%s stacks time on a partition', alignment => {
    const dwell = run(partition(), 'absoluteTime', alignment)
    expect(dwell.refusal).toBeUndefined()
    expect(firstBin(dwell)).toEqual({ 'AOI 1': 100, 'AOI 2': 200, Outside: 200 })
    const share = run(partition(), 'relativeTime', alignment)
    expect(share.refusal).toBeUndefined()
    expect(share.series).toHaveLength(3)
  })

  it.each(STACKED)('%s refuses counts with the Layout step', alignment => {
    expect(run(partition(), 'fixationCount', alignment).refusal).toEqual({
      message: 'Fixation count does not add up across AOIs, so this layout cannot stack it.',
      steps: [LAYOUT_STEP],
    })
    const visits = run(partition(), 'visitCount', alignment)
    expect(visits.series).toEqual([])
    expect(visits.refusal).toEqual({
      message: 'Visit count does not add up across AOIs, so this layout cannot stack it.',
      steps: [LAYOUT_STEP],
    })
  })

  it.each(STACKED)('%s refuses time when shown AOIs share a fixation, naming the pair', alignment => {
    expect(run(overlapping(), 'absoluteTime', alignment).refusal).toEqual({
      message: 'AOI 1 and AOI 2 share 1 fixation. This plot needs one AOI per fixation.',
      steps: [LAYOUT_STEP],
    })
  })

  it.each(SEPARATE)('%s draws counts and overlapping AOIs, each AOI counting the fixation', alignment => {
    expect(firstBin(run(partition(), 'fixationCount', alignment))).toEqual({ 'AOI 1': 1, 'AOI 2': 1, Outside: 0 })
    const dwell = run(overlapping(), 'absoluteTime', alignment)
    expect(dwell.refusal).toBeUndefined()
    expect(firstBin(dwell)).toEqual({ 'AOI 1': 100, 'AOI 2': 300, Outside: 200 })
    expect(firstBin(run(overlapping(), 'fixationCount', alignment))).toEqual({ 'AOI 1': 1, 'AOI 2': 2, Outside: 0 })
  })

  it('paints the refusal through the kit, so exports carry it', () => {
    const settings = { ...aoiStreamPlotDefinition.getDefaultSettings({ stimulusId: STIM }), alignment: 'stream' as const }
    const input = aoiStreamInput(overlapping(), settings)
    const bytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
    const text = createTypesetter(openFont(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)))
    const d = aoiStreamSceneKit.decide(input, { width: 400, height: 300, text })
    expect(isRefusal(d) ? d.refusal : null).toEqual({ message: 'AOI 1 and AOI 2 share 1 fixation. This plot needs one AOI per fixation.', steps: [LAYOUT_STEP] })
  })
})

describe('AOI Timeline stacking on etvis', () => {
  let etvis: DataEngine
  const stimuli = new Map<string, number>()
  beforeAll(async () => {
    const name = 'etvis.json'
    const file = new File([await readFile(resolve(__dirname, '../static/data', name))], name)
    etvis = (await ingest([file], { prompts: { 'begaze-eye': 'right' } })).engine
    const meta = etvis.metadata
    const cells = etvis.cells
    if (!meta || !cells) throw new Error('no dataset')
    for (let s = 0; s < meta.stimuli.partIds; s++) if (cells.stimulusOf(s) === s) stimuli.set(meta.stimuli.itemName[s], s)
  }, 60_000)

  it('Task5: Stream and Distribution refuse dwell on Legend and Visualization, 6; Ridgeline and Heatmap draw it', () => {
    const task5 = stimuli.get('Task5') ?? -1
    for (const alignment of STACKED) {
      const refusal = run(etvis, 'absoluteTime', alignment, task5).refusal
      const message = typeof refusal === 'object' ? refusal.message : ''
      expect(message).toMatch(/^(Legend and Visualization|Visualization and Legend) share 6 fixations\. This plot needs one AOI per fixation\.$/)
      expect(typeof refusal === 'object' ? refusal.steps : null).toEqual([LAYOUT_STEP])
    }
    for (const alignment of SEPARATE) {
      const data = run(etvis, 'absoluteTime', alignment, task5)
      expect(data.refusal).toBeUndefined()
      expect(data.series.length).toBeGreaterThan(0)
    }
  })

  it('Task1: every layout draws dwell', () => {
    const task1 = stimuli.get('Task1') ?? -1
    for (const alignment of [...STACKED, ...SEPARATE]) {
      const data = run(etvis, 'absoluteTime', alignment, task1)
      expect(data.refusal).toBeUndefined()
      expect(data.series.length).toBeGreaterThan(0)
    }
  })
})

describe('AOI Timeline on a stimulus with a picture', () => {
  let demo: DataEngine
  let yarbus = -1
  beforeAll(async () => {
    const name = 'demo.gazeplotter'
    const file = new File([await readFile(resolve(__dirname, '../static/data', name))], name)
    demo = (await ingest([file], { prompts: {} })).engine
    const meta = demo.metadata
    if (!meta) throw new Error('no dataset')
    for (let s = 0; s < meta.stimuli.partIds; s++) if (meta.stimuli.itemName[s] === 'Yarbus Free viewing') yarbus = s
  }, 60_000)

  const share = (hideNoAoi: boolean) =>
    getAoiStreamPlotData(demo, { stimulusId: yarbus, metricInstanceIds: ['relativeTime-aoi-windowed-500'], alignment: 'distribution', hideNoAoi })

  it('stacks to 100% with Outside the stimulus after No AOI', () => {
    const data = share(false)
    expect(data.refusal).toBeUndefined()
    const noAoi = demo.metadata?.noAoiTreatment
    expect(data.series.slice(-2).map(s => [s.id, s.label, s.color])).toEqual([
      [-1, noAoi?.displayedName, noAoi?.color],
      [-2, 'Outside the stimulus', '#3b3b3b'],
    ])
    expect(Math.max(...(data.series.at(-1)?.values ?? []))).toBeGreaterThan(0)
    for (let b = 0; b < data.binCount; b++) {
      const total = data.series.reduce((sum, s) => sum + s.values[b], 0)
      expect(total === 0 || Math.abs(total - 100) < 1e-3, `bin ${b}: ${total}`).toBe(true)
    }
  })

  it('AOIs only hides both entries', () => {
    expect(share(true).series.map(s => s.id).filter(id => id < 0)).toEqual([])
  })

  it('drops an entry with no time in the window, series and legend item; a synced group puts it back', () => {
    const full = share(false)
    expect([...full.listed]).toEqual([aoi(-1), aoi(-2)])
    // A window holding no time Outside the stimulus: one bin where it is 0.
    const outside = full.series.find(s => s.id === -2)
    const bin = outside ? outside.values.findIndex(v => v === 0) : -1
    expect(bin).toBeGreaterThanOrEqual(0)
    const timelineMin = full.timeline.minValue + bin * full.stepSize
    const settings = {
      stimulusId: yarbus,
      metricInstanceIds: ['relativeTime-aoi-windowed-500'],
      alignment: 'distribution' as const,
      timelineMin,
      timelineMax: timelineMin + full.windowSize,
    }
    const narrow = getAoiStreamPlotData(demo, settings)
    expect(narrow.binCount).toBe(1)
    expect(narrow.series.map(s => s.id)).not.toContain(-2)
    expect(narrow.entries.map(s => s.id)).toEqual([-1, -2])
    expect(narrow.listed.has(aoi(-2))).toBe(false)
    const plotSettings: AoiStreamPlotSettings = { ...aoiStreamPlotDefinition.getDefaultSettings(), ...settings }
    const narrowInput = { data: narrow, settings: plotSettings, colorValueRange: [0, 0] as [number, number] }
    expect(Array.from(prepare(narrowInput).legend.refs)).not.toContain(aoi(-2))

    // The legend channel's input: the group's union, entries in their order.
    const spec = aoiStreamPlotDefinition.sync?.find(s => s.channel === 'aoi-stream-legend')
    if (!spec || spec.combine !== 'union' || !spec.input) throw new Error('aoi-stream-legend is a union channel')
    const synced = listEntries(narrow, full.listed)
    expect(synced.series.slice(-2).map(s => s.id)).toEqual([-1, -2])
    expect([...(synced.series.at(-1)?.values ?? [])].every(v => v === 0)).toBe(true)
    const view = plotView(aoiStreamSceneKit, narrowInput)
    expect(spec.input(view, full.listed).data?.series.map(s => s.id)).toEqual(synced.series.map(s => s.id))
  })
})
