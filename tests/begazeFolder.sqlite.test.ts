/**
 * The read-only SQLite reader and the BeGaze study index, on databases
 * written by Node's own SQLite in the test: every serial type, overflow
 * chains, deep b-trees, UTF-16 text, schema forms, and refusals.
 */
import type { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { blobRangeSource, type RangeSource } from '$lib/media/demux/types'
import { SqliteReader, type SqliteValue } from '$lib/data/ingest/formats/lib/sqlite/sqlite'
import { readStudy } from '$lib/data/ingest/formats/begazeFolder/study'
import { BEGAZE_SCHEMA, database, extra } from './begazeFolder.fixtures'

/** A byte source over `bytes` that counts what it reads. */
function counted(bytes: Uint8Array): RangeSource & { bytesRead: number } {
  const source = {
    size: bytes.length,
    bytesRead: 0,
    read: async (offset: number, length: number) => {
      source.bytesRead += length
      return bytes.slice(offset, offset + length)
    },
  }
  return source
}

const all = async <C extends string>(reader: SqliteReader, table: string, columns: readonly C[]) => {
  const out: Record<C, SqliteValue>[] = []
  for await (const row of reader.rows(table, columns)) out.push(row)
  return out
}

const INTEGERS = [0, 1, -1, 127, -128, 32767, -32768, 8_388_607, -8_388_608, 2 ** 31 - 1, -(2 ** 31), 2 ** 47 - 1, -(2 ** 47), Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER]

describe('SqliteReader', () => {
  it('reads every serial type, the row id alias and quoted names', async () => {
    const bytes = database(db => {
      db.exec('CREATE TABLE "Odd ""name""" (ID INTEGER PRIMARY KEY, [n] INT, `f` DOUBLE, t TEXT, b BLOB)')
      const insert = db.prepare('INSERT INTO "Odd ""name""" (ID, n, f, t, b) VALUES (?, ?, ?, ?, ?)')
      INTEGERS.forEach((n, i) => insert.run(i + 1, n, i + 0.5, `ž${i}`, new Uint8Array([i, 255])))
      insert.run(100, 2n ** 62n, null, null, null)
      insert.run(101, -(2n ** 63n), 1e300, '', new Uint8Array())
    })
    const reader = await SqliteReader.open(blobRangeSource(new Blob([bytes])))
    expect(reader.tableNames()).toEqual(['Odd "name"'])
    expect(reader.columns('odd "NAME"')).toEqual(['ID', 'n', 'f', 't', 'b'])
    const rows = await all(reader, 'Odd "name"', ['ID', 'n', 'f', 't', 'b'])
    expect(rows.slice(0, INTEGERS.length)).toEqual(INTEGERS.map((n, i) => ({ ID: i + 1, n, f: i + 0.5, t: `ž${i}`, b: new Uint8Array([i, 255]) })))
    expect(rows.slice(INTEGERS.length)).toEqual([
      { ID: 100, n: 2n ** 62n, f: null, t: null, b: null },
      { ID: 101, n: -(2n ** 63n), f: 1e300, t: '', b: new Uint8Array() },
    ])
  })

  it('walks interior pages and overflow chains, reading only as far as the columns asked', async () => {
    const big = 'x'.repeat(20_000)
    const bytes = database(db => {
      db.exec('CREATE TABLE T (ID INTEGER PRIMARY KEY, Name TEXT, Big BLOB, Tail TEXT)')
      const insert = db.prepare('INSERT INTO T (Name, Big, Tail) VALUES (?, ?, ?)')
      for (let i = 0; i < 3000; i++) insert.run(`row ${i}`, i % 500 === 0 ? new Uint8Array(20_000).fill(i % 251) : null, i % 500 === 0 ? big : `t${i}`)
    })
    const source = counted(bytes)
    const reader = await SqliteReader.open(source)
    const names = await all(reader, 'T', ['ID', 'Name'])
    expect(names).toHaveLength(3000)
    expect(names[2999]).toEqual({ ID: 3000, Name: 'row 2999' })
    // Only the leading columns: the 20 kB values' overflow pages are never fetched.
    expect(source.bytesRead).toBeLessThan(bytes.length / 2)
    const tails = await all(reader, 'T', ['Tail', 'Big'])
    expect(tails[500].Tail).toBe(big)
    expect(tails[500].Big).toEqual(new Uint8Array(20_000).fill(500 % 251))
    expect(tails[501]).toEqual({ Tail: 't501', Big: null })
  })

  it('keeps only rows matching a filter', async () => {
    const bytes = database(db => {
      db.exec('CREATE TABLE E (IDX INTEGER PRIMARY KEY, ID INTEGER, Type INT, T1 TEXT)')
      const insert = db.prepare('INSERT INTO E (ID, Type, T1) VALUES (?, ?, ?)')
      for (let i = 0; i < 50; i++) insert.run(i, i % 5, `v${i}`)
    })
    const reader = await SqliteReader.open(blobRangeSource(new Blob([bytes])))
    const kept: Record<string, SqliteValue>[] = []
    for await (const row of reader.rows('E', ['ID', 'Type', 'T1'], { column: 'Type', values: [2, 4] })) kept.push(row)
    expect(kept.map(row => row.ID)).toEqual(Array.from({ length: 50 }, (_, i) => i).filter(i => i % 5 === 2 || i % 5 === 4))
  })

  it('reads UTF-16 text, a table key, and rows from before a column was added', async () => {
    for (const encoding of ['UTF-16le', 'UTF-16be']) {
      const bytes = database(
        db => {
          db.exec('CREATE TABLE A (k INTEGER, v TEXT, PRIMARY KEY (k))')
          db.prepare('INSERT INTO A VALUES (?, ?)').run(7, 'čšř ✓')
          db.exec('ALTER TABLE A ADD COLUMN w TEXT')
          db.prepare('INSERT INTO A VALUES (?, ?, ?)').run(8, 'b', 'w')
        },
        `PRAGMA encoding = '${encoding}';`
      )
      const reader = await SqliteReader.open(blobRangeSource(new Blob([bytes])))
      expect(await all(reader, 'A', ['k', 'v', 'w'])).toEqual([
        { k: 7, v: 'čšř ✓', w: null },
        { k: 8, v: 'b', w: 'w' },
      ])
    }
  })

  it('refuses what it does not read, by reason', async () => {
    const open = (bytes: Uint8Array<ArrayBuffer>) => SqliteReader.open(blobRangeSource(new Blob([bytes])))
    await expect(open(new Uint8Array(4096).fill(0x5a))).rejects.toThrow(/not a SQLite 3 database/)
    await expect(open(new Uint8Array(10))).rejects.toThrow(/too short/)
    const bytes = database(db => {
      db.exec('CREATE TABLE W (a TEXT PRIMARY KEY, b TEXT) WITHOUT ROWID')
      db.exec('CREATE TABLE D (a INTEGER PRIMARY KEY, b TEXT)')
      db.exec("INSERT INTO D (b) VALUES ('x')")
      db.exec("ALTER TABLE D ADD COLUMN c TEXT DEFAULT 'y'")
    })
    const reader = await open(bytes)
    await expect(all(reader, 'W', ['a'])).rejects.toThrow(/table W cannot be read: it is a WITHOUT ROWID table/)
    await expect(all(reader, 'D', ['c'])).rejects.toThrow(/without column c, whose default is not read/)
    await expect(all(reader, 'D', ['zz'])).rejects.toThrow(/table D has no column zz/)
    await expect(all(reader, 'Nope', ['a'])).rejects.toThrow(/no table Nope/)
    const version = bytes.slice()
    version[19] = 3
    await expect(open(version)).rejects.toThrow(/read version 3/)
  })
})

// ── The study index ──

const SEGMENTATION = `<?xml version="1.0" encoding="utf-16"?>
<CSegmentationInfo><Segments><CSegment><DataSourceInterval><Start>1000</Start><End>3000</End></DataSourceInterval><SceneInterval><Start>0</Start><End>2000</End></SceneInterval></CSegment></Segments>
<DataSourceRunID>1</DataSourceRunID><DataSourceRunName>C:\\run.idf</DataSourceRunName><DataSourceTrialIndex>1</DataSourceTrialIndex><Name>Task A</Name><ID>3</ID></CSegmentationInfo>`

function studyDatabase(change: (db: DatabaseSync) => void = () => {}): Uint8Array<ArrayBuffer> {
  return database(db => {
    db.exec(BEGAZE_SCHEMA)
    db.exec("INSERT INTO Experiments VALUES (1, 'Study', '', 0, NULL, 'PRIVATE-NAMES', NULL)")
    db.exec("INSERT INTO Subjects VALUES (1, 'P01', 'PRIVATE-VALUE', NULL), (2, 'P02', 'PRIVATE-VALUE', NULL)")
    db.exec("INSERT INTO SubjectsExtra (ID, Type, T1) VALUES (1, 120, 'PRIVATE-EXTRA')")
    db.exec("INSERT INTO Runs VALUES (1, 'r1', 'C:\\PRIVATE.idf', 1, 1, NULL), (2, 'r2', 'x.idf', 1, 2, NULL), (3, 'custom', '', 1, 1, NULL)")
    extra(db, 'RunsExtra', 1, 1000, { T1: 'PRIVATE-RUN' })
    extra(db, 'RunsExtra', 3, 300, { T1: SEGMENTATION })
    // Stimuli: a picture and a screen recording with AOI lists, a webcam, the lists.
    db.exec(`INSERT INTO Stimulii (ID, Name, Experiment, Type, Stream, Related, Width, Height, Thumbnail) VALUES
      (1, 'Base 1', 1, 0, 'pic-guid', 4, 1920, 1200, x'00ff'),
      (2, 'P01-scrrec.mkv', 1, 1, 'video-guid', 5, 1920, 1200, NULL),
      (3, 'P01 webcam', 1, 32, 'webcam-guid', NULL, 640, 480, NULL),
      (4, 'dAOIList', 1, 4, 'aoi-pic-guid', NULL, NULL, NULL, NULL),
      (5, 'dAOIList', 1, 4, 'aoi-video-guid', NULL, NULL, NULL, NULL)`)
    extra(db, 'StimuliiExtra', 2, 2, { T1: 'shared-guid' })
    extra(db, 'StimuliiExtra', 2, 500, { I1: 1167, D1: 48.625 })
    extra(db, 'StimuliiExtra', 2, 510, { T1: 'frames-guid' })
    extra(db, 'StimuliiExtra', 2, 420, { T1: 'png-guid' })
    extra(db, 'StimuliiExtra', 2, 501, { I1: 0 })
    db.exec(`INSERT INTO Trials (ID, Name, Run, StartTime, Events, Samples, Stimulus, Width, Height) VALUES
      (1, 'Trial002', 1, 9000000, 'ev2', 'sa2', 2, 1920, 1200),
      (2, 'Trial001', 1, 5000000, 'ev1', 'sa1', 1, 1920, 1200),
      (3, 'Trial001', 2, 7000000, 'ev3', NULL, 1, 1920, 1200),
      (4, 'CustomTrial01', 3, 0, 'ev4', 'sa4', 2, 1920, 1200)`)
    extra(db, 'TrialsExtra', 1, 600, { I1: 48_540_224 })
    extra(db, 'TrialsExtra', 1, 400, { T1: 'Task1 App1' })
    extra(db, 'TrialsExtra', 1, 1001, { T1: 'other' })
    extra(db, 'TrialsExtra', 4, 600, { I1: 2000 })
    change(db)
  })
}

describe('readStudy', () => {
  it('reads participants, stimuli by kind and trials with their custom source, never property values', async () => {
    const study = await readStudy(blobRangeSource(new Blob([studyDatabase()])))
    expect(study.experiment).toBe('Study')
    expect(study.participants).toEqual(['P01', 'P02'])
    expect(study.stimuli).toEqual([
      { id: 1, name: 'Base 1', kind: 'picture', file: 'pic-guid', width: 1920, height: 1200, aoiListFile: 'aoi-pic-guid', sharedStimulus: null, frameTableFile: null, frameCount: null, durationS: null, pictureFile: null },
      {
        id: 2,
        name: 'P01-scrrec.mkv',
        kind: 'screenRecording',
        file: 'video-guid',
        width: 1920,
        height: 1200,
        aoiListFile: 'aoi-video-guid',
        sharedStimulus: 'shared-guid',
        frameTableFile: 'frames-guid',
        frameCount: 1167,
        durationS: 48.625,
        pictureFile: 'png-guid',
      },
    ])
    const common = { width: 1920, height: 1200 }
    expect(study.trials).toEqual([
      { id: 1, name: 'Trial002', label: 'Task1 App1', participant: 'P01', startUs: 9_000_000, durationUs: 48_540_224, eventsFile: 'ev2', samplesFile: 'sa2', stimulusId: 2, ...common, custom: null },
      { id: 2, name: 'Trial001', label: null, participant: 'P01', startUs: 5_000_000, durationUs: null, eventsFile: 'ev1', samplesFile: 'sa1', stimulusId: 1, ...common, custom: null },
      { id: 3, name: 'Trial001', label: null, participant: 'P02', startUs: 7_000_000, durationUs: null, eventsFile: 'ev3', samplesFile: null, stimulusId: 1, ...common, custom: null },
      {
        id: 4,
        name: 'CustomTrial01',
        label: null,
        participant: 'P01',
        startUs: 0,
        durationUs: 2000,
        eventsFile: 'ev4',
        samplesFile: 'sa4',
        stimulusId: 2,
        ...common,
        // Run 1's timeline from its trial 1 in start order begins with trial 1 (9 s), not trial 2 (5 s).
        custom: { name: 'Task A', cuts: [{ sourceTrialId: 1, sourceStartUs: 1000, sourceEndUs: 3000, sceneStartUs: 0, sceneEndUs: 2000 }] },
      },
    ])
    expect(JSON.stringify(study)).not.toMatch(/PRIVATE|webcam/)
  })

  it("cuts a custom trial's segments from its run's trials laid end to end, a segment over a trial's end in two", async () => {
    const segmentation = SEGMENTATION.replace('<DataSourceTrialIndex>1<', '<DataSourceTrialIndex>0<').replace(
      /<Segments>.*<\/Segments>/,
      '<Segments><CSegment><DataSourceInterval><Start>500</Start><End>1500</End></DataSourceInterval><SceneInterval><Start>0</Start><End>1000</End></SceneInterval></CSegment>' +
        '<CSegment><DataSourceInterval><Start>3000</Start><End>4500</End></DataSourceInterval><SceneInterval><Start>1000</Start><End>2500</End></SceneInterval></CSegment></Segments>'
    )
    const study = await readStudy(
      blobRangeSource(
        new Blob([
          studyDatabase(db => {
            // Trial 2 (5 s) first in start order, 4000 µs long; then trial 1 (9 s).
            extra(db, 'TrialsExtra', 2, 600, { I1: 4000 })
            db.prepare('UPDATE RunsExtra SET T1 = ? WHERE Type = 300').run(segmentation)
          }),
        ])
      )
    )
    expect(study.trials.find(t => t.custom)?.custom?.cuts).toEqual([
      { sourceTrialId: 2, sourceStartUs: 500, sourceEndUs: 1500, sceneStartUs: 0, sceneEndUs: 1000 },
      { sourceTrialId: 2, sourceStartUs: 3000, sourceEndUs: 4000, sceneStartUs: 1000, sceneEndUs: 2000 },
      { sourceTrialId: 1, sourceStartUs: 0, sourceEndUs: 500, sceneStartUs: 2000, sceneEndUs: 2500 },
    ])
  })

  it('refuses what is not a BeGaze index, or not one it knows', async () => {
    const read = (bytes: Uint8Array<ArrayBuffer>) => readStudy(blobRangeSource(new Blob([bytes])))
    await expect(read(database(db => db.exec('CREATE TABLE Trials (ID INTEGER PRIMARY KEY)')))).rejects.toThrow(/no table Experiments, Subjects, Runs, RunsExtra, TrialsExtra, Stimulii, StimuliiExtra/)
    await expect(read(studyDatabase(db => db.exec("INSERT INTO Stimulii (ID, Name, Type) VALUES (9, 'Movie', 7)")))).rejects.toThrow(/stimulus 9 is of type 7/)
    await expect(read(studyDatabase(db => db.exec('UPDATE Stimulii SET Related = 3 WHERE ID = 1')))).rejects.toThrow(/stimulus Base 1 links AOI list 3/)
    await expect(read(studyDatabase(db => db.exec("UPDATE RunsExtra SET T1 = replace(T1, '<DataSourceTrialIndex>1<', '<DataSourceTrialIndex>5<') WHERE Type = 300")))).rejects.toThrow(
      /custom trial CustomTrial01 of P01 names trial 5 of run 1, which is not there/
    )
    await expect(read(studyDatabase(db => db.exec("UPDATE RunsExtra SET T1 = replace(T1, '<End>3000<', '<End>48541224<') WHERE Type = 300")))).rejects.toThrow(/scene and source lengths differ/)
    await expect(
      read(studyDatabase(db => db.exec("UPDATE RunsExtra SET T1 = replace(replace(T1, '<End>3000<', '<End>48541224<'), '<End>2000<', '<End>48540224<') WHERE Type = 300")))
    ).rejects.toThrow(/cuts run 1 up to 48541224 µs, past the end of its trials/)
    await expect(read(studyDatabase(db => db.exec("UPDATE RunsExtra SET T1 = replace(T1, '<DataSourceTrialIndex>1<', '<DataSourceTrialIndex>0<') WHERE Type = 300")))).rejects.toThrow(
      /cuts run 1, whose trial Trial001 has no duration/
    )
    await expect(read(studyDatabase(db => db.exec('UPDATE Runs SET Subject = 9 WHERE ID = 2')))).rejects.toThrow(/names subject 9/)
    await expect(read(studyDatabase(db => db.exec("INSERT INTO Experiments (ID, Name, Description, Type) VALUES (2, 'B', '', 0)")))).rejects.toThrow(/2 experiments/)
    await expect(read(studyDatabase(db => extra(db, 'TrialsExtra', 1, 600, { I1: 1 })))).rejects.toThrow(/TrialsExtra has two rows of type 600 for 1/)
  })
})
