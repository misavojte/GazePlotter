import type { SampleRecord } from '$lib/data/evidence/types'
import type { DataType } from '$lib/data/types'
import { gazeSources, geometryOf, hasOrigins, resolveScreen, screensOf, type GazeSource } from '$lib/data/media/screens'

/** A sample record with the geometry its own display and eye positions give, nothing typed. */
export const sourceOf = (record: SampleRecord): GazeSource => ({ record, geometry: geometryOf(record, resolveScreen(record.display ?? null, hasOrigins(record) ? record.eyeDistanceMm : null, 'screen', null, null)) })

/** Every sample record of a study with its geometry, the typed screens included. */
export const sourcesOf = (data: DataType): GazeSource[] => gazeSources(data.evidence, screensOf(data.evidence, data.media))
