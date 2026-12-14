import { refuse } from '../lib/refuse'
import { readSegmentation, type BeGazeSegmentation } from './segments'
import type { RangeSource } from '$lib/media/demux/types'
import { SqliteReader, sqliteInt, sqliteIntOrNull, sqliteRealOrNull, sqliteText, sqliteTextOrNull, type SqliteValue } from '../lib/sqlite/sqlite'

/**
 * A BeGaze experiment folder's index, `experiment.sql`, read into a study:
 * participants by subject name, stimuli by kind with their files, and trials
 * with their start, duration, files and, for custom trials, the source they
 * were cut from. Participant properties (Subjects.PropertyValues,
 * SubjectsExtra, Experiments.PropertyNames) and run file paths are never
 * decoded: they hold personal data and GazePlotter has no use for them.
 * Webcam stimuli are left out, so their files never reach a reader.
 *
 * Extra tables (`<Table>Extra`: IDX, ID, Type, I1, I2, D1, D2, T1, T2) hold
 * values by type; the ones read here:
 * - StimuliiExtra 2 T1: the Experiment Center stimulus GUID a screen recording belongs to;
 *   500 I1 frame count, D1 seconds; 510 T1 the frame table file; 420 T1 a representative picture file.
 * - TrialsExtra 400 T1: the trial's label in Experiment Center; 600 I1: its duration, µs.
 * - RunsExtra 300 T1: a custom trial's segmentation.
 */

export type BeGazeStimulusKind = 'picture' | 'screenRecording'

export interface BeGazeStimulus {
  id: number
  name: string
  kind: BeGazeStimulusKind
  /** The stimulus's own file (a picture, or the screen recording video); null when it has none. */
  file: string | null
  width: number | null
  height: number | null
  /** The AOI list file of the stimulus; null without one. */
  aoiListFile: string | null
  /** For a screen recording, the Experiment Center stimulus GUID shared by every participant's recording of it. */
  sharedStimulus: string | null
  frameTableFile: string | null
  frameCount: number | null
  durationS: number | null
  /** A representative picture file BeGaze made. */
  pictureFile: string | null
}

/** A piece of a custom trial: an interval of it and the same length of one source trial. */
export interface BeGazeCut {
  /** The trial this piece was cut from. */
  sourceTrialId: number
  /** From the source trial's start, µs. */
  sourceStartUs: number
  sourceEndUs: number
  /** From the custom trial's start, µs. */
  sceneStartUs: number
  sceneEndUs: number
}

export interface BeGazeCustomSource {
  /** The name given to the custom trial in BeGaze. */
  name: string
  /** In scene order; a segment that runs over the end of a source trial is two pieces. */
  cuts: BeGazeCut[]
}

export interface BeGazeTrial {
  id: number
  name: string
  /** The trial's label in Experiment Center; null without one. */
  label: string | null
  /** The subject name. */
  participant: string
  /** On the recording's clock, µs; 0 for a custom trial, whose events run from its own start. */
  startUs: number
  durationUs: number | null
  eventsFile: string | null
  samplesFile: string | null
  stimulusId: number | null
  width: number | null
  height: number | null
  /** Set for a custom trial. */
  custom: BeGazeCustomSource | null
}

export interface BeGazeStudy {
  experiment: string
  /** Subject names in database order. */
  participants: string[]
  stimuli: BeGazeStimulus[]
  trials: BeGazeTrial[]
}

/** A trial as read, with its run. */
type TrialRow = Omit<BeGazeTrial, 'custom'> & { run: number }

const TABLES = ['Experiments', 'Subjects', 'Runs', 'RunsExtra', 'Trials', 'TrialsExtra', 'Stimulii', 'StimuliiExtra']
const PICTURE = 0
const SCREEN_RECORDING = 1
const AOI_LIST = 4
const WEBCAM = 32

/** The extra values of `table` of the types named, by row id then type; refused when one id has a type twice. */
async function extras(db: SqliteReader, table: string, types: number[]): Promise<Map<number, Map<number, { I1: SqliteValue; D1: SqliteValue; T1: SqliteValue }>>> {
  const out = new Map<number, Map<number, { I1: SqliteValue; D1: SqliteValue; T1: SqliteValue }>>()
  for await (const row of db.rows(table, ['Type', 'ID', 'I1', 'D1', 'T1'], { column: 'Type', values: types })) {
    const id = sqliteInt(row.ID, `${table}.ID`)
    const type = sqliteInt(row.Type, `${table}.Type`)
    const byType = out.get(id) ?? new Map()
    if (byType.has(type)) refuse(`${table} has two rows of type ${type} for ${id}`)
    byType.set(type, { I1: row.I1, D1: row.D1, T1: row.T1 })
    out.set(id, byType)
  }
  return out
}

