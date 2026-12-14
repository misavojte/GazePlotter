import type { ParseArgsConfig } from 'node:util'
import { QUESTIONS } from '$lib/data/ingest/formats/questions'
import { readAnswer, refusal } from '$lib/data/ingest/kernel/question'
import { parseClassificationText } from '$lib/data/analysis/classificationWords'

export const OPTIONS = {
  do: { type: 'string', multiple: true, default: [] as string[] },
  metrics: { type: 'string' },
  participants: { type: 'string' },
  stimuli: { type: 'string' },
  aois: { type: 'string' },
  'hide-no-aoi': { type: 'boolean', default: false },
  format: { type: 'string', default: 'long' },
  start: { type: 'string' },
  end: { type: 'string' },
  during: { type: 'string', multiple: true, default: [] as string[] },
  rows: { type: 'string', default: 'recording' },
  codebook: { type: 'boolean', default: false },
  decimal: { type: 'string', default: '.' },
  out: { type: 'string' },
  plot: { type: 'string' },
  dpi: { type: 'string', default: '96' },
  prompt: { type: 'string', multiple: true, default: [] as string[] },
  lenient: { type: 'boolean', default: false },
  classification: { type: 'string' },
  help: { type: 'boolean', short: 'h', default: false },
  version: { type: 'boolean', default: false },
} satisfies NonNullable<ParseArgsConfig['options']>

export type Option = keyof typeof OPTIONS

export type Values = {
  [K in Option]: (typeof OPTIONS)[K] extends { multiple: true }
    ? string[]
    : (typeof OPTIONS)[K] extends { type: 'boolean' }
      ? boolean
      : (typeof OPTIONS)[K] extends { default: string }
        ? string
        : string | undefined
}

export const LISTS = ['metrics', 'participants', 'stimuli', 'aois']

/** Not empty, not the next option swallowed, and for a list not commas alone. */
export const hasValue = (value: string | undefined, inline: boolean | undefined, list: boolean) =>
  !!value && (inline || !value.startsWith('--')) && (!list || /[^,\s]/.test(value))

/** Every problem with run's option values. */
export function runProblems({ format, decimal, start, end, during, rows, codebook, out }: Values): string[] {
  const problems: string[] = []
  if (format !== 'long' && format !== 'wide') problems.push(`--format is long or wide, not ${format}.`)
  if (rows !== 'recording' && rows !== 'occurrence') problems.push(`--rows is recording or occurrence, not ${rows}.`)
  const bounded = [start !== undefined && '--start', end !== undefined && '--end'].filter(Boolean)
  if (during.length > 0 && bounded.length > 0) problems.push(`--during sets the time range; leave out ${bounded.join(' and ')}.`)
  for (const d of during) if (!duringBound(d)) problems.push(`--during is an event with an optional #n, #last or #every ("Task 3#2"), not ${d}.`)
  if (decimal !== '.' && decimal !== ',') problems.push(`--decimal is . or , not ${decimal}`)
  if (codebook && !out) problems.push('--codebook needs --out: the codebook is a second file.')
  if (out && (/(^|[\\/])\.?(\.csv)?$/i.test(out) || out.includes('*')))
    problems.push(`--out is a file name, not ${out}.`)
  const bounds = { start: start === undefined ? undefined : bound(start), end: end === undefined ? undefined : bound(end) }
  for (const [name, b] of Object.entries(bounds))
    if (b === null) problems.push(`--${name} is ms from time 0 or an event with a shift ("Task start+200"), not ${name === 'start' ? start : end}.`)
  if (bounds.end?.occurrence === 0) problems.push('--end: #every is for --start.')
  // Only two literal times can be compared before the data are read.
  const [s, e] = [bounds.start, bounds.end]
  if (s && e && !s.event && !e.event && e.ms > 0 && e.ms <= s.ms) problems.push(`--end ${end} is not after --start ${start}.`)
  return problems
}

/** Every problem with plot's option values. */
export function plotProblems({ out, dpi }: Values): string[] {
  const problems: string[] = []
  // A figure is a file; the SVG is printed only when asked for (a PNG is binary, and an SVG fills a context).
  if (out === undefined) problems.push('--out is needed: a file.svg or file.png, or - to print the SVG.')
  if (out !== undefined && /\.[^./\\]+$/.test(out) && !/\.(svg|png)$/i.test(out))
    problems.push(`--out ends in .svg or .png: the file name says which, not ${out}.`)
  if (!(Number(dpi) >= 72)) problems.push(`--dpi is 72 or more, not ${dpi}.`)
  return problems
}

/** The problem with inspect's `--classification` value, if any. */
export function classificationProblems({ classification }: Values): string[] {
  if (classification === undefined) return []
  const parsed = parseClassificationText(classification)
  return parsed !== null && 'error' in parsed ? [`--classification: ${parsed.error}.`] : []
}

/** Every problem with set's `--prompt` values. */
export const promptProblems = ({ prompt }: Values): string[] =>
  prompt.flatMap(pair => {
    if (!pair.includes('=')) return [`--prompt is id=answer, not ${pair}.`]
    const [id, answer] = pair.split(/=(.*)/s)
    const question = QUESTIONS.find(q => q.id === id)
    if (!question) return [`--prompt: no format asks ${id}; the questions are ${QUESTIONS.map(q => q.id).join(', ')}.`]
    if (readAnswer(question, answer)) return []
    return [`--prompt ${id}= takes ${refusal(question, answer)}.`]
  })

/** `#2`, `#last`, `#every` as `TimeRange` counts them: 2, -1, 0. */
const occurrenceOf = (word: string): number => (/^last$/i.test(word) ? -1 : /^every$/i.test(word) ? 0 : Number(word))

/** A time bound: ms from 0, or an event's displayed name with an optional shift (`Task start+200`); `null` otherwise. */
export function bound(text: string): { event?: string; occurrence?: number; point?: 'onset' | 'end'; ms: number } | null {
  const t = text.trim()
  if (/^\d+(\.\d+)?$/.test(t)) return { ms: Number(t) }
  // name, then #n, #last or #every (the occurrence), :onset or :end (the point), then +ms or -ms.
  const m = /^(.*?\S)\s*(?:#\s*(\d+|last|every))?\s*(?::\s*(onset|end))?\s*(?:([+-])\s*(\d+(?:\.\d+)?))?$/i.exec(t)
  if (!m || /^[-+]?\d/.test(t) || m[2] === '0') return null
  return {
    event: m[1],
    ...(m[2] ? { occurrence: occurrenceOf(m[2]) } : {}),
    ...(m[3] ? { point: m[3].toLowerCase() as 'onset' | 'end' } : {}),
    ms: m[5] ? Number(m[5]) * (m[4] === '-' ? -1 : 1) : 0,
  }
}

/** A `--during` value: a lasting event's name and the occurrence, every one unless `#n` or `#last` says; `null` otherwise. */
export function duringBound(text: string): { event: string; occurrence: number } | null {
  const m = /^(.*?\S)\s*(?:#\s*(\d+|last|every))?$/i.exec(text.trim())
  if (!m || m[2] === '0') return null
  return { event: m[1], occurrence: m[2] ? occurrenceOf(m[2]) : 0 }
}
