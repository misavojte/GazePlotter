import type { DataType } from '../types'
import { CellView } from '../engine/cellView'
import { withoutStaleRows } from '../eyeMovements/provenance'
import { NONE, nameKey, type PartTable } from '$lib/data/parts/table'
import { implausible } from '$lib/data/library/implausible'
import { PLACEMENT_ORDER, PLACEMENT_WORDS } from '$lib/data/library/placementWords'
import { countText } from '$lib/shared/format'
import { planPlacement } from '../media/mediaChange'
import type { Placement } from '../media/placement'
import { NO_SCREEN, allowsCoordinates, planCoordinates, planScreens, undescribed, type ScreenChange, type ScreenValues, type Trial } from '../media/screenChange'
import { COORDINATES, COORDINATES_OF, EVERY, gazeSources, typedRows, type Coordinates } from '../media/screens'
import { SHARED, type MediaPatch } from '../media/table'
import { recordingReaches, trialReaches, type Reach } from '../media/reach'
import { didYouMean, matcher, nearOrAll } from './analysis'
import type { Applied } from './operations'
import { quote, type Tok } from './words'

/**
 * The operations on what gaze was measured on: `screen`, `placement` and
 * `coordinates`. They make the same rows as the Stimuli library
 * (`planScreens`, `planPlacement`, `planCoordinates`), and `inspect` prints
 * the checks they answer (`surfaceGroups`), each with the line to write.
 */

export const SCREEN_GRAMMAR = 'screen [of <stimuli...>] [for <participants...>] = [<w> x <h> px,] [<w> x <h> cm,] [<distance> cm] | <w> cm wide [, <distance> cm] | unknown'
export const PLACEMENT_GRAMMAR = `placement of <stimuli...> = ${PLACEMENT_ORDER.map(fit => (fit === 'custom' ? 'at <x> <y> <width> <height>' : PLACEMENT_WORDS[fit].word)).join(' | ')}`
export const COORDINATES_GRAMMAR = `coordinates [of <stimuli...>] [for <participants...>] = ${COORDINATES.join(' | ')}`

const fail = (data: DataType, why: string): Applied => ({ data, unmatched: [why], said: '', normal: '' })

/** The items of a library that names or * patterns mean, in library order; `missing` says which mean none. */
export function itemsNamed(table: PartTable, written: readonly string[], noun: string): { ids: number[] } | { missing: string[] } {
  const order = Array.from(table.order)
  const known = order.map(id => table.itemName[id] ?? '')
  const picked = new Set<number>()
  const missing: string[] = []
  for (const word of written) {
    // `A, B` reads as A B, where no name ends in the comma.
    const found = [word, word.replace(/,$/, '')].map(name => {
      const exact = order.filter((_, i) => nameKey(known[i]) === nameKey(name))
      return exact.length > 0 ? exact : order.filter((_, i) => matcher(name)(known[i]))
    }).find(ids => ids.length > 0)
    if (found) for (const id of found) picked.add(id)
    else missing.push(`no ${noun} ${word}.${nearOrAll(word, known)}`)
  }
  return missing.length > 0 ? { missing } : { ids: order.filter(id => picked.has(id)) }
}

/** The words before `=` as the names after `of` and `for`, and those after it; null where they do not read so. */
function reachOf(toks: readonly Tok[]): { of: string[] | null; for: string[] | null; definition: Tok[] | null } | null {
  const reach: { of: string[] | null; for: string[] | null } = { of: null, for: null }
  let into: string[] | null = null
  const end = toks.findIndex(t => !t.quoted && t.text === '=')
  for (const t of end < 0 ? toks : toks.slice(0, end)) {
    if (!t.quoted && (t.text === 'of' || t.text === 'for') && reach[t.text] === null) into = reach[t.text] = []
    else if (into) into.push(t.text)
    else return null
  }
  if (reach.of?.length === 0 || reach.for?.length === 0) return null
  return { ...reach, definition: end < 0 ? null : toks.slice(end + 1) }
}

const reachWords = (of: readonly string[] | null, people: readonly string[] | null) => `${of ? ` of ${of.map(quote).join(' ')}` : ''}${people ? ` for ${people.map(quote).join(' ')}` : ''}`

