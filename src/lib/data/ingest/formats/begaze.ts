import { defineRowFormat } from './lib/rows/defineRowFormat'
import { BeGazeRowParser, hasBothEyes } from './lib/rows/BeGazeRowParser'
import { BEGAZE_EYE } from './questions'

/** SMI BeGaze event-statistics TSV export; asks which eye when it holds both. */
export const beGazeFormat = defineRowFormat({
  ids: ['begaze'],
  displayName: 'SMI BeGaze',
  software: 'SMI BeGaze',
  frame: 'screen',
  brings: [],
  detect: probe =>
    probe.slice.includes('Event Start Trial Time [ms]') &&
    probe.slice.includes('Event End Trial Time [ms]')
      ? 'begaze'
      : null,
  columnDelimiter: '\t',
  ask: { question: BEGAZE_EYE, when: (_, probe) => hasBothEyes(probe.slice, probe.rowDelimiter, '\t') },
  createRowParser: ctx =>
    new BeGazeRowParser(
      ctx.header,
      ctx.settings.columnDelimiter,
      ctx.settings.encoding,
      (ctx.answer?.word as 'left' | 'right' | undefined) ?? null,
      ctx.fileName
    ),
})
