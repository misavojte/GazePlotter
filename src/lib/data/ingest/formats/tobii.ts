import { defineRowFormat } from './lib/rows/defineRowFormat'
import { TobiiRowParser } from './lib/rows/TobiiRowParser'
import { TOBII_INTERVAL_MARKERS, tobiiConfig } from './lib/rows/tobiiParsingConfig'
import { TOBII_STIMULI } from './questions'

/**
 * Tobii Pro Lab TSV export. Two type ids from one sniffer: files carrying
 * an `Event` column resolve to 'tobii-with-event' and ask where stimuli come
 * from (`questions.ts`). Its interval markers become interval channels on
 * import, and the gaze mapped onto a snapshot while its interval is open
 * becomes a frame recording (`TobiiRowParser`).
 */
export const tobiiFormat = defineRowFormat({
  ids: ['tobii', 'tobii-with-event'],
  displayName: 'Tobii Pro Lab',
  software: 'Tobii Pro Lab',
  frame: 'screen',
  brings: [
    { key: 'gazeSamples', when: 'the gaze point of each eye' },
    { key: 'visualAngle', when: "each eye's position and gaze point in millimetres, and the recording resolution" },
  ],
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
  intervalMarkers: TOBII_INTERVAL_MARKERS,
  createRowParser: ctx =>
    new TobiiRowParser(
      ctx.header,
      tobiiConfig(ctx.answer),
      ctx.sink,
      ctx.settings.columnDelimiter,
      ctx.settings.encoding,
      ctx.headerBytes
    ),
})
