/**
 * Which screen each picture, video or AOI file belongs to, by its name: a
 * stimulus's screen for everyone, or one participant's own on it. One rule
 * for import, a drop on a loaded study and Add files… on a stimulus page.
 * Pure: names in, targets and what needs a look out.
 *
 * - A name is read as tokens: the extension and "(AOIs)" taken off, split
 *   at every character that is not a letter or a digit, compared after NFC
 *   and case folding. A stimulus or participant is named when all its
 *   tokens stand in a row in the file's; the longest such run wins, so
 *   P1 never takes P14. A stimulus named after its file (`scene.jpg`) is
 *   read without that extension, and a file named exactly like a stimulus
 *   is its own before any run is counted.
 * - The stimulus is the one the file names, or the only one there is, or
 *   the one the files are added to.
 * - A file is a participant's own when it names a participant or says so
 *   itself (BeGaze scope Local); one that names only a stimulus is for
 *   everyone.
 * - Near names (P5 for P05) are offered, never applied, also on a file
 *   that names no participant outright. Two files claiming
 *   one screen are both shown and neither applied.
 */

import { nameKey } from '../parts/table'
import { stripMediaExtension } from '../media/stimulusMedia'

/** The kinds of file a screen takes. */
export type ScreenFileKind = 'picture' | 'video' | 'aoi'

export interface ScreenFile {
  name: string
  kind: ScreenFileKind
  /** What the file says of itself: its AOIs are one recording's own (true), everyone's (false), or it does not say (null). */
  own: boolean | null
}

/** The study's names: items with every name they go by (the displayed name and the names in the files). */
export interface StudyNames {
  stimuli: readonly { id: number; names: readonly string[] }[]
  participants: readonly { id: number; names: readonly string[] }[]
  /** Whether the participant has a recording on the stimulus. */
  recorded: (stimulus: number, participant: number) => boolean
}

/** A screen: the stimulus's for everyone (`participant` null), or one participant's own. */
export interface ScreenTarget {
  stimulus: number
  participant: number | null
}

/** Why a file needs a look, in the words of its row. */
export type NeedsLook =
  | { why: 'no-participant'; name: string }
  | { why: 'near'; name: string; near: ScreenTarget }
  | { why: 'not-recorded'; target: ScreenTarget }
  | { why: 'two-claims'; others: string[] }
  | { why: 'no-name' }
  | { why: 'no-stimulus' }
  | { why: 'not-played' }

export interface ScreenFileMatch {
  file: ScreenFile
  /** The screen it goes to; null while it needs a look. */
  target: ScreenTarget | null
  look: NeedsLook | null
  /** The screens a person may pick for it, the likeliest first. */
  options: ScreenTarget[]
}

/** Video containers the frame source has no reader for (it reads Matroska, WebM, AVI, MP4 and QuickTime, 3GP included). */
const NOT_PLAYED = new Set(['wmv', 'flv', 'mpg', 'mpeg', 'm2ts', 'mts'])

