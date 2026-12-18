import type { ArchiveFormatDefinition } from '../../kernel/format'
import type { ScreenRead } from '../../kernel/result'
import type { VideoTiming } from '$lib/data/media/stimulusMedia'
import { beGazeOutlines, type AoiFileRead, type BeGazeAoiKeys } from '$lib/data/aois/aoiFiles'
import { retimed } from '$lib/data/aois/outlines'
import { countText } from '$lib/shared/format'
import { BEGAZE_EYE } from '../questions'
import { readAois, type BeGazeAoi } from './aois'
import { readEvents, type BeGazeEventKind } from './events'
import { frameTableTiming, readFrameTable } from './frames'
import { blobRangeSource } from '$lib/media/demux/types'
import { claimFolders, claimedFolder } from '../lib/folder'
import { mediaTypeOf } from '../lib/mediaType'
import { Showings } from '../lib/showings'
import { isBeGazeIndex, readStudy, type BeGazeStimulus, type BeGazeTrial } from './study'

/**
 * SMI BeGaze experiment folder: the folder BeGaze keeps an experiment in,
 * read by reference. Its root holds `experiment.sql`, the index; every
 * other file is named by GUID and opened only when the index names it for
 * a trial, a stimulus, an AOI list or a frame table. Webcam video and audio
 * and participant properties are never read.
 *
 * - Participants: subject names.
 * - Stimuli: picture and text stimuli by name; one stimulus per Experiment
 *   Center screen-recording stimulus ("Screen recording 1" on, in experiment
 *   order), each participant's recording that participant's own video; one
 *   stimulus per custom trial name, each participant's own video being the
 *   recording it was cut from, starting where the cut begins at 0. A
 *   stimulus shown again to a participant is a stimulus of its own from its
 *   own time 0, `web.png (2)` (`Showings`).
 * - Segments as from the BeGaze export: Fixation (with its position),
 *   Saccade and Blink, of the eye asked for when the recordings hold both,
 *   in trial time (ms from the trial's start; a custom trial's own time).
 * - Mouse clicks become the Left Click and Right Click channels, as the
 *   export names them. Other messages, keyboard text among them, are not read.
 * - Screens beside the dataset: the picture or video, video timing from its
 *   frame table (authoritative; the video starts at its first frame's time),
 *   and every enabled AOI as outlines (`beGazeOutlines`, the rule of
 *   BeGaze's AOI XML).
 */

const INDEX = 'experiment.sql'
const CLICKS: Record<string, string> = { left: 'Left Click', right: 'Right Click' }
const CATEGORY: Record<Exclude<BeGazeEventKind, 'message'>, string> = { fixation: 'Fixation', saccade: 'Saccade', blink: 'Blink' }

/** A folder AOI as BeGaze AOIs read for the outline rule. */
const aoiKeys = (aoi: BeGazeAoi): BeGazeAoiKeys => ({
  name: aoi.name,
  type: aoi.shape === 'rectangle' ? 'Rectangle' : 'Polygon',
  drawn: { points: aoi.points, angleDeg: aoi.angle },
  keys: aoi.keyFrames.map(key => ({ timeUs: key.timeUs, points: key.points, angleDeg: key.angle, shown: key.visible })),
})

