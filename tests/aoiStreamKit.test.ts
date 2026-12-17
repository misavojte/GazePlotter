/**
 * The AOI Timeline's scene kit (`aoi-stream/core/sceneKit.ts`) as the host meets it: the bin
 * under the pointer with its tooltip, the time it publishes and the legend toggle; then the view
 * and its value-scale sync on the demo study, read through the prepared geometry and the decision.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { computeMTop } from '$lib/plots/aoi-stream/core/ridgeline'
import { aoiStreamSceneKit as kit, type AoiStreamDecision } from '$lib/plots/aoi-stream/core/sceneKit'
import { prepare } from '$lib/plots/aoi-stream/core/scenePrepare'
import { deriveAoiStreamView, isAutoTimeline, type AoiStreamInput, type AoiStreamView } from '$lib/plots/aoi-stream/core/view'
import { aoiStreamPlotDefinition } from '$lib/plots/aoi-stream/definition'
import { syncChannel, type SyncKind, type SyncValues } from '$lib/plots/shared/plotSync.svelte'
import type { PlotSyncContext, PlotSyncSpecOf } from '$lib/plots/definePlot'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { ingest } from '$lib/data/ingest/ingest'
import type { AoiStreamPlotResult, AoiStreamPlotSettings } from '$lib/plots/aoi-stream/types'
import { timelineDomain } from '$lib/plots/shared/timelineUtils'
import { highlightRef } from '$lib/data/highlightRef'
import { isRefusal } from '$lib/render/chrome/placeholder'
import { BOX, boxValue } from '$lib/render/chrome/frame'
import { plotStill } from '$lib/render/kit/still'
import { createTypesetter, openFont } from '$lib/render/text/font'

const aoi = (id: number) => highlightRef('aoi', id)

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
const text = createTypesetter(openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength)))

/** Four bins of 100 ms over 0 to 400 ms; one row per AOI. */
function result(values: number[][], over: Partial<AoiStreamPlotResult> = {}): AoiStreamPlotResult {
  let maxValue = 0
  let maxTotal = 0
  const binCount = values[0]?.length ?? 0
  for (let b = 0; b < binCount; b++) {
    let total = 0
    for (const row of values) {
      total += row[b]
      if (row[b] > maxValue) maxValue = row[b]
    }
    if (total > maxTotal) maxTotal = total
  }
  return {
    series: values.map((row, i) => ({
      id: i + 1,
      label: `AOI ${i + 1}`,
      color: ['#ff0000', '#00ff00', '#0000ff', '#ff00ff', '#00ffff', '#ffff00'][i % 6],
      values: Float32Array.from(row),
    })),
    entries: [],
    listed: new Set(),
    timeline: timelineDomain(0, binCount * 100),
    binCount,
    windowSize: 100,
    stepSize: 100,
    maxTime: binCount * 100,
    participants: 3,
    maxTotal,
    maxValue,
    topPeak: Math.max(0, ...(values[0] ?? [])),
    yAxisLabel: 'Dwell time / ms',
    unit: 'ms',
    windowLabel: '100 ms bins',
    timeAxisTitle: 'Elapsed time / ms (100 ms bins)',
    ...over,
  }
}

const VALUES = [
  [10, 0, 30, 5],
  [20, 40, 0, 5],
  [5, 5, 5, 5],
]

function input(settings: Partial<AoiStreamPlotSettings> = {}, over: Partial<AoiStreamInput> = {}): AoiStreamInput {
  return {
    data: result(VALUES),
    settings: { belowMinColor: '#111111', aboveMaxColor: '#eeeeee', ...settings } as AoiStreamPlotSettings,
    colorValueRange: [0, 0],
    ...over,
  }
}

function decided(i: AoiStreamInput, width = 600, height = 400): AoiStreamDecision {
  const d = kit.decide(i, { width, height, text })
  if (isRefusal(d)) throw new Error('the input was refused')
  return d
}

