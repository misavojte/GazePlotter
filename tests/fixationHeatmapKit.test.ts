/**
 * The Fixation Heatmap's view and scene kit as the host meets them: the view hands over the scene
 * kit, its input and its stimulus part; the kit answers the pointer with the tooltip rows and what
 * hovering publishes, and draws hover and playback from the host's state. Pixels, rules and stills
 * are in tests/render/kit-fixation-heatmap.test.ts.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { migrateColorList } from '$lib/color/scale'
import { deriveFixationHeatmapView, type FixationHeatmapInput } from '$lib/plots/fixation-heatmap/core/view'
import { fixationHeatmapSceneKit as kit, type FixationHeatmapTarget } from '$lib/plots/fixation-heatmap/core/sceneKit'
import type { FixationHeatmapPlotSettings } from '$lib/plots/fixation-heatmap/types'
import { PARKED_PLAYBACK } from '$lib/render/chrome/playback'
import { BOX } from '$lib/render/chrome/frame'
import { NO_CURSOR, type PlotState } from '$lib/render/chrome/hover'
import { isRefusal } from '$lib/render/chrome/placeholder'
import { plotStill } from '$lib/render/kit/still'
import type { PlotPlacement } from '$lib/render/placement'
import { BOX_STRIDE } from '$lib/render/scene'
import { createTypesetter, openFont } from '$lib/render/text/font'
import { makeTestEngine } from './helpers/testEngine'
import { mediaTable, type TestMedium } from './helpers/media'

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
const text = createTypesetter(openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength)))

/** [start, end, x, y] */
type Fix = [number, number, number, number]

// Two participants on stimulus 1 inside a 0..400 x 0..300 field.
const P0: Fix[] = [
  [0, 300, 100, 100],
  [300, 500, 110, 105],
  [500, 1500, 300, 200],
]
const P1: Fix[] = [
  [0, 200, 120, 90],
  [200, 900, 290, 210],
]

const IMAGE: TestMedium = { stimulus: 1, width: 400, height: 300 }

function viewOf(over: Partial<FixationHeatmapPlotSettings> = {}, media: TestMedium | null = IMAGE) {
  const stimuli = [[], [P0, P1]]
  const engine = makeTestEngine(
    stimuli.map(ps => ps.map(fs => fs.map(([s, e]) => [s, e, 0]))),
    { spatial: stimuli.map(ps => ps.map(fs => fs.map(([, , x, y]) => [x, y]))), media: mediaTable(media ? [media] : []) }
  )
  const settings: FixationHeatmapPlotSettings = {
    stimulusId: 1,
    accumulate: 'duration',
    normalization: 'share',
    radius: 30,
    view: 'heatmap',
    colorScale: migrateColorList(['#ffeda0', '#fd8d3c', '#bd0026']),
    scaleMax: 0,
    opacity: 70,
    maskColor: '#000000',
    maskOpacity: 90,
    showFixations: false,
    background: 'image',
    playbackSpeed: 1,
    ...over,
  }
  return deriveFixationHeatmapView(engine, settings)
}

type State = PlotState<FixationHeatmapTarget>
const parked = (input: FixationHeatmapInput, hover: FixationHeatmapTarget | null = null): State => ({
  hover,
  highlights: [],
  cursor: NO_CURSOR,
  playback: { ...PARKED_PLAYBACK, trail: input.trailLength },
})

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('expected a value')
  return value
}

/** Device px of a gaze point: DATA frames the media. */
function deviceAt(p: PlotPlacement, wx: number, wy: number) {
  const o = BOX.DATA * BOX_STRIDE
  return { x: p.boxes[o] + (wx / 400) * p.boxes[o + 2], y: p.boxes[o + 1] + (wy / 300) * p.boxes[o + 3] }
}

function probeAt(input: FixationHeatmapInput, wx: number, wy: number) {
  const s = plotStill(kit, input, text, 500, 450, 1, parked(input))
  const d = kit.decide(input, { width: 496, height: 448, text })
  const at = deviceAt(s.placement, wx, wy)
  return must(kit.hit)(input, d, { scene: s.scene, placement: s.placement, text, x: at.x, y: at.y })
}

describe('fixation heatmap view', () => {
  it('hands over the scene kit, its input as the stimulus part, and no highlights or player', () => {
    const view = must(viewOf())
    expect(view.kit).toBe(kit)
    expect(view.stimulus).toBe(view.input)
    expect('highlights' in view.input).toBe(false)
    expect('player' in view.input).toBe(false)
  })

  it('refuses with the unavailable message when there is nothing to draw', () => {
    const input = must(viewOf({ timelineStart: 5000 })).input
    expect(input.unavailableMessage).toMatchObject({ message: 'No participant has a time range here: recording ended before the range' })
    expect(input.dataEnd).toBeNull()
    const d = kit.decide(input, { width: 400, height: 400, text })
    expect(isRefusal(d) && d.refusal).toBe(input.unavailableMessage)
  })
})

describe('fixation heatmap scene kit', () => {
  it('answers a looked-at cell with its rows and publishes the participants within R', () => {
    const input = must(viewOf()).input
    const hit = must(probeAt(input, 105, 102))
    expect(hit.target.kind).toBe('cell')
    expect(hit.rows.find(r => r.key === 'Participants')?.value).toBe('2 of 2')
    expect(hit.cursor).toEqual({ participants: [0, 1] })
    expect(hit.toggle).toBeUndefined()
  })

  it('answers an empty cell without rows and publishes nothing', () => {
    const input = must(viewOf()).input
    const hit = must(probeAt(input, 395, 5))
    expect(hit.rows).toEqual([])
    expect(hit.cursor).toBeUndefined()
  })

  it('rings the hovered cell from the host\'s state, and nothing else hovered', () => {
    const input = must(viewOf()).input
    const cell = must(probeAt(input, 105, 102)).target
    const ringed = must(plotStill(kit, input, text, 500, 450, 1, parked(input, cell)).overlay)
    const bare = must(plotStill(kit, input, text, 500, 450, 1, parked(input)).overlay)
    expect(ringed.markCount).toBeGreaterThan(bare.markCount)
    // A chrome target rings nothing.
    const legend = must(plotStill(kit, input, text, 500, 450, 1, parked(input, { kind: 'more' })).overlay)
    expect(legend.markCount).toBe(bare.markCount)
  })

  it('answers a playback moment from the placement\'s time and trail', () => {
    const input = must(viewOf()).input
    const s = plotStill(kit, input, text, 500, 450, 1, parked(input))
    const d = kit.decide(input, { width: 496, height: 448, text })
    // At 150 ms with the whole past only the first fixations count: nobody has looked at (300, 200) yet.
    const late = deviceAt(s.placement, 300, 200)
    const probe = { scene: s.scene, placement: s.placement, text, x: late.x, y: late.y }
    expect(must(kit.hit)(input, d, probe)?.rows.length).toBeGreaterThan(0)
    s.placement.time = 150
    s.placement.trail = Infinity
    expect(must(kit.hit)(input, d, probe)?.rows ?? []).toEqual([])
    // Early fixations are there at that moment.
    const early = deviceAt(s.placement, 110, 95)
    expect(must(kit.hit)(input, d, { ...probe, x: early.x, y: early.y })?.cursor).toEqual({ participants: [0, 1] })
  })
})
