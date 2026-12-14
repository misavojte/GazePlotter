import { computeHits } from './kernel'
import type { HitBlock, HitInput, HitReply, HitRequest } from './types'

/**
 * Where the hit kernel runs for a recount. The app runs it in one worker;
 * where no worker can exist (headless, the CLI, tests) it runs inline.
 * The hit index sees only this interface.
 */
export interface HitRunner {
  /**
   * Runs the kernel on every input and calls `done` with their blocks, in
   * order, or `fail` with why it could not. The inline runner calls back
   * before it returns, the worker later. The units' buffers may be
   * transferred: the caller gives them up. Parts and frames are copied.
   */
  run(inputs: HitInput[], done: (blocks: HitBlock[]) => void, fail: (message: string) => void): void
}

/** The kernel on the calling thread. */
export const inlineHits: HitRunner = {
  run(inputs, done, fail) {
    let blocks: HitBlock[]
    try {
      blocks = inputs.map(computeHits)
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error))
      return
    }
    done(blocks)
  },
}

/** What `WorkerHits` needs of a worker: a `Worker` is one. */
export interface HitPort {
  postMessage(message: HitRequest, transfer: Transferable[]): void
  onmessage: ((event: MessageEvent<HitReply>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
}

interface Waiting {
  done: (blocks: HitBlock[]) => void
  fail: (message: string) => void
}

/** The units' own buffers, each once: they move to the worker instead of being copied. */
function unitBuffers(inputs: readonly HitInput[]): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>()
  const add = (array: Float64Array | Float32Array) => {
    if (array.buffer instanceof ArrayBuffer) out.add(array.buffer)
  }
  for (const { units } of inputs) {
    add(units.x)
    add(units.y)
    if (units.kind === 'fixation') {
      add(units.t0)
      add(units.t1)
    } else add(units.timeUs)
  }
  return [...out]
}

/**
 * The kernel in one worker, started on the first run. Each run is one
 * message; its reply is matched by generation. A worker that breaks fails
 * every run still waiting, and the next run starts a new one.
 */
export class WorkerHits implements HitRunner {
  private port: HitPort | null = null
  private generation = 0
  private readonly waiting = new Map<number, Waiting>()

  constructor(private readonly start: () => HitPort) {}

  run(inputs: HitInput[], done: (blocks: HitBlock[]) => void, fail: (message: string) => void): void {
    const port = this.port ?? this.open()
    const generation = ++this.generation
    this.waiting.set(generation, { done, fail })
    port.postMessage({ generation, inputs }, unitBuffers(inputs))
  }

  private open(): HitPort {
    const port = this.start()
    port.onmessage = event => this.receive(event.data)
    port.onerror = event => {
      this.port = null
      const waiting = [...this.waiting.values()]
      this.waiting.clear()
      for (const w of waiting) w.fail(event.message || 'The hit worker stopped.')
    }
    this.port = port
    return port
  }

  private receive(reply: HitReply): void {
    const waiting = this.waiting.get(reply.generation)
    if (!waiting) return
    this.waiting.delete(reply.generation)
    if (reply.type === 'done') waiting.done(reply.blocks)
    else waiting.fail(reply.message)
  }
}
