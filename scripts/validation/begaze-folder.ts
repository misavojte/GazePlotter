// begaze-folder: GazePlotter's BeGaze experiment-folder import against BeGaze's own event export.
//
//   node scripts/validation/run.mjs begaze-folder <BeGaze experiment folder> <Event Statistics export> [--leave-out <list>]
//
// The export is BeGaze's Metrics Export of the experiment's events (Event
// Statistics, one row per event, tab-separated). The folder is loaded through
// GazePlotter's import, as the app loads it. Per participant and trial this
// compares the number of fixations, saccades and blinks of the imported eye
// and of left and right clicks; for every exported fixation its start and end
// (within 0.1 ms) and position (within 0.1 px); and whether the AOI BeGaze
// names for it is one GazePlotter finds it on, in trials where the export
// names AOIs. Trials are paired with
// GazePlotter's stimuli by name, else by their fixation times. Files named in
// the --leave-out list (one file name per line) are never opened. Only counts
// and differences are printed: no name, key or value.
// Exit code 0: counts and fixations agree; 1: differences; 2: not checked (the sentence says why).
import {
  argumentsOf,
  heading,
  line,
  loadStudy,
  readWhole,
  share,
  spread,
  stop,
  type Fixation,
  type Study,
} from './lib'

const USAGE =
  'Usage: node scripts/validation/run.mjs begaze-folder <BeGaze experiment folder> <Event Statistics export> [--leave-out <list of file names>]'
const TIME_MS = 0.1
const POSITION_PX = 0.1
const EYE_KINDS = ['Fixation', 'Saccade', 'Blink'] as const
const CLICKS = ['Left Click', 'Right Click'] as const
/** BeGaze's AOI Name for a fixation on no AOI: on the stimulus, or off it. */
const NO_AOI = new Set(['White Space', '-', ''])

interface Trial {
  participant: string
  trial: string
  stimulus: string
  counts: Map<string, number>
  fixations: (Fixation & { aoi: string })[]
}

/** The export's events by participant and trial, of `eye` for eye events. */
function readExport(text: string): {
  trials: Map<string, Trial>
  eyes: Set<string>
} {
  const lines = text.split(/\r?\n/)
  const header = lines[0].replace(/^﻿/, '').split('\t')
  const col = (name: string) => {
    const at = header.indexOf(name)
    if (at < 0)
      stop(
        `the export has no "${name}" column: export Event Statistics from BeGaze's Metrics Export with every column.`
      )
    return at
  }
  const c = {
    participant: col('Participant'),
    trial: col('Trial'),
    stimulus: col('Stimulus'),
    category: col('Category'),
    eye: col('Eye L/R'),
    start: col('Event Start Trial Time [ms]'),
    end: col('Event End Trial Time [ms]'),
    x: col('Fixation Position X [px]'),
    y: col('Fixation Position Y [px]'),
    aoi: col('AOI Name'),
  }
  const trials = new Map<string, Trial>()
  const eyes = new Set<string>()
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === '') continue
    const f = lines[i].split('\t')
    const category = f[c.category]
    const eyeEvent = (EYE_KINDS as readonly string[]).includes(category)
    if (!eyeEvent && !(CLICKS as readonly string[]).includes(category)) continue
    if (eyeEvent) eyes.add(f[c.eye])
    const key = `${f[c.participant]}\u0000${f[c.trial]}`
    const trial: Trial = trials.get(key) ?? {
      participant: f[c.participant],
      trial: f[c.trial],
      stimulus: f[c.stimulus],
      counts: new Map(),
      fixations: [],
    }
    trials.set(key, trial)
    const counted = eyeEvent ? `${category}\u0000${f[c.eye]}` : category
    trial.counts.set(counted, (trial.counts.get(counted) ?? 0) + 1)
    if (category === 'Fixation') {
      trial.fixations.push({
        start: Number(f[c.start]),
        end: Number(f[c.end]),
        x: Number(f[c.x]),
        y: Number(f[c.y]),
        aois: [],
        aoi: f[c.aoi] ?? '',
      })
    }
  }
  return { trials, eyes }
}

/** How many of `theirs` have a fixation of `ours` starting within TIME_MS. */
const startsShared = (
  theirs: readonly Fixation[],
  ours: readonly Fixation[]
): number =>
  theirs.reduce(
    (n, f) =>
      ours.some(g => Math.abs(g.start - f.start) <= TIME_MS) ? n + 1 : n,
    0
  )

// ── Run ──

const { paths, leaveOut } = await argumentsOf(USAGE, 2)
const [folder, exportPath] = paths
heading(
  'BeGaze experiment folder import: GazePlotter against BeGaze Event Statistics export'
)
const { trials, eyes } = readExport(
  new TextDecoder().decode(await readWhole(exportPath))
)
const eyeName = [...eyes].find(e => e === 'Left' || e === 'Right')
if (!eyeName)
  stop(
    'the export holds no fixation, saccade or blink of the left or right eye.'
  )
if (eyes.size > 1)
  stop(
    'the export holds events of both eyes; export one eye, the one GazePlotter imports.'
  )
// The import asks which eye when the folder holds both; it takes the export's.
const study: Study = await loadStudy(folder, leaveOut, {
  'begaze-eye': eyeName.toLowerCase(),
})
line('Eye', `${eyeName.toLowerCase()} (the export's)`)
if (leaveOut.size > 0) line('Files left unopened', leaveOut.size)

