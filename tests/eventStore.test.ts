/**
 * The event store: imports as immutable entries, per (stimulus row, channel
 * part, participant row) the newest entry holding a cell counts, older ones
 * stay stored. Pins: the builder's sorted typed cells, supersede per cell,
 * what is new of a file, undo by entry id, the derived cells, the file form
 * and the combine remap.
 */
import { describe, expect, test } from 'vitest'
import { EventBufferReader } from '$lib/data/binary'
import { EventCellsBuilder, EventStore, cellParticipants, readCells, readCovers, type EventCells } from '$lib/data/events/store'

const NO_COVERS = new Uint32Array(0)

/** Cells from `[stimulus, part, participant, start, duration]` rows. */
const cellsOf = (rows: readonly (readonly number[])[]): EventCells => {
  const builder = new EventCellsBuilder()
  for (const [s, part, p, start, duration] of rows) builder.add(s, part, p, start, duration)
  return builder.build()
}

/** What counts in one cell. */
const counted = (store: EventStore, s: number, part: number, p: number): number[] => {
  const reader = new EventBufferReader(store.current(2, 2))
  return Array.from(reader.occurrences(s, reader.channelOf(s, part), p))
}

describe('EventCellsBuilder', () => {
  test('sorts cells by stimulus, part, participant and occurrences by start', () => {
    const cells = cellsOf([
      [1, 0, 0, 5, 0],
      [0, 1, 1, 30, 0],
      [0, 1, 1, 10, 2],
      [0, 0, 1, 7, 0],
    ])
    expect(Array.from(cells.stimulus)).toEqual([0, 0, 1])
    expect(Array.from(cells.part)).toEqual([0, 1, 0])
    expect(Array.from(cells.participant)).toEqual([1, 1, 0])
    expect(Array.from(cells.start)).toEqual([0, 2, 6, 8])
    expect(Array.from(cells.occurrences)).toEqual([7, 0, 10, 2, 30, 0, 5, 0])
  })
})

