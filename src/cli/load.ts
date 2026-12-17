import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readdirSync } from 'node:fs'
import { open as openFile, readFile, readdir, stat } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { analysisToOperations, exportAnalysis, matcher, renamesLeftOut } from '$lib/data/analysis'
import { VERBS, applyOperation, operationLines, type Applied, type Reserved } from '$lib/data/analysis/operations'
import { SELECTION_SETTING, referencedSelectionIds } from '$lib/data/selectionIds'
import { ingest, type Upload, type UploadFolder } from '$lib/data/ingest/ingest'
import type { DataType } from '$lib/data/types'
import { DiskFile } from './diskFile'
import type { Io } from './io'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import { CLASSIFIERS } from '$lib/data/eyeMovements/methods'
import type { Values } from './options'
import { isPlotLine } from './plotLine'

export const UNREADABLE = 'no such file, or it cannot be read'

/** Expands `*` in file names for shells that leave it to the program. */
export function expand(paths: string[]): string[] {
  return paths.flatMap(path => {
    if (!basename(path).includes('*') || existsSync(path)) return [path]
    // Case rules of the platform's file system.
    const fold = (name: string) => (process.platform === 'win32' ? name.toLowerCase() : name)
    const matches = matcher(fold(basename(path)))
    const found = existsSync(dirname(path))
      ? readdirSync(dirname(path)).filter(name => matches(fold(name))).sort()
      : []
    // No match: keep the path so `open` reports it.
    return found.length > 0 ? found.map(name => join(dirname(path), name)) : [path]
  })
}

/** Every file under `dir`, at any depth, by its path from it with `/` between folders, in name order. */
async function filesUnder(dir: string): Promise<string[]> {
  const out: string[] = []
  const walk = async (at: string) => {
    for (const entry of (await readdir(at, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const path = join(at, entry.name)
      if (entry.isDirectory()) await walk(path)
      else if (entry.isFile()) out.push(relative(dir, path).split(sep).join('/'))
    }
  }
  await walk(dir)
  return out
}

/** A file on disk where ingest takes a `File`: DiskFile reads like one where ingest reads, lazily, which Node's File cannot. */
const diskFile = async (path: string): Promise<File> => (await DiskFile.open(path, basename(path))) as unknown as File

/** A folder as an upload: its files by path inside it, opened lazily. */
async function openFolder(dir: string): Promise<UploadFolder> {
  const paths = await filesUnder(dir)
  const files = await Promise.all(paths.map(async path => ({ path, file: await diskFile(join(dir, path)) })))
  return { name: basename(resolve(dir)), files }
}

/** The files and folders at `paths`. */
export async function open(paths: string[]): Promise<Upload[]> {
  return Promise.all(
    paths.map(async (p): Promise<Upload> => {
      try {
        if ((await stat(p)).isDirectory()) return await openFolder(p)
        return await diskFile(p)
      } catch {
        throw new Error(`${p}: ${basename(p).includes('*') ? 'no file matches' : UNREADABLE}`)
      }
    })
  )
}

/** SHA-256 of a file, streamed. */
export function sha256(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(path)
      .on('data', chunk => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')))
      .on('error', reject)
  })
}

/** A study's data, read on its own. */
export async function readStudy(path: string) {
  return (await ingest([await diskFile(path)])).engine.toDataType()!
}

/** The first bytes of a zip: a study (a `.gazeplotter` file) whatever its name. */
const isZip = async (path: string) => {
  const handle = await open4(path)
  if (!handle) return false
  try {
    const head = Buffer.alloc(4)
    await handle.read(head, 0, 4, 0)
    return head.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))
  } finally {
    await handle.close()
  }
}
const open4 = (path: string) => openFile(path, 'r').catch(() => null)

/**
 * `--do` operations in order. Each value is read by its form: `-` is what is
 * piped in; a study gives its analysis as lines (the app's Operations export),
 * so one study's analysis replays onto other recordings; a file holds lines;
 * anything else is one line. `from` names the studies replayed.
 */