async function readStimuli(db: SqliteReader): Promise<BeGazeStimulus[]> {
  const extra = await extras(db, 'StimuliiExtra', [2, 420, 500, 510])
  const rows: { id: number; name: string; type: number; file: string | null; related: number | null; width: number | null; height: number | null }[] = []
  for await (const row of db.rows('Stimulii', ['ID', 'Name', 'Type', 'Stream', 'Related', 'Width', 'Height'])) {
    const id = sqliteInt(row.ID, 'Stimulii.ID')
    const type = sqliteInt(row.Type, `the type of stimulus ${id}`)
    if (type === WEBCAM) continue
    if (type !== PICTURE && type !== SCREEN_RECORDING && type !== AOI_LIST) refuse(`stimulus ${id} is of type ${type}, which no real folder has shown`)
    rows.push({
      id,
      name: sqliteText(row.Name, `the name of stimulus ${id}`),
      type,
      file: sqliteTextOrNull(row.Stream, `the file of stimulus ${id}`),
      related: sqliteIntOrNull(row.Related, `the AOI list of stimulus ${id}`),
      width: sqliteIntOrNull(row.Width, `the width of stimulus ${id}`),
      height: sqliteIntOrNull(row.Height, `the height of stimulus ${id}`),
    })
  }
  const aoiLists = new Map(rows.filter(row => row.type === AOI_LIST).map(row => [row.id, row.file]))
  return rows
    .filter(row => row.type !== AOI_LIST)
    .map((row): BeGazeStimulus => {
      const more = extra.get(row.id)
      const what = `stimulus ${row.name}`
      if (row.related !== null && !aoiLists.has(row.related)) refuse(`${what} links AOI list ${row.related}, which is not an AOI list`)
      return {
        id: row.id,
        name: row.name,
        kind: row.type === PICTURE ? 'picture' : 'screenRecording',
        file: row.file,
        width: row.width,
        height: row.height,
        aoiListFile: row.related === null ? null : (aoiLists.get(row.related) ?? null),
        sharedStimulus: sqliteTextOrNull(more?.get(2)?.T1 ?? null, `the shared stimulus of ${what}`),
        frameTableFile: sqliteTextOrNull(more?.get(510)?.T1 ?? null, `the frame table of ${what}`),
        frameCount: sqliteIntOrNull(more?.get(500)?.I1 ?? null, `the frame count of ${what}`),
        durationS: sqliteRealOrNull(more?.get(500)?.D1 ?? null, `the duration of ${what}`),
        pictureFile: sqliteTextOrNull(more?.get(420)?.T1 ?? null, `the picture of ${what}`),
      }
    })
}

/** The BeGaze tables `db` lacks, in their order. */
function missingTables(db: SqliteReader): string[] {
  const present = new Set(db.tableNames().map(name => name.toLowerCase()))
  return TABLES.filter(name => !present.has(name.toLowerCase()))
}

/**
 * Whether `source` is a BeGaze experiment index: a SQLite database with its
 * tables. Reads the header and schema only. A SQLite file this reader
 * refuses counts as one, so reading it says why.
 */
export async function isBeGazeIndex(source: RangeSource): Promise<boolean> {
  if (source.size < 16 || new TextDecoder('latin1').decode(await source.read(0, 16)) !== 'SQLite format 3\0') return false
  let db: SqliteReader
  try {
    db = await SqliteReader.open(source)
  } catch {
    return true
  }
  return missingTables(db).length === 0
}

/**
 * A segmentation's segments as pieces of single source trials. Its source
 * intervals run on the source run's trials laid end to end, in start order
 * from trial `sourceTrialIndex`, each as long as its duration: what BeGaze
 * shows as the run's data. (Every UrbanPlanner custom trial names trial 0;
 * its cuts match the events of the trial this finds, to the microsecond.)
 */
function cutsOf(segmentation: BeGazeSegmentation, run: readonly TrialRow[], what: string): BeGazeCut[] {
  const { sourceTrialIndex: first, sourceRunId } = segmentation
  if (first < 0 || first >= run.length) refuse(`${what} names trial ${first} of run ${sourceRunId}, which is not there`)
  const cuts: BeGazeCut[] = []
  for (const segment of segmentation.segments) {
    if (segment.sceneEndUs - segment.sceneStartUs !== segment.sourceEndUs - segment.sourceStartUs) refuse(`${what} has a segment whose scene and source lengths differ`)
    let at = segment.sourceStartUs
    let k = first
    let trialStart = 0
    const end = segment.sourceEndUs
    for (;;) {
      if (k >= run.length) refuse(`${what} cuts run ${sourceRunId} up to ${end} µs, past the end of its trials`)
      const length = run[k].durationUs ?? refuse(`${what} cuts run ${sourceRunId}, whose trial ${run[k].name} has no duration`)
      const trialEnd = trialStart + length
      if (at < trialEnd) {
        const to = Math.min(end, trialEnd)
        const sceneStartUs = segment.sceneStartUs + (at - segment.sourceStartUs)
        cuts.push({ sourceTrialId: run[k].id, sourceStartUs: at - trialStart, sourceEndUs: to - trialStart, sceneStartUs, sceneEndUs: sceneStartUs + (to - at) })
        if (to >= end) break
        at = to
      }
      trialStart = trialEnd
      k++
    }
  }
  return cuts
}