const NUMBER = '(\\d+(?:\\.\\d+)?)'
const PAIR = new RegExp(`^${NUMBER}\\s*(?:x|×|by)\\s*${NUMBER}\\s*(px|cm|mm)$`)
const ONE = new RegExp(`^${NUMBER}\\s*(cm|mm)(\\s+wide)?$`)

/** A screen's definition: parts split by commas, in any order, each at most once; a problem in words otherwise. */
function screenOf(text: string): ScreenValues | { problem: string } {
  const values = { ...NO_SCREEN }
  const put = (change: Partial<ScreenValues>, part: string): string | null => {
    for (const [key, value] of Object.entries(change) as [keyof ScreenValues, number][]) {
      if (!(value > 0)) return `${part} is not above 0`
      if (Number.isFinite(values[key])) return `${part} is said twice`
      values[key] = value
    }
    return null
  }
  for (const part of text.split(',').map(p => p.trim()).filter(Boolean)) {
    const pair = PAIR.exec(part)
    const one = ONE.exec(part)
    const mm = (n: string, unit: string) => Number((Number(n) * (unit === 'cm' ? 10 : 1)).toFixed(4))
    const problem = pair
      ? pair[3] === 'px' ? put({ widthPx: Number(pair[1]), heightPx: Number(pair[2]) }, part) : put({ widthMm: mm(pair[1], pair[3]), heightMm: mm(pair[2], pair[3]) }, part)
      : one ? put(one[3] ? { widthMm: mm(one[1], one[2]) } : { distanceMm: mm(one[1], one[2]) }, part)
      : `${part} is no size or distance`
    if (problem) return { problem }
  }
  return values
}

const cmWord = (mm: number) => String(+(mm / 10).toFixed(4))

/** The word for a screen nobody can give the size of. */
const UNKNOWN = 'unknown'

/** A screen's definition in its normal form. */
function screenText(v: ScreenValues): string {
  const has = Number.isFinite
  const parts = [
    ...(has(v.widthPx) && has(v.heightPx) ? [`${v.widthPx} x ${v.heightPx} px`] : []),
    ...(has(v.widthMm) ? [has(v.heightMm) ? `${cmWord(v.widthMm)} x ${cmWord(v.heightMm)} cm` : `${cmWord(v.widthMm)} cm wide`] : []),
    ...(has(v.distanceMm) ? [`${cmWord(v.distanceMm)} cm`] : []),
  ]
  return parts.length > 0 ? parts.join(', ') : UNKNOWN
}

const cellsOf = (data: DataType) => new CellView(data.evidence, data.stimuli, data.participants, data.media)

/** The study with the media rows put; eye movements GazePlotter classified on a geometry that changed go, and are classified again when the study loads. */
function withRows(data: DataType, patch: MediaPatch): DataType {
  const media = data.media.apply(patch)
  const sources = (of: DataType['media']) => gazeSources(data.evidence, of)
  return { ...data, media, evidence: withoutStaleRows(data.evidence, sources(data.media), sources(media), data.classification) ?? data.evidence }
}

