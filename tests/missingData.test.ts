import { describe, expect, it } from 'vitest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { originColumns } from '$lib/data/evidence/samples'
import type { GazeFrame, SampleDisplay, SampleRecord } from '$lib/data/evidence/types'
import { placementOpen, positionsText } from '$lib/data/library/placementOpen'
import { needsScreen, type Fit } from '$lib/data/media/placement'
import { EVERY } from '$lib/data/media/screens'
import { SHARED, type MediaPatch } from '$lib/data/media/table'
import { getFixationHeatmapData } from '$lib/plots/fixation-heatmap/core/transformer'
import { heatmapLegendTitle } from '$lib/plots/fixation-heatmap/core/view'
import { migrateColorList } from '$lib/color/scale'
import type { FixationHeatmapPlotSettings } from '$lib/plots/fixation-heatmap/types'
import { makeDataType } from './helpers/dataTypeFixtures'
import { evidenceOf } from './helpers/evidenceFixtures'
import { mediaPatch } from './helpers/media'

/**
 * An imported study may lack anything: each recording its screen, its eye
 * positions, its gaze positions or what they count in, the user having typed any part of the rest, in any
 * order. Every combination of two recordings must give a plot, claim
 * degrees only where they are known, and ask only what can be answered.
 * The expected outcome is worked out here from what is known, not from the
 * code under test.
 */

interface Source { display: boolean; eyes: boolean; frame: GazeFrame; at?: 'nowhere' | 'shares' }

/** What a file gave of one recording. */
const GIVEN = {
  all: { display: true, eyes: true, frame: 'screen' },
  display: { display: true, eyes: false, frame: 'screen' },
  eyes: { display: false, eyes: true, frame: 'screen' },
  fixations: { display: false, eyes: false, frame: 'screen' },
  csv: { display: false, eyes: false, frame: 'unknown' },
  mapped: { display: false, eyes: false, frame: 'picture' },
  /** Fixations without positions: AOI hits come from the file. */
  nowhere: { display: false, eyes: false, frame: 'unknown', at: 'nowhere' },
  /** Positions as shares of the screen, which the file does not say. */
  shares: { display: false, eyes: false, frame: 'unknown', at: 'shares' },
} satisfies Record<string, Source>
type Given = keyof typeof GIVEN
const KINDS: readonly Given[] = ['all', 'display', 'eyes', 'fixations', 'csv', 'mapped', 'nowhere', 'shares']

const DISPLAY: SampleDisplay = { corners: [0, 0, 0, 531, 0, 0, 0, 299, 0], widthPx: 1920, heightPx: 1080 }
const at = (kind: Given) => {
  const given: Source = GIVEN[kind]
  return given.at
}
/** What the user typed or picked; `coordinates`: shares from the top left. */
interface Typed { px: boolean; mm: boolean; distance: boolean; coordinates: boolean }
const BOTH = [false, true]
const TYPED: readonly Typed[] = BOTH.flatMap(px => BOTH.flatMap(mm => BOTH.flatMap(distance => BOTH.map(coordinates => ({ px, mm, distance, coordinates })))))
const FITS: readonly (Fit | null)[] = [null, 'corner', 'centre', 'fit', 'stretch', 'custom', 'unknown']

const screenRow = (t: Typed): MediaPatch => ({
  screens: [{
    id: 0,
    row: !t.px && !t.mm && !t.distance ? null : {
      stimulus: EVERY,
      recording: SHARED,
      widthPx: t.px ? 1920 : Number.NaN,
      heightPx: t.px ? 1080 : Number.NaN,
      widthMm: t.mm ? 531 : Number.NaN,
      heightMm: t.mm ? 299 : Number.NaN,
      distanceMm: t.distance ? 650 : Number.NaN,
    },
  }],
  coordinates: [{ id: 0, row: t.coordinates ? { recording: SHARED, coordinates: 'share-top-left' } : null }],
})
const fitRow = (fit: Fit | null): MediaPatch => {
  const [width, height, at] = fit === 'custom' ? [1000, 800, 0] : [Number.NaN, Number.NaN, Number.NaN]
  return { mappings: [{ id: 0, row: fit === null ? null : { stimulus: 0, recording: SHARED, x: at, y: at, width, height, fit } }] }
}