// Trials paired with GazePlotter's (participant, stimulus) cells.
const cellOf = new Map<Trial, [number, number]>()
const used = new Set<string>()
let byName = 0
const byParticipant = new Map<number, Trial[]>()
let unknownParticipant = 0
for (const trial of trials.values()) {
  const p = study.participantByName.get(trial.participant)
  if (p === undefined) {
    unknownParticipant++
    continue
  }
  const s =
    study.stimulusByName.get(trial.stimulus) ??
    study.stimulusByName.get(trial.trial)
  if (s !== undefined && !used.has(`${s} ${p}`) && study.interval(s, p)) {
    cellOf.set(trial, [s, p])
    used.add(`${s} ${p}`)
    byName++
  } else byParticipant.set(p, [...(byParticipant.get(p) ?? []), trial])
}
for (const [p, list] of byParticipant) {
  const scores: { trial: Trial; s: number; score: number }[] = []
  for (const trial of list) {
    for (const s of study.stimulusByName.values()) {
      if (used.has(`${s} ${p}`)) continue
      const score = startsShared(trial.fixations, study.fixations(s, p))
      if (score > 0) scores.push({ trial, s, score })
    }
  }
  for (const { trial, s } of scores.sort((a, b) => b.score - a.score)) {
    if (cellOf.has(trial) || used.has(`${s} ${p}`)) continue
    cellOf.set(trial, [s, p])
    used.add(`${s} ${p}`)
  }
}
line(
  'Participants',
  `${new Set([...trials.values()].map(t => t.participant)).size} in the export, ${study.participantByName.size} in the import`
)
line(
  'Trials paired',
  `${share(cellOf.size, trials.size)}: ${byName} by name, ${cellOf.size - byName} by fixation times`
)
if (unknownParticipant > 0)
  line('Trials of a participant the import does not have', unknownParticipant)
if (cellOf.size === 0)
  stop('no trial of the export could be paired with the import.')

const totals = new Map<
  string,
  { exported: number; imported: number; trialsSame: number; trials: number }
>()
const add = (name: string, exported: number, imported: number) => {
  const t = totals.get(name) ?? {
    exported: 0,
    imported: 0,
    trialsSame: 0,
    trials: 0,
  }
  t.exported += exported
  t.imported += imported
  t.trials++
  if (exported === imported) t.trialsSame++
  totals.set(name, t)
}
const f = {
  exported: 0,
  matched: 0,
  samePosition: 0,
  on: 0,
  onSame: 0,
  off: 0,
  offSame: 0,
  notJudged: 0,
}
const timeMs: number[] = []
const positionPx: number[] = []
const aoiStimuli = new Set<number>()
for (const [trial, [s, p]] of cellOf) {
  const rows = study.rowCounts(s, p)
  const events = study.eventCounts(s, p)
  for (const kind of EYE_KINDS)
    add(
      kind,
      trial.counts.get(`${kind}\u0000${eyeName}`) ?? 0,
      rows.get(kind) ?? 0
    )
  for (const click of CLICKS)
    add(click, trial.counts.get(click) ?? 0, events.get(click) ?? 0)
  const ours = study.fixations(s, p)
  const hasAois = study.hits.slotsOn(s).length > 0
  if (hasAois) aoiStimuli.add(s)
  // Whether BeGaze's export judged AOIs in this trial: it names one for some fixation.
  const judged = trial.fixations.some(x => !NO_AOI.has(x.aoi))
  let j = 0
  for (const theirs of trial.fixations.sort((a, b) => a.start - b.start)) {
    f.exported++
    while (j < ours.length && ours[j].start < theirs.start - TIME_MS) j++
    const g =
      j < ours.length &&
      Math.abs(ours[j].start - theirs.start) <= TIME_MS &&
      Math.abs(ours[j].end - theirs.end) <= TIME_MS
        ? ours[j]
        : null
    if (!g) continue
    f.matched++
    timeMs.push(
      Math.max(Math.abs(g.start - theirs.start), Math.abs(g.end - theirs.end))
    )
    const d = Math.max(Math.abs(g.x - theirs.x), Math.abs(g.y - theirs.y))
    positionPx.push(d)
    if (d <= POSITION_PX) f.samePosition++
    if (!hasAois) continue
    if (!judged) f.notJudged++
    else if (theirs.aoi === '-') {
      f.off++
      if (g.aois.length === 0) f.offSame++
    } else {
      f.on++
      if (
        NO_AOI.has(theirs.aoi)
          ? g.aois.length === 0
          : g.aois.includes(theirs.aoi)
      )
        f.onSame++
    }
  }
}

for (const [name, t] of totals) {
  line(
    `${name}s`,
    `export ${t.exported.toLocaleString('en-US')}, import ${t.imported.toLocaleString('en-US')}; same count in ${share(t.trialsSame, t.trials)} trials`
  )
}
line(
  'Exported fixations found in the import (start and end within 0.1 ms)',
  share(f.matched, f.exported)
)
line('Start and end difference, ms', spread(timeMs))
line('of these, position within 0.1 px', share(f.samePosition, f.matched))
line('Position difference, px', spread(positionPx))
if (aoiStimuli.size > 0) {
  line('Stimuli with AOIs', aoiStimuli.size)
  line(
    'Fixations BeGaze puts on the stimulus, its AOI one GazePlotter finds (or both none)',
    share(f.onSame, f.on)
  )
  line(
    'Fixations BeGaze puts off the stimulus, GazePlotter on no AOI',
    share(f.offSame, f.off)
  )
  line(
    'Fixations in trials where the export names no AOI at all, not compared',
    f.notJudged
  )
}
const agree =
  [...totals.values()].every(t => t.trialsSame === t.trials) &&
  f.matched === f.exported &&
  f.samePosition === f.matched
process.stdout.write(
  agree
    ? 'Result: event counts and fixations agree; AOIs as above.\n'
    : 'Result: differences found.\n'
)
process.exit(agree ? 0 : 1)
