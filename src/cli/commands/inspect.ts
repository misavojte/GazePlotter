import { inspect } from '$lib/data/analysis'
import { parseClassificationText } from '$lib/data/analysis/classificationWords'
import { json, type Io } from '../io'
import { load } from '../load'
import { sourceBlock } from '../source'
import { overlapReport } from '$lib/data/ingest/overlapReport'
import type { Values } from '../options'

export async function inspectCommand(paths: string[], values: Values, io: Io): Promise<void> {
  const { engine, reads } = await load(paths, values, io)
  // Checked with the options (`classificationProblems`).
  const compared = values.classification === undefined ? null : parseClassificationText(values.classification)
  if (compared !== null && 'error' in compared) throw new Error(compared.error)
  const { gazeplotter, ...seen } = await inspect(engine, values.classification === undefined ? undefined : { setting: compared })
  // Right after the version: the first thing to check before trusting a number.
  // Pairs of a participant and a stimulus with no fixation, recorded or not: the rows a metrics table lacks.
  const { of } = seen.capabilities
  const excluded = { trialsWithoutFixation: of.withoutFixation + of.notRecorded, malformedTrials: engine.toDataType()?.dataExclusions?.length ?? 0 }
  const source = sourceBlock(reads, engine.metadata?.source?.inputs, excluded, overlapReport(engine))
  io.stdout(json({ gazeplotter, source, ...seen }))
}
