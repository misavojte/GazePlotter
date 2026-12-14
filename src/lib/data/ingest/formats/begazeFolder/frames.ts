import { refuse } from '../lib/refuse'
import { fitFrameRuns, nominalStepUs } from '$lib/data/media/frameRuns'
import type { VideoTiming } from '$lib/data/media/stimulusMedia'
import { listItems, NrbfObject, objectOf, readNrbf } from './nrbf'

/**
 * A video's frame table (the file `StimuliiExtra` type 510 names): an NRBF
 * `List<BegazeSharedLib.TimeLookupInfo>`, one entry per frame. On real
 * recordings `pts` and `dts` are container ticks in ms and `movieTime` the
 * same instant in seconds, finer; `dataTime` and `sampleFrameCount` were 0
 * throughout and are not read.
 */
export interface BeGazeFrameTable {
  frameNo: Uint32Array
  movieTimeS: Float64Array
  pts: Float64Array
  dts: Float64Array
}

const LIST_CLASS = 'System.Collections.Generic.List`1[[BegazeSharedLib.TimeLookupInfo, BegazeSharedLib, Version=1.0.1.1,'

export function readFrameTable(bytes: Uint8Array): BeGazeFrameTable {
  const root = readNrbf(bytes).root
  if (!(root instanceof NrbfObject) || !root.className.startsWith(LIST_CLASS)) {
    refuse(`the file holds ${root instanceof NrbfObject ? root.className : 'no object'}, not a BeGaze 1.0.1.1 frame table`)
  }
  const items = listItems(root)
  const table: BeGazeFrameTable = {
    frameNo: new Uint32Array(items.length),
    movieTimeS: new Float64Array(items.length),
    pts: new Float64Array(items.length),
    dts: new Float64Array(items.length),
  }
  items.forEach((item, i) => {
    const frame = objectOf(item, 'BegazeSharedLib.TimeLookupInfo', `frame ${i}`)
    table.frameNo[i] = frame.number('frameNo')
    table.movieTimeS[i] = frame.number('movieTime')
    table.pts[i] = frame.integer('pts')
    table.dts[i] = frame.integer('dts')
  })
  return table
}

/** The resolution of `pts`: the container's ticks, ms. */
const PTS_TICK_US = 1000

/**
 * A video's timing from its frame table: its first frame's time on the
 * recording (`movieTime`), when each frame shows (`pts`, in presentation
 * order, fitted within half a tick), the nominal frame time (the step of the
 * longest run, else the mean) and the length to the last frame's end. Null with fewer than
 * two frames.
 */
export function frameTableTiming(table: BeGazeFrameTable): VideoTiming | null {
  const n = table.pts.length
  if (n < 2) return null
  const pts = table.pts.slice().sort()
  for (let i = n - 1; i >= 0; i--) pts[i] = (pts[i] - pts[0]) * PTS_TICK_US
  const frames = fitFrameRuns(pts, null, PTS_TICK_US / 2)
  const first = table.movieTimeS[0] * 1e6
  // Every frame its own run (a variable rate throughout): the mean step.
  const nominal = nominalStepUs(frames)
  const frameUs = nominal > 0 ? nominal : pts[n - 1] / (n - 1)
  return { frameUs, frameSource: 'file', lengthUs: pts[n - 1] + frameUs, startUs: first, frames }
}
