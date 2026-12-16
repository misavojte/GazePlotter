import type { ArchiveFormatDefinition } from '../../kernel/format'
import type { ScreenRead } from '../../kernel/result'
import type { SampleDisplay } from '$lib/data/evidence/types'
import type { Placement, ScreenPx } from '$lib/data/media/placement'
import type { VideoTiming } from '$lib/data/media/stimulusMedia'
import { SampleBuffers } from '$lib/data/evidence/samples'
import { tobiiOutlines, type AoiFileRead } from '$lib/data/aois/aoiFiles'
import { CLASSIFIERS } from '$lib/data/eyeMovements/methods'
import { probeVideo } from '$lib/media/demux/probe'
import { blobRangeSource } from '$lib/media/demux/types'
import { timelineOf } from '$lib/media/source/timeline'
import { countText } from '$lib/shared/format'
import { claimFolders, claimedFolder } from '../lib/folder'
import { mediaTypeOf } from '../lib/mediaType'
import { readDatabase, type TobiiMediaRow } from './database'
import { refuse } from '../lib/refuse'
import { readMediaFile, readParticipant, readStimulus, type TobiiMediaFile, type TobiiPlacement, type TobiiStimulus } from './experiment'
import { ivtParamsOfFilter } from './filter'
import { checkProjectVersion, readProjectInfo } from './project'
import { readRecordingBrief, type TobiiRecordingBrief } from './recording'
import { COMPOSITE, ELEMENT_PRESENTATION, EYETRACKER, RECORDER, SensorStream, readCompositeFrames, readGaze, readPresentations, readRecorderEvents, type StreamLayout } from './streams'
import { stimulusIntervals } from './timing'

/**
 * Tobii Pro Lab project folder: the folder Pro Lab keeps a project in, read
 * by reference. Its root holds `tobii.project` and `Data/`; only the files
 * an import needs are opened, the gaze stream a chunk at a time. Recording
 * names, participant properties, keyboard, mouse, webcam and audio are never
 * read.
 *
 * - Participants: their names in Pro Lab.
 * - One recording per Pro Lab recording on its own clock, starting where
 *   Pro Lab started recording; each stimulus a section from its first
 *   display frame plus the presentation latency (`timing.ts`), a stimulus
 *   shown twice a section each.
 * - Gaze samples of both eyes, with eye positions and pupils, kept as
 *   evidence. The project's files hold no fixations: the import sets the
 *   study's classification to GazePlotter's I-VT with the project's selected
 *   gaze filter (`filter.ts`), and the engine classifies after load.
 * - Screens beside the dataset: each stimulus's picture or video placed
 *   where Pro Lab showed it, and its AOIs as outlines (`tobiiOutlines`).
 *
 * Pro Lab keeps the database open while it runs: a project whose database
 * has changes still in its write-ahead log is refused (close Pro Lab first).
 */

const PROJECT = 'tobii.project'
const DATABASE = 'Data/AnalysisData/AnalysisData.db'
/** SQLite's write-ahead log header: a log longer than this holds pages the database does not have yet. */
const WAL_HEADER = 32
const RECORDINGS = 'Data/Recordings'

/** The files directly in `dir` whose names end in `ext`, in name order. */
const filesIn = (paths: Iterable<string>, dir: string, ext: string): string[] =>
  [...paths].filter(p => p.startsWith(`${dir}/`) && p.endsWith(ext) && !p.slice(dir.length + 1).includes('/')).sort()

/**
 * How Pro Lab placed a picture of `width` by `height` px, as GazePlotter's
 * rule, for recordings on screens of `sizes` px: FitToScreen scales it to fit,
 * keeping its shape; NativeSize keeps its pixels; then it is aligned. A
 * centred or top left placement is a rule, so screens of other sizes each
 * get their own rectangle; any other alignment is a custom rectangle, known
 * only on one screen size. A picture smaller than a screen and fitted to it
 * was never seen on a real project, so whether Pro Lab enlarges it is not
 * known. Null where the placement is not known.
 */