function engineFor(kinds: readonly Given[], width: number, height: number): DataEngine {
  const segments = [kinds.map(() => [[0, 200, 0], [200, 500, 0], [500, 900, 0]])]
  const spatial = [kinds.map(k => (at(k) === 'nowhere' ? [null, null, null] : at(k) === 'shares' ? [[0.05, 0.1], [0.5, 0.5], [0.8, 0.9]] : [[100, 100], [900, 500], [1500, 900]]))]
  const evidence = evidenceOf(segments, spatial)
  const samples = kinds.flatMap((kind, recording): SampleRecord[] => {
    const { display, eyes } = GIVEN[kind]
    if (!display && !eyes) return []
    const columns = eyes ? originColumns('both').map(name => ({ name, type: 'f32' as const, unit: 'mm', offset: 0, size: 0 })) : []
    return [{ recording, importRecord: null, nominalHz: 300, eyes: 'both', display: display ? DISPLAY : null, eyeDistanceMm: eyes ? 640 : Number.NaN, rows: 0, bytes: new Blob([]), columns }]
  })
  const engine = new DataEngine()
  engine.loadDataset(makeDataType(segments, { evidence: { ...evidence, samples, recordings: evidence.recordings.map((r, i) => ({ ...r, frame: GIVEN[kinds[i]].frame })) } }))
  engine.applyMedia(mediaPatch([{ stimulus: 0, width, height }]))
  return engine
}

const SETTINGS: FixationHeatmapPlotSettings = {
  stimulusId: 0,
  accumulate: 'duration',
  normalization: 'share',
  radius: 0,
  view: 'heatmap',
  colorScale: migrateColorList(['#ffeda0', '#fd8d3c', '#bd0026']),
  scaleMax: 0,
  opacity: 70,
  maskColor: '#000000',
  maskOpacity: 90,
  showFixations: false,
  background: 'image',
  playbackSpeed: 1,
}

/** Everything a user sees that rests on these facts; the heatmap null where it has no fixation to draw. */
function outcome(engine: DataEngine) {
  const map = getFixationHeatmapData(engine, SETTINGS)
  return {
    reason: map.kind === 'ok' ? null : map.reason,
    radius: map.kind === 'ok' ? map.data.radius : null,
    degrees: map.kind === 'ok' ? map.data.radiusDegrees : null,
    title: map.kind === 'ok' ? heatmapLegendTitle(SETTINGS, map.data) : '',
    open: placementOpen(engine, 0),
    text: positionsText(engine, [0]),
  }
}

/** What is true of one recording, given what its file and the user said. */
function truth(kind: Given, typed: Typed) {
  const g = GIVEN[kind]
  const px = g.display || typed.px
  const undescribed = g.frame === 'unknown'
  // Shares are pixels only once picked and multiplied by a known size; pixels picked as shares need the size too.
  const inPixels = undescribed && typed.coordinates ? px : at(kind) !== 'shares'
  return { located: at(kind) !== 'nowhere', onScreen: g.frame !== 'picture', px, undescribed, inPixels, angle: inPixels && (g.display || (typed.px && typed.mm)) && (g.eyes || typed.distance) }
}