/** A file name as tokens: no extension, no "(AOIs)", split at non-alphanumerics, NFC, case folded. */
export function tokensOf(name: string): string[] {
  const base = name.replace(/\.[^.]*$/, '').replace(/\(\s*aois?\s*\)/gi, ' ')
  return base
    .normalize('NFC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(t => t !== '')
}

/** A study name as tokens: all of it, but a picture or video extension it ends with. */
export const nameTokens = (name: string): string[] => tokensOf(`${stripMediaExtension(name)}.x`)

/** The token count of the longest of `names` standing in a row in `tokens`; 0 for none. */
function namedRun(tokens: readonly string[], names: readonly string[]): number {
  let best = 0
  for (const name of names) {
    const want = nameTokens(name)
    if (want.length === 0 || want.length <= best) continue
    for (let i = 0; i + want.length <= tokens.length; i++) {
      if (want.every((t, k) => tokens[i + k] === t)) {
        best = want.length
        break
      }
    }
  }
  return best
}

/** The one item named longest in `tokens`, or null when none is, or two tie. */
function longest<T extends { id: number; names: readonly string[] }>(tokens: readonly string[], items: readonly T[]): T | null {
  let best: T | null = null
  let run = 0
  let tie = false
  for (const item of items) {
    const n = namedRun(tokens, item.names)
    if (n === 0) continue
    if (n > run) {
      best = item
      run = n
      tie = false
    } else if (n === run) tie = true
  }
  return tie ? null : best
}

/** A token as a code: letters and the number without leading zeros, so P5 and P05 read alike. */
const code = (token: string): string => token.replace(/(\D*)0*(\d+)$/u, '$1$2')
const isCode = (token: string): boolean => /\d/u.test(token)

/** The participant whose code a token of the file has, when none is named outright: P5 for P05. */
function nearParticipant(tokens: readonly string[], study: StudyNames): { name: string; id: number } | null {
  for (const token of tokens) {
    if (!isCode(token)) continue
    for (const p of study.participants) {
      for (const name of p.names) {
        const own = nameTokens(name)
        if (own.some(t => isCode(t) && code(t) === code(token))) return { name: token, id: p.id }
      }
    }
  }
  return null
}

const sameTarget = (a: ScreenTarget, b: ScreenTarget | null): boolean => b !== null && a.stimulus === b.stimulus && a.participant === b.participant

/** Matches each file to a screen. With `only`, every file is for that stimulus. */
export function matchScreenFiles(files: readonly ScreenFile[], study: StudyNames, only: number | null = null): ScreenFileMatch[] {
  const recordedOn = (stimulus: number) => study.participants.filter(p => study.recorded(stimulus, p.id))
  const out: ScreenFileMatch[] = files.map(file => {
    const tokens = tokensOf(file.name)
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    const exact = study.stimuli.find(s => s.names.some(n => nameKey(n) === nameKey(file.name)))
    const named = exact ?? longest(tokens, study.stimuli)
    const stimulus = only ?? named?.id ?? (study.stimuli.length === 1 ? study.stimuli[0].id : null)
    // The tokens left once the stimulus's name is read: where a participant's name may stand ("Ad 2" names no participant 2).
    const stimulusTokens = new Set(study.stimuli.find(s => s.id === stimulus)?.names.flatMap(nameTokens) ?? [])
    const rest = tokens.filter(t => !stimulusTokens.has(t))
    const participant = longest(rest, study.participants)
    const own = participant !== null || file.own === true
    const options = (s: number | null): ScreenTarget[] =>
      s === null
        ? own && participant
          ? study.stimuli.filter(x => study.recorded(x.id, participant.id)).map(x => ({ stimulus: x.id, participant: participant.id }))
          : study.stimuli.map(x => ({ stimulus: x.id, participant: null }))
        : own
          ? recordedOn(s).map(p => ({ stimulus: s, participant: p.id }))
          : [{ stimulus: s, participant: null }]
    const needs = (look: NeedsLook, first: ScreenTarget[] = []): ScreenFileMatch => {
      return { file, target: null, look, options: [...first, ...options(stimulus).filter(o => !first.some(f => sameTarget(f, o)))] }
    }
    if (file.kind === 'video' && NOT_PLAYED.has(ext)) return { file, target: null, look: { why: 'not-played' }, options: [] }
    if (stimulus === null) return needs({ why: 'no-stimulus' })
    // A near participant name (P5 for P05) makes it look like someone's own: offered, never applied.
    const near = participant === null && file.own !== false ? nearParticipant(rest, study) : null
    if (near && study.recorded(stimulus, near.id)) {
      const first = [{ stimulus, participant: near.id }]
      return { file, target: null, look: { why: 'near', name: near.name, near: first[0] }, options: [...first, ...recordedOn(stimulus).filter(p => p.id !== near.id).map(p => ({ stimulus, participant: p.id })), { stimulus, participant: null }] }
    }
    if (!own) {
      // Everyone's: it names the stimulus (or is added to it), and names no participant.
      if (file.own === false || only !== null || named || study.stimuli.length === 1) return { file, target: { stimulus, participant: null }, look: null, options: options(stimulus) }
      return needs({ why: 'no-name' })
    }
    if (participant === null) {
      const guess = rest.find(isCode)
      return guess ? needs({ why: 'no-participant', name: guess }) : needs({ why: 'no-name' })
    }
    const target = { stimulus, participant: participant.id }
    if (!study.recorded(stimulus, participant.id)) return needs({ why: 'not-recorded', target })
    return { file, target, look: null, options: options(stimulus) }
  })
  // Two files claiming one screen (a video and a picture count as one backdrop; an AOI file apart): neither applied.
  const claims = new Map<string, number[]>()
  out.forEach((m, i) => {
    if (!m.target) return
    const key = `${m.file.kind === 'aoi' ? 'a' : 'm'}:${m.target.stimulus}:${m.target.participant ?? 's'}`
    claims.set(key, [...(claims.get(key) ?? []), i])
  })
  for (const list of claims.values()) {
    if (list.length < 2) continue
    for (const i of list) {
      const m = out[i]
      out[i] = { ...m, target: null, look: { why: 'two-claims', others: list.filter(j => j !== i).map(j => out[j].file.name) }, options: m.target ? [m.target, ...m.options.filter(o => !sameTarget(o, m.target))] : m.options }
    }
  }
  return out
}
