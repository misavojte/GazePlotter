/**
 * The BeGaze experiment folder format end to end, on a synthetic folder:
 * claimed whole from an upload, read through the job into a dataset and
 * its screens, and put on the study as one load. Also the archive kind's
 * other side: a folder no format claims falls back to its files, and a
 * Pupil Cloud zip is read by range, never whole.
 */
import { describe, expect, it } from 'vitest'
import { applyLoadSteps, ingest, partitionUploadFiles, screenChangesOf, type UploadFolder } from '$lib/data/ingest/ingest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { planMediaChanges } from '$lib/data/media/mediaChange'
import { buildWorkspace } from '$lib/data/export/controller'
import { readBlobZip } from '$lib/data/zip/blobZip'
import { IngestJob } from '$lib/data/ingest/kernel/job'
import { blobSource } from '$lib/data/ingest/kernel/source'
import { FORMAT_REGISTRY } from '$lib/data/ingest/formats/registry'
import { NONE } from '$lib/data/parts/table'
import { SHARED } from '$lib/data/media/table'
import { studyFolder } from './begazeFolder.fixtures'

const RIGHT = { prompts: { 'begaze-eye': 'right' } }

describe('BeGaze experiment folder', () => {
  it('is claimed whole from an upload, its files by path; other folders go as their files', async () => {
    const study = studyFolder()
    const loose: UploadFolder = { name: 'Exports', files: [{ path: 'a/rec.csv', file: new File(['Time,Participant,Stimulus\n0,P1,S1\n'], 'rec.csv') }] }
    const notSqlite: UploadFolder = { name: 'Lookalike', files: [{ path: 'experiment.sql', file: new File(['not a database'], 'experiment.sql') }] }
    const { eyeFiles } = await partitionUploadFiles([study, loose, notSqlite])
    expect(eyeFiles.map(f => f.path)).toEqual([...study.files.map(f => `Study/${f.path}`), 'rec.csv', 'experiment.sql'])
  })

  it('reports as read only what it reads: pictures, videos and unused files leave the total before any read', async () => {
    const study = studyFolder()
    const paths = study.files.map(f => `Study/${f.path}`)
    const size = (...names: string[]) => study.files.filter(f => names.includes(f.path)).reduce((n, f) => n + f.file.size, 0)
    const log: [string, number][] = []
    const job = new IngestJob(paths, FORMAT_REGISTRY, { prompt: async () => 'right', reportBytes: n => log.push(['read', n]), skipBytes: n => log.push(['skip', n]) })
    for (const [i, f] of study.files.entries()) await job.add(blobSource(paths[i], f.file))
    const sum = (kind: string) => log.filter(([k]) => k === kind).reduce((n, [, b]) => n + b, 0)
    expect(sum('skip')).toBe(size('pic', 'vid1', 'vid2', 'webcam', 'sub/unused'))
    expect(sum('read') + sum('skip')).toBe(size(...study.files.map(f => f.path)))
    // Everything skipped is skipped before the first file counts as read, so the progress total holds from the first bytes on.
    const firstRead = log.findIndex(([k]) => k === 'read')
    expect(log.slice(firstRead).some(([k]) => k === 'skip')).toBe(false)
  })

  it('reads through the job into a dataset and the screens by names', async () => {
    const study = studyFolder()
    const paths = study.files.map(f => `Study/${f.path}`)
    const job = new IngestJob(paths, FORMAT_REGISTRY, { prompt: async () => 'right', reportBytes: () => {}, skipBytes: () => {} })
    let result = null
    for (const [i, f] of study.files.entries()) result = await job.add(blobSource(paths[i], f.file))
    if (result?.kind !== 'dataset') throw new Error('no dataset')
    // Persisted with the study: every field as saved before.
    expect(result.settings).toEqual({ type: 'begaze-folder', rowDelimiter: '\n', columnDelimiter: '\t', encoding: 'utf-8', userInputSetting: 'begaze-eye=right', headerRowId: 0 })
    expect(result.data.participants.partName).toEqual(['P01', 'P02'])
    expect(result.data.stimuli.partName).toEqual(['Base 1', 'Screen recording 1', 'Task A'])
    expect(result.screens.map(s => [s.stimulus, s.participant, s.file?.kind ?? null, s.file?.timing?.startUs ?? null, s.aois?.outlines.map(o => o.name) ?? null])).toEqual([
      ['Base 1', null, 'image', null, ['Sign']],
      ['Screen recording 1', 'P01', 'video', 40_000, ['Menu']],
      ['Screen recording 1', 'P02', 'video', 40_000, ['Menu']],
      // The cut begins 1 s into the recording: its video starts 1 s before the trial does.
      ['Task A', 'P01', 'video', 40_000 - 1_000_000, ['Menu']],
    ])
    const [, own, , cut] = result.screens
    expect(cut.file?.path).toBe('Study/vid1')
    expect(cut.file?.path).toBe(own.file?.path)
    expect(own.file?.timing).toMatchObject({ frameUs: 40_000, frameSource: 'file', lengthUs: 50 * 40_000 })
    expect(own.aois?.left).toEqual([{ name: 'Chars', why: 'switched off in BeGaze' }])
    expect(Array.from(cut.aois?.outlines[0].track.keyTimeUs ?? [])).toEqual([40_000 - 1_000_000, 1_500_000 - 1_000_000])
  })

  it('loads as a study: segments and clicks as from the export, screens put on, every byte accounted', async () => {
    const study = studyFolder()
    const loaded = await ingest([study], RIGHT)
    const meta = loaded.engine.metadata
    const data = loaded.engine.toDataType()
    if (!meta || !data) throw new Error('nothing loaded')
    // The record lists the files read, by their paths in the upload: pictures, videos, the webcam and unused files are not among them.
    const unread = ['pic', 'vid1', 'vid2', 'webcam', 'sub/unused']
    const files = loaded.parsed?.files ?? []
    expect(new Set(files.map(f => f.name))).toEqual(new Set(study.files.filter(f => !unread.includes(f.path)).map(f => `Study/${f.path}`)))
    for (const f of files) expect(f.bytes).toBe(study.files.find(s => `Study/${s.path}` === f.name)?.file.size)
    // Every byte of them was read: the short-read check holds for a folder.
    expect(loaded.parsed?.bytesRead).toBe(files.reduce((n, f) => n + f.bytes, 0))
    expect(data.categories.partName.slice(0, 3)).toEqual(['Fixation', 'Saccade', 'Blink'])
    // The record names the program that classified the folder's eye movements, as "Classified by" says it.
    expect(data.evidence.importRecords.map(r => r.software)).toEqual(['SMI BeGaze'])

    // P01 on Base 1: trial time in ms, the right eye's fixation, then its saccade and blink.
    const { segments } = data.evidence
    const s = meta.stimuli.itemNamed('Base 1')
    const p = meta.participants.itemNamed('P01')
    const cell = loaded.engine.cells?.recording(s, p) ?? -1
    const rows = Array.from({ length: segments.rowStart[cell + 1] - segments.rowStart[cell] }, (_, k) => segments.rowStart[cell] + k)
    expect(rows.map(r => [segments.startUs[r] / 1000, segments.endUs[r] / 1000, segments.category[r], segments.x?.[r]])).toEqual([
      [100, 300, 0, 110],
      [300, 330, 1, Number.NaN],
      [400, 500, 2, Number.NaN],
    ])
    // The recording ends where BeGaze says the trial did, not at its last eye movement.
    expect(loaded.engine.cells?.endTime(s, p)).toBe(4000)

    // Clicks are channels by button; keyboard and other messages bring none.
    expect(data.channels.partName.filter(n => n !== '')).toEqual(['Left Click', 'Right Click'])

    // Screens: a picture for everyone, each participant's own video, the cut's video the same file.
    const media = meta.media
    const screens = Array.from({ length: media.mediumIds }, (_, m) => m)
      .filter(m => media.isMedium(m))
      .map(m => {
        const rec = media.mediumRecord(m)
        return rec && { stimulus: meta.stimuli.partName[rec.stimulus], own: rec.recording !== SHARED, file: media.fileName[rec.file], startUs: rec.startUs, outlines: meta.aois.tracks.filter(t => t.medium === m).length }
      })
    expect(screens).toEqual([
      { stimulus: 'Base 1', own: false, file: 'Base 1', startUs: 0, outlines: 1 },
      { stimulus: 'Screen recording 1', own: true, file: 'P01-scrrec.mkv', startUs: 40_000, outlines: 1 },
      { stimulus: 'Screen recording 1', own: true, file: 'P02-scrrec.mkv', startUs: 40_000, outlines: 1 },
      { stimulus: 'Task A', own: true, file: 'P01-scrrec.mkv', startUs: -960_000, outlines: 1 },
    ])
    expect(Array.from({ length: media.fileIds }, (_, f) => f).filter(f => media.isFile(f))).toHaveLength(3)
    expect(meta.aois.parts.itemNamed('Chars')).toBe(NONE)
    expect(loaded.warnings).toEqual(expect.arrayContaining([expect.stringMatching(/right eye used. Fixations: left 5, right 5/), 'Screen recording 1: Chars, switched off in BeGaze']))
  })

  it('makes a stimulus shown again to a participant a stimulus of its own, with its picture and AOIs', async () => {
    // P01 sees Base 1 again in a second session, 100 ms into it a fixation.
    const study = studyFolder(db => {
      db.exec("INSERT INTO Runs VALUES (4, 'r3', 'P01b.idf', 1, 1, NULL)")
      db.exec("INSERT INTO Trials (ID, Name, Run, StartTime, Events, Samples, Stimulus, Width, Height) VALUES (6, 'Trial001', 4, 7000000, 'ev3', NULL, 1, 1920, 1200)")
      db.exec("INSERT INTO TrialsExtra (ID, Type, I1) VALUES (6, 600, 2000000)")
    })
    const loaded = await ingest([study], RIGHT)
    const meta = loaded.engine.metadata
    const cells = loaded.engine.cells
    if (!meta || !cells) throw new Error('nothing loaded')
    const p = meta.participants.itemNamed('P01')
    const first = meta.stimuli.itemNamed('Base 1')
    const again = meta.stimuli.itemNamed('Base 1 (2)')
    expect(again).not.toBe(NONE)
    // Each showing from its own time 0, never laid over the other.
    const startsOf = (s: number) => {
      const cell = cells.recording(s, p)
      const { rowStart, startUs, category } = loaded.engine.toDataType()?.evidence.segments ?? { rowStart: [], startUs: [], category: [] }
      return Array.from({ length: rowStart[cell + 1] - rowStart[cell] }, (_, k) => rowStart[cell] + k).filter(r => category[r] === 0).map(r => startUs[r] / 1000)
    }
    expect(startsOf(first)).toEqual([100])
    expect(startsOf(again)).toEqual([100])
    expect(cells.endTime(again, p)).toBe(2000)
    expect(cells.recording(again, meta.participants.itemNamed('P02'))).toBe(-1)
    // The picture and its AOIs are on the later showing too.
    const media = meta.media
    const pictures = Array.from({ length: media.mediumIds }, (_, m) => m)
      .filter(m => media.isMedium(m))
      .map(m => media.mediumRecord(m))
      .filter(rec => rec && media.fileName[rec.file] === 'Base 1')
      .map(rec => rec && meta.stimuli.partName[rec.stimulus])
    expect(pictures).toHaveLength(2)
    expect(loaded.warnings).toContain('Study: Base 1 was shown again to P01, kept apart as Base 1 (2).')
  })

  it('names screen files by path: screens copied between threads still store a recording once, in one archive entry', async () => {
    const study = studyFolder()
    const uploaded = study.files.map(f => ({ path: `Study/${f.path}`, file: f.file }))
    const job = new IngestJob(uploaded.map(f => f.path), FORMAT_REGISTRY, { prompt: async () => 'right', reportBytes: () => {}, skipBytes: () => {} })
    let result = null
    for (const f of uploaded) result = await job.add(blobSource(f.path, f.file))
    if (result?.kind !== 'dataset') throw new Error('no dataset')
    // Each screen a copy of its own, as WebKit posts them from the worker: only the path ties the recording's two screens.
    const screens = result.screens.map(screen => structuredClone(screen))
    const engine = new DataEngine()
    engine.loadDataset(result.data)
    const meta = engine.metadata
    const cells = engine.cells
    if (!meta || !cells) throw new Error('nothing loaded')
    const { changes, notes } = screenChangesOf(meta, screens, uploaded)
    expect(notes.filter(n => n.includes('not in the upload'))).toEqual([])
    applyLoadSteps(engine, planMediaChanges(meta, cells, changes, 'test'))
    const media = engine.metadata?.media
    if (!media) throw new Error('no media')
    const live = Array.from({ length: media.fileIds }, (_, f) => f).filter(f => media.isFile(f))
    expect(live.map(f => media.fileName[f])).toEqual(['Base 1', 'P01-scrrec.mkv', 'P02-scrrec.mkv'])
    expect(engine.files.getBlob(live[1])).toBe(uploaded.find(f => f.path === 'Study/vid1')?.file)
    const data = engine.toDataType()
    if (!data) throw new Error('no data')
    const { content } = await buildWorkspace(data, [], [], engine.files)
    expect([...(await readBlobZip(content)).keys()].filter(name => /^media\/\d+\./.test(name))).toHaveLength(3)
  })

  it('asks the eye once and refuses a folder that is not one experiment', async () => {
    await expect(ingest([studyFolder()])).rejects.toThrow(/begaze-eye/)
    const second = { ...studyFolder(), name: 'Other' }
    await expect(ingest([studyFolder(), second], RIGHT)).rejects.toThrow(/one BeGaze experiment folder is read at a time/)
  })
})