/** `screen`, or its removal (`toks` without a definition). */
export function applyScreen(data: DataType, toks: readonly Tok[], remove: boolean, usage: string): Applied {
  const reach = reachOf(toks)
  if (!reach || (reach.definition === null) !== remove) return fail(data, usage)
  const stimuli = itemsNamed(data.stimuli, reach.of ?? ['*'], 'stimulus')
  const people = itemsNamed(data.participants, reach.for ?? ['*'], 'participant')
  const missing = [...('missing' in stimuli ? stimuli.missing : []), ...('missing' in people ? people.missing : [])]
  if (!('ids' in stimuli) || !('ids' in people)) return { data, unmatched: missing, said: '', normal: '' }
  const text = reach.definition?.map(t => t.text).join(' ') ?? null
  const unknown = text === UNKNOWN
  if (unknown && !reach.of) return fail(data, 'unknown is said of named stimuli: screen of <stimuli...> = unknown; a study whose screen nobody has typed is not known already')
  const values = text !== null && !unknown ? screenOf(text) : null
  if (values && 'problem' in values) return fail(data, `${values.problem}. ${usage}`)
  if (values && screenText(values) === UNKNOWN) return fail(data, usage)

  const cells = cellsOf(data)
  const kind = (s: number, p: number) => cells.surface(s, p)?.kind ?? null
  const recorded = stimuli.ids.flatMap(s => people.ids.filter(p => kind(s, p) !== null).map((p): Trial => [s, p]))
  if (recorded.length === 0) return fail(data, 'nobody named was recorded on these stimuli')
  const pictures = reach.of ? recorded.filter(([s, p]) => kind(s, p) === 'picture') : []
  const screens = recorded.filter(([s, p]) => kind(s, p) === 'screen')
  const hasSize = values !== null && [values.widthPx, values.heightPx, values.widthMm, values.heightMm].some(Number.isFinite)
  if (hasSize && reach.of && pictures.length > 0 && screens.length > 0) {
    const who = (of: readonly Trial[]) => [...new Set(of.map(t => quote(data.participants.itemName[t[1]] ?? '')))].join(' ')
    return fail(data, `some of this gaze was measured on a screen and some mapped onto the picture, which take different sizes: write one line for ${who(screens)} and one for ${who(pictures)}, or name the stimuli apart`)
  }
  if (values) {
    const wide = Number.isFinite(values.widthMm) && !Number.isFinite(values.heightMm)
    const sized = Number.isFinite(values.widthPx) || Number.isFinite(values.heightMm)
    const onPicture = reach.of && pictures[0] ? (data.stimuli.itemName[pictures[0][0]] ?? '') : null
    if (onPicture !== null && sized) return fail(data, `the gaze on ${onPicture} was mapped onto its picture, whose pixels and proportions are known: write its real width, screen of ${quote(onPicture)} = 60 cm wide, 80 cm`)
    if (screens.length > 0 && wide) return fail(data, 'a screen needs its width and height: screen = 1920 x 1080 px, 53.1 x 29.9 cm, 60 cm')
    if (screens.length === 0 && pictures.length === 0) return fail(data, 'the gaze of this study was mapped onto pictures: name them, screen of <stimuli...> = 60 cm wide, 80 cm')
  }
  // A screen of named stimuli is another than their recordings'; without `of`, it is the recordings' own, and stimuli with one of their own keep it.
  const own = (t: Trial) => typedRows(data.media, cells.sourceStimulus(...t), cells.recording(...t)).stated !== null
  const change: ScreenChange = reach.of
    ? { trials: recorded, values, as: remove ? 'own' : unknown ? 'unknown' : 'another' }
    : { trials: screens.filter(t => !own(t)), values: values && { ...NO_SCREEN, ...values }, as: 'here' }
  if (change.trials.length === 0) return fail(data, 'every stimulus has a screen of its own: name them, screen of <stimuli...>, or remove screen of * first')
  const patch = planScreens(data.media, cells, change)
  const normal = `${remove ? 'remove ' : ''}screen${reachWords(reach.of, reach.for)}${unknown ? ` = ${UNKNOWN}` : values ? ` = ${screenText(values)}` : ''}`
  if (!patch) return { data, unmatched: remove ? ['no screen is typed there'] : [], said: remove ? '' : 'already so', normal: remove ? '' : normal }
  const after = withRows(data, { screens: patch })
  return { data: after, unmatched: [], said: values ? screenSaid(cellsOf(after), change.trials, reach.of ? 0 : new Set(screens.filter(own).map(t => t[0])).size, values) : unknown ? 'set: no visual angle there' : 'removed', normal }
}

