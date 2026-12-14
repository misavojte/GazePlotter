import { decodeParts, encodeParts, writtenName } from '../parts/table'
import { trackProblem } from './outlines'
import { AoiTable, PART_DRAWN, PART_FILE, keepsProblem } from './table'
import { packRows, unpackRows, type PackedTracks } from './tracks'
import type { EntryDescriptor } from '../evidence/types'
import type { StoredSelection } from '../types'
import type { MediaTable } from '../media/table'
import { fieldsOf } from '$lib/data/fields'

/**
 * `aois/aois.json` and the outline table beside it: the AOI decisions as
 * names and positions (glTF style). A record points at another by its
 * position in the file, rewritten on every save; names are the only
 * identity. Each string is written once.
 *
 * - `catalog`: the AOIs in study order: name, colour, counting source,
 *   `planned`, `keeps` (positions); fields this build does not know are kept.
 * - `file`: one `[AOI position or -1, vendor string]` per file part.
 * - `drawn`: one per drawn part, the AOI position when it is named like its
 *   AOI, else `[AOI position or -1, name]`.
 * - `except`: `[stimulus, part position over file then drawn, AOI position or -1]`.
 * - `groups`: `{ id, name, members: [AOI positions] }`; the id is what a
 *   plot's settings name.
 * - `tracks`: the descriptor of `aois/tracks/outlines.bin`, whose part
 *   column holds part positions.
 */
export interface AoiFileJson {
  catalog: Record<string, unknown>[]
  file: [number, string][]
  drawn: (number | [number, string])[]
  except: [number, number, number][]
  groups: { id: number; name: string; members: number[] }[]
  tracks?: EntryDescriptor
  [field: string]: unknown
}

/** The file form: the JSON and the packed outlines with part positions. */
export interface AoiFile {
  json: AoiFileJson
  tracks: PackedTracks
}

const KINDS = [PART_FILE, PART_DRAWN]
/** The catalog entry fields this build reads; others are kept verbatim. */
const ENTRY_FIELDS: ReadonlySet<string> = new Set(['name', 'color', 'countBy', 'planned', 'keeps'])
const KNOWN: ReadonlySet<string> = new Set(['catalog', 'file', 'drawn', 'except', 'groups', 'tracks'])

/** The table as its file form; `mediumAt` gives each outline's medium its position (negative: left out). */
export function writeAoiFile(table: AoiTable, mediumAt: (medium: number) => number): AoiFile {
  const { file, itemAt, partAt } = encodeParts(table.parts, KINDS)
  const catalog = Array.from(table.parts.order, id => {
    const keeps = Array.from(table.keepsOf(id), k => itemAt[k]).filter(at => at >= 0)
    return {
      ...(table.extra[id] ?? {}),
      name: table.parts.itemName[id],
      color: table.parts.itemColor[id],
      countBy: table.countByOf(id),
      ...(table.planned[id] === 1 ? { planned: true } : {}),
      ...(keeps.length > 0 ? { keeps } : {}),
    }
  })
  const fileParts = (file.parts[0] ?? []).map((entry): [number, string] => (Array.isArray(entry) ? entry : [entry, file.items[entry]?.name ?? '']))
  const groups = table.groups.map(g => ({ id: g.id, name: g.name, members: g.members.map(id => (table.parts.isItem(id) ? itemAt[id] : -1)).filter(at => at >= 0) }))
  return {
    json: { ...table.passthrough, catalog, file: fileParts, drawn: file.parts[1] ?? [], except: file.except, groups },
    tracks: packRows(table.tracks, part => partAt[part] ?? -1, mediumAt),
  }
}

const listOf = (value: unknown, what: string): unknown[] => {
  if (!Array.isArray(value)) throw new Error(`Invalid workspace file: aois.${what} is not a list`)
  return value
}
const index = (value: unknown): number => (typeof value === 'number' && Number.isInteger(value) ? value : Number.NaN)

/** Whether a value is an AOI file's JSON (as opposed to an older AOI table). */
export const isAoiFileJson = (value: unknown): boolean => {
  const fields = fieldsOf(value)
  return fields !== null && Array.isArray(fields.catalog) && Array.isArray(fields.file)
}