describe('EventStore', () => {
  const first = cellsOf([
    [0, 0, 0, 10, 0],
    [0, 0, 1, 20, 0],
    [0, 1, 0, 5, 0],
  ])

  test('the newest entry holding a cell counts; other cells keep the older one', () => {
    const store = EventStore.empty().adding(first, cellParticipants(first)).adding(cellsOf([[0, 0, 0, 12, 0]]), NO_COVERS)
    expect(counted(store, 0, 0, 0)).toEqual([12, 0])
    expect(counted(store, 0, 0, 1)).toEqual([20, 0])
    expect(counted(store, 0, 1, 0)).toEqual([5, 0])
    expect(store.entries.map(e => e.id)).toEqual([0, 1])
  })

  test('only cells that change what counts are new; the same file again is nothing new', () => {
    const store = EventStore.empty().adding(first, cellParticipants(first))
    expect(store.novel(first)).toBeNull()
    const novel = store.novel(cellsOf([[0, 0, 0, 10, 0], [0, 0, 1, 21, 0]]))
    expect(novel && Array.from(novel.participant)).toEqual([1])
    expect(novel && Array.from(novel.occurrences)).toEqual([21, 0])
  })

  test('dropping an entry by id shows the older one again; putting it back restores it', () => {
    const before = EventStore.empty().adding(first, cellParticipants(first))
    const after = before.adding(cellsOf([[0, 0, 0, 12, 0]]), NO_COVERS)
    const entry = after.entries[1]
    const undone = after.with([], [entry.id])
    expect(counted(undone, 0, 0, 0)).toEqual([10, 0])
    const redone = undone.with([entry], [])
    expect(redone.entries[1]).toBe(entry)
    expect(counted(redone, 0, 0, 0)).toEqual([12, 0])
  })

  test('derived cells sit beside the entries in what counts, never in the store', () => {
    const store = EventStore.empty().adding(first, cellParticipants(first))
    const derived = cellsOf([[1, 5, 0, 1, 4]])
    const reader = new EventBufferReader(store.current(2, 2, [derived]))
    expect(Array.from(reader.occurrences(1, reader.channelOf(1, 5), 0))).toEqual([1, 4])
    expect(counted(store, 0, 0, 0)).toEqual([10, 0])
    expect(store.form(part => part, true)).toEqual({ entries: [expect.objectContaining({ id: 0 })] })
  })

  test('the file form reads back as it was written, parts by position', () => {
    const store = EventStore.empty().adding(first, cellParticipants(first)).adding(cellsOf([[0, 0, 0, 12, 0]]), NO_COVERS)
    const form = JSON.parse(JSON.stringify(store.form(part => part + 1, true)))
    const read = new EventStore(form.entries.map((e: { id: number }) => ({ ...readCells(e, () => true), id: e.id, covers: NO_COVERS })))
    expect(read.entries.map(e => [e.id, Array.from(e.part), Array.from(e.occurrences)])).toEqual([
      [0, [1, 1, 2], [10, 0, 20, 0, 5, 0]],
      [1, [1], [12, 0]],
    ])
    expect(readCells({ ...form.entries[0], start: [0, 1] }, () => true)).toBeNull()
    expect(readCells(form.entries[0], (_s, part) => part !== 2)).toBeNull()
  })

  test('a combined file follows the base: its entries after, rows and parts remapped', () => {
    const base = EventStore.empty().adding(first, cellParticipants(first))
    const incoming = EventStore.empty().adding(cellsOf([[0, 0, 0, 99, 0]]), NO_COVERS)
    const combined = incoming.mapped({ stimulus: () => 1, part: p => p, participant: () => 1 }).after(base)
    expect(combined.entries.map(e => e.id)).toEqual([0, 1])
    expect(counted(combined, 1, 0, 1)).toEqual([99, 0])
    expect(counted(combined, 0, 0, 0)).toEqual([10, 0])
    expect(combined.any).toBe(true)
    expect(EventStore.empty().any).toBe(false)
  })

  test('a deletion empties the cells picked; a channel emptied everywhere is not on the stimulus', () => {
    const store = EventStore.empty().adding(first, cellParticipants(first))
    const one = store.deletion(new Set([0]), (_s, p) => p === 1)
    expect(one && Array.from(one.participant)).toEqual([1])
    expect(one?.occurrences.length).toBe(0)
    const deleted = store.adding(one ?? cellsOf([]), NO_COVERS)
    expect(counted(deleted, 0, 0, 1)).toEqual([])
    expect(counted(deleted, 0, 0, 0)).toEqual([10, 0])
    const everywhere = deleted.adding(deleted.deletion(new Set([0]), () => true) ?? cellsOf([]), NO_COVERS)
    const reader = new EventBufferReader(everywhere.current(2, 2))
    expect(reader.channelOf(0, 0)).toBe(-1)
    expect(reader.channelOf(0, 1)).toBe(0)
    // Nothing left to delete there: no entry.
    expect(everywhere.deletion(new Set([0]), () => true)).toBeNull()
    expect(EventStore.empty().adding(store.deletion(new Set([0, 1]), () => true) ?? cellsOf([]), NO_COVERS).any).toBe(false)
  })

  test('an import never erases: an absent cell says nothing; after a deletion the same file is new again', () => {
    const builder = new EventCellsBuilder()
    builder.addRun(0, 0, 1, [])
    expect(builder.empty).toBe(true)
    const store = EventStore.empty().adding(first, cellParticipants(first))
    const deleted = store.adding(store.deletion(new Set([0]), () => true) ?? cellsOf([]), NO_COVERS)
    const again = deleted.novel(first)
    expect(again && Array.from(again.participant)).toEqual([0, 1])
    expect(counted(deleted.adding(again ?? cellsOf([]), NO_COVERS), 0, 0, 1)).toEqual([20, 0])
  })

  test('a deletion reads back from the file form and through a remap, still empty', () => {
    const store = EventStore.empty().adding(first, cellParticipants(first))
    const deleted = store.adding(store.deletion(new Set([0]), (_s, p) => p === 0) ?? cellsOf([]), NO_COVERS)
    const form = JSON.parse(JSON.stringify(deleted.form(part => part, true)))
    const read = new EventStore(form.entries.map((e: { id: number }) => ({ ...readCells(e, () => true), id: e.id, covers: NO_COVERS })))
    expect(Array.from(read.entries[1].participant)).toEqual([0])
    expect(counted(read, 0, 0, 0)).toEqual([])
    const moved = deleted.mapped({ stimulus: s => s, part: p => p, participant: p => p })
    expect(counted(moved, 0, 0, 0)).toEqual([])
    expect(counted(moved, 0, 0, 1)).toEqual([20, 0])
  })

  test('what an import covered is written, read back and remapped with its participants', () => {
    const store = EventStore.empty().adding(first, Uint32Array.of(0, 1, 3))
    const form = JSON.parse(JSON.stringify(store.form(part => part, true)))
    expect(form.entries[0].covers).toEqual([0, 1, 3])
    const cells = readCells(form.entries[0], () => true)
    expect(cells && Array.from(readCovers(form.entries[0], cells, p => p < 4) ?? [])).toEqual([0, 1, 3])
    expect(cells && readCovers(form.entries[0], cells, p => p < 3)).toBeNull()
    // A form that names no covers covers the participants of its cells.
    const { covers: _covers, ...bare } = form.entries[0]
    expect(cells && Array.from(readCovers(bare, cells, () => true) ?? [])).toEqual(Array.from(cellParticipants(first)))
    const moved = store.mapped({ stimulus: s => s, part: p => p, participant: p => (p === 3 ? 1 : p + 5) })
    expect(Array.from(moved.entries[0].covers)).toEqual([1, 5, 6])
    expect(Array.from(store.covered(2))).toEqual([1, 1, 0, 1])
  })
})
