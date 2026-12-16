/**
 * The media tables (`data/media/table.ts`): ids allocated per session and
 * never reused, one keyed lookup per (stimulus row, recording), patches
 * whose inverse restores the rows, the file form written at live
 * positions, and the frame runs of a file (they define the grid; the
 * medium's frame time applies only without them), carried by its row.
 */
import { describe, expect, it } from 'vitest'
import { MediaTable, SHARED, inverseMediaPatch, readMedia, writeMedia } from '$lib/data/media/table'
import { NONE } from '$lib/data/parts/table'
import { ASSUMED_FRAME_DURATION_US, frameGrid } from '$lib/data/hits/outlineTracks'
import type { FrameRuns } from '$lib/data/media/frameRuns'
import { mediaTable, removeFile } from './helpers/media'
import { makeDataType } from './helpers/dataTypeFixtures'
import { saveAndOpen } from './helpers/workspaceFile'

describe('ids and lookup', () => {
  it('finds each row by its stimulus and recording, the shared one apart from a recording\'s own', () => {
    const t = mediaTable([
      { stimulus: 0, width: 100, height: 50 },
      { stimulus: 0, recording: 2, name: 'own.png', width: 30, height: 30, region: { x: 5, y: 5, width: 60, height: 60 } },
      { stimulus: 3, kind: null, width: 10, height: 10 },
    ])
    expect(t.mediumAt(0, SHARED)).toBe(0)
    expect(t.mediumAt(0, 2)).toBe(1)
    expect(t.mediumAt(0, 1)).toBe(NONE)
    expect(t.mappingAt(0, 2)).toBe(0)
    expect(t.mappingAt(0, SHARED)).toBe(NONE)
    expect(t.fileOf(2)).toBe(NONE)
    expect(t.mediaOn(0)).toEqual([0, 1])
    expect(t.usesOf(0)).toBe(1)
    expect(t.shown(1, 0, null)).toMatchObject({ name: 'own.png', region: { x: 5, y: 5, width: 60, height: 60 } })
  })

  it('never reuses a removed id: the row stays a gap, and an inverse patch restores it', () => {
    const t = mediaTable([{ stimulus: 0, width: 100, height: 50 }])
    const removal = { files: [{ id: 0, row: null }], media: [{ id: 0, row: null }] }
    const inverse = inverseMediaPatch(t, removal, () => null)
    const gone = t.apply(removal)
    expect(gone.isFile(0)).toBe(false)
    expect(gone.isMedium(0)).toBe(false)
    expect(gone.mediumAt(0, SHARED)).toBe(NONE)
    expect(gone.fileIds).toBe(1)
    expect(gone.mediumIds).toBe(1)
    expect(gone.isEmpty).toBe(true)
    const back = gone.apply(inverse)
    expect(back.mediumRecord(0)).toEqual(t.mediumRecord(0))
    expect(back.fileRecord(0)).toEqual(t.fileRecord(0))
    expect(back.mediumAt(0, SHARED)).toBe(0)
  })

  it('leaves the table it applies to as it was', () => {
    const t = MediaTable.empty()
    const next = t.apply({ files: [{ id: 0, row: { name: 'a.png', mime: 'image/png', lengthUs: Number.NaN, frames: null } }] })
    expect(t.fileIds).toBe(0)
    expect(next.fileIds).toBe(1)
  })
})

describe('the file form', () => {
  it('reads back what it writes', () => {
    const t = mediaTable([
      { stimulus: 0, kind: 'video', width: 1280, height: 720, startUs: 1500, frameUs: 33333, frameSource: 'measured', lengthUs: 9e6 },
      { stimulus: 1, recording: 0, width: 10, height: 10, region: { x: 1, y: 2, width: 3, height: 4 } },
    ])
    const { form } = writeMedia(t)
    expect(form).toEqual({
      mediaFiles: [['s0.mp4', 'video/mp4', 9e6], ['s1.png', 'image/png', null]],
      media: [[0, -1, 0, 1500, 1280, 720, 33333, 'measured'], [1, 0, 1, 0, 10, 10, null, null]],
      mappings: [[1, 0, 1, 2, 3, 4, 'custom']],
    })
    expect(writeMedia(readMedia(JSON.parse(JSON.stringify(form)), 2, 1)).form).toEqual(form)
  })

  it('writes nothing for an empty table, and ignores trailing elements on read', () => {
    expect(writeMedia(MediaTable.empty()).form).toEqual({})
    const t = readMedia({ mediaFiles: [['a.png', 'image/png', null, 'later']], media: [[0, -1, 0, 0, 5, 5, null, null, 'later']] }, 1, 0)
    expect(t.shown(0, NONE, null)).toMatchObject({ name: 'a.png', width: 5 })
  })

  it('refuses a row that names no stimulus, recording or file, an unknown frame source, and two rows of one key', () => {
    expect(() => readMedia({ media: [[2, -1, -1, 0, 1, 1, null, null]] }, 2, 0)).toThrow(/no stimulus/)
    expect(() => readMedia({ media: [[0, 3, -1, 0, 1, 1, null, null]] }, 1, 1)).toThrow(/no recording/)
    expect(() => readMedia({ media: [[0, -1, 0, 0, 1, 1, null, null]] }, 1, 0)).toThrow(/no file/)
    expect(() => readMedia({ media: [[0, -1, -1, 0, 1, 1, 40, 'guessed']] }, 1, 0)).toThrow(/frame source/)
    expect(() => readMedia({ media: [[0, -1, -1, 0, 1, 1, null, null], [0, -1, -1, 0, 2, 2, null, null]] }, 1, 0)).toThrow(/two media/)
    expect(() => readMedia({ mappings: [[0, -1, 0, 0, 1, 1], [0, -1, 0, 0, 2, 2]] }, 1, 0)).toThrow(/two mappings/)
  })
})

