import type { SampleEyes } from '$lib/data/evidence/types'

/**
 * The per-eye columns of a Tobii Pro Lab TSV export that become gaze
 * samples. Older exports put the unit in parentheses (`Eye position left X
 * (DACSmm)`), newer ones in brackets (`Eye position left X [DACS mm]`); a
 * pixel or mm column may also carry no unit at all in the older form. The
 * combined `Gaze point X/Y` is the export filter's output (eye selection,
 * gap fill-in), not a measurement, and is never read here.
 */

type Side = 'left' | 'right'
type Role = 'x' | 'y' | 'ox' | 'oy' | 'oz' | 'p' | 'mx' | 'my' | 'v'

/** Packed roles: `l`/`r` plus the role, and the screen size. */
export type SampleRole = `${'l' | 'r'}${Role}` | 'width' | 'height'

export interface TobiiSampleColumns {
  /** Which eyes have their gaze point in px; null: the file has no per-eye gaze, so no samples. */
  eyes: SampleEyes | null
  /** Every held eye's position in mm (DACS). */
  origins: boolean
  /** Every held eye's pupil diameter. */
  pupil: boolean
  /** Every held eye's gaze point in mm (DACS): with the px columns, the mm a pixel is. */
  mmGaze: boolean
  /** Header index per role, -1 when not read. */
  columns: Record<SampleRole, number>
  /** The columns the display plane needs and the file lacks, as newer exports name them: no I-VT without them. */
  missingGeometry: string[]
}

/** A header cell by its name with no unit, `(old unit)` or `[new unit]`; -1 when none. */
function findWithUnit(header: readonly string[], name: string, oldUnit: string, newUnit: string, bare: boolean): number {
  for (let i = 0; i < header.length; i++) {
    const h = header[i].trim()
    if ((bare && h === name) || h === `${name} (${oldUnit})` || h === `${name} [${newUnit}]`) return i
  }
  return -1
}

const AXES = ['X', 'Y', 'Z'] as const

/** The sample columns of a header. */
export function tobiiSampleColumns(header: readonly string[]): TobiiSampleColumns {
  const columns = {} as Record<SampleRole, number>
  const missingGeometry: string[] = []
  const held: Side[] = []
  for (const side of ['left', 'right'] as const) {
    const s = side === 'left' ? 'l' : 'r'
    columns[`${s}x`] = findWithUnit(header, `Gaze point ${side} X`, 'DACSpx', 'DACS px', true)
    columns[`${s}y`] = findWithUnit(header, `Gaze point ${side} Y`, 'DACSpx', 'DACS px', true)
    AXES.forEach((axis, i) => (columns[`${s}${(['ox', 'oy', 'oz'] as const)[i]}`] = findWithUnit(header, `Eye position ${side} ${axis}`, 'DACSmm', 'DACS mm', false)))
    columns[`${s}mx`] = findWithUnit(header, `Gaze point ${side} X`, 'DACSmm', 'DACS mm', false)
    columns[`${s}my`] = findWithUnit(header, `Gaze point ${side} Y`, 'DACSmm', 'DACS mm', false)
    columns[`${s}p`] = findWithUnit(header, `Pupil diameter ${side}`, 'mm', 'mm', true)
    columns[`${s}v`] = header.indexOf(`Validity ${side}`)
    if (columns[`${s}x`] >= 0 && columns[`${s}y`] >= 0) held.push(side)
  }
  columns.width = findWithUnit(header, 'Recording resolution width', 'px', 'px', true)
  columns.height = findWithUnit(header, 'Recording resolution height', 'px', 'px', true)

  const eyes: SampleEyes | null = held.length === 2 ? 'both' : held.length === 1 ? held[0] : null
  const letters = held.map(side => (side === 'left' ? 'l' : 'r'))
  const all = (roles: readonly Role[]) => letters.every(s => roles.every(role => columns[`${s}${role}`] >= 0))
  const origins = eyes !== null && all(['ox', 'oy', 'oz'])
  const pupil = eyes !== null && all(['p'])
  const mmGaze = eyes !== null && all(['mx', 'my'])
  const named: [Role, string][] = [
    ['ox', 'Eye position SIDE X [DACS mm]'],
    ['oy', 'Eye position SIDE Y [DACS mm]'],
    ['oz', 'Eye position SIDE Z [DACS mm]'],
    ['mx', 'Gaze point SIDE X [DACS mm]'],
    ['my', 'Gaze point SIDE Y [DACS mm]'],
  ]
  for (const side of held) {
    for (const [role, name] of named) if (columns[`${side === 'left' ? 'l' : 'r'}${role}`] < 0) missingGeometry.push(name.replace('SIDE', side))
  }
  if (eyes !== null && columns.width < 0) missingGeometry.push('Recording resolution width [px]')
  if (eyes !== null && columns.height < 0) missingGeometry.push('Recording resolution height [px]')
  // A column group a held eye lacks in part is not read at all, nor an eye without its gaze point.
  const drop = (roles: readonly Role[], sides: readonly ('l' | 'r')[]) => {
    for (const s of sides) for (const role of roles) columns[`${s}${role}`] = -1
  }
  if (!origins) drop(['ox', 'oy', 'oz'], ['l', 'r'])
  if (!pupil) drop(['p'], ['l', 'r'])
  if (!mmGaze) drop(['mx', 'my'], ['l', 'r'])
  for (const s of ['l', 'r'] as const) if (!letters.includes(s)) drop(['x', 'y', 'ox', 'oy', 'oz', 'p', 'mx', 'my', 'v'], [s])
  return { eyes, origins, pupil, mmGaze, columns, missingGeometry }
}