/** The kit's hit at unit (ux, uy) of the data box, as the host asks it. */
function hitAt(i: AoiStreamInput, ux: number, uy: number) {
  const s = plotStill(kit, i, text, 600, 400, 1)
  const at = (k: 0 | 1 | 2 | 3) => boxValue(s.placement.boxes, BOX.DATA, k)
  const probe = { scene: s.scene, placement: s.placement, text, x: at(0) + ux * at(2), y: at(1) + uy * at(3) }
  return kit.hit?.(i, decided(i), probe) ?? null
}

describe('AOI Timeline scene kit', () => {
  it('answers a bin with its span, its number and the four largest AOI values, the rest summed', () => {
    const many = input({}, { data: result([[1], [2], [3], [4], [5], [6.5]]) })
    const hit = hitAt(many, 0.02, 0.02)
    expect(hit?.target).toEqual({ kind: 'bin', binIndex: 0, time: 50 })
    expect(hit?.rows).toEqual([
      { key: 'Bin', value: '0 to 100 ms (1 of 1)' },
      { key: 'AOI 6', value: '6.5 ms' },
      { key: 'AOI 5', value: '5 ms' },
      { key: 'AOI 4', value: '4 ms' },
      { key: 'AOI 3', value: '3 ms' },
      { key: 'Other 2 AOIs', value: '3 ms' },
    ])
    expect(hitAt(input(), 0.999, 0.02)?.target).toMatchObject({ binIndex: 3 })
  })

  it('rounds AOI values by magnitude: whole from 100, one decimal from 1, two significant below', () => {
    const hit = hitAt(input({}, { data: result([[123.4], [1.26], [0.04]]) }), 0.5, 0.02)
    expect(hit?.rows.slice(1)).toEqual([
      { key: 'AOI 1', value: '123 ms' },
      { key: 'AOI 2', value: '1.3 ms' },
      { key: 'AOI 3', value: '0.04 ms' },
    ])
  })

  it('publishes the hovered bin centre on the time channel only, and toggles nothing from a bin', () => {
    for (const alignment of ['stream', 'distribution', 'ridgeline', 'heatmap'] as const) {
      const hit = hitAt(input({ alignment }), 0.6, 0.5)
      expect(hit?.cursor, alignment).toEqual({ times: [250] })
      expect(hit?.toggle, alignment).toBeUndefined()
    }
  })

  it('toggles the AOI of a legend item under the pointer', () => {
    const i = input()
    const s = plotStill(kit, i, text, 600, 400, 1)
    const d = decided(i)
    const b = (k: 0 | 1 | 2 | 3) => boxValue(s.placement.boxes, BOX.LEGEND, k)
    const toggles = new Map<number, string>()
    for (let y = b(1); y < b(1) + b(3); y += 2) {
      for (let x = b(0); x < b(0) + b(2); x += 2) {
        const h = kit.hit?.(i, d, { scene: s.scene, placement: s.placement, text, x, y })
        if (h?.target.kind !== 'legend') continue
        expect(h.toggle).toBeDefined()
        if (h.toggle) toggles.set(h.toggle.ref, h.toggle.name)
      }
    }
    expect([...toggles]).toEqual([[aoi(1), 'AOI 1'], [aoi(2), 'AOI 2'], [aoi(3), 'AOI 3']])
  })

  it('ends the heatmap colour bar at the data max, like the cells, and names its rows', () => {
    const p = prepare(input({ alignment: 'heatmap' }))
    expect(p.heat?.colorbar.hi).toBe(40)
    expect(p.names?.labels).toEqual(['AOI 1', 'AOI 2', 'AOI 3'])
  })
})

describe('AOI Timeline view', () => {
  it('joins the timeline sync only with a fully auto timeline', () => {
    const s = (over: Partial<AoiStreamPlotSettings> = {}) =>
      ({ stimulusId: 1, timelineEnd: 0, ...over }) as AoiStreamPlotSettings
    expect(isAutoTimeline(s())).toBe(true)
    // A start alone keeps the max auto.
    expect(isAutoTimeline(s({ timelineStart: 100 }))).toBe(true)
    expect(isAutoTimeline(s({ timelineEnd: 300 }))).toBe(false)
  })
})

type SyncedPlot = { settings: AoiStreamPlotSettings; item: { type: string; w: number; h: number } }
type Spec<K extends SyncKind> = PlotSyncSpecOf<AoiStreamPlotSettings, AoiStreamView, K>

