/**
 * Capabilities: facts of the workspace data that a plot, metric, export or
 * classification needs before it can answer. Each is one bit with one plain
 * meaning, derived from the data (the evidence, the event imports, the
 * media) and never saved. A requirement is a list of keys, all needed,
 * compiled once to a mask. Bits are `1 << index` in registry order.
 *
 * Every word about a capability comes from here: the UI, `inspect`, `help
 * capabilities` and the docs table. A remedy that imports data is generated
 * from the formats that bring the key (`remedyOf` beside the format registry).
 */

export interface CapabilityRemedy {
  /** One way to get it in the app, as a sentence. */
  text: string
  /** Shown only when the study has this key: a way out that cannot work is no way out. */
  needs?: CapabilityKey
}

export interface CapabilityDef {
  key: CapabilityKey
  /** `recording`: a fact of a whole recording; `trial`: of one recording on one stimulus. */
  scope: 'trial' | 'recording'
  /** Noun phrase without article: "Needs {what}", "no {what}". */
  what: string
  /** Plain fact, one sentence: docs, help, inspect and tooltips read the same text. */
  meaning: string
  /** The way to get it in the app, written here; null when importing from the formats that bring it is the way, or nothing in the app can supply it. */
  remedy: CapabilityRemedy | null
}

const DEFS = [
  {
    key: 'eyeMovements',
    scope: 'recording',
    what: 'eye movements',
    meaning: 'The recording has eye movements, from its files or classified in GazePlotter.',
    remedy: { text: 'Classify eye movements on the Classification page.', needs: 'gazeSamples' },
  },
  {
    key: 'gazePositions',
    scope: 'recording',
    what: 'gaze positions',
    meaning: "The recording's eye movements have positions on the stimulus.",
    remedy: null,
  },
  {
    key: 'events',
    scope: 'recording',
    what: 'events',
    meaning: 'The recording was imported with events, such as key presses or markers.',
    remedy: { text: 'Import the event files in Prepare, Events.' },
  },
  {
    key: 'gazeSamples',
    scope: 'recording',
    what: 'gaze samples',
    meaning: 'The recording has raw gaze samples.',
    remedy: null,
  },
  {
    key: 'visualAngle',
    scope: 'trial',
    what: 'visual angle',
    meaning: "The size of the screen, or of the real picture the gaze was mapped onto, is known in pixels and millimetres, and so is the eye's place: its position at every sample, or a typed viewing distance with the eye taken to sit before the centre. Angles can be measured.",
    remedy: { text: "Type the screen's size and the viewing distance in Prepare, Stimuli, or say them with a screen operation. Or import the recordings again from a Tobii Pro Lab project, or Tobii Pro Lab exports with each eye's position and gaze point in millimetres, and the recording resolution.", needs: 'gazePositions' },
  },
  {
    key: 'stimulusSize',
    scope: 'trial',
    what: 'known stimulus size',
    meaning: 'The stimulus has a known size, so fixations outside it can be counted.',
    remedy: { text: 'Set the picture or video in Prepare, Media.' },
  },
] as const

export type CapabilityKey = (typeof DEFS)[number]['key']

/** Every capability, in registry order: a key's bit is `1 << ` its index. */
export const CAPABILITIES: readonly CapabilityDef[] = DEFS

/** What a consumer needs: every key listed. */
export type Requirement = readonly CapabilityKey[]

/** The bit of one key. */
export const bitOf = (key: CapabilityKey): number => 1 << CAPABILITIES.findIndex(c => c.key === key)

/** The registry entry of a key. */
export function capability(key: CapabilityKey): CapabilityDef {
  const def = CAPABILITIES.find(c => c.key === key)
  if (!def) throw new Error(`No capability ${key}`)
  return def
}

/** The mask of a requirement: the OR of its keys' bits. */
export const maskOf = (keys: Requirement): number => keys.reduce((mask, key) => mask | bitOf(key), 0)

/** Whether `bits` hold every bit of `mask`. */
export const meets = (bits: number, mask: number): boolean => (bits & mask) === mask

/** The first capability of `mask` that `bits` lack, in registry order; null when they meet it. */
export function lacking(bits: number, mask: number): CapabilityDef | null {
  const missing = mask & ~bits
  return missing === 0 ? null : CAPABILITIES[31 - Math.clz32(missing & -missing)]
}

/** The keys whose bits are set. */
export const keysOf = (bits: number): CapabilityKey[] => CAPABILITIES.filter((c, i) => (bits & (1 << i)) !== 0).map(c => c.key)

export const needsWords = (c: CapabilityDef): string => `Needs ${c.what}`

/** One capability as the study has it: how many units have it, who lacks it, and the way to get it when that can work now. */
export interface CapabilityCount {
  key: CapabilityKey
  scope: 'trial' | 'recording'
  meaning: string
  /** The remedy when some unit lacks the key and its `needs` key is in the study; else null. */
  remedy: string | null
  trials: number
  recordings: number
  /** Absent when every unit has it. Recording names; for trial keys, a stimulus's name where nobody on it has the key. */
  lacking?: string[]
}

/** What the study's data can feed, for `inspect`, help and tooltips. Derived, never saved. */
export interface CapabilitiesDocument {
  /** Totals. trials: held by a recording; notRecorded: participants x stimuli held by none; withoutFixation: trials held with no fixation. */
  of: { participants: number; stimuli: number; recordings: number; trials: number; notRecorded: number; withoutFixation: number }
  keys: CapabilityCount[]
}
