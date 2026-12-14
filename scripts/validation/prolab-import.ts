// prolab-import: GazePlotter's Pro Lab project import against Pro Lab's own TSV export of it.
//
//   node scripts/validation/run.mjs prolab-import <Pro Lab project folder> <export>
//
// <export> is the project's data export from Pro Lab (TSV), or a GazePlotter
// study made from it. Both are loaded through GazePlotter's import, as the app
// loads them; the project's fixations come from GazePlotter's I-VT with the
// project's gaze filter, the export's are Pro Lab's as exported. Per stimulus
// and participant this compares the stimulus interval, every exported fixation
// (start and end within 1 ms, position to the whole pixel the export rounds
// to) and the AOIs. Stimuli and participants are paired by name, and where
// the export renamed them, by the fixation times their cells share. Only counts and
// differences are printed: no name, key or sample value.
// Exit code 0: full agreement; 1: differences; 2: not checked (the sentence says why).
import {
  argumentsOf,
  checkProlabProject,
  heading,
  line,
  loadStudy,
  prolabVersion,
  share,
  spread,
  stop,
  type Fixation,
  type Study,
} from './lib'

const USAGE =
  'Usage: node scripts/validation/run.mjs prolab-import <Pro Lab project folder> <TSV export, or a GazePlotter study made from it>'
/** Fixation times agree within this, ms. */
const TIME_MS = 1

/** The fixation of `list` with start and end within TIME_MS of `f` once `offset` ms is taken off, if any. */
const partner = (
  list: readonly Fixation[],
  f: Fixation,
  offset: number
): Fixation | undefined =>
  list.find(
    g =>
      Math.abs(g.start - offset - f.start) <= TIME_MS &&
      Math.abs(g.end - offset - f.end) <= TIME_MS
  )

/** Stimulus starts further apart than this are not looked for, ms. */
const MAX_OFFSET_MS = 100

/**
 * How far the project's cell clock is from the export's, ms: where the two
 * place the stimulus start differs, and every fixation time with it. Found as
 * the shift most fixations of equal duration agree on (the median of their
 * start differences); 0 without such fixations.
 */
function offsetOf(
  theirs: readonly Fixation[],
  ours: readonly Fixation[]
): number {
  const votes = new Map<number, number[]>()
  for (const f of theirs) {
    for (const g of ours) {
      const d = g.start - f.start
      if (
        Math.abs(d) > MAX_OFFSET_MS ||
        Math.abs(g.end - g.start - (f.end - f.start)) > TIME_MS
      )
        continue
      const bin = Math.round(d)
      votes.set(bin, [...(votes.get(bin) ?? []), d])
    }
  }
  let best: number[] = []
  for (const bin of votes.keys()) {
    const near = [
      ...(votes.get(bin - 1) ?? []),
      ...(votes.get(bin) ?? []),
      ...(votes.get(bin + 1) ?? []),
    ]
    if (near.length > best.length) best = near
  }
  if (best.length === 0) return 0
  best.sort((a, b) => a - b)
  return best[best.length >> 1]
}

// ── Run ──

const { paths } = await argumentsOf(USAGE, 2)
const [projectPath, exportPath] = paths
heading('Pro Lab project import: GazePlotter against Pro Lab TSV export')
const info = await checkProlabProject(projectPath)
line('Pro Lab', prolabVersion(info))

const project = await loadStudy(projectPath)
const exported = await loadStudy(exportPath)

/** Pairs export items with project items of the same name, one to one. */
function byName(
  e: Map<string, number>,
  p: Map<string, number>
): Map<number, number> {
  const out = new Map<number, number>()
  for (const [name, item] of e) {
    const other = p.get(name)
    if (other !== undefined) out.set(item, other)
  }
  return out
}

/** How many of `a`'s fixations have a partner in `b`, once the cell clocks are aligned. */
function shared(a: readonly Fixation[], b: readonly Fixation[]): number {
  const offset = offsetOf(a, b)
  return a.reduce((n, f) => (partner(b, f, offset) ? n + 1 : n), 0)
}

