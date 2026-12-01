import { existsSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { inspect } from '$lib/data/analysis'
import { getAllParticipants, getStimuli } from '$lib/data/engine/selectors'
import { buildWorkspace } from '$lib/data/export/controller'
import type { DatasetHistoryEntry } from '$lib/data/types'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import { factorsFromNames } from '../design'
import { settle, type Io } from '../io'
import { load, readStudy, sameFile, sha256 } from '../load'
import { fileMetadata, shortfall } from '../source'
import type { Values } from '../options'

export async function setCommand(args: string[], values: Values, io: Io): Promise<void> {
  const [study, ...recordings] = args
  const exists = existsSync(study)
  if (!exists && recordings.length === 0)
    throw new Error(`${study} is not there: make it from recordings, set ${study} <recordings...>`)
  if (exists && recordings.length === 0 && values.do.length === 0)
    throw new Error(`nothing to set on ${study}: give a --do, or event files to add`)
  if (recordings.some(path => sameFile(path, study))) throw new Error(`${study} is the study, not a recording; give it once, first.`)
  const { engine, files, unmatched, said, operations, normalised, from, parsed, fileMetadata: kept, gridItems, mediaBlobs } = await load(
    exists ? [study, ...recordings] : recordings,
    values,
    io
  ).catch(async error => {
    // Recordings are not added to a study: a new one is made from all of them, with its analysis replayed.
    if (!(exists && error instanceof Error && /combine only with other workspaces/.test(error.message))) throw error
    const inputs = (await readStudy(study)).source?.inputs.map(input => input.name) ?? []
    const next = study.replace(/(\.gazeplotter)$/i, '-all$1')
    throw new Error(
      `${study} is a study, and recordings are not added to one: make a new study from all the recordings, with this one's analysis:\n` +
        `  gazeplotter set ${next} ${inputs.length > 0 ? inputs.join(' ') : '<its recordings>'} ${recordings.join(' ')} --do ${study}`
    )
  })
  const pattern = engine.metadata!.design?.stimulus
  const by = pattern === undefined ? null : factorsFromNames(engine, getStimuli(engine).map(s => s.id), pattern, unmatched)
  const record = parsed ? fileMetadata(parsed) : kept
  // Only a read made now is judged, so a study saved under --lenient with a shortfall is not refused at every later change.
  const short = parsed && record && shortfall(record)
  if (short) unmatched.push(short)
  settle(unmatched, values.lenient, io, 'written')
  for (const line of said) io.stderr(`${line}\n`)
  if (by) io.stderr(by.note)
  const offset = exists ? 1 : 0
  const sources = await Promise.all(
    recordings.map(async (path, i) => ({ name: files[i + offset].name, bytes: files[i + offset].size, sha256: await sha256(path) }))
  )
  // Normalised operations replay the changes; the typed form is kept when it differs.
  const entry: DatasetHistoryEntry = {
    when: new Date().toISOString(),
    gazeplotter: GAZEPLOTTER_VERSION,
    recordings: recordings.map(path => basename(path)),
    ...(normalised.length > 0 ? { do: normalised } : {}),
    ...(JSON.stringify(operations) !== JSON.stringify(normalised) ? { typed: operations } : {}),
    ...(from.length > 0 ? { from } : {}),
    ...(values.prompt.length > 0 ? { prompt: values.prompt } : {}),
    ...(values.lenient ? { lenient: true as const } : {}),
  }
  const data = {
    ...engine.toDataType()!,
    source: { gazeplotter: GAZEPLOTTER_VERSION, inputs: [...(engine.metadata!.source?.inputs ?? []), ...sources] },
    history: [...(engine.metadata!.history ?? []), entry],
  }
  // The plots and media of a study made in the app stay. Media are read whole: the zip writer takes real Blobs.
  const media = Object.fromEntries(
    await Promise.all(
      Object.entries(mediaBlobs).map(async ([id, blob]) => [id, new Blob([await blob.arrayBuffer()], { type: blob.type })])
    )
  ) as Record<string, Blob>
  const { content } = await buildWorkspace(data, gridItems, record, { getBlob: id => media[id] ?? null })
  // Write beside, then move over, so a study is never left half written.
  const temporary = `${study}.writing`
  await writeFile(temporary, Buffer.from(await content.arrayBuffer()))
    .then(() => rename(temporary, study))
    .catch(error => {
      throw new Error(`${study}: cannot write there (${(error as NodeJS.ErrnoException).code})`)
    })
  io.stderr(`Wrote ${study}: ${getAllParticipants(engine).length} participants, ${getStimuli(engine).length} stimuli\n`)
  // The first look only when the study is made, not at each change.
  if (exists) return
  const seen = inspect(engine)
  const list = (names: string[]) => `${names.slice(0, 6).join(', ')}${names.length > 6 ? `, … ${names.length}` : ''}`
  io.stderr(`note: ${seen.participants.length} participants: ${list(seen.participants)}; ${seen.stimuli.length} stimuli: ${list(seen.stimuli.map(s => s.name))}\n`)
  const shared = [seen.aois && `AOIs: ${list(seen.aois)}`, seen.events && `events: ${list(seen.events)}`].filter(Boolean)
  if (shared.length > 0) io.stderr(`note: ${shared.join('; ')} (every stimulus)\n`)
  if (seen.trials.withoutFixation > 0) io.stderr(`note: ${seen.trials.withoutFixation}/${seen.trials.total} trials no fixation\n`)
  io.stderr(`note: per-trial metrics: ${seen.metrics.filter(m => m.shape === 'scalar' && m.table !== false).map(m => m.id).join(', ')}\n`)
}
