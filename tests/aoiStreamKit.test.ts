/**
 * The AOI Timeline kit (`aoi-stream/core/kit.ts`). Pure functions, so no canvas
 * host: resolve the chrome into a frame the way the harness does, build a scene,
 * then hit-test, key and draw it into a recording context.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { aoiStreamKit } from '$lib/plots/aoi-stream/core/kit'
import { computeMTop } from '$lib/plots/aoi-stream/core/ridgeline'
import { deriveAoiStreamView, isAutoTimeline, type AoiStreamInput, type AoiStreamView } from '$lib/plots/aoi-stream/core/view'
import { aoiStreamPlotDefinition } from '$lib/plots/aoi-stream/definition'
import { syncChannel, syncKey, type SyncKind, type SyncValues } from '$lib/plots/shared/plotSync.svelte'
import type { PlotSyncContext, PlotSyncSpecOf } from '$lib/plots/definePlot'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { ingest } from '$lib/data/ingest/ingest'
import type { AoiStreamPlotResult, AoiStreamPlotSettings } from '$lib/plots/aoi-stream/types'
import type { PlotActions, SceneContext } from '$lib/plots/shared/kit'
import { NO_CURSOR } from '$lib/plots/shared/cursorMarks'
import { resolveFrameLayout, type PlotFrame } from '$lib/plots/shared/frame'
import { timelineDomain } from '$lib/plots/shared/timelineUtils'
import { recordingContext } from './helpers/canvasRecorder'
import { highlightRef } from '$lib/data/highlightRef'

const aoi = (id: number) => highlightRef('aoi', id)

const kit = aoiStreamKit

/** Four bins of 100 ms over 0–400 ms; one row per AOI. */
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

function input(
  settings: Partial<AoiStreamPlotSettings> = {},
  over: Partial<AoiStreamInput> = {}
): AoiStreamInput {
  return {
    data: result(VALUES),
    settings: { belowMinColor: '#111111', aboveMaxColor: '#eeeeee', ...settings } as AoiStreamPlotSettings,
    colorValueRange: [0, 0],
    ...over,
  }
}

/** The harness's frame for this chrome, minus the gradient band (not under test). */
function sceneOf(i: AoiStreamInput, width = 600, height = 400) {
  const size = { width, height, margin: 0 }
  const chrome = kit.chrome!(i, size)
  const resolved = resolveFrameLayout(
    chrome.gutters,
    { left: 0, top: 0, right: width, bottom: height },
    chrome.axes ?? {}
  )
  const frame: PlotFrame = {
    ...resolved.rect,
    leftTitleOffset: resolved.leftTitleOffset,
    bottomTitleOffset: resolved.bottomTitleOffset,
  }
  const ctx: SceneContext<typeof chrome> = {
    frame,
    size,
    chrome,
    pixelRatio: 1,
    gradientLegend: null,
  }
  return { scene: kit.scene(i, ctx), ctx, chrome, frame }
}

type Scene = ReturnType<typeof sceneOf>['scene']

/** The platform's actions over one scene, recording what the kit asks for. */
function actsOf({ scene, frame }: { scene: Scene; frame: PlotFrame }, i: AoiStreamInput) {
  return {
    scene: () => scene,
    input: () => i,
    frame: () => frame,
    settings: () => ({}) as AoiStreamPlotSettings,
    publish: vi.fn(),
    toggleHighlight: vi.fn(),
    draft: vi.fn(),
    commit: vi.fn(),
  } satisfies PlotActions<AoiStreamInput, Scene, AoiStreamPlotSettings>
}

