/**
 * The scarf's view and data: what deriveScarfView hands the host, the sync offers and what the
 * legend lists. The scene kit itself is tested in tests/render/kit-scarf.test.ts.
 */
import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { ingest } from '$lib/data/ingest/ingest'
import { makeTestEngine } from './helpers/testEngine'
import { FIXATION_CATEGORY_ID } from '../src/lib/data/binary/schema'
import {
  deriveScarfView,
  getScarfData,
  isAutoRange,
  scarfOwnMax,
  type ScarfInput,
} from '$lib/plots/scarf/core/view'
import { prepareScarf } from '$lib/plots/scarf/core/scenePrepare'
import type { ScarfData, ScarfPlotSettings } from '$lib/plots/scarf/types'
import { scarfPlotDefinition } from '$lib/plots/scarf/definition'
import { highlightRef, type HighlightRef } from '$lib/data/highlightRef'

const aoi = (id: number) => highlightRef('aoi', id)
const NO_AOI = aoi(-1)
const OUTSIDE = aoi(-2)

const SETTINGS: ScarfPlotSettings = {
  stimulusId: 1,
  timeline: 'absolute',
  timelineStart: 0,
  timelineEnd: 0,
}

/** Two participants over [0, 400] ms; participant 0 has one event [50, 150]. */
function buildEngine(withEvents: boolean, participants = 2) {
  const rows = [
    [
      [0, 100, FIXATION_CATEGORY_ID, 1],
      [110, 210, 1],
      [220, 400, FIXATION_CATEGORY_ID, 2],
    ],
    [
      [0, 200, FIXATION_CATEGORY_ID, 2],
      [300, 400, FIXATION_CATEGORY_ID],
    ],
  ].slice(0, participants)
  return makeTestEngine([[], rows], {
    aoiData: [[], [null, ['A1', 'A1', '#e41a1c'], ['A2', 'A2', '#377eb8']]],
    aoiOrderVector: [[], [1, 2]],
    categories: [
      ['Fixation', 'Fixation', '#000000'],
      ['Saccade', 'Saccade', '#cccccc'],
    ],
    ...(withEvents
      ? {
          eventData: [[], [['Ev', 'Ev', '#3366cc']]],
          eventOrderVector: [[], [0]],
          events: [[], [[[50, 100], []]]],
        }
      : {}),
  })
}

function input(data: ScarfData, over: Partial<ScarfInput> = {}): ScarfInput {
  return {
    data,
    settings: SETTINGS,
    getTooltipContent: (pid, order) => [{ key: 'Segment', value: `${pid}:${order}` }],
    ...over,
  }
}

describe('scarf view', () => {
  it('derives the data\'s own extent and the segment tooltip from the engine', () => {
    const engine = buildEngine(false)
    const view = deriveScarfView(engine, SETTINGS)!
    expect(scarfOwnMax(engine, SETTINGS)).toBe(400)
    expect(scarfOwnMax(engine, { ...SETTINGS, timeline: 'ordinal' })).toBe(3)
    expect(scarfOwnMax(engine, { ...SETTINGS, timeline: 'relative' })).toBe(0)
    const pid = view.input.data.participants[0].id
    expect(view.input.getTooltipContent(pid, 0, 'No AOI')).toContainEqual({ key: 'Duration', value: '100 ms' })
    // Highlights reach the kit in its state, never in the input.
    expect(view.input).not.toHaveProperty('highlights')
  })

  it('joins the timeline sync only with a fully auto range', () => {
    expect(isAutoRange(SETTINGS)).toBe(true)
    expect(isAutoRange({ ...SETTINGS, timelineEnd: 300 })).toBe(false)
    // An ordinal range is its own keys.
    expect(isAutoRange({ ...SETTINGS, timeline: 'ordinal', timelineEnd: 300 })).toBe(true)
    expect(isAutoRange({ ...SETTINGS, timeline: 'relative' })).toBe(false)
  })
})

