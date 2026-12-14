/**
 * Pro Lab's AnalysisData.db, written by Node's own SQLite in the test with
 * the tables of Pro Lab 26.18: media, recording metadata, AOIs with key
 * frames, the selected gaze filter, and the refusals.
 */
import type { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { blobRangeSource } from '$lib/media/demux/types'
import { readDatabase, readKeyFrames } from '$lib/data/ingest/formats/tobiiProject/database'
import { database } from './begazeFolder.fixtures'
import { IVT_SETTINGS, KEYS, PROLAB_SCHEMA } from './tobiiProject.fixtures'

const IMAGE = 'b68829de-0000-4000-8000-000000000001'
const VIDEO = 'f08cb3cc-0000-4000-8000-000000000002'
const RECORDING = '515ece43-0000-4000-8000-000000000003'

const keyFrames = (frames: { time: number; active?: boolean; points: number[] }[]) =>
  `<aoi>${frames
    .map(
      f =>
        `<keyframe time="${f.time}" isActive="${f.active === false ? 'False' : 'True'}" canBeDeleted="False">${f.points
          .reduce<string[]>((out, v, i) => (i % 2 ? out : [...out, `<vertex x="${v}" y="${f.points[i + 1]}" id="00000000-0000-0000-0000-000000000000"/>`]), [])
          .join('')}</keyframe>`
    )
    .join('')}</aoi>`

function project(change: (db: DatabaseSync) => void = () => {}, settings: Record<string, string> = IVT_SETTINGS) {
  return database(db => {
    db.exec(PROLAB_SCHEMA)
    db.prepare('INSERT INTO Media (Id, Name, MediaKey, Height, Width) VALUES (?, ?, ?, ?, ?)').run(IMAGE, 'shelf', KEYS.mediaA, 2630, 2740)
    db.prepare('INSERT INTO Media (Id, Name, MediaKey, Height, Width) VALUES (?, ?, ?, ?, ?)').run(VIDEO, 'ad', KEYS.mediaB.toUpperCase(), 1080, 1920)
    db.prepare('INSERT INTO ImageMedia (Id, RecordingMetadata_Id) VALUES (?, NULL)').run(IMAGE)
    db.prepare('INSERT INTO VideoMedia (Id, DurationMicroseconds, RecordingMetadata_Id) VALUES (?, ?, NULL)').run(VIDEO, 20043000)
    db.prepare(
      'INSERT INTO RecordingMetadata (Id, AnalysisName, Width, Height, DurationMicroseconds, Info, OriginalName, ParticipantKey, RecordingBriefKey, ExternalRecordingId, GazeSamples, ValidGazeSamples, IsBroken, StartDateUtc, PresentationLatencyMicroseconds) VALUES (?, ?, 1920, 1080, 263927788, ?, ?, ?, ?, ?, 78979, 75169, 0, ?, 10000)'
    ).run(RECORDING, 'Anna Novak', 'note', 'Anna Novak', KEYS.participant, KEYS.recording, KEYS.external, '2026-01-01 10:00:00')
    db.prepare('INSERT INTO Aoi (Id, Name, KeyFrameData, Color, Media_Id) VALUES (?, ?, ?, ?, ?)').run('a0000000-0000-4000-8000-000000000001', 'Logo', keyFrames([{ time: 0, points: [1, 2, 30.5, 2, 30.5, 40] }]), -4194560, IMAGE)
    db.prepare('INSERT INTO Aoi (Id, Name, KeyFrameData, Color, Media_Id) VALUES (?, ?, ?, ?, ?)').run(
      'a0000000-0000-4000-8000-000000000002',
      'Car',
      keyFrames([
        { time: 0, points: [0, 0, 10, 0, 10, 10, 0, 10] },
        { time: 1500000, active: false, points: [5, 0, 15, 0, 15, 10, 5, 10] },
      ]),
      -16762113,
      VIDEO
    )
    const setting = db.prepare('INSERT INTO StoredSetting (Id, Name, Value) VALUES (?, ?, ?)')
    let n = 0
    const put = (name: string, value: string) => setting.run(`s${n++}`, name, value)
    put('Replay.x.ReplayState.Volume', '0.5')
    put('Global.SelectedFilterSetting', KEYS.filter)
    for (const [key, value] of Object.entries(settings)) put(`Filter.${KEYS.filter}.${key}`, value)
    put('Filter.00000000-0000-4000-8000-0000000000aa.Type', 'Raw')
    change(db)
  })
}

const read = (bytes: Uint8Array<ArrayBuffer>) => readDatabase(blobRangeSource(new Blob([bytes])))

describe('readDatabase', () => {
  it('reads media, recordings, AOIs and the selected I-VT filter', async () => {
    const db = await read(project())
    expect(db.media).toEqual([
      { id: IMAGE, mediaKey: KEYS.mediaA, kind: 'image', width: 2740, height: 2630, durationUs: null, recordingId: null },
      { id: VIDEO, mediaKey: KEYS.mediaB, kind: 'video', width: 1920, height: 1080, durationUs: 20043000, recordingId: null },
    ])
    expect(db.recordings).toEqual([
      {
        id: RECORDING,
        briefKey: KEYS.recording,
        participantKey: KEYS.participant,
        width: 1920,
        height: 1080,
        durationUs: 263927788,
        gazeSamples: 78979,
        validGazeSamples: 75169,
        broken: false,
        presentationLatencyUs: 10000,
      },
    ])
    expect(JSON.stringify(db)).not.toContain('Anna')
    expect(db.aois.map(a => [a.name, a.mediaId, a.color.toString(16), a.keyFrames.length])).toEqual([
      ['Logo', IMAGE, 'ffbfff00', 1],
      ['Car', VIDEO, (-16762113 >>> 0).toString(16), 2],
    ])
    expect(db.aois[1].keyFrames[1]).toEqual({ timeUs: 1500000, active: false, points: new Float64Array([5, 0, 15, 0, 15, 10, 5, 10]) })
    expect(db.filter).toEqual({
      id: KEYS.filter,
      type: 'Ivt',
      eyeSelection: 'Average',
      gapFillIn: { enabled: false, maxGapMs: 75 },
      noiseReduction: { kind: 'MovingMedian', windowSamples: 3, allowSmallerWindowNearEndpoints: true },
      ivt: {
        velocityWindowMs: 20,
        thresholdDegPerS: 30,
        mergeAdjacent: { enabled: true, maxTimeMs: 75, maxAngleDeg: 0.5 },
        discardShort: { enabled: true, minDurationMs: 60 },
        reclassifyAsSaccade: false,
        snapshotBasedGazeDirection: false,
      },
    })
  })

  it('reads a selected Raw filter without an I-VT stage', async () => {
    const raw = Object.fromEntries(Object.entries(IVT_SETTINGS).filter(([k]) => ['Name', 'SelectedEyeSelection', 'IsGapFillInEnabled', 'GapFillInMilliseconds', 'SelectedFilterNoiseReductionType', 'WindowSizeInSamples', 'AllowSmallerWindowNearEndpoints'].includes(k)))
    const db = await read(project(() => {}, { ...raw, Name: 'Raw', Type: 'Raw', SelectedFilterNoiseReductionType: 'None' }))
    expect(db.filter).toMatchObject({ type: 'Raw', noiseReduction: { kind: 'None' }, ivt: null })
  })

  it('refuses other schemas, text AOIs, broken links and unknown filter values', async () => {
    await expect(read(project(db => db.exec("INSERT INTO __EFMigrationsHistory VALUES ('20250101000000_AddSomething', '9.0.0')")))).rejects.toThrow(/migrations this importer was not checked against: 20250101000000_AddSomething/)
    await expect(read(project(db => db.exec("DELETE FROM __EFMigrationsHistory WHERE MigrationId LIKE '%TrackMetadata'")))).rejects.toThrow(/lacks migrations 20220524103038_AddTrackMetadata/)
    await expect(read(project(db => db.exec("INSERT INTO TextAoi VALUES ('a0000000-0000-4000-8000-000000000001', 'k', 'word', 0, 0, 0, NULL)")))).rejects.toThrow(/text AOIs/)
    await expect(read(project(db => db.exec(`DELETE FROM ImageMedia WHERE Id = '${IMAGE}'`)))).rejects.toThrow(/neither an image nor a video/)
    await expect(read(project(db => db.exec(`PRAGMA foreign_keys = OFF; UPDATE Aoi SET Media_Id = '${RECORDING}' WHERE Name = 'Logo'`)))).rejects.toThrow(/drawn on media .*which is not there/)
    expect((await read(project(() => {}, { ...IVT_SETTINGS, SelectedEyeSelection: 'Strictest' }))).filter.eyeSelection).toBe('Strictest')
    await expect(read(project(() => {}, { ...IVT_SETTINGS, Type: 'IDT' }))).rejects.toThrow(/Type is IDT/)
    const { Threshold: _, ...noThreshold } = IVT_SETTINGS
    await expect(read(project(() => {}, noThreshold))).rejects.toThrow(/no Threshold setting/)
    await expect(read(project(() => {}, { ...IVT_SETTINGS, Threshold: '30,5' }))).rejects.toThrow(/Threshold is not a number/)
  })
})

describe('readKeyFrames', () => {
  it('refuses malformed key frames', () => {
    expect(() => readKeyFrames('<aoi/>', 'AOI x')).toThrow(/no key frames/)
    expect(() => readKeyFrames(keyFrames([{ time: 0, points: [0, 0, 1, 1] }]), 'AOI x')).toThrow(/2 vertices/)
    expect(() => readKeyFrames(keyFrames([{ time: 5, points: [0, 0, 1, 0, 1, 1] }, { time: 5, points: [0, 0, 1, 0, 1, 1] }]), 'AOI x')).toThrow(/not in time order/)
    expect(() => readKeyFrames('<aoi><keyframe time="0" isActive="True"><vertex x="a" y="0"/><vertex x="1" y="0"/><vertex x="1" y="1"/></keyframe></aoi>', 'AOI x')).toThrow(/x is not a number/)
    expect(() => readKeyFrames('<polygon/>', 'AOI x')).toThrow(/not <aoi>/)
  })
})