describe('archives by reference', () => {
  it('reads a Pupil Cloud zip by range: its directory and three CSVs, not the rest', async () => {
    const { default: JSZip } = await import('jszip')
    const zip = new JSZip()
    zip.file('export/sections.csv', 'section id,recording id,recording name\ns1,r1,P1\n')
    zip.file('export/aoi_fixations.csv', 'aoi id,aoi name,section id,recording id,fixation id,fixation duration [ms]\n1,Face,s1,r1,1,200\n')
    zip.file('export/fixations.csv', 'section id,recording id,fixation id,start timestamp [ns],end timestamp [ns]\ns1,r1,1,1000000000,1200000000\n')
    zip.file('export/scene.mp4', new Uint8Array(4 * 1024 * 1024), { compression: 'STORE' })
    const bytes = await zip.generateAsync({ type: 'uint8array' })
    let sliced = 0
    class Counted extends File {
      override slice(start?: number, end?: number, type?: string): Blob {
        const part = super.slice(start, end, type)
        sliced += part.size
        return part
      }
    }
    const { engine, parsed } = await ingest([new Counted([Uint8Array.from(bytes)], 'Scene A.zip')])
    expect(engine.metadata?.stimuli.partName).toEqual(['Scene A'])
    expect(parsed?.settings).toEqual({ type: 'pupil-cloud-zip', rowDelimiter: '\n', columnDelimiter: ',', encoding: 'utf-8', userInputSetting: '', headerRowId: 0 })
    // The upload probes its first 256 kB and the workspace check its directory; the reads stay far below the 4 MB.
    expect(sliced).toBeLessThan(1024 * 1024)
  })
})