// Stimuli and participants by name; the export's renamed ones by the fixation times their cells share with the project's.
const stimulusPairs = byName(exported.stimulusByName, project.stimulusByName)
const participantPairs = byName(
  exported.participantByName,
  project.participantByName
)
const named = {
  stimuli: stimulusPairs.size,
  participants: participantPairs.size,
}
const unpaired = (pairs: Map<number, number>, all: Map<string, number>) =>
  [...all.values()].filter(v => ![...pairs.values()].includes(v))
const stimulusVotes = new Map<string, number>()
const participantVotes = new Map<string, number>()
const vote = (votes: Map<string, number>, e: number, p: number, n: number) =>
  votes.set(`${e} ${p}`, (votes.get(`${e} ${p}`) ?? 0) + n)
if (
  named.stimuli < exported.stimulusByName.size ||
  named.participants < exported.participantByName.size
) {
  const freeStimuli = unpaired(stimulusPairs, project.stimulusByName)
  const freeParticipants = unpaired(participantPairs, project.participantByName)
  for (const se of exported.stimulusByName.values()) {
    for (const pe of exported.participantByName.values()) {
      if (stimulusPairs.has(se) && participantPairs.has(pe)) continue
      const theirs = exported.fixations(se, pe)
      if (theirs.length === 0) continue
      const ps = stimulusPairs.get(se)
      const pp = participantPairs.get(pe)
      let best = { score: 0, sp: -1, pp: -1 }
      for (const sp of ps === undefined ? freeStimuli : [ps]) {
        for (const pq of pp === undefined ? freeParticipants : [pp]) {
          const score = shared(theirs, project.fixations(sp, pq))
          if (score > best.score) best = { score, sp, pp: pq }
        }
      }
      if (best.score === 0) continue
      if (ps === undefined) vote(stimulusVotes, se, best.sp, best.score)
      if (pp === undefined) vote(participantVotes, pe, best.pp, best.score)
    }
  }
}
/** The votes taken one to one, the strongest first. */
function settle(votes: Map<string, number>, pairs: Map<number, number>): void {
  const used = new Set(pairs.values())
  for (const [key] of [...votes].sort((a, b) => b[1] - a[1])) {
    const [e, p] = key.split(' ').map(Number)
    if (pairs.has(e) || used.has(p)) continue
    pairs.set(e, p)
    used.add(p)
  }
}
settle(stimulusVotes, stimulusPairs)
settle(participantVotes, participantPairs)
const stimuli = [...stimulusPairs]
const pairs = participantPairs
line(
  'Stimuli',
  `${stimuli.length} of the export's ${exported.stimulusByName.size} paired: ${named.stimuli} by name, ${stimuli.length - named.stimuli} by fixation times (renamed in the export); the project has ${project.stimulusByName.size}`
)
line(
  'Participants',
  `${pairs.size} of the export's ${exported.participantByName.size} paired: ${named.participants} by name, ${pairs.size - named.participants} by fixation times (renamed in the export)`
)
if (stimuli.length === 0 || pairs.size === 0)
  stop(
    'no stimulus or participant of the export could be paired with the project by name or by fixation times.'
  )

// AOIs per stimulus, by name: hits are compared on the names both sides have.
const aoiNames = (x: Study, s: number): Set<string> =>
  new Set(Array.from(x.hits.slotsOn(s), slot => x.data.aois.list[slot].name))
const commonAois = new Map<number, Set<string>>()
const aoi = { stimuli: 0, sameNames: 0, exported: 0, imported: 0, common: 0 }
for (const [se, sp] of stimuli) {
  const a = aoiNames(exported, se)
  const b = aoiNames(project, sp)
  const common = new Set([...a].filter(n => b.has(n)))
  commonAois.set(se, common)
  if (a.size === 0 && b.size === 0) continue
  aoi.stimuli++
  aoi.exported += a.size
  aoi.imported += b.size
  aoi.common += common.size
  if (common.size === a.size && common.size === b.size) aoi.sameNames++
}

