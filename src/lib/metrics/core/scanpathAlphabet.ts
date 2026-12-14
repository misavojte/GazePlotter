/**
 * The scanpath alphabet, shared by the encoder, the ScanGraph export and the
 * OGAMA import. Pure and import-free, so the ingest worker can read it
 * without loading the metric engine.
 */

/** The letter policy: plot slot i (the i-th shown AOI) encodes as 'A'+i.
 *  The ScanGraph export's key line inverts it with {@link aoiLetterIndexOf};
 *  change one only through these two helpers. */
export const aoiLetter = (index: number): string =>
  String.fromCharCode(65 + index)

export const aoiLetterIndexOf = (letter: string): number =>
  letter.charCodeAt(0) - 65

/** A fixation in No AOI. ScanGraph keeps it as a symbol (it drops '#'). */
export const NO_AOI_SYMBOL = '-'

/** A fixation Outside the stimulus. */
export const OUTSIDE_SYMBOL = '+'

/**
 * The symbol of a fixation in plot slot `slot`: an AOI's letter below
 * `noAoiSlot`, then No AOI, then Outside (the slot after No AOI).
 */
export const symbolOf = (slot: number, noAoiSlot: number): string =>
  slot < noAoiSlot ? aoiLetter(slot) : slot === noAoiSlot ? NO_AOI_SYMBOL : OUTSIDE_SYMBOL

/** Symbols an imported scanpath reads as a fixation in no AOI: the two above, and '#', which files before 1.12 wrote. */
export const READ_AS_NO_AOI: ReadonlySet<string> = new Set(['#', NO_AOI_SYMBOL, OUTSIDE_SYMBOL])
