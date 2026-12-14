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

/** "A", "A and B", "A, B and C". */
export function andList(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Whether `name` holds `find`, ignoring case: what Find narrows a list by. */
export function matches(name: string, find: string): boolean {
  return find.length > 0 && name.toLowerCase().includes(find.toLowerCase())
}

/**
 * The one matching rule of Rename or join by name: a whole name, case
 * ignored, where `*` stands for any text. No regular expressions are typed;
 * null for an empty pattern.
 */
export function namePattern(find: string): RegExp | null {
  const text = find.trim()
  if (text === '') return null
  return new RegExp(`^${text.split('*').map(escape).join('(.*)')}$`, 'i')
}

/**
 * `name` as it reads after the change, or null when the pattern does not
 * match it. A `*` in `to` repeats the text the n-th `*` of the pattern
 * matched ("Price *" to "Cost *": "Price A" becomes "Cost A"); spaces are
 * collapsed and trimmed.
 */
export function applyPattern(name: string, find: string, to: string): string | null {
  const pattern = namePattern(find)
  if (!pattern) return null
  const found = pattern.exec(name)
  if (!found) return null
  let star = 0
  const out = to.replace(/\*/g, () => found[++star] ?? found[found.length - 1] ?? '')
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