describe('whatever a study lacks', () => {
  it.each(KINDS.flatMap(a => KINDS.map(b => [a, b] as const)))('%s beside %s: every typed part, rule and picture size gives a true, finishable state', (a, b) => {
    const kinds = [a, b]
    for (const [width, height] of [[1920, 1080], [800, 600]]) {
      const engine = engineFor(kinds, width, height)
      for (const typed of TYPED) {
        engine.applyMedia(screenRow(typed))
        const facts = kinds.map(k => truth(k, typed))
        const shown = facts.filter(f => f.located)
        const gaze = shown.filter(f => f.onScreen)
        for (const fit of FITS) {
          engine.applyMedia(fitRow(fit))
          const at = JSON.stringify({ kinds, width, typed, fit })
          const o = outcome(engine)

          // A plot wherever a fixation has a position, with a usable radius; else the reason.
          // Pixels picked as shares by mistake can all miss the picture: said as that.
          const misread = typed.coordinates && kinds.every(k => k === 'csv' || k === 'nowhere')
          if (shown.length === 0) expect(o.reason, at).toBe('no-coordinates')
          else expect(misread ? [null, 'none-on-media'] : [null], at).toContain(o.reason)
          if (o.radius !== null) {
            expect(o.radius > 0 && Number.isFinite(o.radius), at).toBe(true)
            // Degrees are said exactly when every recording on the map has them.
            expect(o.degrees !== null, at).toBe(shown.every(f => f.onScreen && f.angle))
            expect(o.title.includes('°'), at).toBe(o.degrees !== null)
          }

          // A question stands exactly while the answer can move AOI hits, and the export says so.
          const px = gaze.every(f => f.px)
          const open =
            gaze.length === 0 ? null
            : fit === 'unknown' ? null
            : gaze.some(f => !f.inPixels) || ((fit === null || needsScreen(fit)) && !px) ? 'screen'
            : fit === null && width !== 1920 ? 'rule' : null
          expect(o.open, at).toBe(open)
          // The picture lies under a person's gaze only by a rule that can be worked out, and gaze in the screen's pixels; else hits are missing, never guessed.
          const placed = gaze.map(f => f.inPixels && fit !== 'unknown' && (f.px || fit === null || !needsScreen(fit)))
          const media = engine.metadata?.media
          const regions = media ? kinds.flatMap((k, p) => (truth(k, typed).located && truth(k, typed).onScreen ? [engine.cells?.shown(media, 0, p)?.region ?? null] : [])) : []
          expect(regions.map(r => r !== null), at).toEqual(placed)
          expect(o.text.includes('For 1 stimulus (S0), how the picture'), at).toBe(open !== null && fit === null && placed.includes(true))
          expect(o.text.includes('hits of AOIs drawn on it are missing'), at).toBe(placed.includes(false))
          expect(o.text.includes('does not state how gaze coordinates count'), at).toBe(gaze.some(f => f.undescribed))

          // And the answers settle it: at most the screen, then the rule, neither asked twice.
          if (open !== null) {
            const coordinates = typed.coordinates || kinds.includes('shares')
            if (open === 'screen') engine.applyMedia(screenRow({ ...typed, px: true, coordinates }))
            expect(placementOpen(engine, 0), at).not.toBe('screen')
            engine.applyMedia(fitRow(fit ?? 'corner'))
            expect(placementOpen(engine, 0), at).toBeNull()
            engine.applyMedia(screenRow(typed))
            engine.applyMedia(fitRow(fit))
          }
        }
      }
    }
  })

  it('asks for the screen, and says so in the export, while picked coordinates wait for its size', () => {
    const engine = engineFor(['csv', 'csv'], 800, 600)
    engine.applyMedia(fitRow('corner'))
    expect(placementOpen(engine, 0)).toBeNull()
    expect(positionsText(engine, [0])).toBe('The file does not state how gaze coordinates count for 2 recordings; they were read as pixels from the top left (assumed).')
    const pick = (px: boolean): MediaPatch => ({ screens: [{ id: 0, row: { stimulus: EVERY, recording: SHARED, widthPx: px ? 1920 : Number.NaN, heightPx: px ? 1080 : Number.NaN, widthMm: Number.NaN, heightMm: Number.NaN, distanceMm: Number.NaN } }], coordinates: [{ id: 0, row: { recording: SHARED, coordinates: 'px-bottom-left' } }] })
    engine.applyMedia(pick(false))
    expect(placementOpen(engine, 0)).toBe('screen')
    expect(positionsText(engine, [0])).toContain('pixels from the bottom left (set by hand, but not in pixels of the screen')
    engine.applyMedia(pick(true))
    expect(placementOpen(engine, 0)).toBeNull()
    expect(engine.cells?.y?.[0]).toBe(980)
    expect(positionsText(engine, [0])).toContain('pixels from the bottom left (set by hand).')
  })

  it('ends the same whatever order the answers came in', () => {
    const steps: ((t: Typed) => Typed)[] = [t => ({ ...t, px: true }), t => ({ ...t, mm: true }), t => ({ ...t, distance: true })]
    const orders = [[0, 1, 2, 3], [3, 2, 1, 0], [2, 0, 3, 1], [1, 3, 0, 2]]
    const ends = orders.map(order => {
      const engine = engineFor(['csv', 'eyes'], 800, 600)
      let typed: Typed = { px: false, mm: false, distance: false, coordinates: false }
      for (const step of order) {
        if (step === 3) engine.applyMedia(fitRow('fit'))
        else {
          typed = steps[step](typed)
          engine.applyMedia(screenRow(typed))
        }
        outcome(engine)
      }
      return outcome(engine)
    })
    for (const end of ends) expect(end).toEqual(ends[0])
    expect(ends[0].open).toBeNull()
    expect(ends[0].degrees).not.toBeNull()
  })
})