describe('scarf legend lists what the plot draws', () => {
  const legendIds = (i: ScarfInput) => Array.from(prepareScarf(i.data).legend.refs)
  // Participant 1's [300, 400] fixation is in no AOI; participant 0's [110, 210] is a saccade.
  const ranged = { ...SETTINGS, timelineStart: 0, timelineEnd: 100 }

  it('lists No AOI and a non-fixation type only where a row draws them, every AOI always', () => {
    const engine = buildEngine(false)
    const full = getScarfData(engine, SETTINGS)
    const early = getScarfData(engine, ranged)
    if (!full || !early) throw new Error('no data')
    expect(legendIds(input(full))).toEqual([aoi(0), aoi(1), NO_AOI, highlightRef('category', 1)])

    // The first 100 ms hold only fixations in A1 and A2.
    expect(legendIds(input(early, { settings: ranged }))).toEqual([aoi(0), aoi(1)])
    // The styles stay whole; only the list shrinks.
    expect(early.stylingAndLegend.aoi.map(a => a.identifier)).toEqual([aoi(0), aoi(1), NO_AOI])
    // A highlight of an item it does not list dims nothing: the kit dims only listed refs.
    expect(early.listed.has(NO_AOI)).toBe(false)
  })

  it('a synced group lists the union of what its plots draw; export lists its own', () => {
    const engine = buildEngine(false)
    const spec = scarfPlotDefinition.sync?.find(s => s.channel === 'scarf-legend')
    if (!spec || spec.combine !== 'union' || !spec.input) throw new Error('scarf-legend is a union channel')
    const ownView = deriveScarfView(engine, SETTINGS)
    const item = { type: 'scarf', w: 20, h: 10 }
    // The timeline's group: one timeline mode and width, a fully auto range.
    expect(spec.offer({ settings: SETTINGS, view: ownView, item, engine })).toEqual({
      key: ['absolute', 20],
      own: ownView?.input.data.listed,
    })
    expect(spec.offer({ settings: ranged, view: ownView, item, engine })).toBeNull()

    // The export derives the view alone: its own items.
    const rangedView = deriveScarfView(engine, ranged)
    if (!rangedView) throw new Error('no view')
    expect([...rangedView.input.data.listed]).toEqual([aoi(0), aoi(1)])
    const union = new Set([...rangedView.input.data.listed, NO_AOI])
    const synced = { ...rangedView.input, ...spec.input(rangedView, union) }
    expect(legendIds({ ...synced, settings: ranged })).toEqual([aoi(0), aoi(1), NO_AOI])
  })
})

describe('scarf on a stimulus with a picture', () => {
  it('draws a fixation off the picture as an Outside the stimulus slice, after No AOI', async () => {
    const name = 'demo.gazeplotter'
    const file = new File([await readFile(resolve(__dirname, '../static/data', name))], name)
    const { engine } = await ingest([file], { prompts: {} })
    const meta = engine.metadata
    if (!meta) throw new Error('no dataset')
    const stimulusId = Array.from({ length: meta.stimuli.partIds }, (_, s) => s).find(s => meta.stimuli.itemName[s] === 'Yarbus Free viewing') ?? -1
    const data = (hideNoAoi: boolean) => getScarfData(engine, { ...SETTINGS, stimulusId, hideNoAoi })
    const slicesOf = (d: ScarfData | null, identifier: HighlightRef) => {
      const style = d?.stylingAndLegend.aoi.findIndex(a => a.identifier === identifier) ?? -1
      return style < 0 ? 0 : (d?.gazeSource.resolvedSliceStyles.subarray(0, d.gazeSource.resolvedSliceStart.at(-1)).filter(s => s === style).length ?? 0)
    }

    const shown = data(false)
    const fixations = shown?.legendData.groups.find(g => g.title === 'Fixations')?.items ?? []
    expect(fixations.slice(-2).map(i => [i.identifier, i.name, i.color])).toEqual([
      [NO_AOI, meta.noAoiTreatment.displayedName, meta.noAoiTreatment.color],
      [OUTSIDE, 'Outside the stimulus', '#3b3b3b'],
    ])
    expect(slicesOf(shown, OUTSIDE)).toBeGreaterThan(0)
    expect(slicesOf(shown, NO_AOI)).toBeGreaterThan(0)

    // AOIs only: neither entry is a style, and their fixations draw nothing.
    const aoisOnly = data(true)
    expect(aoisOnly?.stylingAndLegend.aoi.map(a => a.identifier)).not.toContain(OUTSIDE)
    expect(aoisOnly?.stylingAndLegend.aoi.map(a => a.identifier)).not.toContain(NO_AOI)
    const sliceTotal = (d: ScarfData | null) => d?.gazeSource.resolvedSliceStart.at(-1) ?? 0
    expect(sliceTotal(shown) - sliceTotal(aoisOnly)).toBe(slicesOf(shown, OUTSIDE) + slicesOf(shown, NO_AOI))

    // Outside the stimulus is listed where a row draws it, and not in a window
    // where none does: a range ending before the first fixation off the picture.
    expect(shown?.listed.has(OUTSIDE)).toBe(true)
    const gs = shown?.gazeSource
    const style = shown?.stylingAndLegend.aoi.findIndex(a => a.identifier === OUTSIDE) ?? -1
    let firstOutside = Infinity
    if (gs) {
      for (let p = 0; p < gs.participantIds.length; p++) {
        const { startIndex, endIndex } = gs.reader.range(stimulusId, gs.participantIds[p])
        for (let i = startIndex; i < endIndex; i++) {
          const slot = gs.resolvedSlotBase[p] + i - startIndex
          const styles = gs.resolvedSliceStyles.subarray(gs.resolvedSliceStart[slot], gs.resolvedSliceStart[slot + 1])
          if (styles.includes(style)) firstOutside = Math.min(firstOutside, gs.reader.startMs[i])
        }
      }
    }
    expect(firstOutside).toBeGreaterThan(1)
    const before = getScarfData(engine, { ...SETTINGS, stimulusId, timelineStart: 0, timelineEnd: firstOutside })
    expect(before?.listed.has(OUTSIDE)).toBe(false)
    expect(before?.stylingAndLegend.aoi.map(a => a.identifier)).toContain(OUTSIDE)
  }, 60_000)
})