export const beGazeFolderFormat: ArchiveFormatDefinition = {
  kind: 'archive',
  id: 'begaze-folder',
  displayName: 'SMI BeGaze experiment folder',
  software: 'SMI BeGaze',
  frame: 'screen',
  brings: [],
  columnDelimiter: '\t',

  claim(files) {
    return claimFolders(files, INDEX, index => isBeGazeIndex(blobRangeSource(index)))
  },

  async read(inputs, sink, ctx, ask) {
    const { root, files, count, reads, skipRest, note } = claimedFolder(inputs, 'one BeGaze experiment folder', ctx, sink)
    const bytesOf = async (name: string): Promise<Uint8Array | null> => {
      const blob = files.get(name)
      if (!blob) return null
      const bytes = new Uint8Array(await blob.arrayBuffer())
      count(name, bytes.byteLength)
      return bytes
    }
    const index = files.get(INDEX)
    if (!index) throw new Error(`${root}: no ${INDEX} in the folder`)
    const study = await readStudy(blobRangeSource(index))
    // Only events files, frame tables and AOI lists are read: videos, pictures and the rest leave the progress total now, before any file counts.
    reads([
      INDEX,
      ...study.trials.flatMap(t => (t.eventsFile === null ? [] : [t.eventsFile])),
      ...study.stimuli.flatMap(s => [s.frameTableFile, s.aoiListFile].filter((f): f is string => f !== null)),
    ])
    count(INDEX)

    const stimuli = new Map(study.stimuli.map(s => [s.id, s]))
    const trialsById = new Map(study.trials.map(t => [t.id, t]))
    const order = new Map(study.participants.map((p, i) => [p, i]))
    // Recorded trials first, then custom trials; each by participant, then time.
    const trials = [...study.trials].sort(
      (a, b) => (a.custom ? 1 : 0) - (b.custom ? 1 : 0) || (order.get(a.participant) ?? 0) - (order.get(b.participant) ?? 0) || a.startUs - b.startUs || a.id - b.id
    )
    const stimulusOf = (trial: BeGazeTrial): BeGazeStimulus | null => (trial.stimulusId === null ? null : (stimuli.get(trial.stimulusId) ?? null))
    // One stimulus per Experiment Center screen-recording stimulus, numbered in experiment order.
    const recordingNames = new Map<string, string>()
    for (const trial of trials) {
      const shared = trial.custom ? null : stimulusOf(trial)?.sharedStimulus
      if (shared && !recordingNames.has(shared)) recordingNames.set(shared, `Screen recording ${recordingNames.size + 1}`)
    }
    const baseName = (trial: BeGazeTrial): string | null => {
      if (trial.custom) return trial.custom.name || trial.name
      const s = stimulusOf(trial)
      if (!s) return null
      return s.kind === 'screenRecording' && s.sharedStimulus ? (recordingNames.get(s.sharedStimulus) ?? s.name) : s.name
    }
    // A stimulus shown again to a participant is a stimulus of its own from its own time 0, named once for all.
    const bases = new Map(trials.map(t => [t.id, baseName(t)]))
    const taken = new Set([...bases.values()].filter((n): n is string => n !== null))
    const showings = new Showings(name => taken.has(name))
    const names = new Map<number, string>()
    for (const trial of trials) {
      const base = bases.get(trial.id)
      if (base) names.set(trial.id, showings.name(trial.participant, base, String(trial.id)))
    }
    const nameOf = (trial: BeGazeTrial): string | null => names.get(trial.id) ?? null

    const notes = { noStimulus: 0, noEvents: 0, otherEye: 0, otherButton: 0, cut: 0, noVideo: 0, noFrameTable: 0, noAoiList: 0, notMedia: 0 }
    const fixations = { left: 0, right: 0 }
    let eye: 'left' | 'right' | null = null
    let asked = false
    const categories = new Map<string, number>()
    const category = (name: string) => categories.get(name) ?? categories.set(name, sink.internCategory(name)).get(name) ?? 0
    const encoder = new TextEncoder()

    for (const trial of trials) {
      const stimulus = nameOf(trial)
      if (stimulus === null) {
        notes.noStimulus++
        continue
      }
      const bytes = trial.eventsFile === null ? null : await bytesOf(trial.eventsFile)
      if (!bytes) {
        notes.noEvents++
        continue
      }
      // One trial's events at a time: the eye is decided on the first trial that has eye events.
      const events = [...readEvents(bytes)]
      if (eye === null) {
        const eyes = new Set(events.flatMap(e => (e.eye ? [e.eye] : [])))
        if (eyes.size === 2) {
          eye = (await ask(BEGAZE_EYE)).word === 'left' ? 'left' : 'right'
          asked = true
        } else if (eyes.size === 1) eye = eyes.has('left') ? 'left' : 'right'
      }
      const stimulusBytes = encoder.encode(stimulus)
      const participantBytes = encoder.encode(trial.participant)
      // The trial ends where BeGaze recorded it, after its last eye movement when a click ended it. A custom trial's length is its cut's.
      if (!trial.custom && trial.durationUs !== null) sink.addTrialEnd(stimulus, trial.participant, trial.durationUs / 1000)
      for (const e of events) {
        const startMs = (e.startUs - trial.startUs) / 1000
        if (e.kind === 'message') {
          if (e.button === null || e.button === undefined) continue
          const channel = CLICKS[e.button]
          if (channel) sink.addEvent({ stimulus, participant: trial.participant, channel, start: startMs, duration: 0 })
          else notes.otherButton++
          continue
        }
        if (e.kind === 'fixation' && e.eye) fixations[e.eye]++
        if (e.eye !== eye) {
          if (!asked) notes.otherEye++
          continue
        }
        const endMs = (e.startUs + e.durationUs - trial.startUs) / 1000
        sink.addSegmentBytes(startMs, endMs, category(CATEGORY[e.kind]), stimulusBytes, participantBytes, null, e.x ?? Number.NaN, e.y ?? Number.NaN)
      }
    }

    // ── Screens ──
    const frameTables = new Map<string, VideoTiming | null>()
    const timingOf = async (s: BeGazeStimulus): Promise<VideoTiming | null> => {
      const file = s.frameTableFile
      if (file === null) return null
      if (!frameTables.has(file)) {
        const bytes = await bytesOf(file)
        const table = bytes ? readFrameTable(bytes) : null
        frameTables.set(file, table ? frameTableTiming(table) : null)
      }
      return frameTables.get(file) ?? null
    }
    const aoiLists = new Map<string, BeGazeAoi[] | null>()
    const aoisOf = async (s: BeGazeStimulus): Promise<BeGazeAoi[]> => {
      const file = s.aoiListFile
      if (file === null) return []
      if (!aoiLists.has(file)) {
        const bytes = await bytesOf(file)
        if (!bytes) notes.noAoiList++
        aoiLists.set(file, bytes ? readAois(bytes) : null)
      }
      return aoiLists.get(file) ?? []
    }
    /** A stimulus's AOIs as an AOI file read: its key times moved by `deltaUs`; null without an enabled AOI. */
    const aoiRead = async (s: BeGazeStimulus, still: boolean, deltaUs: number, timing: VideoTiming | null, own: boolean): Promise<AoiFileRead | null> => {
      const all = await aoisOf(s)
      const enabled = all.filter(a => a.enabled)
      if (enabled.length === 0) return null
      const read = beGazeOutlines(enabled.map(aoiKeys), still)
      const rate = enabled.find(a => a.frameRate > 0)?.frameRate ?? Number.NaN
      return {
        format: 'begaze',
        outlines: deltaUs === 0 ? read.outlines : read.outlines.map(o => ({ name: o.name, track: retimed(o.track, deltaUs) })),
        frameUs: still ? Number.NaN : (timing?.frameUs ?? 1e6 / rate),
        startUs: still ? Number.NaN : (timing?.startUs ?? 0) + deltaUs,
        width: s.width ?? Number.NaN,
        height: s.height ?? Number.NaN,
        own,
        left: [...all.filter(a => !a.enabled).map(a => ({ name: a.name, why: 'switched off in BeGaze' })), ...read.left],
      }
    }
    // A recording a custom trial plays again is noted once.
    const noted = new Set<number>()
    const missing = (s: BeGazeStimulus, what: 'noVideo' | 'notMedia' | 'noFrameTable'): null => {
      if (!noted.has(s.id)) notes[what]++
      noted.add(s.id)
      return null
    }
    const media = async (s: BeGazeStimulus, timing: VideoTiming | null): Promise<ScreenRead['file']> => {
      const path = s.file
      const blob = path === null ? undefined : files.get(path)
      if (path === null || !blob) return s.kind === 'screenRecording' ? missing(s, 'noVideo') : null
      const kind = await mediaTypeOf(blob)
      if (!kind || s.width === null || s.height === null || (kind.kind === 'video') !== (s.kind === 'screenRecording')) return missing(s, 'notMedia')
      if (kind.kind === 'video' && !timing) return missing(s, 'noFrameTable')
      return { file: { name: s.name, mime: kind.mime, lengthUs: timing?.lengthUs ?? Number.NaN, frames: timing?.frames ?? null }, kind: kind.kind, width: s.width, height: s.height, path: `${root}/${path}`, timing }
    }
    const screens: ScreenRead[] = []
    const ownVideo = async (recording: BeGazeStimulus, stimulus: string, participant: string, deltaUs: number): Promise<void> => {
      const timing = await timingOf(recording)
      const moved = timing ? { ...timing, startUs: (timing.startUs ?? 0) + deltaUs } : null
      const file = await media(recording, moved)
      const aois = await aoiRead(recording, false, deltaUs, timing, true)
      if (file || aois) screens.push({ stimulus, participant, file, aois, placement: null })
    }
    const shown = new Set<string>()
    const picture = async (s: BeGazeStimulus, stimulus: string): Promise<void> => {
      if (shown.has(stimulus)) return
      shown.add(stimulus)
      const file = await media(s, null)
      const aois = await aoiRead(s, true, 0, null, false)
      if (file || aois) screens.push({ stimulus, participant: null, file, aois, placement: null })
    }
    for (const trial of trials) {
      const stimulus = nameOf(trial)
      if (stimulus === null) continue
      const cuts = trial.custom?.cuts ?? []
      const source = trial.custom ? trialsById.get(cuts[0].sourceTrialId) : trial
      const recording = source ? stimulusOf(source) : null
      if (recording?.kind === 'screenRecording') {
        // A custom trial plays its source recording moved by one offset, so only when every piece is of that recording at that offset.
        const deltaUs = cuts.length === 0 ? 0 : cuts[0].sceneStartUs - cuts[0].sourceStartUs
        if (cuts.some(c => c.sourceTrialId !== cuts[0].sourceTrialId || c.sceneStartUs - c.sourceStartUs !== deltaUs)) notes.cut++
        else await ownVideo(recording, stimulus, trial.participant, deltaUs)
        continue
      }
      const own = stimulusOf(trial)
      if (own?.kind === 'picture') await picture(own, stimulus)
    }

    for (const line of showings.report()) note(1, `${line}.`)
    note(notes.noStimulus, `${countText(notes.noStimulus, 'trial')} without a stimulus not read.`)
    note(notes.noEvents, `${countText(notes.noEvents, 'trial')} without an events file in the folder not read.`)
    note(notes.otherEye, `${countText(notes.otherEye, 'event')} of the other eye left out: the first trial holds one eye only.`)
    note(notes.otherButton, `${countText(notes.otherButton, 'mouse click')} of another button than left or right not read.`)
    note(notes.cut, `${countText(notes.cut, 'custom trial')} joining pieces of its recordings shown without video: one video cannot play them as one.`)
    note(notes.noVideo, `${countText(notes.noVideo, 'screen recording')} not in the folder.`)
    note(notes.noFrameTable, `${countText(notes.noFrameTable, 'video')} without a frame table left out.`)
    note(notes.noAoiList, `${countText(notes.noAoiList, 'AOI list')} not in the folder.`)
    note(notes.notMedia, `${countText(notes.notMedia, 'stimulus file')} not a picture or video of its stated kind and size left out.`)
    if (asked && eye !== null) {
      note(1, `${eye} eye used. Fixations: left ${fixations.left.toLocaleString('en-US')}, right ${fixations.right.toLocaleString('en-US')}.`)
    }
    // Every claimed file is settled: read, or left unopened (screens are passed on by path, never read here).
    const read = skipRest()

    return { screens, files: read }
  },
}
