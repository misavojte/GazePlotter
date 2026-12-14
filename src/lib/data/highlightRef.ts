/**
 * Plot highlights. A highlighted entity is one packed integer, the same in every
 * plot, in memory and in the workspace file: `(id << 3) | kind`. The id keeps
 * its sign (No AOI is the AOI layer's -1, Outside the stimulus -2) and stays a
 * small integer up to 2^27. Plots link them across a multi-selection
 * (`plots/shared/highlightLink.ts`).
 */

const KIND_CODE = { aoi: 0, category: 1, event: 2, stimulus: 3, participant: 4 } as const
const KIND_BITS = 3
const KIND_MASK = (1 << KIND_BITS) - 1

/** What a highlight names: the AOI layer (AOIs by slot, No AOI, Outside), an eye-movement type, an event channel, a stimulus, a participant. */
export type HighlightKind = keyof typeof KIND_CODE

declare const highlightRefBrand: unique symbol
export type HighlightRef = number & { readonly [highlightRefBrand]: true }

export const highlightRef = (kind: HighlightKind, id: number): HighlightRef =>
  ((id << KIND_BITS) | KIND_CODE[kind]) as HighlightRef

export const isKind = (ref: HighlightRef, kind: HighlightKind): boolean => (ref & KIND_MASK) === KIND_CODE[kind]

export const idOf = (ref: HighlightRef): number => ref >> KIND_BITS

/** AOI-layer entries and event channels are per stimulus; types, stimuli and participants study-wide. */
export const isStimulusScoped = (ref: HighlightRef): boolean => isKind(ref, 'aoi') || isKind(ref, 'event')