/** What a typed screen did: where it holds, the degrees it gives, what the tracker keeps, and values that look wrong. */
function screenSaid(cells: CellView, trials: readonly Trial[], keep: number, values: ScreenValues): string {
  const stimuli = new Set(trials.map(t => t[0])).size
  const degrees = trials.map(([s, p]) => cells.pxPerDegree(s, p)).filter(d => d !== null).sort((a, b) => a - b)
  const range = [...new Set([degrees[0], degrees[degrees.length - 1]].filter(d => d !== undefined).map(d => d.toFixed(1)))].join(' to ')
  const tracked = trials.filter(([s, p]) => {
    const surface = cells.surface(s, p)
    return (surface?.pxFrom === 'tracker' && Number.isFinite(values.widthPx)) || (surface?.mmFrom === 'tracker' && Number.isFinite(values.widthMm)) || (surface?.distanceFrom === 'tracker' && Number.isFinite(values.distanceMm))
  }).length
  const { size, distance } = implausible(values)
  return [
    `set on ${countText(stimuli, 'stimulus', 'stimuli')}${degrees.length > 0 ? `, ${range} px per degree` : ', no visual angle yet: it needs the size in px and cm and the distance'}`,
    ...(keep > 0 ? [`${countText(keep, 'stimulus', 'stimuli')} with a screen of their own keep it`] : []),
    ...(tracked > 0 ? ['what the tracker recorded stays'] : []),
    ...[...size, ...distance].map(w => `check: ${w}`),
  ].join('; ')
}

/** `placement`, or its removal. */
export function applyPlacement(data: DataType, toks: readonly Tok[], remove: boolean, usage: string): Applied {
  const reach = reachOf(toks)
  if (!reach || !reach.of || reach.for || (reach.definition === null) !== remove) return fail(data, usage)
  const stimuli = itemsNamed(data.stimuli, reach.of, 'stimulus')
  if ('missing' in stimuli) return { data, unmatched: stimuli.missing, said: '', normal: '' }
  const placement = reach.definition ? placementOf(reach.definition.map(t => t.text)) : null
  if (placement && 'problem' in placement) return fail(data, `${placement.problem} ${usage}`)
  const cells = cellsOf(data)
  // Gaze mapped onto its picture is placed already.
  const placed = stimuli.ids.filter(s => data.media.isMedium(data.media.mediumAt(s, SHARED)) && !cells.isMapped(s))
  if (placed.length === 0) return fail(data, 'none of these stimuli has a picture or video for everyone to place; pictures are attached in the app, Stimuli')
  const normal = `${remove ? 'remove ' : ''}placement of ${reach.of.map(quote).join(' ')}${placement ? ` = ${placementText(placement)}` : ''}`
  if (!placement) {
    const rows = placed.map(s => data.media.mappingAt(s, SHARED)).filter(g => data.media.isMapping(g))
    return rows.length === 0 ? fail(data, 'no placement is said there') : { data: withRows(data, { mappings: rows.map(id => ({ id, row: null })) }), unmatched: [], said: 'removed', normal }
  }
  const step = planPlacement(data, placed, placement, 'operation')
  const lacking = placed.filter(s => placement.fit !== 'corner' && placement.fit !== 'custom' && placement.fit !== 'unknown' && cells.screensOn(s).some(e => e.size === null)).length
  const said = [
    `${step ? 'set' : 'already so'} on ${countText(placed.length, 'stimulus', 'stimuli')}`,
    ...(placement.fit === 'unknown' ? ['hits of AOIs drawn there are missing, not zero'] : []),
    ...(lacking > 0 ? [`it rests on the screen's size in px, not known on ${countText(lacking, 'stimulus', 'stimuli')}: screen = … x … px`] : []),
  ].join('; ')
  return { data: step ? withRows(data, { mappings: step.mappings }) : data, unmatched: [], said, normal }
}