export function tobiiPlacement(placement: TobiiPlacement, width: number, height: number, sizes: readonly ScreenPx[]): Placement | null {
  const fitted = placement.stretch === 'FitToScreen'
  if (fitted && sizes.some(s => Math.min(s.width / width, s.height / height) > 1)) return null
  const centred = placement.horizontal === 'Center' && placement.vertical === 'Center'
  if (centred) return { fit: fitted ? 'fit' : 'centre', rect: null }
  if (!fitted && placement.horizontal === 'Left' && placement.vertical === 'Top') return { fit: 'corner', rect: null }
  if (sizes.length !== 1) return null
  const screen = sizes[0]
  const scale = fitted ? Math.min(screen.width / width, screen.height / height) : 1
  const w = width * scale
  const h = height * scale
  const along = (side: string, space: number, size: number) => (side === 'Left' || side === 'Top' ? 0 : side === 'Center' ? (space - size) / 2 : space - size)
  return { fit: 'custom', rect: { x: along(placement.horizontal, screen.width, w), y: along(placement.vertical, screen.height, h), width: w, height: h } }
}

export const tobiiProjectFormat: ArchiveFormatDefinition = {
  kind: 'archive',
  id: 'tobii-project',
  displayName: 'Tobii Pro Lab project',
  software: 'Tobii Pro Lab',
  frame: 'screen',
  brings: [
    { key: 'gazeSamples', when: null },
    { key: 'visualAngle', when: null },
  ],
  columnDelimiter: '\t',

  claim(files) {
    return claimFolders(files, PROJECT, async (project, has) => {
      if (!has(DATABASE)) return false
      const head = await project.slice(0, 4096).text()
      return head.includes('<ProjectInfo') && head.includes('<DatabaseVersionNumber>')
    })
  },

  async read(inputs, sink, ctx) {
    const { root, files, count, reads, skipRest, note } = claimedFolder(inputs, 'one Pro Lab project', ctx, sink)
    const need = (path: string): Blob => files.get(path) ?? refuse(`${path} is not in the folder`)
    // The project's own files, read before it knows which streams it reads: they count once it does.
    const described: string[] = []
    const text = async (path: string): Promise<string> => {
      const content = await need(path).text()
      described.push(path)
      return content
    }

    checkProjectVersion(readProjectInfo(await text(PROJECT)))
    const wal = files.get(`${DATABASE}-wal`)
    if (wal && wal.size > WAL_HEADER) refuse('Pro Lab has changes to this project not yet saved into its database. Close Pro Lab, then load the folder again.')
    const db = await readDatabase(blobRangeSource(need(DATABASE)))
    described.push(DATABASE)

    const stimuli = new Map<string, TobiiStimulus>()
    for (const path of filesIn(files.keys(), 'Data/Stimulus', '.exp')) {
      const s = readStimulus(await text(path))
      stimuli.set(s.key, s)
    }
    const participants = new Map<string, string>()
    for (const path of filesIn(files.keys(), 'Data/Participants', '.exp')) {
      const p = readParticipant(await text(path))
      participants.set(p.key, p.name)
    }
    const mediaFiles = new Map<string, TobiiMediaFile>()
    for (const path of filesIn(files.keys(), 'Data/Media', '.xml')) {
      const m = readMediaFile(await text(path))
      mediaFiles.set(m.key, m)
    }

    // The project's fixations are its filter's: GazePlotter's I-VT with its values classifies them after load.
    const { params, note: filterNote } = ivtParamsOfFilter(db.filter)
    sink.useClassification({ method: 'ivt', params, version: CLASSIFIERS.ivt.version })

    // Recordings by participant, then in the order recorded; their streams opened as each is read.
    const rows = new Map(db.recordings.map(r => [r.briefKey, r]))
    const notes = { unlisted: 0, broken: 0, noMedia: 0, unplaced: 0, ownMedia: db.media.filter(m => m.recordingId !== null).length }
    const briefs: { brief: TobiiRecordingBrief; participant: string; startUs: number }[] = []
    const streamOf = (brief: TobiiRecordingBrief, layout: StreamLayout): Promise<SensorStream> => {
      const sensor = brief.sensors.find(s => s.logicalName === layout.name) ?? refuse(`a recording has no ${layout.name} sensor`)
      const data = `${RECORDINGS}/${sensor.dataPath}`
      const index = `${RECORDINGS}/${sensor.indexPath}`
      return SensorStream.open(layout, blobRangeSource(need(data)), blobRangeSource(need(index)))
    }
    for (const path of filesIn(files.keys(), RECORDINGS, '.rec')) {
      const brief = readRecordingBrief(await text(path))
      const row = rows.get(brief.key)
      if (!row) {
        notes.unlisted++
        continue
      }
      if (row.broken || brief.faulted) {
        notes.broken++
        continue
      }
      const participant = participants.get(brief.participantId) ?? refuse(`a recording's participant ${brief.participantId} has no participant file`)
      const started = (await readRecorderEvents(await streamOf(brief, RECORDER))).find(e => e.event === 'started') ?? refuse('a recording never says it started')
      briefs.push({ brief, participant, startUs: started.timeUs })
    }
    // From here only the four streams of each kept recording are read: media, webcam and the rest leave the progress total now.
    const streamFiles = (brief: TobiiRecordingBrief): string[] =>
      [RECORDER, ELEMENT_PRESENTATION, COMPOSITE, EYETRACKER].flatMap(layout => {
        const sensor = brief.sensors.find(s => s.logicalName === layout.name)
        return sensor ? [`${RECORDINGS}/${sensor.dataPath}`, `${RECORDINGS}/${sensor.indexPath}`] : []
      })
    reads([...described, ...briefs.flatMap(({ brief }) => streamFiles(brief))])
    for (const path of described) count(path)
    briefs.sort((a, b) => (a.participant < b.participant ? -1 : a.participant > b.participant ? 1 : a.startUs - b.startUs))

    const samples = new SampleBuffers()
    // Per stimulus, the screen sizes of the recordings showing it: a picture is placed on one.
    const screens = new Map<string, Set<string>>()
    for (const { brief, participant, startUs } of briefs) {
      const intervals = stimulusIntervals(
        await readPresentations(await streamOf(brief, ELEMENT_PRESENTATION)),
        await readCompositeFrames(await streamOf(brief, COMPOSITE)),
        brief.presentationLatencyUs
      )
      const gaze = await streamOf(brief, EYETRACKER)
      if (gaze.count !== brief.gazeSamples) refuse(`a recording holds ${gaze.count} gaze samples where its file says ${brief.gazeSamples}`)
      samples.begin(gaze.count, 'both', true, true)
      await readGaze(gaze, samples, brief.widthPx, brief.heightPx)
      const n = gaze.count
      const timeUs = samples.timeUs.subarray(0, n)
      for (let i = 1; i < n; i++) if (timeUs[i] < timeUs[i - 1]) refuse(`gaze sample ${i} of a recording is earlier than the one before`)

      const recording = sink.beginRecording(participant, '', startUs, 'screen')
      for (const interval of intervals) {
        if (interval.shownUs === null) continue
        const stimulus = stimuli.get(interval.stimulusKey) ?? refuse(`stimulus ${interval.stimulusKey} has no stimulus file`)
        sink.addSection(recording, stimulus.name, interval.shownUs, interval.endUs)
        const sizes = screens.get(stimulus.key) ?? new Set<string>()
        sizes.add(`${brief.widthPx}x${brief.heightPx}`)
        screens.set(stimulus.key, sizes)
      }

      const { upperLeft: tl, upperRight: tr, lowerLeft: bl } = brief.displayArea
      const display: SampleDisplay = { corners: [tl.x, tl.y, tl.z, tr.x, tr.y, tr.z, bl.x, bl.y, bl.z], widthPx: brief.widthPx, heightPx: brief.heightPx }
      const hz = brief.tracker.frequencyHz
      sink.addSamples(recording, samples.pack(hz, display))
      await sink.samplesRoom()
      // A recording's streams count as read once it is: progress follows the work, never runs ahead of it.
      for (const path of streamFiles(brief)) count(path)
    }

    // ── Screens ──
    const mediaOf = new Map<string, TobiiMediaRow>(db.media.map(m => [m.mediaKey, m]))
    const out: ScreenRead[] = []
    for (const [key, sizes] of screens) {
      const stimulus = stimuli.get(key)
      const placement = stimulus?.placement
      if (!stimulus || !placement) continue
      const file = mediaFiles.get(placement.mediaId)
      const row = mediaOf.get(placement.mediaId)
      if (!file || !row) {
        notes.noMedia++
        continue
      }
      const still = file.kind === 'image'
      // Names trimmed and unnamed AOIs skipped, as the AOI export reads them.
      const aoiRows = db.aois.filter(a => a.mediaId === row.id && a.name.trim() !== '')
      const read = tobiiOutlines(
        aoiRows.map(a => ({ name: a.name.trim(), keys: a.keyFrames.map(k => ({ timeUs: k.timeUs, points: k.points, active: k.active })) })),
        still
      )
      const media = await screenFile(files.get(`Data/Media/${file.fileName}`) ?? null, `${root}/Data/Media/${file.fileName}`, stimulus.name, file)
      if (!media) notes.noMedia++
      const aois: AoiFileRead | null =
        read.outlines.length === 0 && read.left.length === 0
          ? null
          : {
              format: 'tobii',
              outlines: read.outlines,
              frameUs: still ? Number.NaN : (media?.timing?.frameUs ?? Number.NaN),
              startUs: still ? Number.NaN : 0,
              width: file.width,
              height: file.height,
              own: false,
              left: read.left,
            }
      // A rule places the picture on each recording's screen; a custom rectangle needs them all of one size.
      const shownOn = [...sizes].map(k => k.split('x').map(Number)).map(([width, height]) => ({ width, height }))
      const placed = tobiiPlacement(placement, file.width, file.height, shownOn)
      if (!placed) notes.unplaced++
      if (media || aois) out.push({ stimulus: stimulus.name, participant: null, file: media, aois, placement: placed })
    }

    if (filterNote) note(1, filterNote)
    note(notes.unlisted, `${countText(notes.unlisted, 'recording')} the project's database does not list left out.`)
    note(notes.broken, `${countText(notes.broken, 'recording')} Pro Lab marks as broken or faulted left out.`)
    note(notes.noMedia, `${countText(notes.noMedia, 'stimulus file')} not in the folder or not a picture or video left out.`)
    note(notes.unplaced, `${countText(notes.unplaced, 'picture')} not placed, as the project does not say how Pro Lab showed ${notes.unplaced === 1 ? 'it' : 'them'} on every screen: pick how on the stimulus page.`)
    note(notes.ownMedia, `${countText(notes.ownMedia, 'screen recording')} not read: no project with screen recordings has been checked yet.`)
    // Every claimed file is settled: read, or left unopened (screens are passed on by path; keyboard, mouse, webcam, calibrations).
    const read = skipRest()

    return { screens: out, files: read }
  },
}

/** A stimulus's picture or video as a screen file at `path` in the upload: null when missing or not of its stated kind; a video's timing from its frame index, its first frame at the section's start. */
async function screenFile(blob: Blob | null, path: string, name: string, file: TobiiMediaFile): Promise<ScreenRead['file']> {
  if (!blob) return null
  const type = await mediaTypeOf(blob)
  if (!type || type.kind !== file.kind) return null
  let timing: VideoTiming | null = null
  if (type.kind === 'video') {
    const timeline = await probeVideo(blobRangeSource(blob)).then(timelineOf, () => null)
    if (!timeline) return null
    timing = { frameUs: timeline.frameUs, frameSource: 'file', lengthUs: timeline.durationUs, startUs: 0, frames: timeline.frames }
  }
  const extension = file.fileName.slice(file.fileName.lastIndexOf('.'))
  return {
    file: { name: `${name}${extension}`, mime: type.mime, lengthUs: timing?.lengthUs ?? Number.NaN, frames: timing?.frames ?? null },
    kind: type.kind,
    width: file.width,
    height: file.height,
    path,
    timing,
  }
}
