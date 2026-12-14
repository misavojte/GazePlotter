import { CLASSIFIERS, parseClassifier, wordsOf } from '$lib/data/eyeMovements/methods'
import type { Classifier } from '$lib/data/eyeMovements/setting'

/**
 * The words of the `classification` operation: who classifies a study's eye
 * movements, the files' software or one of GazePlotter's methods with its
 * values (each method's words: `CLASSIFIERS[m].words`).
 *
 *   classification = file
 *   classification = ivt [preset=fixation|attention] [eye=average] ...
 *   classification = i2mc [preset=authors] [window=200ms] ...
 */
export const CLASSIFICATION_GRAMMAR = `classification = file | ${Object.values(CLASSIFIERS)
  .map(method => method.words.grammar)
  .join(' | ')}`

/** The setting of the words after `=`, null for `file`, or why they are not one. */
export function parseClassification(words: readonly string[]): Classifier | null | { error: string } {
  const [method, ...values] = words
  if (method === 'file') return values.length === 0 ? null : { error: 'file takes no values' }
  return parseClassifier(method ?? '', values)
}

/** The line of a setting, every value written out: what a study's history keeps. */
export const classificationLine = (setting: Classifier | null): string => `classification = ${setting ? wordsOf(setting) : 'file'}`

/**
 * A classification given on its own (`inspect --classification`): the
 * operation line, or the words after its `=` (`i2mc window=250ms`).
 */
export function parseClassificationText(text: string): Classifier | null | { error: string } {
  const words = text.trim().replace(/^classification\s*=\s*/, '').split(/\s+/).filter(word => word !== '')
  return words.length === 0 ? { error: `a classification is ${CLASSIFICATION_GRAMMAR}` } : parseClassification(words)
}
