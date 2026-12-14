import type { Answer, IngestQuestion } from '../kernel/question'
import { TOBII_INTERVAL_MARKERS } from './lib/rows/tobiiParsingConfig'

/** Every format question. Plain data: the dialog and the CLI read it without parser code. */

export const TOBII_STIMULI: IngestQuestion = {
  id: 'tobii-stimuli',
  title: 'Tobii Pro Lab stimuli',
  text: 'This export has an Event column. Choose where GazePlotter takes the stimuli from.',
  choices: [
    { word: 'media', label: 'Media column: screen-based and glasses experiments' },
    { word: 'web', label: 'Web stimulus events: each visited URL is a stimulus' },
  ],
  retired: [
    {
      word: 'intervals',
      label: 'Start and end events (IntervalStart, IntervalEnd): glasses experiments',
      offeredIn: '1.x',
      note: () =>
        'Stimuli were made from start and end events (IntervalStart, IntervalEnd) in GazePlotter 1.x and stay as they were. ' +
        'Importing the export again gives a stimulus per media shown, such as a screen recording, and lists them under Events as events that last, usable as a time range. ' +
        'AOIs, backgrounds and plots made on these stimuli do not carry over to a new import.',
    },
    {
      word: 'markers',
      label: 'Your own events: names ending in a start and an end suffix',
      params: ['start', 'end'],
      offeredIn: '1.x',
      note: ([start, end]) =>
        `Stimuli were made from your own start and end events (${start} and ${end}) in GazePlotter 1.x and stay as they were. ` +
        'Importing the export again gives a stimulus per media shown, such as a screen recording; pair these events under Events (Pair start and end events) to use them as a time range. ' +
        'AOIs, backgrounds and plots made on these stimuli do not carry over to a new import.',
    },
  ],
  earlier: earlierTobiiAnswer,
  initial: 'media',
}

/**
 * The Tobii answer as GazePlotter 1.7 to 1.10 saved it, without the question
 * id: `WebStimulus`, ` IntervalStart; IntervalEnd` or `<start>;<end>` (1.7,
 * 1.8), then a JSON config (1.9, 1.10). Media was saved as nothing.
 */
function earlierTobiiAnswer(saved: string): Answer | null {
  if (saved === 'WebStimulus') return { word: 'web', params: [] }
  if (!saved.startsWith('{')) {
    const parts = saved.split(';')
    return parts.length === 2 ? suffixAnswer(parts[0], parts[1]) : null
  }
  let config: unknown
  try {
    config = JSON.parse(saved)
  } catch {
    return null
  }
  if (typeof config !== 'object' || config === null) return null
  if ('stimulusWeb' in config && config.stimulusWeb === true) return { word: 'web', params: [] }
  if (!('stimulusStartSuffix' in config) || !('stimulusEndSuffix' in config)) return null
  const { stimulusStartSuffix: start, stimulusEndSuffix: end } = config
  return typeof start === 'string' && typeof end === 'string' ? suffixAnswer(start, end) : null
}

/** A start and end suffix as 1.x read them: Tobii's own pair is the intervals choice. */
function suffixAnswer(start: string, end: string): Answer {
  const pair = [start.trim(), end.trim()]
  const { startSuffix, endSuffix } = TOBII_INTERVAL_MARKERS
  return pair[0] === startSuffix && pair[1] === endSuffix ? { word: 'intervals', params: [] } : { word: 'markers', params: pair }
}

export const BEGAZE_EYE: IngestQuestion = {
  id: 'begaze-eye',
  title: 'SMI BeGaze eye',
  text: 'This export has events of both eyes. GazePlotter reads one eye, so no fixation is counted twice.',
  choices: [
    { word: 'left', label: 'Left eye' },
    { word: 'right', label: 'Right eye' },
  ],
}

export const QUESTIONS: readonly IngestQuestion[] = [TOBII_STIMULI, BEGAZE_EYE]
