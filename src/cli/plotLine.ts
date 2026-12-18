/**
 * The plot line: `plot [<name> =] <type> [key=value ...]`, the same shape as a
 * metric line. A key is a word `run` already knows (stimuli, participants,
 * aois, start, end, during, metrics) or one of the type's own settings; a
 * value is a name the study already has, never an id. Keys match without case,
 * hyphens or underscores (`hide-no-aoi`, `hideNoAoi`). `help plots` says what
 * each type takes, from the same declarations the pane is made of.
 */
import { didYouMean } from '$lib/data/analysis'
import { tokens } from '$lib/data/analysis/words'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getParticipantsSelections, getStimuli } from '$lib/data/engine/selectors'
import { paneSectionKey } from '$lib/plots/definePlot'
import { getPlotDisplayName, getVizConfig, plotRegistry } from '$lib/plots/registry'
import { rangeSettingsOf } from '$lib/plots/shared/timeRange'
import { createGridItem } from '$lib/workspace/grid/itemFactory'
import type { AllGridTypes, GridItemMap } from '$lib/workspace/grid/types'
import { entityGroups } from './entities'
import { OPTIONS, type Values } from './options'
import { cliRange, resolveScope } from './query'

export type PlotType = keyof GridItemMap

export const PLOT_TYPES = Object.keys(plotRegistry) as PlotType[]

/** A line of a recipe that defines a plot: its first word is plot. */
export function isPlotLine(line: string): boolean {
  try {
    const first = tokens(line)[0]
    return first !== undefined && !first.quoted && first.text === 'plot'
  } catch {
    return false
  }
}

const norm = (word: string) => word.toLowerCase().replace(/[-_\s]/g, '')

export interface PlotDefinition {
  name: string
  type: PlotType
  given: { key: string; value: string }[]
}

/** The plots a recipe defines, in order; a name that is not given is the type's, then `scarf 2`. */
export function parsePlotLines(lines: string[]): { plots: PlotDefinition[]; problems: string[] } {
  const plots: PlotDefinition[] = []
  const problems: string[] = []
  const named = new Set<string>()
  for (const line of lines) {
    let toks
    try {
      toks = tokens(line).slice(1)
    } catch (error) {
      problems.push(`${line}: ${error instanceof Error ? error.message : error}`)
      continue
    }
    const explicit = toks[1]?.text === '=' && !toks[1].quoted
    const name = explicit ? toks[0].text : undefined
    const body = explicit ? toks.slice(2) : toks
    const typeWord = body[0]?.text
    const type = typeWord === undefined ? undefined : PLOT_TYPES.find(t => norm(t) === norm(typeWord))
    if (!type) {
      problems.push(
        `${line}: ${typeWord === undefined ? 'which plot? ' : `no plot ${typeWord}.${didYouMean(typeWord, PLOT_TYPES)} `}The types: ${PLOT_TYPES.join(', ')} (help plots).`
      )
      continue
    }
    const given: PlotDefinition['given'] = []
    for (const tok of body.slice(1)) {
      const at = tok.text.indexOf('=')
      if (at <= 0) problems.push(`${line}: ${tok.text} is not key=value (a value with spaces is quoted: stimuli='Map A').`)
      else given.push({ key: tok.text.slice(0, at), value: tok.text.slice(at + 1) })
    }
    let label = name ?? type
    if (name !== undefined && named.has(name)) {
      problems.push(`${line}: a plot ${name} is defined twice.`)
      continue
    }
    if (name === undefined) for (let n = 2; named.has(label); n++) label = `${type} ${n}`
    named.add(label)
    plots.push({ name: label, type, given })
  }
  return { plots, problems }
}

