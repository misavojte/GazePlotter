import { declaredAoiNames } from '$lib/data/aois/catalog'
import { NONE, type PartTable } from '$lib/data/parts/table'
import { existsSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { inspect } from '$lib/data/analysis'
import { getAllParticipants, getStimuli } from '$lib/data/engine/selectors'
import { buildWorkspace } from '$lib/data/export/controller'
import type { DatasetHistoryEntry } from '$lib/data/types'
import { isFolder, shortfall } from '$lib/data/ingest/ingest'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import { factorsFromNames } from '../design'
import { settle, type Io } from '../io'
import { load, readStudy, sameFile, sha256 } from '../load'
import { fileMetadata } from '../source'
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
  const { engine, files, unmatched, said, operations, plotLines, normalised, from, parsed, appended, reads: kept, gridItems, mediaBlobs } = await load(
    exists ? [study, ...recordings] : recordings,
    values,
    io
  )
  if (plotLines.length > 0) unmatched.push(`${plotLines.length} plot line${plotLines.length > 1 ? 's' : ''}: a plot is drawn, not stored in the study; the plot command reads them (plot ${study} --do ...)`)
  // Recordings added to a study: what it had, to say what is new.
  const was = appended ? await readStudy(study) : null
  const pattern = engine.metadata!.design?.stimulus
  const by = pattern === undefined ? null : factorsFromNames(engine, getStimuli(engine).map(s => s.id), pattern, unmatched)
  const readNow = parsed ?? appended
  // Recordings read now are a read of their own, after the study's.
  const reads = parsed ? [fileMetadata(parsed)] : appended ? [...kept, fileMetadata({ ...appended, warnings: [] })] : kept
  // Only a read made now is judged, so a study saved under --lenient with a shortfall is not refused at every later change.
  const short = readNow && shortfall(fileMetadata({ ...readNow, ms: 0, warnings: [] }))
  if (short) unmatched.push(short)
  // Time 0 is where each importer puts it: one study holds one format, whether its recordings come
  // in one call or are added later. This guards what is written, so it stops the write itself;
  // --lenient skips lines, never this.
  const formats = [
    ...new Set([...(appended ? kept.flatMap(read => (read.status === 'success' ? [read.parseSettings.type] : [])) : []), ...(readNow?.formats ?? [])]),
  ]
  if (formats.length > 1)
    throw new Error(
      `the recordings are read as ${formats.join(' and ')}${appended ? ` (the study as ${formats[0]})` : ''}: ` +
        'formats put time 0 in different places, so their recordings are not one study; nothing was written'
    )
  settle(unmatched, values.lenient, io, 'written')
  for (const line of said) io.stderr(`${line}\n`)
  if (by) io.stderr(by.note)
  const offset = exists ? 1 : 0
  // Each file read, by its name in the record, on disk: a folder's files by their paths in it.
  const onDisk = new Map<string, string>()
  recordings.forEach((path, i) => {
    const item = files[i + offset]
    if (!isFolder(item)) {
      onDisk.set(item.name, path)
      return
    }
    for (const f of item.files) {
      onDisk.set(`${item.name}/${f.path}`, join(path, f.path))
      // A folder no format reads whole gives its files as if each were named.
      if (!onDisk.has(f.file.name)) onDisk.set(f.file.name, join(path, f.path))
    }
  })
  const sources = await Promise.all(
    (readNow?.files ?? []).map(async f => ({ name: f.name, bytes: f.bytes, sha256: await sha256(onDisk.get(f.name) ?? f.name) }))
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
  const { content } = await buildWorkspace(data, gridItems, reads, { getBlob: id => media[id] ?? null })
  // Write beside, then move over, so a study is never left half written.
  const temporary = `${study}.writing`
  await writeFile(temporary, Buffer.from(await content.arrayBuffer()))
    .then(() => rename(temporary, study))
    .catch(error => {
      throw new Error(`${study}: cannot write there (${(error as NodeJS.ErrnoException).code})`)
    })
  const [participants, stimuli] = [getAllParticipants(engine).map(p => p.name), getStimuli(engine).map(s => s.name)]
  if (!was) io.stderr(`Wrote ${study}: ${participants.length} participants, ${stimuli.length} stimuli\n`)
  else {
    // What the recordings added: new names, and what no line of the analysis covers yet.
    const shown = (table: PartTable) => Array.from(table.order, id => table.itemName[id])
    const [hadParticipants, hadStimuli] = [new Set(shown(was.participants)), new Set(shown(was.stimuli))]
    const newParticipants = participants.filter(name => !hadParticipants.has(name))
    const newStimuli = stimuli.filter(name => !hadStimuli.has(name))
    const plus = (n: number) => (n > 0 ? ` (+${n})` : '')
    io.stderr(
      `added ${appended!.files.map(f => f.name).join(', ')}: ` +
        `${newParticipants.length > 0 ? `participants ${newParticipants.join(', ')}` : 'no new participant'}` +
        `${newStimuli.length > 0 ? `; stimuli ${newStimuli.join(', ')}` : ''}\n`
    )
    io.stderr(`Wrote ${study}: ${participants.length} participants${plus(newParticipants.length)}, ${stimuli.length} stimuli${plus(newStimuli.length)}\n`)
    // The AOIs a stimulus's declared vendor strings count for.
    const aoisOf = (d: typeof was, name: string) => {
      const s = d.stimuli.itemNamed(name)
      // Every row of the stimulus declares its vendor strings.
      return s === NONE ? [] : [...new Set(d.stimuli.partsOf(s).flatMap(row => declaredAoiNames(d.aois, d.evidence, row)))]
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
  const seen = await inspect(engine)
  const list = (names: string[]) => `${names.slice(0, 6).join(', ')}${names.length > 6 ? `, … ${names.length}` : ''}`
  io.stderr(`note: ${seen.participants.length} participants: ${list(seen.participants)}; ${seen.stimuli.length} stimuli: ${list(seen.stimuli.map(s => s.name))}\n`)
  const shared = [seen.aois && `AOIs: ${list(seen.aois)}`, seen.events && `events: ${list(seen.events)}`].filter(Boolean)
  if (shared.length > 0) io.stderr(`note: ${shared.join('; ')} (every stimulus)\n`)
  const { of } = seen.capabilities
  const without = of.withoutFixation + of.notRecorded
  if (without > 0) io.stderr(`note: ${without}/${of.trials + of.notRecorded} recordings without fixation\n`)
  const open = seen.surfaces.filter(s => s.checks.some(c => c.state === 'needed')).flatMap(s => s.operations ?? [])
  if (open.length > 0) io.stderr(`note: not known yet, for AOIs drawn on pictures and visual angle; set it with:\n${open.map(line => `  ${line}\n`).join('')}`)
  io.stderr(`note: per-recording metrics: ${seen.metrics.filter(m => m.shape === 'scalar' && m.table !== false).map(m => m.id).join(', ')}\n`)
}
