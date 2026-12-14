import { existsSync } from 'node:fs'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { reachOf } from '$lib/data/aois/reach'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import { json, Unmatched, type Io } from '../io'
import { load } from '../load'
import type { Values } from '../options'

/** What one line would do: said and in full form, or why it cannot; for an AOI change, the fixations each AOI gains and loses. */
interface PlannedLine {
  line: string
  said?: string
  normal?: string
  notApplied?: string[]
  /** The stimuli on which some fixation would count differently. */
  stimuli?: string[]
  fixations?: Record<string, { gained: number; lost: number }>
}

/**
 * `plan <study> --do ...`: what `set` would do with the same lines, written
 * nowhere. Lines apply in order, as in `set`, so each is planned on the study
 * the lines before it make. An AOI line is measured by the AOI planner on the
 * hit index the metrics read.
 */
export async function planCommand(args: string[], values: Values, io: Io): Promise<void> {
  const [study] = args
  if (!existsSync(study)) throw new Error(`${study} is not there: plan reads a study; make it with set ${study} <recordings...>`)
  if (values.do.length === 0) throw new Error(`nothing to plan on ${study}: give a --do`)
  const before = new DataEngine()
  const lines: PlannedLine[] = []
  const { plotLines } = await load([study], values, io, (line, applied, data) => {
    if (applied.unmatched.length > 0) return void lines.push({ line, notApplied: applied.unmatched })
    const entry: PlannedLine = { line, said: applied.said, normal: applied.normal }
    lines.push(entry)
    if (!applied.aoi) return
    before.loadDataset(data)
    const { cells, hits, evidence, metadata } = before
    if (!cells || !hits || !evidence || !metadata) return
    const reach = reachOf({ cells, hits, evidence, media: metadata.media }, metadata, applied.aoi)
    const table = metadata.stimuli
    entry.stimuli = reach.stimuli.map(s => (s < table.partIds && table.isItem(table.partItem[s]) ? table.itemName[table.partItem[s]] : `${s}`))
    entry.fixations = Object.fromEntries([...reach.aois].map(([name, r]) => [name, { gained: r.gained.length, lost: r.lost.length }]))
  })
  io.stdout(json({ gazeplotter: GAZEPLOTTER_VERSION, lines }))
  const failed = [
    ...lines.flatMap(l => (l.notApplied ?? []).map(why => `  ${l.line}: ${why}`)),
    ...plotLines.map(line => `  ${line}: a plot is drawn by the plot command, not planned`),
  ]
  if (failed.length > 0) throw new Unmatched(`could not apply, so set would write nothing:\n${failed.join('\n')}`)
}
