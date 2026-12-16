import type { Section } from '$lib/data/evidence/types'
import type { GazeSource } from '$lib/data/media/screens'
import { sectionCounts, type FixationSpans, type LostSamples } from './compare'
import { concat, eyeValid, gazeInputs, type GazeInput, type MovementResult } from './gaze'
import { ClassifyBuffers, runClassifier } from './methods'
import type { Classifier } from './setting'

/**
 * One recording of a comparison (`ClassifyRunner.compare`): the study's
 * fixations, and the compared side's either given (the files, held rows) or
 * classified here from the samples.
 */
export interface CompareTrial {
  sections: Section[]
  /** The samples with their geometry: classified when `classify`, read for the sample table when `table`. */
  source: GazeSource | null
  /** The fixations the study reads, or null where it has none. */
  current: FixationSpans | null
  /** The compared side's fixations when they are not classified here; null when classified or absent. */
  given: FixationSpans | null
  /** Whether the compared setting classifies the recording here. */
  classify: boolean
  /** Whether both sides lie on the samples' clock, so the sample table is counted. */
  table: boolean
}

/** What a comparison gives: per trial its section counts, and the rows classified (null where none were). */
export interface CompareResult {
  counts: Float64Array[]
  results: (MovementResult | null)[]
}

/**
 * Where a classification runs over a study's recordings: a worker in the
 * app, inline where none can exist (the CLI, tests). One recording at a
 * time, the working arrays reused across them, so live memory is bounded by
 * one recording's columns. The engine sees only this interface.
 */
export interface ClassifyRunner {
  /**
   * Classifies each source with the setting's method (each one it accepts:
   * the caller checks `classifiable`) and resolves with their results in
   * order. `progress` hears how many are done. A run started while another
   * is going stops that one, which rejects.
   */
  run(sources: readonly GazeSource[], setting: Classifier, progress: (done: number) => void): Promise<MovementResult[]>
  /**
   * Counts each trial's sections for a comparison, classifying with
   * `compared` the trials that ask it. Runs beside `run`, never stopping it;
   * a comparison started while another is going stops that one.
   */
  compare(trials: readonly CompareTrial[], compared: Classifier | null, progress: (done: number) => void): Promise<CompareResult>
}

/** The parts of a method's result the rows are made of: its own extra arrays stay behind. */
const rowsOf = ({ intervals, fixations: f }: MovementResult): MovementResult => ({
  intervals,
  fixations: { count: f.count, startUs: f.startUs, endUs: f.endUs, x: f.x, y: f.y },
})

/** The setting's method over the sources on the calling thread, one at a time. */
export async function classifyAll(
  sources: readonly GazeSource[],
  setting: Classifier,
  progress: (done: number) => void,
  buffers = new ClassifyBuffers()
): Promise<MovementResult[]> {
  const out: MovementResult[] = []
  for (const source of sources) {
    out.push(rowsOf(runClassifier(setting, await gazeInputs(source), buffers)))
    progress(out.length)
  }
  return out
}

/** Per sample, 1 where none of the recording's eyes was found. */
export function lostSamples(inputs: readonly GazeInput[]): LostSamples {
  const lost = inputs.map(({ timeUs, left, right }) => Uint8Array.from(timeUs, (_, i) => ((left && eyeValid(left, i)) || (right && eyeValid(right, i)) ? 0 : 1)))
  return { timeUs: concat(inputs.map(input => input.timeUs)), lost: concat(lost) }
}

/** A comparison on the calling thread, one trial at a time. */
export async function compareAll(
  trials: readonly CompareTrial[],
  compared: Classifier | null,
  progress: (done: number) => void,
  buffers = new ClassifyBuffers()
): Promise<CompareResult> {
  const counts: Float64Array[] = []
  const results: (MovementResult | null)[] = []
  for (const trial of trials) {
    const inputs = trial.source && (trial.classify || trial.table) ? await gazeInputs(trial.source) : null
    const result = inputs && trial.classify && compared ? rowsOf(runClassifier(compared, inputs, buffers)) : null
    const side = result ? result.fixations : trial.given
    counts.push(sectionCounts(trial.sections, trial.current, side, inputs && trial.table ? lostSamples(inputs) : null))
    results.push(result)
    progress(counts.length)
  }
  return { counts, results }
}

