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
  // The study as it was: a run record made of it before this change names this hash.
  const before = exists ? await sha256(study) : undefined
  const { engine, files, unmatched, said, operations, normalised, from, parsed, appended, fileMetadata: kept, gridItems, mediaBlobs } = await load(
    exists ? [study, ...recordings] : recordings,
    values,
    io
  ).catch(async error => {
    // Joined participants or stimuli would have to be joined again over the new ones: a new study is made instead.
    if (!(exists && error instanceof Error && /has merged stimuli or participants/.test(error.message))) throw error
    const inputs = (await readStudy(study)).source?.inputs.map(input => input.name) ?? []
    const next = study.replace(/(\.gazeplotter)$/i, '-all$1')
    throw new Error(
      `${study} has participants or stimuli joined by a rename, so recordings are not added to it in place. Make the study of all the recordings, with its analysis:\n` +
        `  gazeplotter set ${next} ${inputs.length > 0 ? inputs.join(' ') : '<its recordings>'} ${recordings.join(' ')} --do ${study}`
    )
  })
  // Recordings added to a study: what it had, to say what is new.
  const was = appended ? await readStudy(study) : null
  const pattern = engine.metadata!.design?.stimulus
  const by = pattern === undefined ? null : factorsFromNames(engine, getStimuli(engine).map(s => s.id), pattern, unmatched)
  const readNow = parsed ?? appended
  // Added recordings join the study's record of what it was read from.
  const record =
    appended && kept?.status === 'success'
      ? {
          ...kept,
          fileNames: [...kept.fileNames, ...appended.files.map(f => f.name)],
          fileSizes: [...kept.fileSizes, ...appended.files.map(f => f.bytes)],
          ...(kept.bytesRead !== undefined ? { bytesRead: kept.bytesRead + appended.bytesRead } : {}),
        }
      : parsed
        ? fileMetadata(parsed)
        : kept
  // Only a read made now is judged, so a study saved under --lenient with a shortfall is not refused at every later change.
  const short = readNow && shortfall(fileMetadata({ ...readNow, ms: 0, warnings: [] }))
  if (short) unmatched.push(short)
  // Time 0 is where each importer puts it: one study holds one format, whether its recordings come
  // in one call or are added later. This guards what is written, so it stops the write itself;
  // --lenient skips lines, never this.
  const formats = [...new Set([...(appended && kept?.status === 'success' ? [kept.parseSettings.type] : []), ...(readNow?.formats ?? [])])]
  if (formats.length > 1)
    throw new Error(
      `the recordings are read as ${formats.join(' and ')}${appended ? ` (the study as ${formats[0]})` : ''}: ` +
        'formats put time 0 in different places, so their recordings are not one study; nothing was written'
    )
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
    ...(before ? { before } : {}),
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
  const [participants, stimuli] = [getAllParticipants(engine).map(p => p.displayedName), getStimuli(engine).map(s => s.displayedName)]
  if (!was) io.stderr(`Wrote ${study}: ${participants.length} participants, ${stimuli.length} stimuli\n`)
  else {
    // What the recordings added: new names, and what no line of the analysis covers yet.
    const shown = (rows: (string[] | null)[]) => rows.flatMap(row => (row ? [row[1] || row[0]] : []))
    const [hadParticipants, hadStimuli] = [new Set(shown(was.participants.data)), new Set(shown(was.stimuli.data))]
    const newParticipants = participants.filter(name => !hadParticipants.has(name))
    const newStimuli = stimuli.filter(name => !hadStimuli.has(name))
    const plus = (n: number) => (n > 0 ? ` (+${n})` : '')
    io.stderr(
      `added ${appended!.files.map(f => f.name).join(', ')}: ` +
        `${newParticipants.length > 0 ? `participants ${newParticipants.join(', ')}` : 'no new participant'}` +
        `${newStimuli.length > 0 ? `; stimuli ${newStimuli.join(', ')}` : ''}\n`
    )
    io.stderr(`Wrote ${study}: ${participants.length} participants${plus(newParticipants.length)}, ${stimuli.length} stimuli${plus(newStimuli.length)}\n`)
    const aoisOf = (d: typeof was, name: string) => {
      const s = d.stimuli.data.findIndex(row => row && (row[1] || row[0]) === name)
      return s < 0 ? [] : shown(d.aois.data[s] ?? [])
    }
    const after = engine.toDataType()!
    const newAois = stimuli
      .filter(name => hadStimuli.has(name))
      .flatMap(name => aoisOf(after, name).filter(aoi => !aoisOf(was, name).includes(aoi)).map(aoi => `${aoi} on ${name}`))
    if (newAois.length > 0) io.stderr(`note: new AOI names, which no rename of the study covers: ${newAois.join(', ')}\n`)
    if (newParticipants.length > 0 && after.participantsSelections.length > 0)
      io.stderr(`note: the new participants are in no participant selection; a selection line of the same name replaces one with them\n`)
  }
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
