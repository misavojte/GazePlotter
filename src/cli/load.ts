import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { matcher } from '$lib/data/analysis'
import { applyOperation, operationLines } from '$lib/data/analysis/operations'
import { ingest } from '$lib/data/ingest/ingest'
import { DiskFile } from './diskFile'
import type { Io } from './io'
import type { Values } from './options'

export const UNREADABLE = 'no such file, or it cannot be read'

/** Paths with `*` in the file name, for shells that leave it to the program. */
export function expand(paths: string[]): string[] {
  return paths.flatMap(path => {
    if (!basename(path).includes('*') || existsSync(path)) return [path]
    // As the file system of the platform compares names.
    const fold = (name: string) => (process.platform === 'win32' ? name.toLowerCase() : name)
    const matches = matcher(fold(basename(path)))
    const found = existsSync(dirname(path))
      ? readdirSync(dirname(path)).filter(name => matches(fold(name))).sort()
      : []
    // Nothing matches: the path stays as it is, for `open` to report.
    return found.length > 0 ? found.map(name => join(dirname(path), name)) : [path]
  })
}

export async function open(paths: string[]): Promise<File[]> {
  return Promise.all(
    paths.map(async p => {
      try {
        return (await DiskFile.open(p, basename(p))) as unknown as File
      } catch {
        throw new Error(`${p}: ${basename(p).includes('*') ? 'no file matches' : UNREADABLE}`)
      }
    })
  )
}

/** The SHA-256 of the file at a path, read in pieces. */
export function sha256(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(path)
      .on('data', chunk => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')))
      .on('error', reject)
  })
}

/** The operations `--do` holds, in order: each value is a file of them, or one. */
async function operationsOf(sources: string[]): Promise<string[]> {
  const lines: string[] = []
  for (const source of sources) {
    const bytes = await readFile(source).catch(() => null)
    // A word alone is a file that is not there, not an operation: said as the former.
    if (!bytes && !/\s/.test(source.trim())) throw new Error(`--do ${source}: ${UNREADABLE}, and is not an operation (rename, select, unselect, design, metric, noaoi)`)
    lines.push(...operationLines(bytes ? decode(bytes) : source))
  }
  return lines
}

/** An operation in a message: long ones (a metric's JSON) cut short. */
const brief = (line: string) => (line.length > 70 ? `${line.slice(0, 67)}...` : line)

/**
 * Ingests the files and applies `--do` in order. `unmatched` is what could
 * not be done, each with its line, for the command to settle; `said` is what
 * each operation did; `normalised` the operations done, written out in full,
 * and `operations` the lines as given.
 */
export async function load(paths: string[], values: Values, io: Io) {
  const prompts = Object.fromEntries(
    values.prompt.map(pair => pair.split(/=(.*)/s).slice(0, 2) as [string, string])
  )
  const operations = await operationsOf(values.do)
  const files = await open(paths)
  const started = performance.now()
  const loaded = await ingest(files, { prompts }).catch(error => {
    // The engine words its prompt hint for a caller in code.
    const message = (error instanceof Error ? error.message : String(error)).replace(
      /pass prompts: \{ '([^']+)': value \}/,
      'pass --prompt $1=<value>'
    )
    throw new Error(`${paths.join(', ')}: ${message}`)
  })
  const seconds = (performance.now() - started) / 1000
  for (const warning of loaded.warnings) io.stderr(`warning: ${warning}\n`)
  const unmatched: string[] = []
  const said: string[] = []
  // What replays: each operation that was done, in its normal form.
  const normalised: string[] = []
  if (operations.length > 0) {
    let data = loaded.engine.toDataType()!
    for (const line of operations) {
      const applied = applyOperation(data, line)
      data = applied.data
      if (applied.normal && applied.unmatched.length === 0) normalised.push(applied.normal)
      unmatched.push(...applied.unmatched.map(why => `${brief(line)}: ${why}`))
      if (applied.said) said.push(`${brief(line)}: ${applied.said}`)
    }
    loaded.engine.loadDataset(data)
  }
  // How recordings were read (when they were), and the record a workspace file carries of how it was made.
  const parsed = loaded.parsed ? { ...loaded.parsed, seconds, warnings: loaded.warnings } : null
  return { engine: loaded.engine, files, unmatched, said, operations, normalised, parsed, fileMetadata: loaded.fileMetadata ?? null }
}

export const sameFile = (a: string, b: string) => resolve(a).toLowerCase() === resolve(b).toLowerCase()

/** The text of a file as an editor or a shell redirect may have written it:
 *  UTF-8, or UTF-16 of either byte order, with or without a byte-order mark. */
export function decode(bytes: Buffer): string {
  const bigEndian = (bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0 && bytes[1] !== 0)
  const littleEndian = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] !== 0 && bytes[1] === 0)
  const text = bigEndian
    ? Buffer.from(bytes).swap16().toString('utf16le')
    : bytes.toString(littleEndian ? 'utf16le' : 'utf8')
  return text.replace(/^\uFEFF/, '')
}