const t = {
  cells: 0,
  emptyCells: 0,
  intervals: 0,
  intervalsWithin: 0,
  fixations: 0,
  matched: 0,
  samePixel: 0,
  aoiCompared: 0,
  aoiSame: 0,
  edgeCut: 0,
  otherMissing: 0,
  projectFixations: 0,
}
const durationMs: number[] = []
const startMs: number[] = []
const positionPx: number[] = []
for (const [se, sp] of stimuli) {
  for (const [pe, pp] of pairs) {
    const a = exported.interval(se, pe)
    const b = project.interval(sp, pp)
    if (!a || !b) {
      if (a || b) t.emptyCells++
      continue
    }
    t.cells++
    t.intervals++
    const d = Math.abs(a.endUs - a.startUs - (b.endUs - b.startUs)) / 1000
    durationMs.push(d)
    if (d <= TIME_MS) t.intervalsWithin++
    const theirs = exported.fixations(se, pe)
    const ours = project.fixations(sp, pp)
    const offset = offsetOf(theirs, ours)
    startMs.push(Math.abs(offset))
    t.projectFixations += ours.length
    theirs.forEach((f, i) => {
      t.fixations++
      const g = partner(ours, f, offset)
      if (!g) {
        // The first or last fixation, cut at the stimulus start or end in the export: its other end agrees.
        const atEdge =
          (i === 0 || i === theirs.length - 1) &&
          ours.some(
            o =>
              o.start - offset < f.end &&
              o.end - offset > f.start &&
              (i === 0
                ? Math.abs(o.end - offset - f.end) <= TIME_MS
                : Math.abs(o.start - offset - f.start) <= TIME_MS)
          )
        if (atEdge) t.edgeCut++
        else t.otherMissing++
        return
      }
      t.matched++
      positionPx.push(Math.hypot(g.x - f.x, g.y - f.y))
      if (Math.abs(g.x - f.x) <= 0.5 && Math.abs(g.y - f.y) <= 0.5)
        t.samePixel++
      const common = commonAois.get(se) ?? new Set<string>()
      const fa = f.aois.filter(n => common.has(n)).join('\n')
      const ga = g.aois.filter(n => common.has(n)).join('\n')
      if (fa !== '' || ga !== '') {
        t.aoiCompared++
        if (fa === ga) t.aoiSame++
      }
    })
  }
}

line('Stimulus and participant cells compared', t.cells)
if (t.emptyCells > 0)
  line('Cells with a stimulus interval on one side only', t.emptyCells)
line(
  'Stimulus start difference (the shift aligning the fixations), ms',
  spread(startMs)
)
line(
  'Stimulus interval length within 1 ms',
  share(t.intervalsWithin, t.intervals)
)
line('Stimulus interval length difference, ms', spread(durationMs))
line(
  "Export's fixations found in the import (start and end within 1 ms after that shift)",
  share(t.matched, t.fixations)
)
line(
  'of these, at the whole pixel the export gives',
  share(t.samePixel, t.matched)
)
line('Fixation position difference, px', spread(positionPx))
line(
  'Not found: first or last of a cell, cut at the stimulus start or end, the other end agreeing',
  t.edgeCut
)
line('Not found: other', t.otherMissing)
line(
  "Import's fixations in these cells",
  `${t.projectFixations.toLocaleString('en-US')} (export ${t.fixations.toLocaleString('en-US')})`
)
line(
  'AOIs',
  `${aoi.exported} in the export, ${aoi.imported} in the import, ${aoi.common} by the same name on the same stimulus; same names on ${share(aoi.sameNames, aoi.stimuli)} stimuli with AOIs`
)
if (aoi.common === 0)
  line(
    'AOI hits',
    'not compared: no AOI name is on both sides (the export renamed or left out its AOIs)'
  )
else
  line(
    'Matched fixations on an AOI of both sides, same AOIs hit',
    share(t.aoiSame, t.aoiCompared)
  )
const agree =
  t.otherMissing === 0 &&
  t.samePixel === t.matched &&
  t.aoiSame === t.aoiCompared &&
  t.emptyCells === 0
process.stdout.write(
  agree
    ? 'Result: every exported fixation agrees, apart from those the export cuts at a stimulus start or end; stimulus intervals as above.\n'
    : 'Result: differences found.\n'
)
process.exit(agree ? 0 : 1)
