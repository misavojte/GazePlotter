import { enumParam, type ParamOption } from './params'

/** What a sequence measure does with fixations in no AOI (No AOI and Outside the stimulus). */
export type NoAoiHandling = 'keep' | 'skip_outside' | 'skip'

const OPTIONS: readonly ParamOption<NoAoiHandling>[] = [
  {
    value: 'keep',
    label: 'Keep',
    help: 'Each stays in the sequence as a step of its own.',
    helpWith: { stimulusSize: 'Fixations on and off the picture or video are separate steps.' },
  },
  {
    value: 'skip_outside',
    label: 'Skip Outside the stimulus',
    onlyWith: 'stimulusSize',
    worksAs: 'keep',
    help: 'Outside the stimulus is taken out of the sequence; the rest stay as steps of their own.',
    helpWithout: { stimulusSize: 'Here no stimulus has a picture or video of known size, so this works as Keep.' },
  },
  {
    value: 'skip',
    label: 'Skip',
    help: 'They are taken out of the sequence: A, a fixation in no AOI, B reads as A, B.',
    helpWith: { stimulusSize: 'Fixations on and off the picture or video are both taken out.' },
  },
]

/**
 * The one setting of every sequence measure, with the family's default.
 * Stored only when it differs from that default, so an instance made before
 * it keeps its saved form; the label names it only then.
 */
export const noAoiParam = (defaultValue: NoAoiHandling) =>
  enumParam('no_aoi', 'Fixations in no AOI', defaultValue, OPTIONS, {
    description: 'Fixations that hit no AOI.',
    descriptionWith: { stimulusSize: 'Those off the picture or video are Outside the stimulus.' },
    storedOnlyWhenSet: true,
    toLabel: v =>
      v === defaultValue
        ? null
        : v === 'keep'
          ? 'Fixations in no AOI kept'
          : v === 'skip'
            ? 'Fixations in no AOI skipped'
            : 'Outside the stimulus skipped',
  })

/**
 * Whether a fixation in plot slot `slot` stays in a sequence: an AOI always,
 * No AOI unless Skip, Outside only under Keep. Taking out comes before
 * anything else a measure does with the sequence (visits, collapse,
 * recurrence, encoding), so A, x, B reads as A, B. Where Outside cannot occur
 * no fixation has its slot, so Skip Outside the stimulus acts as Keep. A
 * fixation nobody can judge (`MISSING`) is in no sequence.
 */
export const inSequence = (h: NoAoiHandling, slot: number, noAoiSlot: number): boolean =>
  slot >= 0 && (slot < noAoiSlot || (slot === noAoiSlot ? h !== 'skip' : h === 'keep'))

