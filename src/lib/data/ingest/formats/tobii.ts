import { defineRowFormat } from './lib/rows/defineRowFormat'
import { TobiiRowParser } from './lib/rows/TobiiRowParser'
import { tobiiConfig } from './lib/rows/tobiiParsingConfig'
import { TOBII_STIMULI } from './questions'

/**
 * Tobii Pro Lab TSV export. Two type ids from one sniffer: files carrying
 * an `Event` column resolve to 'tobii-with-event' and ask where stimuli come
 * from (`questions.ts`).
 */
export const tobiiFormat = defineRowFormat({
  ids: ['tobii', 'tobii-with-event'],
  displayName: 'Tobii Pro Lab',
  detect: probe => {
    if (!probe.headerRow.includes('Recording timestamp')) return null
    // Scope the Event sniff to the HEADER COLUMNS: an 'Event' substring
    // anywhere in the first 256 KB of data (media file names, recording
    // names, AOI names) must not force the question.
    const columns = probe.headerRow.split('\t')
    return columns.includes('Event') ? 'tobii-with-event' : 'tobii'
  },
  columnDelimiter: '\t',
  ask: { question: TOBII_STIMULI, when: typeId => typeId === 'tobii-with-event' },
  emptyDatasetError: answer =>
    answer && answer.word !== 'media'
      ? 'No intervals to form stimuli were found. Try default media parsing.'
      : null,
  createRowParser: ctx =>
    new TobiiRowParser(
      ctx.header,
      tobiiConfig(ctx.answer),
      ctx.settings.columnDelimiter,
      ctx.settings.encoding,
      ctx.headerBytes
    ),
})
