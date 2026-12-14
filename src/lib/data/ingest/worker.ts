import { toWire } from './kernel/wire'
import { IngestJob } from './kernel/job'
import type { IngestContext } from './kernel/context'
import type { IngestResult } from './kernel/result'
import { blobSource } from './kernel/source'
import { FORMAT_REGISTRY } from './formats/registry'

/**
 * Worker message bridge — the ONLY code that knows about postMessage.
 * Translates inbound file messages into `IngestSource`s for one
 * `IngestJob`, and the job's callbacks into outbound messages.
 *
 * Inbound:  'file-names' (paths) | 'file' | 'prompt-response'
 * Outbound: 'progress' { processedBytes, totalBytes }
 *           'prompt'   { promptId, payload }
 *           'done'     { result: IngestResult }  (binary buffers transferred)
 *           'fail'     { data: Error }
 */

let job: IngestJob | null = null
let fileNames: string[] = []
let nextSourceIndex = 0
let promptResolver: ((value: string) => void) | null = null
let processedBytes = 0
// The bytes the import reads: the upload's, less what the formats skip. Posted
// from the first bytes read, once the formats have named what they skip.
let totalBytes = 0
let lastProgressMessageAt = 0

const PROGRESS_MESSAGE_INTERVAL_MS = 200

const isStringArray = (data: unknown): data is string[] => {
  if (!Array.isArray(data)) return false
  if (data.length === 0) return false
  return typeof data[0] === 'string'
}

const postProgressMessage = (force = false): void => {
  if (processedBytes === 0) return
  const now = Date.now()
  if (!force && now - lastProgressMessageAt < PROGRESS_MESSAGE_INTERVAL_MS) {
    return
  }

  lastProgressMessageAt = now
  self.postMessage({ type: 'progress', processedBytes, totalBytes })
}

const ctx: IngestContext = {
  prompt(promptId, payload) {
    self.postMessage({ type: 'prompt', promptId, payload })
    return new Promise<string>(resolve => {
      promptResolver = resolve
    })
  },
  reportBytes(byteLength, force = false) {
    if (!Number.isFinite(byteLength) || byteLength <= 0) return
    processedBytes += byteLength
    postProgressMessage(force)
  },
  skipBytes(byteLength) {
    if (!Number.isFinite(byteLength) || byteLength <= 0) return
    totalBytes -= byteLength
    postProgressMessage(true)
  },
}

/** The next file's path: its name, or its place in a dropped folder. */
const nextSourceName = (): string => {
  const name = fileNames[nextSourceIndex]
  if (name === undefined) throw new Error('File name is undefined')
  nextSourceIndex++
  return name
}

/**
 * Rebuild a thrown value into a plain, structured-cloneable Error. A library
 * error carrying a stream or function reference would make the 'fail'
 * postMessage itself throw — silently stranding the main thread in 'loading'
 * (worker-side rejections do not fire `Worker.onerror`).
 */
const toCloneableError = (error: unknown): Error => {
  if (error instanceof Error) {
    const clean = new Error(error.message)
    clean.name = error.name
    if (error.stack) clean.stack = error.stack
    return clean
  }
  if (typeof error === 'string') return new Error(error)
  try {
    return new Error(JSON.stringify(error) ?? String(error))
  } catch {
    return new Error(String(error))
  }
}

const postDoneMessage = (result: IngestResult): void => {
  postProgressMessage(true)
  // Transfer ALL large binary buffers — anything left off this list is
  // structured-cloned (the gaze point columns alone are 2 floats per unit).
  const { segments, given } = result.data.evidence
  const transferBuffers: Transferable[] = []
  for (const view of [
    segments.rowStart,
    segments.startUs,
    segments.endUs,
    segments.category,
    segments.unitSetRuns,
    segments.x,
    segments.y,
    given.rowStart,
    given.startUs,
    given.endUs,
    given.label,
  ]) {
    if (view && !transferBuffers.includes(view.buffer)) {
      transferBuffers.push(view.buffer)
    }
  }

  const wire = toWire(result)
  const tracks = wire.data.aois.tracks
  const { entries } = wire.data.events
  const eventColumns = entries.flatMap(c => [c.stimulus, c.part, c.participant, c.start, c.occurrences]).filter(c => ArrayBuffer.isView(c))
  for (const view of [...eventColumns, tracks.part, tracks.medium, tracks.kind, tracks.keyStart, tracks.hiddenStart, tracks.timeUs, tracks.geomStart, tracks.flags, tracks.geometry, tracks.hidden]) {
    if (!transferBuffers.includes(view.buffer)) transferBuffers.push(view.buffer)
  }
  self.postMessage({ type: 'done', result: wire }, { transfer: transferBuffers })
}

const handleJobResult = (result: IngestResult | null): void => {
  if (result === null) return
  job = null
  fileNames = []
  nextSourceIndex = 0
  postDoneMessage(result)
}

self.onmessage = async e => await processEvent(e)

async function processEvent(e: MessageEvent): Promise<void> {
  const { data, type, promptId: _promptId, ...rest } = e.data
  void rest
  try {
    switch (type) {
      case 'file-names': {
        if (!isStringArray(data)) throw new Error('File names are not string[]')
        fileNames = data
        nextSourceIndex = 0
        processedBytes = 0
        totalBytes = 0
        lastProgressMessageAt = 0
        job = new IngestJob(fileNames, FORMAT_REGISTRY, ctx)
        return
      }
      case 'file': {
        if (!(data instanceof Blob)) throw new Error('File is not a Blob')
        if (job === null) throw new Error('Ingest job is not initialized')
        totalBytes += data.size
        handleJobResult(await job.add(blobSource(nextSourceName(), data)))
        return
      }
      case 'prompt-response': {
        if (promptResolver === null)
          throw new Error('No pending ingest prompt to resolve')
        const resolve = promptResolver
        promptResolver = null
        resolve(typeof data === 'string' ? data : '')
        return
      }
      default:
        throw new Error(`Unknown message type in worker: ${String(type)}`, {
          cause: data,
        })
    }
  } catch (error) {
    self.postMessage({ type: 'fail', data: toCloneableError(error) })
  }
}