/**
 * The screen host's sync (plotHost + useSynced) over `plots` side by side:
 * settings channels land before deriving, input channels over the view after,
 * a group value only where it differs from the plot's own. Offers read the
 * plot's own settings, as on screen.
 */
function synced(engine: DataEngine, plots: SyncedPlot[]): { view: AoiStreamView; input: AoiStreamInput }[] {
  const settings = plots.map(p => p.settings)
  const views: (AoiStreamView | null)[] = plots.map(() => null)
  const inputs: AoiStreamInput[] = []
  const ctx = (i: number): PlotSyncContext<AoiStreamPlotSettings, AoiStreamView> => ({
    settings: plots[i].settings,
    view: views[i],
    item: plots[i].item,
    engine,
  })
  const run = <K extends SyncKind>(spec: Spec<K>, kind: K, stage: 'settings' | 'input') => {
    if (stage === 'settings' ? !spec.settings : !spec.input) return
    const channel = syncChannel(kind)
    const offers = plots.map((_, i) => spec.offer(ctx(i)))
    offers.forEach((o, i) => o && channel.set(i, { group: channel.groupOf(o.key), value: o.own }))
    offers.forEach((o, i) => {
      if (!o) return
      const group: SyncValues[K] = channel.fold(channel.groupOf(o.key), o.own)
      if (group === o.own) return
      const view = views[i]
      if (stage === 'settings' && spec.settings) settings[i] = spec.settings(settings[i], group)
      if (stage === 'input' && spec.input && view) Object.assign(inputs[i], spec.input(view, group))
    })
  }
  const each = (stage: 'settings' | 'input') => {
    for (const spec of aoiStreamPlotDefinition.sync ?? []) {
      if (spec.combine === 'union') run(spec, 'union', stage)
      else run(spec, 'max', stage)
    }
  }
  each('settings')
  plots.forEach((p, i) => {
    const view = deriveAoiStreamView(engine, settings[i], { itemWidth: p.item.w, itemHeight: p.item.h })!
    views[i] = view
    inputs[i] = { ...view.input }
  })
  each('input')
  return views.map((view, i) => {
    if (!view) throw new Error('every plot derives a view')
    return { view, input: inputs[i] }
  })
}