async function operationsOf(
  sources: string[],
  io: Io
): Promise<{ lines: string[]; from: { name: string; sha256: string }[]; writers: (string | undefined)[] }> {
  const lines: string[] = []
  const from: { name: string; sha256: string }[] = []
  // The versions that wrote these lines: the app's Operations file says so in its first line.
  const writers: (string | undefined)[] = []
  if (sources.filter(s => s === '-').length > 1) throw new Error('--do - is given twice: what is piped in is read once')
  for (const source of sources) {
    const before = lines.length
    if (source === '-') {
      const piped = io.stdin ? await io.stdin() : null
      if (piped === null) throw new Error("--do - reads operations piped in, and nothing is: printf '%s\\n' 'rename aois A B' | gazeplotter set study.gazeplotter --do -")
      lines.push(...operationLines(decode(Buffer.from(piped))))
    } else if (await isZip(source)) {
      const study = await readStudy(source)
      const replayed = analysisToOperations(exportAnalysis(study), study)
      lines.push(...replayed)
      writers.push(...writersOf(study))
      from.push({ name: basename(source), sha256: await sha256(source) })
      io.stderr(`note: --do ${source}: ${replayed.length} operations of its analysis; its plots and media stay in it\n`)
      for (const line of renamesLeftOut(study)) io.stderr(`note: --do ${source}: ${line}\n`)
    } else {
      const bytes = await readFile(source).catch(() => null)
      // A bare word is a missing file, not an operation.
      if (!bytes && !/\s/.test(source.trim())) throw new Error(`--do ${source}: ${UNREADABLE}, and is not an operation (${VERBS.join(', ')})`)
      const text = bytes ? decode(bytes) : source
      writers.push(/^\s*#\s*GazePlotter\s+(\d+\.\d+\.\d+)/i.exec(text)?.[1])
      lines.push(...operationLines(text))
    }
    // Every source, piped or a file: one with no operation is a mistake, not a change.
    if (lines.length === before) throw new Error(`--do ${source} holds no operation (blank lines and # comments only); nothing was written`)
  }
  return { lines, from, writers }
}

/** The versions that wrote a study: its source record and every change in its history. */
const writersOf = (data: { source?: { gazeplotter?: string }; history?: { gazeplotter: string }[] }) => [
  data.source?.gazeplotter,
  ...(data.history ?? []).map(entry => entry.gazeplotter),
]

/** The newest of `versions` that is newer than this program, if one is. */
function newer(versions: (string | undefined)[]): string | undefined {
  const parts = (v: string) => (/(\d+)\.(\d+)\.(\d+)/.exec(v) ?? []).slice(1, 4).map(Number)
  const after = (a: string, b: string) => {
    const [x, y] = [parts(a), parts(b)]
    for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
    return false
  }
  return versions.filter((v): v is string => !!v && after(v, GAZEPLOTTER_VERSION)).sort((a, b) => (after(a, b) ? -1 : 1))[0]
}

const brief = (line: string) => (line.length > 70 ? `${line.slice(0, 67)}...` : line)

/**
 * Ingests the files and applies `--do` in order. `unmatched`: what failed, with
 * its line; `said`: what each did; `normalised`: done operations in full form;
 * `operations`: the lines as given. `each` sees every line as it is applied,
 * with the study before it.
 */
export async function load(paths: string[], values: Values, io: Io, each?: (line: string, applied: Applied, before: DataType) => void) {
  // Checked with the options; passed on as typed.
  const prompts = Object.fromEntries(values.prompt.map(pair => pair.split(/=(.*)/s)))
  const { lines: operations, from, writers } = await operationsOf(values.do, io)
  const files = await open(paths)
  const started = performance.now()
  const loaded = await ingest(files, { prompts }).catch(error => {
    // The engine words this hint for code callers.
    const message = (error instanceof Error ? error.message : String(error)).replace(
      /pass prompts: \{ '([^']+)': answer \}/,
      'pass --prompt $1=<answer>'
    )
    throw new Error(`${paths.join(', ')}: ${message}`)
  })
  const ms = performance.now() - started
  for (const warning of loaded.warnings) io.stderr(`warning: ${warning}\n`)
  const unmatched: string[] = []
  const said: string[] = []
  const normalised: string[] = []
  // A plot line defines a figure, not a change to the study: the plot command reads these.
  const plotLines = operations.filter(isPlotLine)
  if (operations.length > 0) {
    let data = loaded.engine.toDataType()!
    // The selection ids the study's plots point at stay spent, as in the app.
    const plots = loaded.gridItems ?? []
    const reserved = Object.fromEntries(
      Object.entries(SELECTION_SETTING).map(([axis, key]) => [axis, referencedSelectionIds(plots, key)])
    ) as Reserved
    for (const line of operations.filter(line => !isPlotLine(line))) {
      const applied = applyOperation(data, line, reserved)
      each?.(line, applied, data)
      data = applied.data
      if (applied.normal && applied.unmatched.length === 0) normalised.push(applied.normal)
      unmatched.push(...applied.unmatched.map(why => `${brief(line)}: ${why}`))
      if (applied.said) said.push(`${brief(line)}: ${applied.said}`)
    }
    loaded.engine.loadDataset(data)
  }
  // Recordings the setting classifies and a line, a combine or the import left without rows are classified now, before anything reads them.
  await loaded.engine.classified()
  const setting = loaded.engine.metadata?.classification
  if (loaded.engine.classifyFailure && setting) unmatched.push(`${CLASSIFIERS[setting.method].name} stopped: ${loaded.engine.classifyFailure}`)
  // A line a newer version wrote may be one this version does not know: that is the cause to say first.
  const newest = unmatched.length > 0 ? newer([...writers, ...writersOf(loaded.engine.metadata ?? {})]) : undefined
  if (newest)
    unmatched.unshift(`these were written by GazePlotter ${newest}, newer than this ${GAZEPLOTTER_VERSION}: update (npx gazeplotter@latest) before reading them as mistakes`)
  const parsed = loaded.parsed ? { ...loaded.parsed, ms, warnings: loaded.warnings } : null
  return {
    engine: loaded.engine,
    files,
    unmatched,
    said,
    operations,
    plotLines,
    normalised,
    from,
    parsed,
    // Recordings added to a study in this call: how they were read.
    appended: loaded.appended ? { ...loaded.appended, ms } : null,
    // A study's records of the reads it was made from, as saved in it.
    reads: loaded.reads ?? [],
    // A study made in the app keeps its plots and media through a change.
    gridItems: loaded.gridItems ?? [],
    mediaBlobs: loaded.mediaBlobs ?? {},
  }
}

export const sameFile = (a: string, b: string) => resolve(a).toLowerCase() === resolve(b).toLowerCase()

/** File text as UTF-8 or UTF-16 (either order, BOM or not): editors and PowerShell redirects write both. */
export function decode(bytes: Buffer): string {
  const bigEndian = (bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0 && bytes[1] !== 0)
  const littleEndian = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] !== 0 && bytes[1] === 0)
  const text = bigEndian
    ? Buffer.from(bytes).swap16().toString('utf16le')
    : bytes.toString(littleEndian ? 'utf16le' : 'utf8')
  return text.replace(/^\uFEFF/, '')
}