/**
 * The table from its file form. Part ids are positions (file then drawn),
 * AOI ids catalog positions, outline media positions in `media`. Throws on a
 * damaged file; outlines of a medium the workspace does not have, or of a
 * part that is not drawn, are refused.
 */
export function readAoiFile(json: unknown, packed: PackedTracks | null, stimuli: number, media: MediaTable): AoiTable {
  const fields = fieldsOf(json)
  if (!fields) throw new Error('Invalid workspace file: aois is not an object')
  const catalog = listOf(fields.catalog, 'catalog').map(entry => {
    const f = fieldsOf(entry)
    const countBy = f?.countBy
    if (!f || typeof f.name !== 'string' || writtenName(f.name) === '' || typeof f.color !== 'string' || (countBy !== 'given' && countBy !== 'outline'))
      throw new Error('Invalid workspace file: aois.catalog has an AOI without a name, a colour or a counting source')
    return { fields: f, name: f.name, color: f.color, countBy }
  })
  const file = listOf(fields.file, 'file').map(entry => {
    if (!Array.isArray(entry) || typeof entry[1] !== 'string') throw new Error('Invalid workspace file: aois.file has an entry without a name')
    return [index(entry[0]), entry[1]] as [number, string]
  })
  const drawn = listOf(fields.drawn ?? [], 'drawn').map(entry =>
    Array.isArray(entry) ? ([index(entry[0]), String(entry[1] ?? '')] as [number, string]) : index(entry)
  )
  const except = listOf(fields.except ?? [], 'except').map(entry => {
    if (!Array.isArray(entry)) throw new Error('Invalid workspace file: aois.except has an entry that is not a triple')
    return [index(entry[0]), index(entry[1]), index(entry[2])] as [number, number, number]
  })
  let parts
  try {
    parts = decodeParts({ items: catalog.map(c => ({ name: c.name, color: c.color })), parts: [file, drawn], except }, KINDS, stimuli)
  } catch (error) {
    throw new Error(`Invalid workspace file: aois ${error instanceof Error ? error.message : String(error)}`)
  }
  const size = catalog.length
  const keeps = catalog.map((c, i) => {
    const kept = c.fields.keeps
    if (kept === undefined) return []
    return [...new Set(listOf(kept, 'catalog keeps').map(index))].filter(k => k >= 0 && k < size && k !== i)
  })
  const keepStart = new Uint32Array(size + 1)
  keeps.forEach((list, i) => (keepStart[i + 1] = keepStart[i] + list.length))
  const groups: StoredSelection<number>[] = listOf(fields.groups ?? [], 'groups').map(entry => {
    const g = fieldsOf(entry)
    if (!g || typeof g.id !== 'number' || typeof g.name !== 'string') throw new Error('Invalid workspace file: aois.groups has a group without an id or a name')
    const members = [...new Set(listOf(g.members ?? [], 'groups members').map(index))].filter(m => m >= 0 && m < size)
    return { id: g.id, name: writtenName(g.name), members }
  })
  const tracks = packed ? unpackRows(packed) : []
  for (const { medium, part, outline } of tracks) {
    if (!media.isMedium(medium) || part >= parts.partIds || parts.partKind[part] !== PART_DRAWN)
      throw new Error('Invalid workspace file: an outline belongs to no drawn name or medium')
    const problem = trackProblem(outline)
    if (problem) throw new Error(`Invalid workspace file: an outline breaks the outline rules (${problem})`)
  }
  const passthrough = Object.fromEntries(Object.entries(fields).filter(([key]) => !KNOWN.has(key)))
  const table = new AoiTable({
    parts,
    countBy: Uint8Array.from(catalog, c => (c.countBy === 'outline' ? 1 : 0)),
    planned: Uint8Array.from(catalog, c => (c.fields.planned === true ? 1 : 0)),
    keepStart,
    keepIds: Uint32Array.from(keeps.flat()),
    extra: catalog.map(c => {
      const extra = Object.fromEntries(Object.entries(c.fields).filter(([key]) => !ENTRY_FIELDS.has(key)))
      return Object.keys(extra).length > 0 ? extra : null
    }),
    tracks,
    groups,
    passthrough,
  })
  const problem = keepsProblem(table)
  if (problem) throw new Error(`Invalid workspace file: aois.catalog: ${problem}`)
  return table
}

