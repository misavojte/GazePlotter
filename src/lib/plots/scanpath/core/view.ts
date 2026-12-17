import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { mediumOfCell, participantItemOf } from '$lib/data/engine/selectors/entitySelectors'
import { definePlotView, plotView } from '$lib/plots/definePlot'
import type { PlotPlaceholderContent } from '$lib/plots/shared/placeholderContent'
import { trailLengthOf } from '$lib/plots/shared/playbackFields'
import { lockEventOf, noRangePlaceholder, takesEvery } from '$lib/plots/shared/timeRange'
import { coveredPlay } from '$lib/plots/shared/stimulusSpace'
import { scanpathSceneKit } from './sceneKit'
import { getScanpathData } from './transformer'
import type { ScanpathPlotSettings, ScanpathTransformResult, ScanpathUnavailableReason } from '../types'

const PLACEHOLDERS: Record<Exclude<ScanpathUnavailableReason, 'no-window'>, PlotPlaceholderContent> = {
  'no-spatial-data': {
    message: 'Missing spatial coordinate data:',
    steps: ['Upload a dataset containing spatial information'],
  },
  'no-fixations': {
    message: 'No fixations recorded for this participant on this stimulus.',
    steps: ['Pick another Participant or Stimulus'],
  },
  'no-spatial-coords': {
    message: 'No spatial coordinates recorded for this participant on this stimulus.',
    steps: ['Pick another Participant or Stimulus'],
  },
  'none-in-range': {
    message: 'No fixations in the selected time range.',
    steps: ['Widen the Time range', 'Pick another Participant or Stimulus'],
  },
}

function dressScanpathInput(
  engine: DataEngine,
  result: ScanpathTransformResult,
  settings: ScanpathPlotSettings
) {
  const data = result.kind === 'ok' ? result.data : null
  // An ok result has at least one fixation; the last one ends the data.
  const last = data?.fixations[data.fixations.length - 1]
  return {
    settings,
    /** The participant item the plot's row counts for: what the cursor names. */
    participant: participantItemOf(engine, settings.participantId),
    data,
    dataEnd: last ? last.start + last.duration : null,
    // One participant: an event range is their own window, so playback runs on it in recording time.
    span: data?.window ?? { start: 0, end: 0 },
    playbackOff: null,
    covered: data && last ? coveredPlay(data.spans, takesEvery(settings), lockEventOf(settings), last.start + last.duration) : null,
    unavailableMessage:
      result.kind === 'ok'
        ? null
        : result.reason === 'no-window'
          ? noRangePlaceholder(result.detail ?? 'no range')
          : PLACEHOLDERS[result.reason],
    // The participant's own screen on the stimulus.
    medium: mediumOfCell(engine, settings.stimulusId, settings.participantId),
    trailLength: trailLengthOf(settings, engine),
  }
}

/** What a scanpath draws, screen and export. */
export function scanpathInput(engine: DataEngine, settings: ScanpathPlotSettings) {
  return dressScanpathInput(engine, getScanpathData(engine, settings), settings)
}

export type ScanpathInput = ReturnType<typeof scanpathInput>

/** The scene kit over the input; the input is also the stimulus the host's player reads. */
export function deriveScanpathView(engine: DataEngine, settings: ScanpathPlotSettings) {
  const input = scanpathInput(engine, settings)
  return plotView(scanpathSceneKit, input, { stimulus: input })
}

export const scanpathViewConfig = definePlotView({
  displayKeys: [
    'showFixationOrder',
    'showNumbers',
    'colorMode',
    'colorScale',
    'solidColor',
    'background',
    'trailLength',
    'playbackSpeed',
  ] as const satisfies readonly (keyof ScanpathPlotSettings & string)[],
  compute: (engine: DataEngine, settings: ScanpathPlotSettings) => getScanpathData(engine, settings),
  dress: (engine, result, settings) => {
    const input = dressScanpathInput(engine, result, settings)
    return plotView(scanpathSceneKit, input, { stimulus: input })
  },
})
