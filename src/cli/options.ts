import type { ParseArgsConfig } from 'node:util'

export const OPTIONS = {
  do: { type: 'string', multiple: true, default: [] as string[] },
  metrics: { type: 'string' },
  participants: { type: 'string' },
  stimuli: { type: 'string' },
  aois: { type: 'string' },
  'hide-no-aoi': { type: 'boolean', default: false },
  per: { type: 'string', default: 'participant' },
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

/** The options each command reads; any other is refused, never ignored. */
export const TAKES: Record<string, string[]> = {
  set: ['do', 'prompt', 'lenient'],
  inspect: [],
  help: [],
  run: Object.keys(OPTIONS).filter(name => !['do', 'prompt'].includes(name)),
}

/** The options whose value is a comma-separated list. */
export const LISTS = ['metrics', 'participants', 'stimuli', 'aois']

/** A value that is one: not empty, not the next option taken for it, and
 *  for a list not commas alone. */
export const hasValue = (value: string | undefined, inline: boolean | undefined, list: boolean) =>
  !!value && (inline || !value.startsWith('--')) && (!list || /[^,\s]/.test(value))

/** What is wrong with the values of the options, all of it. */
export function valueProblems({ format, per, decimal, start, end, codebook, out, prompt }: Values): string[] {
  const problems: string[] = []
  if (format !== 'long' && format !== 'wide') problems.push(`--format is long or wide, not ${format}.`)
  if (per !== 'participant' && per !== 'selection') problems.push(`--per is participant or selection, not ${per}.`)
  else if (per === 'selection' && format === 'wide')
    problems.push('--per selection needs --format long: each value has its N and SD beside it (pivot that table for a wide one).')
  if (decimal !== '.' && decimal !== ',') problems.push(`--decimal is . or , not ${decimal}`)
  if (codebook && !out) problems.push('--codebook needs --out: the codebook is a second file.')
  if (out && (/(^|[\\/])\.?(\.csv)?$/i.test(out) || out.includes('*')))
    problems.push(`--out is a file name, not ${out}.`)
  const bounds = { start: start === undefined ? undefined : bound(start), end: end === undefined ? undefined : bound(end) }
  for (const [name, b] of Object.entries(bounds))
    if (b === null) problems.push(`--${name} is ms from time 0 or an event with an offset ("Task start+200"), not ${name === 'start' ? start : end}.`)
  // Only two times can be compared before the data are read.
  const [s, e] = [bounds.start, bounds.end]
  if (s && e && !s.event && !e.event && e.ms > 0 && e.ms <= s.ms) problems.push(`--end ${end} is not after --start ${start}.`)
  for (const pair of prompt) if (!pair.includes('=')) problems.push(`--prompt is id=value, not ${pair}.`)
  return problems
}

/**
 * A bound of the time range: a number of ms from time 0 (not negative), or an
 * event's displayed name with an optional signed offset in ms, `Task start+200`.
 * `null` when it is neither.
 */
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