describe('AOI Timeline kit', () => {
  it('paints the missing-metric placeholder from the chrome', () => {
    const chrome = kit.chrome!(input({}, { data: result([], { refusal: 'Select a metric in Plot Settings > Metric' }) }), { width: 400, height: 300, margin: 0 })
    expect(chrome.placeholder).toBeTruthy()
    expect(kit.chrome!(input(), { width: 400, height: 300, margin: 0 }).placeholder).toBeNull()
  })

  it('draws no axes and builds no coordinates without bins', () => {
    const empty = input({}, { data: result([]) })
    expect(kit.chrome!(empty, { width: 400, height: 300, margin: 0 }).axes).toBeNull()
    const { scene } = sceneOf(empty)
    expect(scene.coords).toBeNull()
    expect(kit.hit!(scene, 100, 100, scene.frame, empty)).toBeNull()
  })

  it('opens the stream to its two value axes, reserves AOI labels and a colorbar for the heatmap', () => {
    const stream = kit.chrome!(input(), { width: 600, height: 400, margin: 0 })
    expect(stream.axes?.right).toBeUndefined()
    expect(stream.axes?.top).toBeUndefined()
    expect(stream.axes?.outline).toBe('axes')
    expect(stream.gradientLegend).toBeNull()
    expect(stream.legendHeight).toBeGreaterThan(0)

    const heat = kit.chrome!(input({ alignment: 'heatmap' }), { width: 600, height: 400, margin: 0 })
    expect(heat.axes?.left?.reserve).toEqual(['AOI 1', 'AOI 2', 'AOI 3'])
    expect(heat.axes?.right).toBeUndefined()
    expect(heat.legendHeight).toBe(0)
    // Auto max: the colorbar ends at the data max, like the cells.
    expect(heat.gradientLegend?.effectiveMaxValue).toBe(40)
    expect(heat.axes?.bottom?.title).toBe('Elapsed time / ms (100 ms bins)')
  })

  it('spans the stream across the frame and reuses its buffers across sizes', () => {
    const i = input()
    const a = sceneOf(i)
    const { xPositions } = a.scene.coords!.buckets
    expect(xPositions[0]).toBe(a.frame.x)
    expect(xPositions[VALUES[0].length + 1]).toBe(a.frame.x + a.frame.width)
    const buffers = a.scene.coords!.buckets
    const b = sceneOf(i, 800, 500)
    expect(b.scene.coords!.buckets).toBe(buffers)
    // A different result gets its own buffers.
    expect(sceneOf(input({}, { data: result(VALUES) })).scene.coords!.buckets).not.toBe(buffers)
  })

  it('dims every series but the highlighted ones', () => {
    const { scene } = sceneOf(input({}, { highlights: [aoi(2)] }))
    expect(scene.coords!.seriesPaint.map(p => p.isDimmed)).toEqual([true, false, true])
    expect(sceneOf(input()).scene.coords!.seriesPaint.every(p => !p.isDimmed)).toBe(true)
  })

  it('colors heatmap bins, leaving empty bins transparent', () => {
    const { scene } = sceneOf(input({ alignment: 'heatmap' }))
    const colors = scene.coords!.seriesPaint[0].heatmapBinColors!
    // Render index i is bin i − 1; bin 1 of AOI 1 is 0.
    expect(colors[2]).toBe('transparent')
    expect(colors[1]).not.toBe('transparent')
    expect(kit.legend!.geometry(scene)).toBeNull()
  })

  it('guards a height too small for the rows or the stream', () => {
    const tall = sceneOf(input({ alignment: 'ridgeline' }))
    expect(kit.fit!(tall.scene, tall.ctx)).toBeNull()
    const many = Array.from({ length: 40 }, () => [1, 2, 3, 4])
    const short = sceneOf(input({ alignment: 'ridgeline' }, { data: result(many) }), 600, 200)
    const steps = kit.fit!(short.scene, short.ctx)
    expect(typeof steps === 'object' && steps?.steps).toContain(
      'Join some AOIs in Prepare'
    )
    const flat = sceneOf(input(), 600, 90)
    expect(kit.fit!(flat.scene, flat.ctx)).not.toBeNull()
  })

  it('hit-tests a bin into its span, number and AOI values', () => {
    const many = input({}, { data: result([[1], [2], [3], [4], [5], [6.5]]) })
    const { scene, frame } = sceneOf(many)
    const hit = kit.hit!(scene, frame.x + 5, frame.y + 5, frame, many)
    expect(hit?.data).toEqual({ kind: 'bin', binIndex: 0, x: frame.x + 5 })
    expect(hit?.content).toEqual([
      { key: 'Bin', value: '0 to 100 ms (1 of 1)' },
      { key: 'AOI 6', value: '6.5 ms' },
      { key: 'AOI 5', value: '5 ms' },
      { key: 'AOI 4', value: '4 ms' },
      { key: 'AOI 3', value: '3 ms' },
      { key: 'Other 2 AOIs', value: '3 ms' },
    ])

    const i = input()
    const s = sceneOf(i)
    const last = kit.hit!(s.scene, s.frame.right - 1, s.frame.y + 5, s.frame, i)
    expect(last?.data).toMatchObject({ binIndex: 3 })
  })

  it('rounds AOI values by magnitude: whole from 100, one decimal from 1, two significant below', () => {
    const i = input({}, { data: result([[123.4], [1.26], [0.04]]) })
    const { scene, frame } = sceneOf(i)
    const hit = kit.hit!(scene, frame.x + 5, frame.y + 5, frame, i)
    expect(hit?.content.slice(1)).toEqual([
      { key: 'AOI 1', value: '123 ms' },
      { key: 'AOI 2', value: '1.3 ms' },
      { key: 'AOI 3', value: '0.04 ms' },
    ])
  })

  it('keys the overlay on guide pixels inside the window, not on the cursor arrays', () => {
    const { scene } = sceneOf(input())
    const key = (times: number[]) => kit.overlay!.key!(scene, { times, participants: [] }, input())
    expect(kit.overlay!.key!(scene, NO_CURSOR, input())).toBe(':')
    expect(key([200])).not.toBe(':')
    expect(key([200])).toBe(key([200, 9999]))
    // No bins: the fabricated empty timeline takes no guide.
    const empty = sceneOf(input({}, { data: result([], { timeline: timelineDomain(0, 100) }) }))
    expect(kit.overlay!.key!(empty.scene, { times: [50], participants: [] }, input())).toBe(':')
  })

  it('publishes the hovered time live and retracts on a legend hover', () => {
    const i = input()
    const built = sceneOf(i)
    const act = actsOf(built, i)
    kit.hover!({ kind: 'bin', binIndex: 0, x: built.frame.x + built.frame.width / 2 }, act)
    const at = act.publish.mock.calls[0][0]
    expect(at.times()).toEqual([200])
    // No participant channel: every series is group-aggregated.
    expect(at.participants).toBeUndefined()
    kit.hover!({ kind: 'legend', item: kit.legend!.geometry(built.scene)!.items[0] }, act)
    expect(act.publish).toHaveBeenLastCalledWith(null)
  })

  it('toggles the clicked legend AOI', () => {
    const i = input()
    const built = sceneOf(i)
    const act = actsOf(built, i)
    const item = kit.legend!.geometry(built.scene)!.items[1]
    kit.click!({ kind: 'legend', item }, act)
    expect(act.toggleHighlight).toHaveBeenCalledWith(aoi(2))
    kit.click!({ kind: 'bin', binIndex: 0, x: 0 }, act)
    expect(act.toggleHighlight).toHaveBeenCalledTimes(1)
  })

  it.each(['stream', 'distribution', 'ridgeline', 'heatmap'] as const)(
    'draws the %s alignment, its chrome and overlay',
    alignment => {
      const i = input({ alignment }, { highlights: [aoi(1)] })
      const { scene, frame } = sceneOf(i)
      const rec = recordingContext()
      kit.draw(rec.ctx, scene, frame)
      kit.drawAboveAxes!(rec.ctx, scene, frame)
      kit.overlay!.draw(rec.ctx, scene, frame, {
        hover: { kind: 'bin', binIndex: 1, x: frame.x + 120 },
        cursor: { times: [150], participants: [] },
        input: i,
      })
      if (alignment === 'heatmap') expect(rec.count('fillRect')).toBeGreaterThan(0)
      else expect(rec.count('fill')).toBeGreaterThanOrEqual(VALUES.length)
      // The cursor guide and the hover line.
      expect(rec.count('stroke')).toBeGreaterThan(0)
    }
  )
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
    offers.forEach((o, i) => o && channel.set(i, { key: syncKey(o.key), value: o.own }))
    offers.forEach((o, i) => {
      if (!o) return
      const group: SyncValues[K] = channel.fold(syncKey(o.key), o.own)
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
    const view = deriveAoiStreamView(engine, settings[i], { itemWidth: p.item.w, itemHeight: p.item.h })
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
    plots.map(p => deriveAoiStreamView(demo, p.settings, { itemWidth: p.item.w, itemHeight: p.item.h }).input)

  it('Yarbus Free viewing draws Outside the stimulus with time, alone and in a synced group', () => {
    const plots = plotsOf(() => ({ alignment: 'ridgeline' }))
    const outsideOf = (i: AoiStreamInput) => i.data.series.find(r => r.id === -2)
    const legendOf = (i: AoiStreamInput) => sceneOf(i).chrome.legendItems.map(l => l.identifier)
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
    const aloneStrips = alone.map(i => sceneOf(i, 500, 600).scene.coords?.seriesPaint.map(p => p.stripBottom))
    expect(aloneStrips[2]).not.toEqual(aloneStrips[0])

    const scenes = synced(demo, plots).map(({ input }) => sceneOf(input, 500, 600))
    const [first, ...rest] = scenes
    const { scale } = first.chrome
    expect(scale.max).toBe(Math.max(...alone.map(i => i.data.maxValue)))
    expect(scale.topPeak).toBe(Math.max(...alone.map(i => i.data.topPeak)))
    for (const s of rest) {
      expect(s.chrome.scale).toEqual(scale)
      expect(computeMTop(s.chrome.scale.topPeak, s.chrome.scale.max)).toBe(computeMTop(scale.topPeak, scale.max))
      expect(s.scene.data.series.map(r => r.id)).toEqual(first.scene.data.series.map(r => r.id))
      expect(s.frame).toEqual(first.frame)
      expect(s.chrome.axes?.left?.reserve).toEqual(first.chrome.axes?.left?.reserve)
      expect(s.scene.coords?.ridgeUnitPx).toBe(first.scene.coords?.ridgeUnitPx)
      expect(s.scene.coords?.seriesPaint.map(p => p.stripBottom)).toEqual(
        first.scene.coords?.seriesPaint.map(p => p.stripBottom)
      )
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
    const effectiveMax = (i: AoiStreamInput) => sceneOf(i).chrome.gradientLegend?.effectiveMaxValue
    expect(out.map(p => effectiveMax(p.input))).toEqual([max, max, 500])
  })

  it.each(['stream', 'distribution'] as const)('%s plots share their stacked axis max', alignment => {
    const plots = plotsOf(() => ({ alignment }))
    const alone = own(plots)
    expect(alone.every(i => i.data.refusal === undefined)).toBe(true)
    const max = Math.max(...alone.map(i => i.data.maxTotal))
    const scenes = synced(demo, plots).map(p => sceneOf(p.input))
    expect(scenes.map(s => s.chrome.scale.max)).toEqual([max, max, max])
    const labels = scenes.map(s => s.chrome.axes?.left?.ticksFor?.(300).labels)
    expect(labels[1]).toEqual(labels[0])
    expect(labels[2]).toEqual(labels[0])
  })
})
