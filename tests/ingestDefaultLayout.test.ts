import { describe, expect, it } from 'vitest'
import { IngestService } from '$lib/session/ingestService.svelte'
import { createIngestDeps } from './helpers/ingestServiceHarness'
import {
  DEFAULT_GRID_STATE_DATA,
  EVENT_ONLY_GRID_STATE_DATA,
  defaultLayoutFor,
  type GridItemSnapshot,
} from '$lib/workspace'
import type { DataType } from '$lib/data/types'
import { maskOf } from '$lib/data/capabilities'
import { buildDataTypeFromCsvEvents } from '$lib/data/ingest/formats/csvEvent'
import { makeDataType } from './helpers/dataTypeFixtures'

// Layout resolution in the ingest apply: data-carried gridItems beat the
// data-chosen default, which a host layout replaces for gaze data.

const LAYOUT: GridItemSnapshot[] = [{ type: 'scarf', x: 0, y: 0 }]

function makeService() {
  const { deps } = createIngestDeps()
  return {
    service: new IngestService({ ...deps, defaultLayout: LAYOUT } as any),
    deps,
  }
}

const GAZE = maskOf(['eyeMovements'])

/** Fixations without gaze points, one participant on one stimulus. */
const gazeData = (): DataType => makeDataType([[[[0, 100, 0]]]])

function parsedData(
  gridItems?: GridItemSnapshot[],
  data: DataType = gazeData()
) {
  return {
    version: 4,
    data,
    gridItems,
    reads: [],
    current: { fileNames: ['a.csv'], fileSizes: [1], parseDate: '' },
  } as any
}

describe('ingest layout resolution', () => {
  it('applyEmpty resets to the session default', () => {
    const { service, deps } = makeService()
    service.applyEmpty()
    expect(deps.grid.reset).toHaveBeenCalledWith(LAYOUT)
  })

  it('applyParsedData without gridItems falls back to the session default', () => {
    const { service, deps } = makeService()
    service.applyParsedData(parsedData())
    expect(deps.grid.reset).toHaveBeenCalledWith(LAYOUT)
  })

  it('gridItems carried by the data always win', () => {
    const carried: GridItemSnapshot[] = [{ type: 'aoiComparison', x: 0, y: 0 }]
    const { service, deps } = makeService()
    service.applyParsedData(parsedData(carried))
    expect(deps.grid.reset).toHaveBeenCalledWith(carried)
  })

  it('event-only data opens its own layout even under a host layout', () => {
    const { service, deps } = makeService()
    service.applyParsedData(
      parsedData(undefined, buildDataTypeFromCsvEvents([{ stimulus: 'S', participant: 'P', channel: 'Click', start: 10, duration: 0 }]).data)
    )
    expect(deps.grid.reset).toHaveBeenCalledWith(EVENT_ONLY_GRID_STATE_DATA)
  })

  it('Reset Layout target is the layout the visible dataset opened with', () => {
    const carried: GridItemSnapshot[] = [{ type: 'aoiComparison', x: 0, y: 0 }]
    const { service } = makeService()
    service.applyParsedData(parsedData(carried))
    expect(service.loadedLayout).toEqual(carried)
    service.applyParsedData(parsedData())
    expect(service.loadedLayout).toEqual(LAYOUT)
  })
})

describe('defaultLayoutFor', () => {
  it('spatial gaze data gets the scanpath on top, plus every gaze plot', () => {
    const layout = defaultLayoutFor(GAZE | maskOf(['gazePositions']))
    expect(layout[0]).toMatchObject({ type: 'scanpath', x: 0, y: 0 })
    expect(layout.map(i => i.type).sort()).toEqual(
      ['scanpath', ...DEFAULT_GRID_STATE_DATA.map(i => i.type)].sort()
    )
  })

  it('non-spatial gaze data and empty data get the gaze layout', () => {
    expect(defaultLayoutFor(GAZE)).toBe(DEFAULT_GRID_STATE_DATA)
    expect(defaultLayoutFor(0)).toBe(DEFAULT_GRID_STATE_DATA)
  })

  it('an event-only study gets the event layout, a study with eye movements and events the gaze one', () => {
    expect(defaultLayoutFor(maskOf(['events']))).toBe(EVENT_ONLY_GRID_STATE_DATA)
    expect(defaultLayoutFor(maskOf(['eyeMovements', 'events']))).toBe(DEFAULT_GRID_STATE_DATA)
  })
})
