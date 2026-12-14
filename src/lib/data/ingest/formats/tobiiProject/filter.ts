import { IVT_PRESETS } from '$lib/data/eyeMovements/ivt/ivt'
import { ivtParamsProblem } from '$lib/data/eyeMovements/ivt/params'
import type { IvtEyeSelection, IvtParams } from '$lib/data/eyeMovements/ivt/types'
import type { TobiiGazeFilter } from './database'

/**
 * The project's selected gaze filter as GazePlotter's I-VT parameters. An
 * I-VT filter, built in (Fixation, Attention) or custom, applies as it is.
 * A Raw filter, or one using what GazePlotter's I-VT lacks (reclassifying
 * short fixations as saccades, snapshot-based gaze direction, a noise
 * window that keeps its full size near the ends, an eye selection it does
 * not know), gives the Fixation preset and a note naming what differs. The filter's name is never read: a custom
 * filter's name is free text.
 */
export function ivtParamsOfFilter(filter: TobiiGazeFilter): { params: IvtParams; note: string | null } {
  const preset = (why: string) => ({
    params: IVT_PRESETS.fixation,
    note: `The project's gaze filter ${why}, so GazePlotter classified the gaze samples with I-VT, Fixation preset. Change this on the Classification page.`,
  })
  const ivt = filter.ivt
  if (filter.type === 'Raw' || ivt === null) return preset('keeps raw gaze, with no fixations')
  const eye = EYES.get(filter.eyeSelection)
  const lacks = [
    eye ? '' : `selects eyes as ${filter.eyeSelection}`,
    ivt.reclassifyAsSaccade ? 'reclassifies short fixations as saccades' : '',
    ivt.snapshotBasedGazeDirection ? 'takes gaze direction from snapshots' : '',
    filter.noiseReduction.kind !== 'None' && !filter.noiseReduction.allowSmallerWindowNearEndpoints ? 'keeps the full noise window near the ends' : '',
  ].filter(w => w !== '')
  if (lacks.length > 0 || !eye) return preset(lacks.join(' and '))
  const noise = filter.noiseReduction
  const params: IvtParams = {
    eye,
    gapFillMaxUs: filter.gapFillIn.enabled ? filter.gapFillIn.maxGapMs * 1000 : null,
    noise: noise.kind === 'None' ? null : { kind: noise.kind === 'MovingMedian' ? 'median' : 'mean', samples: noise.windowSamples },
    windowUs: ivt.velocityWindowMs * 1000,
    thresholdDegPerS: ivt.thresholdDegPerS,
    merge: ivt.mergeAdjacent.enabled ? { maxTimeUs: ivt.mergeAdjacent.maxTimeMs * 1000, maxAngleDeg: ivt.mergeAdjacent.maxAngleDeg } : null,
    minFixationUs: ivt.discardShort.enabled ? ivt.discardShort.minDurationMs * 1000 : null,
  }
  const problem = ivtParamsProblem(params)
  return problem ? preset(`has values GazePlotter's I-VT does not take (${problem})`) : { params, note: null }
}

/** Pro Lab's eye selections: `StrictAverage` by Pro Lab's naming of the others, not yet seen in a project. */
const EYES = new Map<string, IvtEyeSelection>([
  ['Average', 'average'],
  ['Left', 'left'],
  ['Right', 'right'],
  ['StrictAverage', 'strictAverage'],
])