/** What a type's pane declares: which scope words it takes, its own keys with defaults, and the values of those that are a choice. */
function declared(type: PlotType) {
  const viz = getVizConfig(type)
  const sections = new Set(viz.paneSections.flatMap(entry => (typeof entry === 'object' && 'fields' in entry ? [] : [paneSectionKey(entry)])))
  const defaults = viz.getDefaultSettings({}) as Record<string, unknown>
  const choices = new Map<string, string[]>()
  for (const entry of viz.paneSections)
    if (typeof entry === 'object' && 'fields' in entry)
      for (const field of entry.fields)
        // An option list that depends on the data is not a fixed choice.
        if (field.kind === 'enum' && 'key' in field && Array.isArray(field.options))
          choices.set(field.key, field.options.map((option: { value: unknown }) => String(option.value)))
  // Scope words are not settings: they name things the study has.
  const own = Object.entries(defaults).filter(
    ([key, value]) =>
      ['boolean', 'number', 'string'].includes(typeof value) && key !== 'stimulusId' && key !== 'participantId' && !/^timeline(Start|End)/.test(key)
  )
  const scope = [
    ...(sections.has('stimulus') ? ['stimuli'] : []),
    ...(sections.has('participants') ? ['participants'] : []),
    ...(sections.has('aoi') ? ['aois'] : []),
    ...(sections.has('timelineRange') ? ['start', 'end', 'during'] : []),
    ...(sections.has('metric') ? ['metrics'] : []),
  ]
  return { viz, sections, own, choices, scope }
}

const BOOLEAN_WORDS: Record<string, boolean> = { true: true, yes: true, on: true, false: false, no: false, off: false }

/** The plot as the study's plot item, its words read as names the study has; or every problem with it. */
export function compilePlot(engine: DataEngine, def: PlotDefinition): { item: AllGridTypes } | { problems: string[] } {
  const { sections, own, choices, scope } = declared(def.type)
  const problems: string[] = []
  const settings: Record<string, unknown> = {}
  const unmatched: string[] = []
  const meta = engine.metadata!
  const words: Record<string, string> = {}
  const ownByWord = new Map(own.map(([key, value]) => [norm(key), { key, value }]))
  const scopeByWord = new Map(scope.map(word => [norm(word), word]))
  scopeByWord.set('stimulus', 'stimuli')
  const known = [...scope, ...own.map(([key]) => key)]
  for (const { key, value } of def.given) {
    const scoped = scopeByWord.get(norm(key))
    const mine = ownByWord.get(norm(key))
    if (scoped) words[scoped] = value
    else if (mine) {
      const fit = typeof mine.value === 'boolean' ? BOOLEAN_WORDS[value.toLowerCase()] : typeof mine.value === 'number' ? (value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : undefined) : value
      const options = choices.get(mine.key)
      if (fit === undefined) problems.push(`${mine.key}=${value}: ${typeof mine.value === 'boolean' ? 'true or false' : 'a number'}.`)
      else if (options && !options.includes(String(fit))) problems.push(`${mine.key}=${value}: ${options.join(', ')}.${didYouMean(value, options)}`)
      else settings[mine.key] = fit
    } else
      problems.push(
        `${def.type} has no key ${key}.${didYouMean(key, known)} It takes: ${known.join(', ') || 'no keys'} (help plots ${def.type}).`
      )
  }

  if (sections.has('stimulus')) {
    const stimuli = getStimuli(engine)
    const ids = words.stimuli === undefined ? (stimuli.length === 1 ? [stimuli[0].id] : []) : [...new Set(entityGroups(engine, 'stimuli', words.stimuli, unmatched).flatMap(g => g.keys))]
    if (ids.length === 1) settings.stimulusId = ids[0]
    else if (unmatched.length === 0)
      problems.push(`${def.type} draws one stimulus: stimuli=<name>. The stimuli: ${stimuli.map(s => s.name).join(', ')}.`)
  }
  const selection = (word: string, label: string, list: readonly { id: number; name: string }[], key: string, make: string) => {
    const [hit, twin] = list.filter(s => s.name === words[word])
    if (twin) problems.push(`${word}=${words[word]}: ${label} selections of one name: which is meant cannot be told; rename one.`)
    else if (hit) settings[key] = hit.id
    else
      problems.push(
        `${word}=${words[word]}: no ${label} selection of that name.${didYouMean(words[word], list.map(s => s.name))} ` +
          (list.length > 0 ? `The selections: ${list.map(s => s.name).join(', ')}.` : `There are none: ${make}`)
      )
  }
  if (words.participants !== undefined)
    selection('participants', 'participant', getParticipantsSelections(engine), 'participantSelectionId', "selection participants Experts = P03 P07")
  if (words.aois !== undefined) selection('aois', 'AOI', meta.aois.selections ?? [], 'aoiSelectionId', "selection aois Branding = Logo Slogan")
  if (words.metrics !== undefined) {
    const ids = words.metrics.split(',').map(s => s.trim()).filter(Boolean).flatMap(name => {
      const hit = meta.metricInstances.find(m => m.id === name) ?? meta.metricInstances.find(m => m.label === name)
      if (!hit) problems.push(`metrics=${name}: no such metric.${didYouMean(name, meta.metricInstances.map(m => m.id))} inspect lists them.`)
      return hit ? [hit.id] : []
    })
    if (ids.length > 0) settings.metricInstanceIds = ids
  }
  if (words.start !== undefined || words.end !== undefined || words.during !== undefined) {
    const values = {
      ...Object.fromEntries(Object.entries(OPTIONS).map(([name, option]) => [name, 'default' in option ? option.default : undefined])),
      during: words.during === undefined ? [] : [words.during],
      start: words.start,
      end: words.end,
    } as Values
    const asked = cliRange(values, { stdout: () => {}, stderr: () => {} })
    const { ranges } = resolveScope(engine, values, asked, unmatched)
    Object.assign(settings, rangeSettingsOf(ranges[0]))
  }
  // The range is checked by run's words; in a plot line they are keys.
  problems.push(...unmatched.map(why => why.replace(/^--(start|end|during)/, '$1')))
  if (problems.length > 0) return { problems: problems.map(why => `plot ${def.name}: ${why}`) }
  return { item: createGridItem(def.type, { type: def.type, settings }) }
}