describe('frame runs', () => {
  const runs = (first: number): FrameRuns => ({
    startUs: new Float64Array([first, 1000]),
    stepUs: new Float64Array([100, 400]),
    count: new Uint32Array([10, 3]),
  })

  it('define the grid; the frame time applies only without them, then the assumed step', () => {
    const fromRuns = frameGrid(runs(0), 40000, 0, 2200)
    expect(Array.from(fromRuns.startUs)).toEqual([0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1400, 1800])
    expect(fromRuns.mediaEndUs).toBe(2200)
    const uniform = frameGrid(null, 400, 0, 1000)
    expect(Array.from(uniform.startUs)).toEqual([0, 400, 800])
    expect(uniform.mediaEndUs).toBe(1000)
    // No frame time: the assumed step, up to the section end.
    expect(frameGrid(null, Number.NaN, 0, 3 * ASSUMED_FRAME_DURATION_US).startUs.length).toBe(3)
  })

  it('go with their file: attached, replaced, removed and undone exactly', () => {
    const first = runs(0)
    const t = mediaTable([{ stimulus: 0, kind: 'video', width: 10, height: 10, frames: first }])
    expect(t.shown(0, NONE, null)?.frames).toBe(first)
    // Another file in its place brings its own runs; the undo brings back the first.
    const second = runs(5)
    const replace = { files: [{ id: 0, row: { name: 'b.mp4', mime: 'video/mp4', lengthUs: Number.NaN, frames: second } }] }
    const replaced = t.apply(replace)
    expect(replaced.shown(0, NONE, null)?.frames).toBe(second)
    expect(replaced.apply(inverseMediaPatch(t, replace, () => null)).shown(0, NONE, null)?.frames).toBe(first)
    // Removed: the row is gone with its runs; the undo brings them back.
    const remove = removeFile(t, 0)
    const removed = t.apply(remove)
    expect(removed.fileFrames[0]).toBeNull()
    expect(removed.shown(0, NONE, null)?.frames).toBeNull()
    expect(removed.apply(inverseMediaPatch(t, remove, () => null)).shown(0, NONE, null)?.frames).toBe(first)
  })

  it('round-trip at their file\'s position; a file not written takes its runs with it', async () => {
    const data = makeDataType([[[[0, 100, 0, 0]]]])
    // File 0 removed: file 1 is written at position 0.
    const two = mediaTable([
      { stimulus: 0, kind: 'video', width: 10, height: 10, frames: runs(0) },
      { stimulus: 0, recording: 0, kind: 'video', width: 10, height: 10, frames: runs(7) },
    ])
    data.media = two.apply(removeFile(two, 0))
    const opened = await saveAndOpen(data)
    const media = opened.data.media
    expect(media.fileOf(media.mediumAt(0, 0))).toBe(0)
    const frames = media.fileFrames[0]
    expect(frames && Array.from(frames.startUs)).toEqual([7, 1000])
    expect(frames && Array.from(frames.stepUs)).toEqual([100, 400])
    expect(frames && Array.from(frames.count)).toEqual([10, 3])
    expect(media.fileIds).toBe(1)
  })

  it('refuse a table that names no file, and a descriptor never read', () => {
    const one = { file: Uint32Array.of(3), startUs: Float64Array.of(0), stepUs: Float64Array.of(1), count: Uint32Array.of(1) }
    expect(() => readMedia({ mediaFiles: [['a.mp4', 'video/mp4', null]], mediaFrames: one }, 1, 0)).toThrow(/name no file/)
    expect(() => readMedia({ mediaFiles: [['a.mp4', 'video/mp4', null]], mediaFrames: { path: 'media/frames.bin' } }, 1, 0)).toThrow(/missing/)
  })
})
