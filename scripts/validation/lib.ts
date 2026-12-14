// Shared parts of the validation scripts: opening files read-only, loading a
// study through GazePlotter's own import, and printing figures. Nothing here
// prints a name, a key or a sample value.
import { open as openHandle, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { open } from '../../src/cli/load'
import { EVENT_STRIDE } from '$lib/data/binary/schema'
import { CellView } from '$lib/data/engine/cellView'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { EventView } from '$lib/data/engine/eventView'
import { HitIndex } from '$lib/data/hits/hitIndex'
import { RowHits } from '$lib/data/hits/rowHits'
import { ingest, isFolder, type Upload } from '$lib/data/ingest/ingest'
import type { RangeSource } from '$lib/media/demux/types'
import {
  checkProjectVersion,
  readProjectInfo,
  type TobiiProjectInfo,
} from '$lib/data/ingest/formats/tobiiProject/project'
import type { DataType } from '$lib/data/types'
import { GAZEPLOTTER_VERSION } from '$lib/version'

/** Stops with a sentence and exit code 2: the check could not be made, which is not a disagreement. */
export function stop(sentence: string): never {
  process.stdout.write(`Not checked: ${sentence}\n`)
  process.exit(2)
}

/** The positional arguments and the value of `--leave-out <file>`: names of files never to open, one per line. */
export async function argumentsOf(
  usage: string,
  count: number
): Promise<{ paths: string[]; leaveOut: Set<string> }> {
  const args = process.argv.slice(2)
  const at = args.indexOf('--leave-out')
  let leaveOut = new Set<string>()
  if (at >= 0) {
    const list = args[at + 1]
    if (!list)
      stop(
        `--leave-out needs a file listing the names to leave unopened. ${usage}`
      )
    const handle = await openHandle(list, 'r')
    const text = await handle.readFile('utf8').finally(() => handle.close())
    leaveOut = new Set(
      text
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(l => l !== '')
    )
    args.splice(at, 2)
  }
  if (args.length !== count) stop(usage)
  return { paths: args, leaveOut }
}

/** A file on disk as a byte source, opened read-only for each read. */
export async function fileSource(path: string): Promise<RangeSource> {
  const handle = await openHandle(path, 'r')
  const { size } = await handle.stat().finally(() => handle.close())
  return {
    size,
    async read(offset, length) {
      const h = await openHandle(path, 'r')
      try {
        const out = new Uint8Array(length)
        let done = 0
        while (done < length) {
          const { bytesRead } = await h.read(
            out,
            done,
            length - done,
            offset + done
          )
          if (bytesRead === 0) break
          done += bytesRead
        }
        return done < length ? out.subarray(0, done) : out
      } finally {
        await h.close()
      }
    },
  }
}

/** A whole file, read-only. */
export async function readWhole(path: string): Promise<Uint8Array> {
  const source = await fileSource(path)
  return source.read(0, source.size)
}

export const PROLAB_DATABASE = 'Data/AnalysisData/AnalysisData.db'
/** SQLite's write-ahead log header: a longer log holds pages Pro Lab has not yet written into the database. */
const WAL_HEADER = 32

/**
 * Stops unless `root` is a Pro Lab project of a version GazePlotter was
 * checked against, closed in Pro Lab (no database changes still in the
 * write-ahead log), as the importer requires. Reads tobii.project only.
 */
export async function checkProlabProject(
  root: string
): Promise<TobiiProjectInfo> {
  const isFile = (p: string) =>
    stat(join(root, p)).then(
      s => s.isFile(),
      () => false
    )
  if (!(await isFile('tobii.project')) || !(await isFile(PROLAB_DATABASE)))
    stop(
      `${basename(root)} is not a Pro Lab project folder (no tobii.project or ${PROLAB_DATABASE}).`
    )
  let info: TobiiProjectInfo
  const project = new TextDecoder().decode(await readWhole(join(root, 'tobii.project')))
  try {
    info = readProjectInfo(project)
    checkProjectVersion(info)
  } catch (error) {
    if (error instanceof Error) stop(`this Pro Lab version is not known. ${error.message}`)
    throw error
  }
  const wal = await stat(join(root, `${PROLAB_DATABASE}-wal`)).catch(() => null)
  if (wal && wal.size > WAL_HEADER)
    stop(
      'Pro Lab has changes to this project not yet saved into its database. Close Pro Lab, then run the check again.'
    )
  return info
}

/** `26.18` of a Pro Lab project's last-saved version, with its database version. */
export const prolabVersion = (info: TobiiProjectInfo): string =>
  `${info.lastSavedInVersion.split('.').slice(0, 2).join('.')} (database version ${info.databaseVersion})`

export interface Fixation {
  /** Ms on the cell's clock. */
  start: number
  end: number
  x: number
  y: number
  /** The names of the AOIs it hits, sorted. */
  aois: string[]
}

const rowHits = new RowHits()

/** A loaded study as the checks read it: cells, AOI hits and events, by item. */
export class Study {
  readonly hits: HitIndex
  readonly stimulusByName: Map<string, number>
  readonly participantByName: Map<string, number>
  private readonly memo = new Map<number, Fixation[]>()

  constructor(
    readonly data: DataType,
    readonly cells: CellView,
    readonly events: EventView | null
  ) {
    this.hits = new HitIndex(cells, data.evidence, data.aois, data.media)
    this.stimulusByName = new Map(
      Array.from(data.stimuli.order, s => [data.stimuli.itemName[s], s])
    )
    this.participantByName = new Map(
      Array.from(data.participants.order, p => [
        data.participants.itemName[p],
        p,
      ])
    )
  }

  /** A cell's fixations in time order, with the AOIs each hits. */
  fixations(s: number, p: number): Fixation[] {
    const key = s * this.cells.participantCount + p
    const known = this.memo.get(key)
    if (known) return known
    const { cells, hits, data } = this
    const { startIndex, endIndex } = cells.fixationRange(s, p)
    const out: Fixation[] = []
    if (endIndex > startIndex) {
      const names = data.aois.list.map(a => a.name)
      const block = hits.block(s, p, false)
      const remap = hits.remap(s)
      const r0 = cells.rowStart(s, p)
      for (let k = startIndex; k < endIndex; k++) {
        const row = cells.fixationIndex[k]
        const start = cells.startMs[row]
        const end = cells.endMs[row]
        rowHits.resolve(block, row - r0, remap, start, end, start, end)
        const point = cells.point(row)
        out.push({
          start,
          end,
          x: point?.x ?? Number.NaN,
          y: point?.y ?? Number.NaN,
          aois: Array.from(
            rowHits.slots.slice(0, rowHits.count),
            slot => names[slot]
          ).sort(),
        })
      }
      out.sort((a, b) => a.start - b.start)
    }
    this.memo.set(key, out)
    return out
  }

  /** A cell's rows per eye-movement type name. */
  rowCounts(s: number, p: number): Map<string, number> {
    const out = new Map<string, number>()
    for (
      let row = this.cells.rowStart(s, p);
      row < this.cells.rowEnd(s, p);
      row++
    ) {
      const name = categoryName(this.data, this.cells.category[row])
      out.set(name, (out.get(name) ?? 0) + 1)
    }
    return out
  }

  /** A cell's event occurrences per channel name. */
  eventCounts(s: number, p: number): Map<string, number> {
    const out = new Map<string, number>()
    if (!this.events) return out
    const { channels } = this.data
    for (const c of this.events.channelsOn(s)) {
      const n = this.events.occurrences(s, c, p).length / EVENT_STRIDE
      if (n > 0) out.set(channels.itemName[c], n)
    }
    return out
  }

  /** The stimulus interval of a cell, µs on its recording's clock, or null without one. */
  interval(s: number, p: number): { startUs: number; endUs: number } | null {
    const id = this.cells.recording(s, p)
    if (id < 0) return null
    const source = this.cells.sourceStimulus(s, p)
    return (
      this.data.evidence.recordings[id].sections.find(
        section => section.stimulus === source
      ) ?? null
    )
  }
}

/**
 * A study loaded through GazePlotter's import, as the CLI loads it: a folder
 * or a file, with the files named in `leaveOut` never opened. The
 * classification the import set is settled before the data is read, and the
 * cells read what the study reads (GazePlotter's rows where its setting
 * classified a recording, else the file's). `prompts`: answers to the
 * import's questions, as the CLI's --prompt takes them.
 */
export async function loadStudy(
  path: string,
  leaveOut: ReadonlySet<string> = new Set(),
  prompts: Record<string, string> = {}
): Promise<Study> {
  const { engine } = await loadEngine(path, leaveOut, prompts)
  const data = engine.toDataType()
  if (!data) stop(`${basename(path)} holds no recordings.`)
  const cells = new CellView(data.evidence, data.stimuli, data.participants, data.media)
  return new Study(data, cells, engine.events)
}

/** The engine of a study loaded as `loadStudy` loads it, its classification settled. */
export async function loadEngine(
  path: string,
  leaveOut: ReadonlySet<string> = new Set(),
  prompts: Record<string, string> = {}
): Promise<{ engine: DataEngine }> {
  const [upload] = await open([path]).catch(() => stop(`${basename(path)}: no such file or folder, or it cannot be read.`))
  const item: Upload = isFolder(upload)
    ? {
        name: upload.name,
        files: upload.files.filter(f => !leaveOut.has(basename(f.path))),
      }
    : upload
  const loaded = await ingest([item], { prompts })
  await loaded.engine.classified()
  if (loaded.engine.classifyFailure)
    stop(`GazePlotter's classification stopped on ${basename(path)}.`)
  return { engine: loaded.engine }
}

/** The name of a segment's eye-movement type, as the libraries show it. */
export function categoryName(data: DataType, category: number): string {
  const { categories } = data
  return categories.isPart(category)
    ? (categories.itemName[categories.partItem[category]] ?? '')
    : (categories.itemName[category] ?? '')
}

/** Median, 95th percentile and maximum, rounded to `digits` significant digits; dashes when empty. */
export function spread(values: readonly number[], digits = 3): string {
  if (values.length === 0) return 'median -, p95 -, max -'
  const sorted = Float64Array.from(values).sort()
  const at = (q: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))]
  const r = (v: number) =>
    v === 0 ? '0' : String(Number(v.toPrecision(digits)))
  return `median ${r(at(0.5))}, p95 ${r(at(0.95))}, max ${r(sorted[sorted.length - 1])}`
}

/** `a of b (p %)`. */
export function share(a: number, b: number): string {
  const pct = b === 0 ? '-' : ((100 * a) / b).toFixed(a === b ? 0 : 2)
  return `${a.toLocaleString('en-US')} of ${b.toLocaleString('en-US')} (${pct} %)`
}

/** Prints the heading every script starts with. */
export function heading(what: string): void {
  process.stdout.write(
    `${what}\nGazePlotter ${GAZEPLOTTER_VERSION}, run ${new Date().toISOString().slice(0, 10)}\n`
  )
}

/** Prints one figure. */
export const line = (label: string, value: string | number): void => {
  process.stdout.write(
    `  ${label}: ${typeof value === 'number' ? value.toLocaleString('en-US') : value}\n`
  )
}
