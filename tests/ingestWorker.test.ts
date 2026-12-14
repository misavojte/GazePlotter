import { fromWire } from '$lib/data/ingest/kernel/wire'
import { stimulusRows } from './helpers/evidenceFixtures'
/**
 * Worker ZIP failure paths — drives the REAL worker module (real job,
 * real Pupil Cloud format, real JSZip) with no mocks.
 *
 * The pre-refactor version of this file mocked `PupilCloudPipeline` to pin
 * its "completed without producing final data" error. That state is
 * structurally impossible in v2 (an IngestJob always produces a result or
 * throws once all sources are in), so the pins here are the v2 failure
 * surfaces a user can actually hit with a bad Pupil Cloud export.
 */

import JSZip from 'jszip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  bootWorker,
  posted,
  resetWorkerGlobals,
  send,
} from './helpers/ingestServiceHarness'
import { studyFolder } from './begazeFolder.fixtures'
import { workspaceFile } from './helpers/workspaceFile'
import { makeDataType } from './helpers/dataTypeFixtures'

const failMessage = () => {
  const fail = posted.find(p => p.message.type === 'fail')
  expect(fail).toBeDefined()
  expect(fail!.message.data).toBeInstanceOf(Error)
  return (fail!.message.data as Error).message
}

describe('ingest worker ZIP handling', () => {
  beforeEach(bootWorker)
  afterEach(resetWorkerGlobals)

  it("a zip missing the required Pupil Cloud CSVs posts a 'fail' with the pinned message", async () => {
    const zip = new JSZip()
    zip.file('readme.txt', 'not a pupil export')
    const buffer = await zip.generateAsync({ type: 'arraybuffer' })

    await send('file-names', ['broken.zip'])
    await send('file', new Blob([buffer]))

    expect(failMessage()).toBe('Missing sections.csv in ZIP')
    expect(posted.some(p => p.message.type === 'done')).toBe(false)
  })

  it("a structurally valid but empty Pupil Cloud export posts the generic no-stimuli 'fail'", async () => {
    const zip = new JSZip()
    zip.file('sections.csv', 'section id,recording id,recording name\n')
    zip.file(
      'aoi_fixations.csv',
      'aoi id,aoi name,section id,recording id,fixation id,fixation duration [ms]\n'
    )
    zip.file(
      'fixations.csv',
      'section id,recording id,fixation id,start timestamp [ns],end timestamp [ns]\n'
    )
    const buffer = await zip.generateAsync({ type: 'arraybuffer' })

    await send('file-names', ['empty.zip'])
    await send('file', new Blob([buffer]))

    expect(failMessage()).toBe(
      'Parsing unsuccessful: No stimuli found. Please check your data file.'
    )
  })

  it('reads the right CSV when aoi_fixations.csv is listed before fixations.csv', async () => {
    // Entry order is the zip tool's choice; a substring lookup used to take
    // aoi_fixations.csv for fixations.csv and import nothing.
    const zip = new JSZip()
    zip.file(
      'aoi_fixations.csv',
      'aoi id,aoi name,section id,recording id,fixation id,fixation duration [ms]\n' +
        '1,Face,s1,r1,1,200\n'
    )
    zip.file(
      'fixations.csv',
      'section id,recording id,fixation id,start timestamp [ns],end timestamp [ns]\n' +
        's1,r1,1,1000000000,1200000000\n' +
        's1,r1,2,1300000000,1500000000\n'
    )
    zip.file(
      'sections.csv',
      'section id,recording id,recording name\ns1,r1,T4a_AZ_ZP_2025-04-17_11:16:45\n'
    )
    const buffer = await zip.generateAsync({ type: 'arraybuffer' })

    await send('file-names', ['Scene_A.zip'])
    await send('file', new Blob([buffer]))

    const done = posted.find(p => p.message.type === 'done')
    expect(done).toBeDefined()
    // The AOI table travels in its file form; the main thread reads it back.
    const data = fromWire(done!.message.result).data
    expect(data.stimuli.partName).toEqual(['Scene_A'])
    expect(data.participants.partName).toEqual(['T4a_AZ_ZP'])
    expect(stimulusRows(data, 0).map(aoi => aoi[0])).toEqual(['Face'])
    expect(data.evidence.segments.startUs.length).toBe(2)
  })
})

describe('ingest worker progress', () => {
  beforeEach(bootWorker)
  afterEach(resetWorkerGlobals)

  const progress = () => posted.filter(p => p.message.type === 'progress').map(p => p.message as { processedBytes: number; totalBytes: number })
  const done = () => fromWire(posted.find(p => p.message.type === 'done')?.message.result)

  it('posts a folder total only once the format has named what it reads: the sum of the files read, reached at the end', async () => {
    const study = studyFolder()
    await send('file-names', study.files.map(f => `Study/${f.path}`))
    const last = study.files.at(-1)
    for (const f of study.files.slice(0, -1)) await send('file', f.file)
    // The last file runs the job, which asks which eye: answered while it waits.
    const running = send('file', last?.file)
    await vi.waitFor(() => expect(posted.some(p => p.message.type === 'prompt')).toBe(true))
    await send('prompt-response', 'right')
    await running
    const result = done()
    if (result.kind !== 'dataset') throw new Error('no dataset')
    const read = result.files.reduce((n, f) => n + f.bytes, 0)
    const all = study.files.reduce((n, f) => n + f.file.size, 0)
    expect(read).toBeLessThan(all)
    // Never the whole folder: the videos left before the first bytes were read.
    expect(progress().length).toBeGreaterThan(0)
    for (const p of progress()) expect(p.totalBytes).toBe(read)
    expect(progress().at(-1)).toEqual({ type: 'progress', processedBytes: read, totalBytes: read })
    expect(result.bytesRead).toBe(read)
  })

  it('a workspace open reports its bytes: its media leave the total, and the ring ends full', async () => {
    const file = await workspaceFile(makeDataType([[[[0, 100, 0, 0]]]]))
    await send('file-names', ['study.gazeplotter'])
    await send('file', file)
    expect(done().kind).toBe('workspace')
    const last = progress().at(-1)
    expect(last?.totalBytes).toBe(file.size)
    expect(last?.processedBytes).toBe(file.size)
  })
})
