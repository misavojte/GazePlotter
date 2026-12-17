import { AOI_PALETTE } from '$lib/color/palettes'

/**
 * Words and numbers as every library shows them: no-break-spaced
 * thousands, times as m:ss.mmm, plurals,
 * the name pattern of Rename or join by name, and the study-wide default
 * colour of a new AOI.
 */

/** 1204 -> "1 204" (a no-break space between thousands). */
export function count(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

/** 7 120 000 µs -> "0:07.120"; 5 000 000 µs -> "0:05.000". One format, always to the millisecond, for the ruler, the time field, the status and every label, so times side by side line up. */
export function clock(us: number): string {
  const ms = Math.max(0, Math.round(us / 1000))
  const m = Math.floor(ms / 60000)
  const s = Math.floor((ms % 60000) / 1000)
  const rest = ms % 1000
  return `${m}:${String(s).padStart(2, '0')}.${String(rest).padStart(3, '0')}`
}

/** 20 000 µs -> "20 ms", 16 667 µs -> "16.667 ms": a duration to the microsecond. */
export function msText(us: number): string {
  return `${+(us / 1000).toFixed(3)} ms`
}

/** 531 -> "53.1", 300 -> "30": millimetres as centimetres. */
export const cm = (mm: number): string => String(+(mm / 10).toFixed(1))

/** 24.5 as "24.5", -3 with a true minus. */
export const numberText = (x: number): string => String(Number(x.toPrecision(12))).replace('-', '−')

export const extent = (numbers: readonly number[]): [number, number] => numbers.reduce(([lo, hi], x) => [Math.min(lo, x), Math.max(hi, x)], [Infinity, -Infinity])

/** The lowest and the highest of `numbers`: "19 to 40". */
export function rangeText(numbers: readonly number[]): string {
  if (numbers.length === 0) return ''
  const [lo, hi] = extent(numbers)
  return lo === hi ? numberText(lo) : `${numberText(lo)} to ${numberText(hi)}`
}

export function plural(n: number, one: string, many: string): string {
  return `${count(n)} ${n === 1 ? one : many}`
}

/** The verb after a count, agreeing with it: "1 fixation leaves", "2 fixations leave". */
export function agree(n: number, one: string, many: string): string {
  return n === 1 ? one : many
}

/** "1 stimulus", "29 stimuli". */
export function stimuliWord(n: number): string {
  return plural(n, 'stimulus', 'stimuli')
}

export function fixationsWord(n: number): string {
  return plural(n, 'fixation', 'fixations')
}

/** "A", "A and B", "A, B and C"; past `most` names the first of them and how many more: "A, B and 3 more". */
export function andList(names: readonly string[], most = Infinity): string {
  if (names.length > most) return `${names.slice(0, most).join(', ')} and ${count(names.length - most)} more`
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Whether `name` holds `find`, ignoring case: what Find narrows a list by. */
export function matches(name: string, find: string): boolean {
  return find.length > 0 && name.toLowerCase().includes(find.toLowerCase())
}

/** A gap of a name pattern: `*` any text (the shortest that fits), `#` a whole number. */
export type PatternGap = 'text' | 'number'

/** One piece of a pattern, read left to right: fixed text, or a gap by its number from 1. */
export type PatternPiece = { text: string } | { gap: number }

/**
 * A pattern of Rename several, read: glob-style wildcards, not regular
 * expressions. `*` is any text or none, the shortest that fits, so a name
 * splits at the first occurrence of what follows; `#` is a number, all its
 * digits; `\*` and `\#` (any character after `\`) are the character itself.
 * The whole name is matched, case ignored.
 */
export interface NamePattern {
  pieces: readonly PatternPiece[]
  gaps: readonly PatternGap[]
  regex: RegExp
}

/** What one name gives a pattern: what each gap caught, and where in the name (start, end). */
export interface PatternRead {
  caught: readonly string[]
  at: readonly (readonly [number, number])[]
}

/** Splits typed text into fixed text and signs; `sign` gives the length of the sign starting at `c` (0: not a sign). */
function pieces(typed: string, sign: (c: string, next: string) => number): ({ text: string } | { sign: string })[] {
  const out: ({ text: string } | { sign: string })[] = []
  let text = ''
  for (let i = 0; i < typed.length; i++) {
    const c = typed[i]
    if (c === '\\' && i + 1 < typed.length) {
      text += typed[++i]
      continue
    }
    const length = sign(c, typed.slice(i + 1))
    if (length === 0) {
      text += c
      continue
    }
    if (text) out.push({ text })
    text = ''
    out.push({ sign: typed.slice(i, i + length) })
    i += length - 1
  }
  if (text) out.push({ text })
  return out
}

/** The pattern of Names like, read; null for an empty one. */
export function namePattern(find: string): NamePattern | null {
  const typed = find.trim()
  if (typed === '') return null
  const gaps: PatternGap[] = []
  const read: PatternPiece[] = pieces(typed, c => (c === '*' || c === '#' ? 1 : 0)).map(p => {
    if ('text' in p) return p
    gaps.push(p.sign === '#' ? 'number' : 'text')
    return { gap: gaps.length }
  })
  const source = read.map(p => ('text' in p ? escape(p.text) : gaps[p.gap - 1] === 'number' ? '(\\d+)' : '(.*?)')).join('')
  return { pieces: read, gaps, regex: new RegExp(`^${source}$`, 'di') }
}

/** What `name` gives the pattern, or null when it does not match. */
export function readName(pattern: NamePattern, name: string): PatternRead | null {
  const found = pattern.regex.exec(name)
  if (!found) return null
  return {
    caught: pattern.gaps.map((_, i) => found[i + 1] ?? ''),
    at: pattern.gaps.map((_, i) => found.indices?.[i + 1] ?? [0, 0]),
  }
}

/**
 * The new name of Change to, read against a pattern with `gaps` gaps:
 * `$1`, `$2` are what those gaps caught (to reorder or repeat); a plain `*`
 * or `#` takes the gaps in order, so "Price *" to "Cost *" turns "Price A"
 * into "Cost A". `problem` names a reference to a gap the pattern lacks.
 */
export function newNamePattern(to: string, gaps: number): { pieces: PatternPiece[]; problem: string | null } {
  let next = 0
  let problem: string | null = null
  const read = pieces(to, (c, rest) => (c === '*' || c === '#' ? 1 : c === '$' ? 1 + (/^\d+/.exec(rest)?.[0].length ?? -1) : 0)).map(
    (p): PatternPiece => {
      if ('text' in p) return p
      const gap = p.sign.startsWith('$') ? Number(p.sign.slice(1)) : ++next
      if ((gap < 1 || gap > gaps) && problem === null) {
        problem = p.sign.startsWith('$')
          ? `Change to uses ${p.sign}, but Names like has ${plural(gaps, 'gap', 'gaps')}.`
          : `Change to has more gaps than Names like.`
      }
      return { gap }
    }
  )
  return { pieces: read, problem }
}

/**
 * `name` as it reads after the change, or null when the pattern does not
 * match it or Change to refers to a gap it lacks. Spaces are collapsed and
 * trimmed.
 */
export function applyPattern(name: string, find: string, to: string): string | null {
  const pattern = namePattern(find)
  if (!pattern) return null
  const read = readName(pattern, name)
  if (!read) return null
  const built = newNamePattern(to, pattern.gaps.length)
  if (built.problem !== null) return null
  const out = built.pieces.map(p => ('text' in p ? p.text : (read.caught[p.gap - 1] ?? ''))).join('')
  return out.replace(/\s+/g, ' ').trim()
}

/**
 * The colour a new AOI takes (colour is a study-wide encoding): the first
 * palette colour no AOI in the study uses; when all are used, the least
 * used one, earliest in palette order.
 */
export function defaultColor(used: readonly string[]): string {
  const uses = new Map<string, number>()
  for (const color of used) uses.set(color.toLowerCase(), (uses.get(color.toLowerCase()) ?? 0) + 1)
  let best = AOI_PALETTE[0].color
  let least = Infinity
  for (const { color } of AOI_PALETTE) {
    const n = uses.get(color.toLowerCase()) ?? 0
    if (n < least) {
      least = n
      best = color
    }
  }
  return best
}

/**
 * What a stimulus's media is, in one Secondary line: "Picture, 1126 by
 * 1080", "Video, 0:42.120" (its size while its length is unknown), or "No
 * picture or video".
 */
export function mediaLine(media: { kind: 'image' | 'video' | null; width: number; height: number; lengthUs: number } | null): string {
  if (media === null || media.kind === null) return 'No picture or video'
  const size = `${media.width} by ${media.height}`
  if (media.kind === 'image') return `Picture, ${size}`
  const us = media.lengthUs
  return us > 0 ? `Video, ${clock(us)}` : `Video, ${size}`
}

/**
 * The media an Undo label names, by the files' kinds: "picture", "videos",
 * "pictures and videos" ("Attach video", "Remove picture"). A still file is
 * a picture everywhere in the UI; "picture or video" names the choice
 * before a file is picked.
 */
export function mediaWord(kinds: readonly ('image' | 'video')[]): string {
  const videos = kinds.filter(k => k === 'video').length
  const pictures = kinds.length - videos
  if (videos > 0 && pictures > 0) return 'pictures and videos'
  if (videos > 0) return videos === 1 ? 'video' : 'videos'
  return pictures > 1 ? 'pictures' : 'picture'
}
