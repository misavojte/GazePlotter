import { PartTable, nameKey, writtenName } from '$lib/data/parts/table'
import { PART_ROW, relead } from '$lib/data/parts/library'
import { CHANNEL_IMPORTED, CHANNEL_INTERVAL } from '$lib/data/libraries'
import { EventCellsBuilder, EventStore, cellParticipants, type EventCells } from '$lib/data/events/store'
import { EventBufferReader } from '$lib/data/binary/reader.event'
import type { IntervalRecipe, IntervalRecipes } from '$lib/data/events/intervals'

/**
 * The nested form of 1.11 files: per stimulus row, `[part, buffers]` with a
 * stride-2 buffer per participant row.
 */
export type OccurrencesJson = [part: number, buffers: number[][]][][]

/** Cells from the 1.11 nested form, the parts of which `keep` says yes to. */
export function cellsFromNested(json: OccurrencesJson, keep: (part: number) => boolean = () => true): EventCells {
  const builder = new EventCellsBuilder()
  json.forEach((list, s) => {
    for (const [part, buffers] of list ?? []) if (keep(part)) buffers.forEach((run, p) => builder.addRun(s, part, p, run ?? []))
  })
  return builder.build()
}

/**
 * Fixture builders: a library's part table written as rows, the way tests
 * name things. Row `i` is part `i`, named `row[0]`; it counts for the item
 * named `row[1]` (default `row[0]`), coloured `row[2]`. Rows naming the same
 * item are one item, the first leading (lead ids, as participants, stimuli
 * and eye-movement types keep them).
 */
export function tableOfRows(rows: readonly (readonly string[])[], rowOrder: readonly number[] = []): PartTable {
  const itemName: string[] = []
  const itemColor: string[] = []
  const order: number[] = []
  const lead = new Map<string, number>()
  const partItem = new Uint32Array(rows.length)
  rows.forEach((row, i) => {
    const name = writtenName(row[1] ?? row[0] ?? '')
    itemName.push(name)
    itemColor.push(row[2] ?? '')
    const first = lead.get(nameKey(name))
    if (first === undefined) {
      lead.set(nameKey(name), i)
      order.push(i)
      partItem[i] = i
    } else partItem[i] = first
  })
  // A row order (as the old order vectors held) orders the items by their first row in it.
  const ordered = rowOrder.length > 0 ? [...new Set([...rowOrder.filter(r => r < rows.length).map(r => partItem[r]), ...order])] : order
  return relead(
    new PartTable({
      itemName,
      itemColor,
      order: Uint32Array.from(ordered),
      partKind: new Uint8Array(rows.length).fill(PART_ROW),
      partName: rows.map(r => writtenName(r[0] ?? '')),
      partItem,
      except: new Uint32Array(0),
    })
  )
}

/** `names` as rows named like their items. */
export const tableOfNames = (names: readonly string[], colors: readonly string[] = []): PartTable =>
  tableOfRows(names.map((name, i) => (colors[i] !== undefined ? [name, name, colors[i]] : [name])))

/**
 * Channels and occurrences from channel rows per stimulus (`[original,
 * displayed, colour]`, or `[original, displayed, colour, 'interval', start
 * item, end item]`) and nested occurrences `[stimulus][channel][participant]`:
 * one study-wide part per (kind, original name), one item per displayed
 * name (the first row's colour). The imported channels' occurrences are one
 * entry of the event store; an interval row's recipe is its start and end
 * names (its occurrences are derived, any given for it are left out).
 */
export function channelsOfRows(
  rows: readonly (readonly (readonly string[])[])[],
  events: readonly (readonly (readonly number[])[])[][] = []
): { channels: PartTable; intervalRecipes: IntervalRecipes; events: EventStore } {
  const intervalRecipes = new Map<number, IntervalRecipe>()
  const itemName: string[] = []
  const itemColor: string[] = []
  const items = new Map<string, number>()
  const partKind: number[] = []
  const partName: string[] = []
  const partItem: number[] = []
  const parts = new Map<string, number>()
  const json: OccurrencesJson = []
  const stimuli = Math.max(rows.length, events.length)
  for (let s = 0; s < stimuli; s++) {
    const list: [number, number[][]][] = []
    ;(rows[s] ?? []).forEach((row, c) => {
      const kind = row[3] === 'interval' ? CHANNEL_INTERVAL : CHANNEL_IMPORTED
      const original = writtenName(row[0] ?? '')
      const shown = writtenName(row[1] ?? row[0] ?? '')
      let item = items.get(nameKey(shown))
      if (item === undefined) {
        item = itemName.length
        items.set(nameKey(shown), item)
        itemName.push(shown)
        itemColor.push(row[2] ?? '#888888')
      }
      const key = `${kind} ${original}`
      let part = parts.get(key)
      if (part === undefined) {
        part = partName.length
        parts.set(key, part)
        partKind.push(kind)
        partName.push(original)
        partItem.push(item)
        if (kind === CHANNEL_INTERVAL && row[4] && row[5]) intervalRecipes.set(part, { start: row[4], end: row[5] })
      }
      list.push([part, (events[s]?.[c] ?? []).map(b => [...b])])
    })
    json.push(list)
  }
  const channels = new PartTable({
    itemName,
    itemColor,
    order: Uint32Array.from(itemName, (_, i) => i),
    partKind: Uint8Array.from(partKind),
    partName,
    partItem: Uint32Array.from(partItem),
    except: new Uint32Array(0),
  })
  const imported = cellsFromNested(json, part => partKind[part] !== CHANNEL_INTERVAL)
  return { channels, intervalRecipes, events: new EventStore(imported.part.length > 0 ? [{ ...imported, id: 0, covers: cellParticipants(imported) }] : []) }
}

/** What counts of a store, nested: per stimulus row, `[part, buffer per participant row]` per channel. */
export function nestedOccurrences(events: EventStore, stimuli: number, participants: number): OccurrencesJson {
  const reader = new EventBufferReader(events.current(stimuli, participants))
  return Array.from({ length: reader.stimuliCount }, (_, s) => reader.stimulusJson(s))
}