/** Reads a BeGaze folder's `experiment.sql`. */
export async function readStudy(source: RangeSource): Promise<BeGazeStudy> {
  const db = await SqliteReader.open(source)
  const missing = missingTables(db)
  if (missing.length > 0) refuse(`the database has no table ${missing.join(', ')}: not a BeGaze experiment index`)

  const experiments: string[] = []
  for await (const row of db.rows('Experiments', ['Name'])) experiments.push(sqliteText(row.Name, 'the experiment name'))
  if (experiments.length !== 1) refuse(`the database holds ${experiments.length} experiments, not one`)

  const subjects = new Map<number, string>()
  for await (const row of db.rows('Subjects', ['ID', 'Name'])) subjects.set(sqliteInt(row.ID, 'Subjects.ID'), sqliteText(row.Name, 'a subject name'))
  const runSubject = new Map<number, number | null>()
  for await (const row of db.rows('Runs', ['ID', 'Subject'])) runSubject.set(sqliteInt(row.ID, 'Runs.ID'), sqliteIntOrNull(row.Subject, 'Runs.Subject'))

  const trialExtra = await extras(db, 'TrialsExtra', [400, 600])
  const trials: TrialRow[] = []
  for await (const row of db.rows('Trials', ['ID', 'Name', 'Run', 'StartTime', 'Events', 'Samples', 'Stimulus', 'Width', 'Height'])) {
    const id = sqliteInt(row.ID, 'Trials.ID')
    const name = sqliteText(row.Name, `the name of trial ${id}`)
    const run = sqliteInt(row.Run, `the run of trial ${name}`)
    if (!runSubject.has(run)) refuse(`trial ${id} (${name}) belongs to run ${run}, which is not in Runs`)
    const subject = runSubject.get(run) ?? refuse(`run ${run} of trial ${id} (${name}) has no subject`)
    const participant = subjects.get(subject) ?? refuse(`run ${run} names subject ${subject}, who is not in Subjects`)
    const more = trialExtra.get(id)
    trials.push({
      run,
      id,
      name,
      label: sqliteTextOrNull(more?.get(400)?.T1 ?? null, `the label of trial ${id}`),
      participant,
      startUs: sqliteInt(row.StartTime, `the start of trial ${id}`),
      durationUs: sqliteIntOrNull(more?.get(600)?.I1 ?? null, `the duration of trial ${id}`),
      eventsFile: sqliteTextOrNull(row.Events, `the events file of trial ${id}`),
      samplesFile: sqliteTextOrNull(row.Samples, `the samples file of trial ${id}`),
      stimulusId: sqliteIntOrNull(row.Stimulus, `the stimulus of trial ${id}`),
      width: sqliteIntOrNull(row.Width, `the width of trial ${id}`),
      height: sqliteIntOrNull(row.Height, `the height of trial ${id}`),
    })
  }

  // Custom trials: their run's segmentation cuts its source run's trials, laid end to end in start order.
  const byRun = new Map<number, TrialRow[]>()
  for (const trial of trials) {
    const list = byRun.get(trial.run)
    if (list) list.push(trial)
    else byRun.set(trial.run, [trial])
  }
  for (const list of byRun.values()) list.sort((a, b) => a.startUs - b.startUs || a.id - b.id)
  const runExtra = await extras(db, 'RunsExtra', [300])
  const trialOf = ({ run, ...trial }: TrialRow): BeGazeTrial => ({ ...trial, custom: sourceOf(run, trial) })
  const sourceOf = (run: number, trial: Omit<BeGazeTrial, 'custom'>): BeGazeCustomSource | null => {
    const xml = runExtra.get(run)?.get(300)?.T1 ?? null
    if (xml === null) return null
    const segmentation = readSegmentation(sqliteText(xml, `the segmentation of run ${run}`))
    if (segmentation === null) return null
    if (segmentation.segments.length === 0) refuse(`custom trial ${trial.name} of ${trial.participant} has no segments`)
    return { name: segmentation.name, cuts: cutsOf(segmentation, byRun.get(segmentation.sourceRunId) ?? [], `custom trial ${trial.name} of ${trial.participant}`) }
  }

  return {
    experiment: experiments[0],
    participants: [...subjects.values()],
    stimuli: await readStimuli(db),
    trials: trials.map(trialOf),
  }
}
