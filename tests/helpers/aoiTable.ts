import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { planAoi } from '$lib/data/aois/plan'
import type { StoredSelection } from '$lib/data/types'
import { catalogFromV6, fileRows, tableFromRows, type CatalogEntry, type RowTables } from '$lib/data/aois/catalog'
import { PART_DRAWN, PART_FILE, type AoiTable } from '$lib/data/aois/table'
import { NONE } from '$lib/data/parts/table'
import type { Track } from '$lib/data/hits/types'
import { emptyEvidence } from '$lib/data/evidence/store'
import type { Evidence } from '$lib/data/evidence/types'

/**
 * Fixture AOIs from rows written the v6 way, `[label, name?, colour?]` per
 * stimulus (null for an id gap, a row that points at no AOI): the catalog
 * the v6 to v7 migration builds, then the part table, with the evidence's
 * per-stimulus row labels moved to an import record, as a v6 file opens.
 * `outlines` (per medium id and AOI name) then go in as the library adds
 * them: one drawn part per AOI, named like it, after the file parts.
 */
export function aoisFromRows(
  rows: readonly (readonly (readonly string[] | null)[])[],
  orders: readonly (readonly number[])[] = [],
  evidence: Evidence = emptyEvidence(),
  more: Pick<RowTables, 'selections'> & { catalog?: readonly CatalogEntry[]; outlines?: Readonly<Record<string, Readonly<Record<string, readonly Track[]>>>> } = {}
): { aois: AoiTable; evidence: Evidence } {
  const v6 = catalogFromV6({ data: rows, orderVector: orders }, rows.map((_, s) => s))
  const made = tableFromRows({ catalog: more.catalog ?? v6.catalog, rows: v6.rows, selections: more.selections }, evidence)
  return { ...made, aois: withOutlines(made.aois, more.outlines ?? {}) }
}

/** `table` with these outlines, per medium id and AOI name, each AOI's in one drawn part named like it. */
function withOutlines(table: AoiTable, outlines: Readonly<Record<string, Readonly<Record<string, readonly Track[]>>>>): AoiTable {
  const drawn = new Map<number, number>()
  const parts: { id: number; rec: { kind: typeof PART_DRAWN; name: string; item: number } }[] = []
  const tracks: { medium: number; part: number; outlines: readonly Track[] }[] = []
  for (const [medium, byName] of Object.entries(outlines)) {
    for (const [name, list] of Object.entries(byName)) {
      const aoi = table.parts.itemNamed(name)
      if (aoi === NONE || list.length === 0) continue
      let part = drawn.get(aoi)
      if (part === undefined) {
        part = table.parts.partIds + parts.length
        parts.push({ id: part, rec: { kind: PART_DRAWN, name: table.parts.itemName[aoi], item: aoi } })
        drawn.set(aoi, part)
      }
      tracks.push({ medium: Number(medium), part, outlines: list })
    }
  }
  return parts.length === 0 ? table : table.apply({ parts: { parts }, tracks })
}

/** The AOIs as catalog entries in study order: name, colour, counting source (and `keeps` names when any). */
export const catalogOf = (aois: AoiTable): { name: string; color: string; countBy: string; keeps?: readonly string[] }[] =>
  aois.list.map(e => ({ name: e.name, color: e.color, countBy: e.countBy, ...(e.keeps.length > 0 ? { keeps: e.keeps } : {}) }))

/** Gives a loaded engine exactly `groups` as its AOI groups, through the planner (members by name). */
export function setGroups(engine: DataEngine, groups: StoredSelection<string>[]): void {
  const meta = engine.metadata
  if (!meta) throw new Error('no metadata')
  const kept = new Set(groups.map(g => g.id))
  engine.applyAoiEdit(planAoi(meta, [{ type: 'group.put', put: groups, remove: meta.aois.groups.flatMap(g => (kept.has(g.id) ? [] : [g.id])) }]).edit)
}

/** Joins the AOIs `from` into `into` on a loaded engine, as the library's Join does: every part moves, then they go. */
export function joinAois(engine: DataEngine, from: readonly string[], into: string): void {
  const meta = engine.metadata
  if (!meta) throw new Error('no metadata')
  const { aois } = meta
  const moves = from.flatMap(name => aois.parts.partsOf(aois.parts.itemNamed(name)).map(part => ({ part, stimulus: null, aoi: into })))
  engine.applyAoiEdit(planAoi(meta, [{ type: 'part.put', moves }, { type: 'aoi.put', put: [], remove: [...from] }]).edit)
}

/** The file part of a vendor string. */
export const filePart = (aois: AoiTable, name: string): number => aois.parts.partNamed(PART_FILE, name)

/**
 * Gives a fixture new AOI rows per stimulus, written the v6 way, as a file of
 * those rows would open: each given span keeps the row it pointed at by
 * position (the order the stimulus declares its strings in), and the part
 * table is built anew from the rows.
 */
export function setRows(data: { aois: AoiTable; evidence: Evidence; stimuli: { partIds: number } }, rows: readonly (readonly (readonly string[] | null)[])[]): void {
  const { aois, evidence } = data
  const { parts } = fileRows(aois, evidence, data.stimuli.partIds)
  const label = evidence.given.label.slice()
  evidence.givenSources.forEach((source, k) => {
    const strings = source.importRecord === null ? [] : (evidence.importRecords[source.importRecord]?.labels ?? [])
    const s = evidence.recordings[source.recording]?.sections[0]?.stimulus ?? -1
    for (let j = evidence.given.rowStart[k]; j < evidence.given.rowStart[k + 1]; j++) {
      const at = parts[s]?.indexOf(filePart(aois, strings[label[j]] ?? '')) ?? -1
      label[j] = at >= 0 ? at : 0xffffffff
    }
  })
  const bare: Evidence = {
    ...evidence,
    importRecords: evidence.importRecords.filter(record => record.labels === undefined),
    givenSources: evidence.givenSources.map(source => ({ ...source, importRecord: null })),
    given: { ...evidence.given, label },
  }
  Object.assign(data, aoisFromRows(rows, [], bare))
}

/** The vendor strings each stimulus declares, as `[string, AOI name there]` rows. */
export const rowsOf = (data: { aois: AoiTable; evidence: Evidence; stimuli: { partIds: number } }): string[][][] =>
  fileRows(data.aois, data.evidence, data.stimuli.partIds).rows
