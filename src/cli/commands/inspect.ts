import { inspect } from '$lib/data/analysis'
import { json, type Io } from '../io'
import { load } from '../load'
import { sourceBlock } from '../source'
import type { Values } from '../options'

export async function inspectCommand(paths: string[], values: Values, io: Io): Promise<void> {
  const { engine, fileMetadata } = await load(paths, values, io)
  const { gazeplotter, ...seen } = inspect(engine)
  // What the study was read from comes right after the version: the first thing to check before trusting a number.
  const source = sourceBlock(fileMetadata, engine.metadata!.source?.inputs, {
    trialsWithoutFixation: seen.trials.withoutFixation,
    malformedTrials: engine.toDataType()!.dataExclusions?.length ?? 0,
  })
  io.stdout(json({ gazeplotter, ...(source ? { source } : {}), ...seen }))
}
