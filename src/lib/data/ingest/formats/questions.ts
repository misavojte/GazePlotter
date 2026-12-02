import type { IngestQuestion } from '../kernel/question'

/** Every format question. Plain data: the dialog and the CLI read it without parser code. */

export const TOBII_STIMULI: IngestQuestion = {
  id: 'tobii-stimuli',
  title: 'Tobii Pro Lab stimuli',
  text: 'This export has an Event column. Choose where GazePlotter takes the stimuli from.',
  choices: [
    { word: 'media', label: 'Media column: screen-based experiments' },
    { word: 'intervals', label: 'Interval events (IntervalStart, IntervalEnd): glasses experiments' },
    { word: 'web', label: 'Web stimulus events: each visited URL is a stimulus' },
    { word: 'markers', label: 'Your own events: names ending in a start and an end suffix', params: ['start', 'end'] },
  ],
  initial: 'media',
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
