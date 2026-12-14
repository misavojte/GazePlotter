
export interface Io {
  stdout(text: string): void
  stderr(text: string): void
  /** What is piped in, whole; `null` when nothing is (a terminal). */
  stdin?(): Promise<Uint8Array | null>
}

/** Exit 2: something asked for could not be applied. */
export class Unmatched extends Error {}

/** A line is said once per run. */
export function once(io: Io): Io {
  const said = new Set<string>()
  return { ...io, stderr: text => (said.has(text) ? undefined : (said.add(text), io.stderr(text))) }
}

/** JSON, two-space indent; short values and lists of plain values stay on one line. */
export const json = (value: unknown) => `${layout(value, '')}\n`

export function layout(value: unknown, indent: string): string {
  if (typeof value !== 'object' || value === null) return JSON.stringify(value) ?? 'null'
  const entries: [string, unknown][] = Array.isArray(value)
    ? value.map(item => ['', item])
    : Object.entries(value).filter(([, item]) => item !== undefined)
  const [open, close] = Array.isArray(value) ? '[]' : '{}'
  if (entries.length === 0) return open + close
  const key = (name: string) => (Array.isArray(value) ? '' : `${JSON.stringify(name)}: `)
  const flat = open + entries.map(([name, item]) => key(name) + layout(item, '')).join(', ') + close
  const plain = Array.isArray(value) && value.every(item => typeof item !== 'object' || item === null)
  if (plain || (!flat.includes('\n') && indent.length + flat.length <= 110)) return flat
  const inner = `${indent}  `
  const lines = entries.map(([name, item]) => inner + key(name) + layout(item, inner))
  return `${open}\n${lines.join(',\n')}\n${indent}${close}`
}

/** Unapplied items stop the command, each named, before it writes or computes (`undone`); `--lenient` continues without them and returns them for the record. */
export function settle(unmatched: string[], lenient: boolean, io: Io, undone: 'written' | 'computed' | 'drawn'): string[] {
  if (unmatched.length === 0) return []
  const list = unmatched.map(item => `  ${item}`).join('\n')
  if (!lenient)
    throw new Unmatched(`could not apply, so nothing was ${undone}:\n${list}\n--lenient goes on without these; it does not correct them.`)
  io.stderr(`warning: went on without:\n${list}\n`)
  return unmatched
}