describe('AOI Timeline value-scale sync on the demo study', () => {
  let demo: DataEngine
  const yarbus: number[] = []
  beforeAll(async () => {
    const name = 'demo.gazeplotter'
    const file = new File([await readFile(resolve(__dirname, '../static/data', name))], name)
    demo = (await ingest([file], { prompts: {} })).engine
    const names = demo.metadata?.stimuli.itemName ?? []
    for (const stimulus of ['Yarbus Free viewing', 'Yarbus Estimate ages', 'Yarbus Remember clothes']) {
      yarbus.push(names.indexOf(stimulus))
    }
  }, 60_000)

  const ITEM = { type: 'aoiStreamPlot', w: 20, h: 10 }
  /** The owner's case: the three Yarbus tasks side by side, All participants, same width, auto timeline. */
  const plotsOf = (over: (i: number) => Partial<AoiStreamPlotSettings>): SyncedPlot[] =>
    yarbus.map((stimulusId, i) => ({
      settings: { ...aoiStreamPlotDefinition.getDefaultSettings({ stimulusId }), ...over(i) },
      item: ITEM,
    }))
  const own = (plots: SyncedPlot[]) =>
    plots.map(p => deriveAoiStreamView(demo, p.settings, { itemWidth: p.item.w, itemHeight: p.item.h })!.input)

  it('Yarbus Free viewing draws Outside the stimulus with time, alone and in a synced group', () => {
    const plots = plotsOf(() => ({ alignment: 'ridgeline' }))
    const outsideOf = (i: AoiStreamInput) => i.data.series.find(r => r.id === -2)
    const legendOf = (i: AoiStreamInput) => Array.from(prepare(i).legend.refs)
    for (const input of [own(plots)[0], synced(demo, plots)[0].input]) {
      const outside = outsideOf(input)
      expect(outside?.label).toBe('Outside the stimulus')
      expect(Math.max(...(outside?.values ?? []))).toBeGreaterThan(0)
      expect(legendOf(input)).toContain(aoi(-2))
    }
  })

  it('ridgelines with different own maxima and entries share the scale, the rows and every baseline', () => {
    const plots = plotsOf(() => ({ alignment: 'ridgeline' }))
    // What each plot draws alone (and what export draws): its own scale and rows.
    const alone = own(plots)
    expect(yarbus.every(s => s >= 0)).toBe(true)
    expect(new Set(alone.map(i => i.data.maxValue)).size).toBe(3)
    expect(new Set(alone.map(i => i.data.series.length)).size).toBeGreaterThan(1)
    const aloneBaselines = alone.map(i => Array.from(prepare(i).ridge?.baselines ?? []))
    expect(aloneBaselines[2]).not.toEqual(aloneBaselines[0])

    const drawn = synced(demo, plots).map(({ input }) => ({ p: prepare(input), d: decided(input, 500, 600) }))
    const [first, ...rest] = drawn
    expect(first.p.scaleMax).toBe(Math.max(...alone.map(i => i.data.maxValue)))
    expect(first.p.topPeak).toBe(Math.max(...alone.map(i => i.data.topPeak)))
    for (const { p, d } of rest) {
      expect([p.scaleMax, p.topPeak]).toEqual([first.p.scaleMax, first.p.topPeak])
      expect(computeMTop(p.topPeak, p.scaleMax)).toBe(computeMTop(first.p.topPeak, first.p.scaleMax))
      expect(Array.from(p.refs)).toEqual(Array.from(first.p.refs))
      expect(d.frame).toEqual(first.d.frame)
      expect(p.ridge?.unitPerValue).toBe(first.p.ridge?.unitPerValue)
      expect(p.ridge?.barText).toBe(first.p.ridge?.barText)
      expect(Array.from(p.ridge?.baselines ?? [])).toEqual(Array.from(first.p.ridge?.baselines ?? []))
    }
  })

  it('a plot of another measure keeps its own scale', () => {
    const plots = plotsOf(i => ({ alignment: 'ridgeline', ...(i === 1 ? { metricInstanceIds: ['relativeTime-aoi-windowed-500'] } : {}) }))
    const alone = own(plots)
    const out = synced(demo, plots)
    expect(out[1].input.groupMax).toBeUndefined()
    const max = Math.max(alone[0].data.maxValue, alone[2].data.maxValue)
    expect([out[0], out[2]].map(p => p.input.groupMax ?? p.input.data.maxValue)).toEqual([max, max])
  })

  it('heatmaps share their auto max; a set range opts that plot out', () => {
    const ranges: [number, number][] = []
    ranges[yarbus[2]] = [0, 500]
    const plots = plotsOf(i => ({ alignment: 'heatmap', ...(i === 2 ? { stimuliColorValueRanges: ranges } : {}) }))
    const alone = own(plots)
    const out = synced(demo, plots)
    expect(out[2].view.meta).toBeUndefined()
    expect(out[2].input.groupMax).toBeUndefined()
    const max = Math.max(alone[0].data.maxValue, alone[1].data.maxValue)
    const effectiveMax = (i: AoiStreamInput) => prepare(i).heat?.colorbar.hi
    expect(out.map(p => effectiveMax(p.input))).toEqual([max, max, 500])
  })

  it.each(['stream', 'distribution'] as const)('%s plots share their stacked axis max', alignment => {
    const plots = plotsOf(() => ({ alignment }))
    const alone = own(plots)
    expect(alone.every(i => i.data.refusal === undefined)).toBe(true)
    const max = Math.max(...alone.map(i => i.data.maxTotal))
    const inputs = synced(demo, plots).map(p => p.input)
    expect(inputs.map(i => prepare(i).scaleMax)).toEqual([max, max, max])
    const axes = inputs.map(i => [prepare(i).axisMax, decided(i).y?.key])
    expect(axes[1]).toEqual(axes[0])
    expect(axes[2]).toEqual(axes[0])
  })
})
