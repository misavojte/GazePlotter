import type { ParseArgsConfig } from 'node:util'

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
  codebook: { type: 'boolean', default: false },
  decimal: { type: 'string', default: '.' },
  out: { type: 'string' },
  prompt: { type: 'string', multiple: true, default: [] as string[] },
  lenient: { type: 'boolean', default: false },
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
export function runProblems({ format, decimal, start, end, codebook, out }: Values): string[] {
  const problems: string[] = []
  if (format !== 'long' && format !== 'wide') problems.push(`--format is long or wide, not ${format}.`)
  if (decimal !== '.' && decimal !== ',') problems.push(`--decimal is . or , not ${decimal}`)
  if (codebook && !out) problems.push('--codebook needs --out: the codebook is a second file.')
  if (out && (/(^|[\\/])\.?(\.csv)?$/i.test(out) || out.includes('*')))
    problems.push(`--out is a file name, not ${out}.`)
  const bounds = { start: start === undefined ? undefined : bound(start), end: end === undefined ? undefined : bound(end) }
  for (const [name, b] of Object.entries(bounds))
    if (b === null) problems.push(`--${name} is ms from time 0 or an event with an offset ("Task start+200"), not ${name === 'start' ? start : end}.`)
  // Only two literal times can be compared before the data are read.
  const [s, e] = [bounds.start, bounds.end]
  if (s && e && !s.event && !e.event && e.ms > 0 && e.ms <= s.ms) problems.push(`--end ${end} is not after --start ${start}.`)
  return problems
}

/** The question a Tobii export with an Event column asks: where its stimuli come from. */
export const TOBII_PROMPT = 'tobii-parsing-input'
export const TOBII_WORDS = 'media, intervals, web, or "markers <start> <end>"'

/**
 * The Tobii answer in words, as the app's dialog offers it, turned into the
 * parser's config; `null` for anything else. Words, not JSON: PowerShell 5.1
 * drops the quotes inside an argument, and `{"stimulusWeb":true}` arrives broken.
 */
export function tobiiAnswer(words: string): string | null {
  const [kind, ...rest] = words.trim().split(/\s+/)
  if (rest.length === 0 && kind === 'media') return ''
  if (rest.length === 0 && kind === 'intervals') return JSON.stringify({ stimulusStartSuffix: 'IntervalStart', stimulusEndSuffix: 'IntervalEnd' })
  if (rest.length === 0 && kind === 'web') return JSON.stringify({ stimulusWeb: true })
  if (rest.length === 2 && kind === 'markers') return JSON.stringify({ stimulusStartSuffix: rest[0], stimulusEndSuffix: rest[1] })
  return null
}

/** Every problem with set's `--prompt` values. */
export const promptProblems = ({ prompt }: Values): string[] =>
  prompt.flatMap(pair => {
    if (!pair.includes('=')) return [`--prompt is id=value, not ${pair}.`]
    const [id, value] = pair.split(/=(.*)/s)
    if (id !== TOBII_PROMPT || tobiiAnswer(value) !== null) return []
    return [`--prompt ${TOBII_PROMPT}= takes ${TOBII_WORDS}, not ${value === '' ? 'nothing' : value}.`]
  })

/** A time bound: ms from 0, or an event's displayed name with an optional offset (`Task start+200`); `null` otherwise. */
export function bound(text: string): { event?: string; occurrence?: number; point?: 'onset' | 'end'; ms: number } | null {
  const t = text.trim()
  if (/^\d+(\.\d+)?$/.test(t)) return { ms: Number(t) }
  // name, then #n or #last (the occurrence), :onset or :end (the point), then +ms or -ms.
  const m = /^(.*?\S)\s*(?:#\s*(\d+|last))?\s*(?::\s*(onset|end))?\s*(?:([+-])\s*(\d+(?:\.\d+)?))?$/i.exec(t)
  if (!m || /^[-+]?\d/.test(t) || m[2] === '0') return null
  return {
    event: m[1],
    ...(m[2] ? { occurrence: m[2].toLowerCase() === 'last' ? -1 : Number(m[2]) } : {}),
    ...(m[3] ? { point: m[3].toLowerCase() as 'onset' | 'end' } : {}),
    ms: m[5] ? Number(m[5]) * (m[4] === '-' ? -1 : 1) : 0,
  }
}
