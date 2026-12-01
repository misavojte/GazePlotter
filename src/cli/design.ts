import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getStimulus } from '$lib/data/engine/selectors'
import { TABLE_COLUMNS } from '$lib/data/export/mappers/metrics'
import { factorLevels, parseNamePattern } from '$lib/shared/namePattern'

const NUMBER = /^-?\d+(\.\d+)?$/

/**
 * A factor whose values all carry the same text around a number (`10pt`,
 * `12pt`): the text belongs in the pattern, and the column is numbers then.
 * The pattern to write is said, or nothing when the values are numbers
 * already or share no such text.
 */
function literalHint(name: string, values: string[], source: string): string | null {
  const distinct = [...new Set(values)]
  if (distinct.length < 2 || distinct.every(v => NUMBER.test(v))) return null
  const first = distinct[0]
  let prefix = ''
  while (prefix.length < first.length && distinct.every(v => v.startsWith(first.slice(0, prefix.length + 1)))) prefix = first.slice(0, prefix.length + 1)
  let suffix = ''
  while (suffix.length < first.length && distinct.every(v => v.endsWith(first.slice(first.length - suffix.length - 1)))) suffix = first.slice(first.length - suffix.length - 1)
  // The digits of a number are not the text around it.
  prefix = prefix.replace(/[-\d.]+$/, '')
  suffix = suffix.replace(/^[\d.]+/, '')
  const core = (v: string) => v.slice(prefix.length, v.length - suffix.length)
  if ((!prefix && !suffix) || !distinct.every(v => NUMBER.test(core(v)))) return null
  const where = prefix && suffix ? `starts with "${prefix}" and ends in "${suffix}"` : prefix ? `starts with "${prefix}"` : `ends in "${suffix}"`
  return `hint: every ${name} value ${where}; with that text in the pattern the values are numbers: ${source.replace(`{${name}}`, `${prefix}{${name}}${suffix}`)}`
}

/**
 * `--design`: the conditions written into the stimuli's displayed names (after
 * renames) as factors. A name that does not fit the pattern, or fits it in
 * more than one way, cannot be applied: reported once for all of them, and
 * under `--lenient` its factor cells stay empty. `note` is how the names were
 * read, to confirm: each factor's levels, and whether they make a full grid.
 */
export function factorsFromNames(engine: DataEngine, stimulusIds: number[], source: string, unmatched: string[]) {
  const pattern = parseNamePattern(source, TABLE_COLUMNS)
  const none: string[] = []
  const unclear: string[] = []
  const read = new Map<number, string[]>()
  for (const id of stimulusIds) {
    const name = getStimulus(engine, id).displayedName
    const hit = pattern.match(name)
    if (hit === 'none') none.push(name)
    else if (hit === 'ambiguous') unclear.push(name)
    else read.set(id, hit)
  }
  const some = (names: string[]) => `${names.slice(0, 4).join(', ')}${names.length > 4 ? `, … (${names.length})` : ''}`
  if (none.length > 0)
    unmatched.push(`design ${source}: ${none.length}/${stimulusIds.length} stimuli do not fit: ${some(none)}`)
  if (unclear.length > 0)
    unmatched.push(
      `design ${source}: ${unclear.length} stimuli fit it more than one way: ${some(unclear)}. ` +
        'Put text between the factors that only one place has.'
    )
  const rows = [...read.values()]
  const levels = factorLevels(rows, pattern.factors.length)
  const combinations = new Set(rows.map(row => row.join('\u0000'))).size
  const grid = levels.reduce((product, list) => product * list.length, 1)
  // A value with text around its number: said once for the factor, with the pattern that would read it as a number.
  const hints = pattern.factors.flatMap((name, i) => literalHint(name, levels[i], source) ?? [])
  const note =
    `note: design ${source}: ${rows.length}/${stimulusIds.length} stimuli; ` +
    pattern.factors.map((name, i) => `${name}: ${levels[i].join(', ')}`).join('; ') +
    `; ${combinations}/${grid} combinations${rows.length > combinations ? `, ${rows.length - combinations} repeat` : ''}` +
    hints.map(hint => `; ${hint}`).join('') +
    '\n'
  return {
    pattern: source,
    names: pattern.factors,
    levels,
    note,
    of: (stimulusId: number) => read.get(stimulusId) ?? pattern.factors.map(() => ''),
  }
}
