import type { SampleRecord } from '$lib/data/evidence/types'
import type { DataType } from '$lib/data/types'
import { gazeSources, geometryOf, resolveScreen, trackedOf, type GazeSource } from '$lib/data/media/screens'

/** A sample record with the geometry its own display and eye positions give, nothing typed. */
export const sourceOf = (record: SampleRecord): GazeSource => {
  const geometry = geometryOf(record, resolveScreen(trackedOf(record), { stated: null, base: null }))
  return { record, stretches: geometry && [{ startUs: -Infinity, endUs: Infinity, geometry }] }
}

/** Every sample record of a study with its geometry, the typed screens included. */
export const sourcesOf = (data: DataType): GazeSource[] => gazeSources(data.evidence, data.media)