/** A classification on the calling thread. */
export const inlineClassify: ClassifyRunner = {
  run: (sources, setting, progress) => classifyAll(sources, setting, progress),
  compare: (trials, compared, progress) => compareAll(trials, compared, progress),
}

/** A request to the classification worker. Sample records carry their Blobs: a clone shares the bytes. */
export type ClassifyRequest =
  | { type: 'run'; generation: number; sources: GazeSource[]; setting: Classifier }
  | { type: 'compare'; generation: number; trials: CompareTrial[]; compared: Classifier | null }

/** A reply of the classification worker: a count done, the results (their buffers transferred), or why it stopped. */
export type ClassifyReply =
  | { type: 'progress'; generation: number; done: number }
  | { type: 'done'; generation: number; results: MovementResult[] }
  | { type: 'compared'; generation: number; compared: CompareResult }
  | { type: 'fail'; generation: number; message: string }

/** What `WorkerClassify` needs of a worker: a `Worker` is one. */
export interface ClassifyPort {
  postMessage(message: ClassifyRequest): void
  onmessage: ((event: MessageEvent<ClassifyReply>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  terminate(): void
}

interface Running {
  generation: number
  progress: (done: number) => void
  resolve: (reply: ClassifyReply) => void
  reject: (error: Error) => void
}

/**
 * One worker for one kind of request. A new request while one is going ends
 * that worker (the old request rejects) and starts another: work is never
 * queued behind a stale request.
 */
class Lane {
  private port: ClassifyPort | null = null
  private running: Running | null = null
  private generation = 0

  constructor(private readonly start: () => ClassifyPort) {}

  send(request: (generation: number) => ClassifyRequest, progress: (done: number) => void): Promise<ClassifyReply> {
    if (this.running) this.stop(new Error('A newer classification took its place.'))
    const port = this.port ?? this.open()
    const generation = ++this.generation
    return new Promise((resolve, reject) => {
      this.running = { generation, progress, resolve, reject }
      port.postMessage(request(generation))
    })
  }

  private stop(error: Error): void {
    this.port?.terminate()
    this.port = null
    const running = this.running
    this.running = null
    running?.reject(error)
  }

  private open(): ClassifyPort {
    const port = this.start()
    port.onmessage = event => this.receive(event.data)
    port.onerror = event => this.stop(new Error(event.message || 'The classification worker stopped.'))
    this.port = port
    return port
  }

  private receive(reply: ClassifyReply): void {
    const running = this.running
    if (!running || reply.generation !== running.generation) return
    if (reply.type === 'progress') {
      running.progress(reply.done)
      return
    }
    this.running = null
    if (reply.type === 'fail') running.reject(new Error(reply.message))
    else running.resolve(reply)
  }
}

/**
 * Classification in workers, each started on its first request: one for the
 * study's setting, one for comparisons, so a comparison never holds up or
 * stops the classification the plots wait for.
 */
export class WorkerClassify implements ClassifyRunner {
  private readonly setting: Lane
  private readonly comparison: Lane

  constructor(start: () => ClassifyPort) {
    this.setting = new Lane(start)
    this.comparison = new Lane(start)
  }

  async run(sources: readonly GazeSource[], setting: Classifier, progress: (done: number) => void): Promise<MovementResult[]> {
    const reply = await this.setting.send(generation => ({ type: 'run', generation, sources: [...sources], setting }), progress)
    if (reply.type !== 'done') throw new Error('The classification worker answered another request.')
    return reply.results
  }

  async compare(trials: readonly CompareTrial[], compared: Classifier | null, progress: (done: number) => void): Promise<CompareResult> {
    const reply = await this.comparison.send(generation => ({ type: 'compare', generation, trials: [...trials], compared }), progress)
    if (reply.type !== 'compared') throw new Error('The classification worker answered another request.')
    return reply.compared
  }
}
