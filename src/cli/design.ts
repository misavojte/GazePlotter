import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getStimulus } from '$lib/data/engine/selectors'
import { TABLE_COLUMNS } from '$lib/data/export/mappers/metrics'
import { designLine } from '$lib/data/analysis/operations'
import { factorLevels, parseNamePattern } from '$lib/shared/namePattern'

const NUMBER = /^-?\d+(\.\d+)?$/

/** For a factor like `10pt`, `12pt`: the pattern that moves the shared text out so the column is numeric; else nothing. */
function literalHint(name: string, values: string[], source: string): string | null {
  const distinct = [...new Set(values)]
  if (distinct.length < 2 || distinct.every(v => NUMBER.test(v))) return null
  const first = distinct[0]
  let prefix = ''
  while (prefix.length < first.length && distinct.every(v => v.startsWith(first.slice(0, prefix.length + 1)))) prefix = first.slice(0, prefix.length + 1)
  let suffix = ''
  while (suffix.length < first.length && distinct.every(v => v.endsWith(first.slice(first.length - suffix.length - 1)))) suffix = first.slice(first.length - suffix.length - 1)
  prefix = prefix.replace(/[-\d.]+$/, '')
  suffix = suffix.replace(/^[\d.]+/, '')
  const core = (v: string) => v.slice(prefix.length, v.length - suffix.length)
  if ((!prefix && !suffix) || !distinct.every(v => NUMBER.test(core(v)))) return null
  const where = prefix && suffix ? `starts with "${prefix}" and ends in "${suffix}"` : prefix ? `starts with "${prefix}"` : `ends in "${suffix}"`
  return `hint: every ${name} value ${where}; with that text in the pattern the values are numbers: ${designLine(source.replace(`{${name}}`, `${prefix}{${name}}${suffix}`))}`
}

/**
 * `--design`: reads factors from the displayed stimulus names (after renames).
 * Names that fit the pattern not at all or ambiguously are reported together;
 * under `--lenient` their cells stay empty. `note` echoes the reading to confirm.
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
    unmatched.push(`${designLine(source)}: ${none.length}/${stimulusIds.length} stimuli do not fit: ${some(none)}`)
  if (unclear.length > 0)
    unmatched.push(
      `${designLine(source)}: ${unclear.length} stimuli fit it more than one way: ${some(unclear)}. ` +
        'Put text between the factors that only one place has.'
    )
  const rows = [...read.values()]
  const levels = factorLevels(rows, pattern.factors.length)
  const combinations = new Set(rows.map(row => row.join('\u0000'))).size
  const grid = levels.reduce((product, list) => product * list.length, 1)
  const hints = pattern.factors.flatMap((name, i) => literalHint(name, levels[i], source) ?? [])
  const note =
    `note: ${designLine(source)}: ${rows.length}/${stimulusIds.length} stimuli; ` +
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
