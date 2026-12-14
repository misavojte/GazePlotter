/**
 * Synthetic BeGaze folder files for the reader and format tests: the
 * experiment index written by Node's SQLite, a small MS-NRBF writer and
 * builders of events files, AOI lists and frame tables. No real data:
 * every value is made up here.
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { UploadFolder } from '$lib/data/ingest/ingest'

// ── SQLite ──

// Through getBuiltinModule: the client build vitest uses cannot bundle node:sqlite.
const { DatabaseSync: Database } = process.getBuiltinModule('node:sqlite')

/** A database built by `build`, as bytes; written by Node's own SQLite in a folder of its own, then removed. */
export function database(build: (db: DatabaseSync) => void, pragmas = 'PRAGMA page_size = 512;'): Uint8Array<ArrayBuffer> {
  const dir = mkdtempSync(join(tmpdir(), 'begaze-sqlite-'))
  try {
    const path = join(dir, 'db.sql')
    const db = new Database(path)
    db.exec(pragmas)
    build(db)
    db.close()
    return new Uint8Array(readFileSync(path))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The tables of a BeGaze experiment index, as BeGaze writes them. */
export const BEGAZE_SCHEMA = `
CREATE TABLE Experiments (ID INTEGER PRIMARY KEY,Name TEXT NOT NULL,Description TEXT NOT NULL,Type INT NOT NULL,Stimulus INT,PropertyNames TEXT,Tag TEXT);
CREATE TABLE Subjects (ID INTEGER PRIMARY KEY,Name TEXT NOT NULL,PropertyValues TEXT NOT NULL,Tag TEXT);
CREATE TABLE SubjectsExtra (IDX INTEGER PRIMARY KEY,ID INTEGER,Type INT,I1 INTEGER,I2 INTEGER,D1 DOUBLE,D2 DOUBLE,T1 TEXT,T2 TEXT);
CREATE TABLE Runs (ID INTEGER PRIMARY KEY,Name TEXT NOT NULL,Filename TEXT NOT NULL,Experiment INT NOT NULL,Subject INT,Tag TEXT);
CREATE TABLE RunsExtra (IDX INTEGER PRIMARY KEY,ID INTEGER,Type INT,I1 INTEGER,I2 INTEGER,D1 DOUBLE,D2 DOUBLE,T1 TEXT,T2 TEXT);
CREATE TABLE Trials (ID INTEGER PRIMARY KEY,Name TEXT NOT NULL,Run INT NOT NULL,StartTime INT NOT NULL,Events TEXT,Samples TEXT,Stimulus INT,Width INT,Height INT,SampleRate INT,Channels INT,Tag TEXT);
CREATE TABLE TrialsExtra (IDX INTEGER PRIMARY KEY,ID INTEGER,Type INT,I1 INTEGER,I2 INTEGER,D1 DOUBLE,D2 DOUBLE,T1 TEXT,T2 TEXT);
CREATE TABLE Stimulii (ID INTEGER PRIMARY KEY,Name TEXT NOT NULL,Experiment INT,Type INT NOT NULL,Stream TEXT,Related INT,Width INT,Height INT,FitToScreen INT,Thumbnail VARBINARY,Tag TEXT);
CREATE TABLE StimuliiExtra (IDX INTEGER PRIMARY KEY,ID INTEGER,Type INT,I1 INTEGER,I2 INTEGER,D1 DOUBLE,D2 DOUBLE,T1 TEXT,T2 TEXT);
`

/** One row of an `<Table>Extra` table. */
export const extra = (db: DatabaseSync, table: string, id: number, type: number, values: { I1?: number; D1?: number; T1?: string }) =>
  db.prepare(`INSERT INTO ${table} (ID, Type, I1, D1, T1) VALUES (?, ?, ?, ?, ?)`).run(id, type, values.I1 ?? null, values.D1 ?? null, values.T1 ?? null)

/** Little-endian bytes, written in order. */
export class Bytes {
  private out: number[] = []
  get length(): number {
    return this.out.length
  }
  u8 = (...v: number[]): this => {
    this.out.push(...v)
    return this
  }
  private put(size: number, set: (view: DataView) => void): this {
    const view = new DataView(new ArrayBuffer(size))
    set(view)
    this.out.push(...new Uint8Array(view.buffer))
    return this
  }
  i16 = (v: number): this => this.put(2, d => d.setInt16(0, v, true))
  i32 = (v: number): this => this.put(4, d => d.setInt32(0, v, true))
  u32 = (v: number): this => this.put(4, d => d.setUint32(0, v, true))
  i64 = (v: bigint | number): this => this.put(8, d => d.setBigInt64(0, BigInt(v), true))
  u64 = (v: bigint | number): this => this.put(8, d => d.setBigUint64(0, BigInt(v), true))
  f32 = (v: number): this => this.put(4, d => d.setFloat32(0, v, true))
  f64 = (v: number): this => this.put(8, d => d.setFloat64(0, v, true))
  /** A .NET length-prefixed UTF-8 string. */
  str = (s: string): this => {
    const utf8 = new TextEncoder().encode(s)
    let n = utf8.length
    do {
      this.out.push((n & 0x7f) | (n > 0x7f ? 0x80 : 0))
      n >>>= 7
    } while (n > 0)
    this.out.push(...utf8)
    return this
  }
  bytes = (): Uint8Array => new Uint8Array(this.out)
}

// ── NRBF ──

export const PRIM = { boolean: 1, byte: 2, char: 3, decimal: 5, double: 6, int16: 7, int32: 8, int64: 9, sbyte: 10, single: 11, timeSpan: 12, dateTime: 13, uint16: 14, uint32: 15, uint64: 16, string: 18 } as const

/** A member: its binary type and extra type info, and how its value is written. */
export interface Member {
  name: string
  write: (w: Bytes) => void
  type: (w: Bytes) => void
  binaryType: number
}

export const prim = (name: string, code: number, write: (w: Bytes) => void): Member => ({ name, binaryType: 0, type: w => w.u8(code), write })
export const int32 = (name: string, v: number): Member => prim(name, PRIM.int32, w => w.i32(v))
export const uint32 = (name: string, v: number): Member => prim(name, PRIM.uint32, w => w.u32(v))
export const int64 = (name: string, v: bigint | number): Member => prim(name, PRIM.int64, w => w.i64(v))
export const uint64 = (name: string, v: bigint | number): Member => prim(name, PRIM.uint64, w => w.u64(v))
export const double = (name: string, v: number): Member => prim(name, PRIM.double, w => w.f64(v))
export const bool = (name: string, v: boolean): Member => prim(name, PRIM.boolean, w => w.u8(v ? 1 : 0))
/** A string member: a BinaryObjectString record (or null). */
export const string = (name: string, id: number, v: string | null): Member => ({
  name,
  binaryType: 1,
  type: () => {},
  write: w => (v === null ? w.u8(10) : w.u8(6).i32(id).str(v)),
})
/** A member of a class from a library, written by `write` (an inline record or a reference). */
export const classMember = (name: string, className: string, libraryId: number, write: (w: Bytes) => void): Member => ({
  name,
  binaryType: 4,
  type: w => w.str(className).i32(libraryId),
  write,
})
/** A member of a system class. */
export const systemMember = (name: string, className: string, write: (w: Bytes) => void): Member => ({ name, binaryType: 3, type: w => w.str(className), write })
export const objectArrayMember = (name: string, write: (w: Bytes) => void): Member => ({ name, binaryType: 5, type: () => {}, write })
export const primitiveArrayMember = (name: string, code: number, write: (w: Bytes) => void): Member => ({ name, binaryType: 7, type: w => w.u8(code), write })

export const header = (w: Bytes, rootId: number): Bytes => w.u8(0).i32(rootId).i32(-1).i32(1).i32(0)
export const library = (w: Bytes, id: number, name: string): Bytes => w.u8(12).i32(id).str(name)
export const end = (w: Bytes): Bytes => w.u8(11)
export const ref = (id: number) => (w: Bytes) => w.u8(9).i32(id)

/** A ClassWithMembersAndTypes (with a library) or SystemClassWithMembersAndTypes (without). */
export function classRecord(w: Bytes, id: number, name: string, libraryId: number | null, members: Member[]): Bytes {
  w.u8(libraryId === null ? 4 : 5)
    .i32(id)
    .str(name)
    .i32(members.length)
  for (const m of members) w.str(m.name)
  for (const m of members) w.u8(m.binaryType)
  for (const m of members) m.type(w)
  if (libraryId !== null) w.i32(libraryId)
  for (const m of members) m.write(w)
  return w
}

/** A ClassWithId: another object of a class already written. */
export function classWithId(w: Bytes, id: number, classId: number, values: Member[]): Bytes {
  w.u8(1).i32(id).i32(classId)
  for (const m of values) m.write(w)
  return w
}

/** A `List<T>` system object whose `_items` is a reference to `itemsId`, then the records `items` writes. */
export function listRecord(w: Bytes, id: number, name: string, itemsId: number, size: number, items: (w: Bytes) => void): Bytes {
  classRecord(w, id, name, null, [objectArrayMember('_items', ref(itemsId)), int32('_size', size), int32('_version', 1)])
  items(w)
  return w
}

// ── Events ──

export const DATA_STORAGE = 'DataStorage, Version=1.0.1.1, Culture=neutral, PublicKeyToken=null'
const INT64_LIST = 'System.Collections.Generic.List`1[[System.Int64, mscorlib, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089]]'

export type EventSpec =
  | { type: 2; index: number; start: number; duration: number; text: string; channel?: number }
  | { type: 3 | 5; index: number; start: number; duration: number; channel: number }
  | { type: 4; index: number; start: number; duration: number; channel: number; x: number; y: number }
  | { type: number; index: number; start: number; duration: number; channel: number; raw: number[] }

/** The bytes of one record and its payload. */
export function eventRecord(e: EventSpec): Bytes {
  const w = new Bytes()
  const channel = 'channel' in e && e.channel !== undefined ? e.channel : 3
  w.i32(e.type).i32(e.index).i64(e.start).i64(e.duration).i32(channel)
  if ('raw' in e) w.u8(...e.raw)
  else if (e.type === 2 && 'text' in e) w.str(e.text)
  else if (e.type === 4 && 'x' in e) {
    w.f64(e.x).f64(e.y)
    for (let i = 0; i < 4; i++) w.f64(i + 0.5)
    w.i32(-1)
  } else if (e.type === 5) {
    for (let i = 0; i < 11; i++) w.f64(i)
    w.i32(-1).i32(-1)
  }
  return w
}

export interface EventFileOptions {
  library?: string
  className?: string
  optional?: number
  /** Changes the offsets written in the index. */
  offsets?: (offsets: number[]) => number[]
  /** Spare zero slots in the index's backing array, as .NET leaves them. */
  spare?: number
}

/** An events file: header, records, then the NRBF index of record offsets. */
export function eventFile(events: EventSpec[], o: EventFileOptions = {}): Uint8Array {
  const records = events.map(eventRecord)
  const headerBytes = (indexAt: number) => {
    const w = header(new Bytes(), 1)
    library(w, 2, o.library ?? DATA_STORAGE)
    classRecord(w, 1, o.className ?? 'DataStorage.ArrayStreamHeader', 2, [int64('ObjectIndexLocation', indexAt), int64('OptionalDataLocation', o.optional ?? 0)])
    return end(w).bytes()
  }
  const headLength = headerBytes(0).length
  const offsets: number[] = []
  let at = headLength
  for (const r of records) {
    offsets.push(at)
    at += r.length
  }
  const written = o.offsets ? o.offsets(offsets) : offsets
  const spare = o.spare ?? 3
  const index = header(new Bytes(), 1)
  listRecord(index, 1, INT64_LIST, 2, written.length, w => {
    w.u8(15).i32(2).i32(written.length + spare).u8(PRIM.int64)
    for (const off of written) w.i64(off)
    for (let i = 0; i < spare; i++) w.i64(0)
  })
  end(index)
  const out = new Bytes().u8(...headerBytes(at))
  for (const r of records) out.u8(...r.bytes())
  return out.u8(...index.bytes()).bytes()
}

// ── AOI lists ──

export const SHARED_LIB = 'BegazeSharedLib, Version=1.0.1.1, Culture=neutral, PublicKeyToken=null'
const DRAWING = 'System.Drawing, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a'
const AOI_LIST = `System.Collections.Generic.List\`1[[BegazeSharedLib.DynamicAOI, ${SHARED_LIB}]]`
const KEY_LIST = `System.Collections.Generic.List\`1[[BegazeSharedLib.KeyFrame, ${SHARED_LIB}]]`
const TRACKED_LIST = `System.Collections.Generic.List\`1[[BegazeSharedLib.TrackedKeyFrame, ${SHARED_LIB}]]`

export interface KeySpec {
  t: number
  visible: boolean
  points: number[]
  angle?: number
  manual?: boolean
}

export interface AoiSpec {
  name: string
  id?: number
  group?: string | null
  type?: number
  enabled?: boolean
  visible?: boolean
  points: number[]
  keys?: KeySpec[]
  tracked?: number
  fps?: number
}

/** Ids handed out in order, so every object in a stream has its own. */
class Ids {
  private next = 100
  take = (): number => this.next++
}

/** A PointCollection record: an ArrayList of System.Drawing.Point, padded with a null run. */
function pointCollection(w: Bytes, ids: Ids, points: number[], classIds: Map<string, number>): void {
  const id = ids.take()
  const listId = ids.take()
  const itemsId = ids.take()
  const known = classIds.get('PointCollection')
  const listMember = systemMember('CollectionBase+list', 'System.Collections.ArrayList', ref(listId))
  if (known === undefined) {
    classIds.set('PointCollection', id)
    classRecord(w, id, 'BegazeSharedLib.PointCollection', 3, [listMember])
  } else classWithId(w, id, known, [listMember])
  // The ArrayList and its items follow as separate records, referenced above.
  pending.push(x => {
    classRecord(x, listId, 'System.Collections.ArrayList', null, [objectArrayMember('_items', ref(itemsId)), int32('_size', points.length / 2), int32('_version', 1)])
    x.u8(16).i32(itemsId).i32(points.length / 2 + 2)
    for (let i = 0; i < points.length; i += 2) {
      const pointId = ids.take()
      const knownPoint = classIds.get('Point')
      const members = [int32('x', points[i]), int32('y', points[i + 1])]
      if (knownPoint === undefined) {
        classIds.set('Point', pointId)
        classRecord(x, pointId, 'System.Drawing.Point', 4, members)
      } else classWithId(x, pointId, knownPoint, members)
    }
    x.u8(13, 2)
  })
}

/** Records written after the current object, for references to resolve forward. */
let pending: ((w: Bytes) => void)[] = []

function flush(w: Bytes): void {
  while (pending.length > 0) {
    const now = pending
    pending = []
    for (const f of now) f(w)
  }
}

const enumMember = (name: string, className: string, value: number, ids: Ids, classIds: Map<string, number>): Member =>
  classMember(name, className, 3, w => {
    const id = ids.take()
    const known = classIds.get(className)
    if (known === undefined) {
      classIds.set(className, id)
      classRecord(w, id, className, 3, [int32('value__', value)])
    } else classWithId(w, id, known, [int32('value__', value)])
  })

/** An AOI list file of the AOIs given. */
export function aoiListFile(aois: AoiSpec[], listClass = AOI_LIST): Uint8Array {
  const ids = new Ids()
  const classIds = new Map<string, number>()
  pending = []
  const w = header(new Bytes(), 1)
  library(w, 3, SHARED_LIB)
  library(w, 4, DRAWING)
  classRecord(w, 1, listClass, 3, [classMember('_items', 'BegazeSharedLib.DynamicAOI[]', 3, ref(2)), int32('_size', aois.length), int32('_version', 1)])
  // _items: a BinaryArray of DynamicAOI, one spare null.
  w.u8(7).i32(2).u8(0).i32(1).i32(aois.length + 1).u8(4).str('BegazeSharedLib.DynamicAOI').i32(3)
  for (const a of aois) {
    const id = ids.take()
    const keysId = ids.take()
    const trackedId = ids.take()
    const members: Member[] = [
      systemMember('keyFrames', KEY_LIST, ref(keysId)),
      systemMember('trackedKeyFrames', TRACKED_LIST, ref(trackedId)),
      bool('visible', a.visible ?? true),
      double('<MovieFrameRate>k__BackingField', a.fps ?? 24),
      string('name', ids.take(), a.name),
      uint32('id', a.id ?? 7),
      classMember('points', 'BegazeSharedLib.PointCollection', 3, x => pointCollection(x, ids, a.points, classIds)),
      enumMember('type', 'BegazeSharedLib.AOIType', a.type ?? 1, ids, classIds),
      double('angle', 0),
      string('group', ids.take(), a.group === undefined ? '' : a.group),
      bool('enabled', a.enabled ?? true),
      enumMember('m_eReadingType', 'BegazeSharedLib.CAOI+AOIReadingType', 0, ids, classIds),
      enumMember('scope', 'BegazeSharedLib.CAOI+EScope', 0, ids, classIds),
    ]
    const known = classIds.get('DynamicAOI')
    if (known === undefined) {
      classIds.set('DynamicAOI', id)
      classRecord(w, id, 'BegazeSharedLib.DynamicAOI', 3, members)
    } else classWithId(w, id, known, members)
    const keys = a.keys ?? []
    pending.push(x => {
      const keyItems = ids.take()
      listRecord(x, keysId, KEY_LIST, keyItems, keys.length, y => {
        y.u8(7).i32(keyItems).u8(0).i32(1).i32(keys.length).u8(4).str('BegazeSharedLib.KeyFrame').i32(3)
        for (const k of keys) {
          const keyId = ids.take()
          const keyMembers = [
            classMember('points', 'BegazeSharedLib.PointCollection', 3, z => pointCollection(z, ids, k.points, classIds)),
            bool('visible', k.visible),
            uint64('timestamp', k.t),
            double('angle', k.angle ?? 0),
            bool('manuallyCreated', k.manual ?? true),
          ]
          const knownKey = classIds.get('KeyFrame')
          if (knownKey === undefined) {
            classIds.set('KeyFrame', keyId)
            classRecord(y, keyId, 'BegazeSharedLib.KeyFrame', 3, keyMembers)
          } else classWithId(y, keyId, knownKey, keyMembers)
        }
      })
      const trackedItems = ids.take()
      listRecord(x, trackedId, TRACKED_LIST, trackedItems, a.tracked ?? 0, y => {
        y.u8(16).i32(trackedItems).i32(a.tracked ?? 0)
        for (let i = 0; i < (a.tracked ?? 0); i++) y.u8(10)
      })
    })
  }
  w.u8(10)
  flush(w)
  return end(w).bytes()
}

// ── Frame tables ──

const FRAME_LIST = `System.Collections.Generic.List\`1[[BegazeSharedLib.TimeLookupInfo, ${SHARED_LIB}]]`

/** A frame table of `count` frames at `fps`, pts in ms, two spare nulls in its array. */
export function frameTableFile(count: number, fps: number, listClass = FRAME_LIST): Uint8Array {
  const w = header(new Bytes(), 1)
  library(w, 3, SHARED_LIB)
  classRecord(w, 1, listClass, 3, [classMember('_items', 'BegazeSharedLib.TimeLookupInfo[]', 3, ref(2)), int32('_size', count), int32('_version', 1)])
  w.u8(7).i32(2).u8(0).i32(1).i32(count + 2).u8(4).str('BegazeSharedLib.TimeLookupInfo').i32(3)
  for (let i = 0; i < count; i++) {
    const t = (i + 1) / fps
    const members = [uint64('dataTime', 0), uint64('dts', Math.round(t * 1000)), uint64('pts', Math.round(t * 1000)), double('movieTime', t), uint32('frameNo', i), uint32('sampleFrameCount', 0)]
    if (i === 0) classRecord(w, 10, 'BegazeSharedLib.TimeLookupInfo', 3, members)
    else classWithId(w, 10 + i, 10, members)
  }
  w.u8(13, 2)
  return end(w).bytes()
}

// ── A whole study folder ──

/** A file the format must never open: webcam video, audio, files no row names. */
export class Untouchable extends File {
  override slice(): Blob {
    throw new Error(`${this.name} was opened`)
  }
  override arrayBuffer(): Promise<ArrayBuffer> {
    throw new Error(`${this.name} was opened`)
  }
  override text(): Promise<string> {
    throw new Error(`${this.name} was opened`)
  }
  override stream(): ReturnType<Blob['stream']> {
    throw new Error(`${this.name} was opened`)
  }
}

const SEGMENTATION = `<?xml version="1.0" encoding="utf-16"?>
<CSegmentationInfo><Segments><CSegment><DataSourceInterval><Start>5000000</Start><End>7000000</End></DataSourceInterval><SceneInterval><Start>0</Start><End>2000000</End></SceneInterval></CSegment></Segments>
<DataSourceRunID>1</DataSourceRunID><DataSourceRunName>run.idf</DataSourceRunName><DataSourceTrialIndex>0</DataSourceTrialIndex><Name>Task A</Name><ID>5</ID></CSegmentationInfo>`

function studyIndex(change: (db: DatabaseSync) => void = () => {}): Uint8Array<ArrayBuffer> {
  return database(db => {
    db.exec(BEGAZE_SCHEMA)
    db.exec("INSERT INTO Experiments VALUES (1, 'Study', '', 0, NULL, 'Age', NULL)")
    db.exec("INSERT INTO Subjects VALUES (1, 'P01', '31', NULL), (2, 'P02', '42', NULL)")
    db.exec("INSERT INTO Runs VALUES (1, 'r1', 'P01.idf', 1, 1, NULL), (2, 'r2', 'P02.idf', 1, 2, NULL), (3, 'custom', '', 1, 1, NULL)")
    extra(db, 'RunsExtra', 3, 300, { T1: SEGMENTATION })
    db.exec(`INSERT INTO Stimulii (ID, Name, Experiment, Type, Stream, Related, Width, Height) VALUES
      (1, 'Base 1', 1, 0, 'pic', 6, 1920, 1200),
      (2, 'P01-scrrec.mkv', 1, 1, 'vid1', 7, 1920, 1200),
      (3, 'P02-scrrec.mkv', 1, 1, 'vid2', 8, 1920, 1200),
      (4, 'P01 webcam', 1, 32, 'webcam', NULL, 640, 480),
      (6, 'dAOIList', 1, 4, 'aoi-pic', NULL, NULL, NULL),
      (7, 'dAOIList', 1, 4, 'aoi-vid1', NULL, NULL, NULL),
      (8, 'dAOIList', 1, 4, 'aoi-vid2', NULL, NULL, NULL)`)
    for (const [id, frames] of [[2, 'frames1'], [3, 'frames2']] as const) {
      extra(db, 'StimuliiExtra', id, 2, { T1: 'screen-recording-1' })
      extra(db, 'StimuliiExtra', id, 500, { I1: 49, D1: 2 })
      extra(db, 'StimuliiExtra', id, 510, { T1: frames })
    }
    db.exec(`INSERT INTO Trials (ID, Name, Run, StartTime, Events, Samples, Stimulus, Width, Height) VALUES
      (1, 'Trial001', 1, 5000000, 'ev1', NULL, 1, 1920, 1200),
      (2, 'Trial002', 1, 9000000, 'ev2', NULL, 2, 1920, 1200),
      (3, 'Trial001', 2, 7000000, 'ev3', NULL, 1, 1920, 1200),
      (4, 'Trial002', 2, 10000000, 'ev4', NULL, 3, 1920, 1200),
      (5, 'CustomTrial01', 3, 0, 'ev5', NULL, 1, 1920, 1200)`)
    // The cut runs on run 1's trials laid end to end: 5 to 7 s is 1 to 3 s into Trial002, after Trial001's 4 s.
    extra(db, 'TrialsExtra', 1, 600, { I1: 4_000_000 })
    extra(db, 'TrialsExtra', 2, 600, { I1: 3_000_000 })
    change(db)
  })
}

/** Both eyes' fixation at `start` (µs on the recording), the right one 10 px further right. */
const both = (start: number, x: number, y: number): EventSpec[] => [
  { type: 4, index: 1, start, duration: 200_000, channel: 1, x, y },
  { type: 4, index: 1, start, duration: 200_000, channel: 2, x: x + 10, y },
]
const click = (start: number, button: string): EventSpec => ({ type: 2, index: 1, start, duration: 0, text: `# Message: UE-mouseclick ${button} x=1 y=2` })

const MENU = { name: 'Menu', points: [10, 20, 110, 70], fps: 25, keys: [{ t: 40_000, visible: true, points: [10, 20, 110, 70] }, { t: 1_500_000, visible: true, points: [20, 20, 120, 70] }] }

/** The folder as a drop gives it: its name and its files by path. */
export function studyFolder(change?: (db: DatabaseSync) => void): UploadFolder {
  const file = (bytes: Uint8Array, name: string) => ({ path: name, file: new File([Uint8Array.from(bytes)], name) })
  const media = (magic: number[]) => new Uint8Array([...magic, ...new Array(64).fill(7)])
  return {
    name: 'Study',
    files: [
      file(studyIndex(change), 'experiment.sql'),
      file(eventFile([...both(5_100_000, 100, 100), { type: 5, index: 1, start: 5_300_000, duration: 30_000, channel: 2 }, { type: 3, index: 1, start: 5_400_000, duration: 100_000, channel: 2 }, click(5_500_000, 'left'), { type: 2, index: 2, start: 5_600_000, duration: 0, text: '# Message: UE-keyboard typed words' }]), 'ev1'),
      file(eventFile([...both(9_050_000, 500, 400), click(9_500_000, 'right'), { type: 2, index: 2, start: 9_600_000, duration: 0, text: '# Message: ExC:Webcam 1' }]), 'ev2'),
      file(eventFile(both(7_100_000, 300, 300)), 'ev3'),
      file(eventFile(both(10_100_000, 600, 500)), 'ev4'),
      file(eventFile(both(100_000, 700, 600)), 'ev5'),
      file(media([0x89, 0x50, 0x4e, 0x47]), 'pic'),
      file(media([0x1a, 0x45, 0xdf, 0xa3]), 'vid1'),
      file(media([0x1a, 0x45, 0xdf, 0xa3]), 'vid2'),
      file(frameTableFile(50, 25), 'frames1'),
      file(frameTableFile(50, 25), 'frames2'),
      file(aoiListFile([{ name: 'Sign', points: [0, 0, 100, 100] }]), 'aoi-pic'),
      file(aoiListFile([MENU, { name: 'Chars', enabled: false, points: [0, 0, 5, 5] }]), 'aoi-vid1'),
      file(aoiListFile([MENU]), 'aoi-vid2'),
      { path: 'webcam', file: new Untouchable(['webcam'], 'webcam') },
      { path: 'sub/unused', file: new Untouchable(['?'], 'unused') },
    ],
  }
}