/** `help plots [type]`: the types, or one type's words with their defaults and a line to copy. */
export function plotsHelp(words: string[]): string {
  const [word] = words
  if (word === undefined) {
    const rows = PLOT_TYPES.map(type => `${type.padEnd(24)}${getVizConfig(type).tagline}`)
    return (
      `${rows.join('\n')}\n\n` +
      "plot [<name> =] <type> [key=value ...] defines a plot; the plot command draws it (--do takes the lines, one or a file of them).\n" +
      'help plots <type> prints its keys, their values and a line to copy.\n'
    )
  }
  const type = PLOT_TYPES.find(t => norm(t) === norm(word))
  if (!type) throw new Error(`no plot ${word}.${didYouMean(word, PLOT_TYPES)} The types: ${PLOT_TYPES.join(', ')}.`)
  const { viz, own, choices, scope } = declared(type)
  const SCOPE_TEXT: Record<string, string> = {
    stimuli: 'the stimulus, by name',
    participants: 'a participant selection, by name (selection participants ...), or a group, "Group: control" (variable ...)',
    aois: 'an AOI selection, by name (selection aois ...)',
    start: 'ms, or an event with a shift ("Task start+200")',
    end: 'ms, or an event with a shift',
    during: 'a lasting event, "Task 3#2"',
    metrics: 'metric ids or labels from inspect, comma-separated',
  }
  const keys = own.map(([key, value]) => {
    const options = choices.get(key)
    return `  ${key.padEnd(22)}${options ? options.join(' | ') : typeof value === 'boolean' ? 'true | false' : typeof value}  (default ${JSON.stringify(value)})`
  })
  const alt = own.find(([key, value]) => (choices.get(key) ?? []).some(option => option !== value))
  const example = `plot ${type} ${scope.includes('stimuli') ? "stimuli='<stimulus>'" : ''}${alt ? ` ${alt[0]}=${(choices.get(alt[0]) ?? []).find(option => option !== alt[1])}` : ''}`.replace(/\s+/g, ' ').trim()
  return (
    [
      `${getPlotDisplayName(type)}: ${viz.tagline}`,
      '',
      ...scope.map(key => `  ${key.padEnd(22)}${SCOPE_TEXT[key]}`),
      ...keys,
      '',
      `e.g. ${example}`,
    ].join('\n') + '\n'
  )
}
