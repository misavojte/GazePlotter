import { isRecord } from '$lib/data/fields'
import type { I2mcParams } from './i2mc/types'
import type { IvtParams } from './ivt/types'

/** The parameters of each method GazePlotter classifies eye movements with. */
export interface ClassifierParams {
  ivt: IvtParams
  i2mc: I2mcParams
}

export type ClassifierMethod = keyof ClassifierParams

/** One method's setting: its parameters and the algorithm version of the build whose rows the study holds. */
export interface ClassifierOf<M extends ClassifierMethod> {
  method: M
  params: ClassifierParams[M]
  version: number
}

/**
 * The study's classification setting, saved in `workspace.json` as
 * `classification`: who classifies the eye movements every recording reads.
 * Null: the files' own (the eye tracker's software). A method: GazePlotter
 * classifies every recording it can from the raw gaze samples, and those
 * rows are read in place of the file's; a recording it cannot classify
 * keeps its file's. One setting per study, so participants compare.
 */
export type Classifier = { [M in ClassifierMethod]: ClassifierOf<M> }[ClassifierMethod]