function placementOf(words: readonly string[]): Placement | { problem: string } {
  const fit = PLACEMENT_ORDER.find(f => PLACEMENT_WORDS[f].word === words[0])
  if (!fit) return { problem: `no placement ${words.join(' ')}.${didYouMean(words[0] ?? '', PLACEMENT_ORDER.map(f => PLACEMENT_WORDS[f].word))}` }
  const [x, y, width, height, ...rest] = words.slice(1).map(w => Number(w.replace(/,$/, '')))
  if (fit !== 'custom') return words.length === 1 ? { fit, rect: null } : { problem: `${words[0]} takes no values.` }
  return rest.length === 0 && [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0 ? { fit, rect: { x, y, width, height } } : { problem: 'at takes four numbers in screen pixels: x y width height.' }
}

const placementText = ({ fit, rect }: Placement): string => `${PLACEMENT_WORDS[fit].word}${rect ? ` ${rect.x} ${rect.y} ${rect.width} ${rect.height}` : ''}`

/** `coordinates`, or its removal. */
export function applyCoordinates(data: DataType, toks: readonly Tok[], remove: boolean, usage: string): Applied {
  const reach = reachOf(toks)
  if (!reach || (reach.definition === null) !== remove) return fail(data, usage)
  const stimuli = itemsNamed(data.stimuli, reach.of ?? ['*'], 'stimulus')
  const people = itemsNamed(data.participants, reach.for ?? ['*'], 'participant')
  const missing = [...('missing' in stimuli ? stimuli.missing : []), ...('missing' in people ? people.missing : [])]
  if (!('ids' in stimuli) || !('ids' in people)) return { data, unmatched: missing, said: '', normal: '' }
  const word = reach.definition?.map(t => t.text).join(' ') ?? null
  const coordinates = COORDINATES.find(c => c === word) ?? null
  if (word !== null && !coordinates) return fail(data, `no coordinates ${word}.${didYouMean(word, [...COORDINATES])} ${usage}`)
  const cells = cellsOf(data)
  const open = new Set(undescribed(cells))
  const trials = stimuli.ids.flatMap(s => people.ids.filter(p => open.has(cells.recording(s, p))).map((p): Trial => [s, p]))
  const recordings = [...new Set(trials.map(t => cells.recording(...t)))]
  if (recordings.length === 0) return fail(data, 'the files state how gaze coordinates count for these recordings: there is nothing to say')
  if (coordinates) {
    const fits = (t: Trial) => allowsCoordinates(cells, cells.recording(...t), coordinates)
    const off = trials.filter(t => !fits(t))
    if (off.length > 0) {
      const rest = trials.filter(fits)
      // Who holds other values, and what those can count in.
      const kinds = groupsOf(off.map(t => [COORDINATES_OF[cells.units[cells.recording(...t)] ?? 'px'].join(' or '), data.participants.itemName[t[1]] ?? ''] as const))
      const line = (some: readonly Trial[], what: string) => linesOver(data, cells, some, trials).map(words => `coordinates${words} = ${what}`).join('; ')
      return fail(
        data,
        `${coordinates} does not fit the gaze values of ${kinds.map(([can, who]) => `${who.slice(0, 4).join(', ')}${who.length > 4 ? ` and ${who.length - 4} more` : ''}, which can be ${can}`).join('; of ')}` +
          `${rest.length > 0 ? `; for the others write ${line(rest, coordinates)}` : ''}`
      )
    }
  }
  const normal = `${remove ? 'remove ' : ''}coordinates${reachWords(reach.of, reach.for)}${coordinates ? ` = ${coordinates}` : ''}`
  const patch = planCoordinates(data.media, cells, recordings, coordinates)
  if (!patch) return remove ? fail(data, 'no coordinates are said there') : { data, unmatched: [], said: 'already so', normal }
  const after = withRows(data, { coordinates: patch })
  const now = cellsOf(after)
  const unsized = trials.some(t => now.unframedOn(...t) === 'size')
  return { data: after, unmatched: [], said: remove ? 'removed' : `set for ${countText(recordings.length, 'recording')}${unsized ? "; they need the screen's size in px too: screen = … x … px" : ''}`, normal }
}

/** What is said by what it is said of, in first-seen order, each once. */
function groupsOf<T>(entries: readonly (readonly [string, T])[]): (readonly [string, T[]])[] {
  const by = new Map<string, Set<T>>()
  for (const [text, of] of entries) by.set(text, (by.get(text) ?? new Set()).add(of))
  return [...by].map(([text, of]) => [text, [...of]] as const)
}

/** Trials of whole recordings as the reaches of lines that cover exactly them: without `of` where that covers no other trial of `pool`. */
function linesOver(data: DataType, cells: CellView, trials: readonly Trial[], pool: readonly Trial[]): string[] {
  const name = (table: PartTable) => (id: number) => table.itemName[id] ?? ''
  const words = ({ stimuli, people }: Reach) => reachWords(stimuli?.map(name(data.stimuli)) ?? null, people?.map(name(data.participants)) ?? null)
  const { whole, rest } = recordingReaches(cells, trials, pool)
  return [...(whole ? [whole] : []), ...trialReaches(cells, rest)].map(words)
}

/** The lines that say what a study holds of screens, coordinates and placements, for its analysis as lines. */
export function surfaceLines(data: DataType): string[] {
  const { media } = data
  if (media.screenIds === 0 && media.coordinatesIds === 0 && media.mappingIds === 0) return []
  const out: string[] = []
  const cells = cellsOf(data)
  const item = (table: PartTable, row: number) => table.itemName[table.partItem[row]] ?? ''
  const trials = Array.from(data.stimuli.order).flatMap(s => Array.from(data.participants.order).flatMap((p): Trial[] => (cells.recording(s, p) >= 0 ? [[s, p]] : [])))
  const onRecording = (recording: number, pool: readonly Trial[]) => pool.filter(t => cells.recording(...t) === recording)

  const open = new Set(undescribed(cells))
  const unsaid = trials.filter(t => open.has(cells.recording(...t)))
  const study = media.coordinatesRecord(media.coordinatesAt(SHARED))?.coordinates
  if (study) out.push(`coordinates = ${study}`)
  const readings = Array.from({ length: media.coordinatesIds }, (_, id) => media.coordinatesRecord(id)).flatMap((r): [Coordinates, number][] => (r && r.recording !== SHARED ? [[r.coordinates, r.recording]] : []))
  for (const [text, recordings] of groupsOf(readings)) for (const words of linesOver(data, cells, recordings.flatMap(r => onRecording(r, unsaid)), unsaid)) out.push(`coordinates${words} = ${text}`)

  const rows = Array.from({ length: media.screenIds }, (_, id) => media.screenRecord(id)).filter(r => r !== null)
  for (const r of rows) if (r.stimulus === EVERY && r.recording === SHARED) out.push(`screen = ${screenText(r)}`)
  const statedOn = (t: Trial) => typedRows(media, cells.sourceStimulus(...t), cells.recording(...t)).stated
  // A recording's row under a stimulus's own is not read.
  const screens = trials.filter(t => cells.surface(...t)?.kind === 'screen' && !statedOn(t))
  for (const [text, recordings] of groupsOf(rows.filter(r => r.stimulus === EVERY && r.recording !== SHARED).map(r => [screenText(r), r.recording] as const))) {
    const of = recordings.flatMap(r => onRecording(r, screens))
    // Said of its stimuli, a screen replaces what the tracker recorded: such a recording is said for all its person's.
    const tracked = new Set(of.filter(t => cells.isTracked(...t)).map(t => t[1]))
    for (const words of linesOver(data, cells, of, screens.filter(t => !tracked.has(t[1]) || of.some(o => o[1] === t[1] && cells.recording(...o) === cells.recording(...t))))) out.push(`screen${words} = ${text}`)
  }
  // Gaze on a screen and gaze on the picture take different lines.
  const stated = (['screen', 'picture'] as const).flatMap(kind =>
    groupsOf(trials.flatMap((t): [string, Trial][] => {
      const row = cells.surface(...t)?.kind === kind ? statedOn(t) : null
      return row ? [[screenText(row), t]] : []
    }))
  )
  for (const [text, of] of stated) for (const { stimuli, people } of trialReaches(cells, of)) out.push(`screen${reachWords(stimuli?.map(s => item(data.stimuli, s)) ?? null, people?.map(p => item(data.participants, p)) ?? null)} = ${text}`)

  const placed = Array.from({ length: media.mappingIds }, (_, id) => media.mappingRecord(id)).flatMap((m): [string, string][] =>
    m && m.recording === SHARED && data.stimuli.partItem[m.stimulus] === m.stimulus ? [[placementText({ fit: m.fit, rect: m.fit === 'custom' ? { x: m.x, y: m.y, width: m.width, height: m.height } : null }), item(data.stimuli, m.stimulus)]] : []
  )
  for (const [text, names] of groupsOf(placed)) out.push(`placement${reachWords(names, null)} = ${text}`)
  return out
}
