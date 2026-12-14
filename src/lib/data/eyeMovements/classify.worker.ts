import type { MovementResult } from './gaze'
import { ClassifyBuffers } from './methods'
import { classifyAll, compareAll, type ClassifyReply, type ClassifyRequest } from './runner'

/**
 * Worker bridge for classification, the only code here that knows about the
 * worker scope. `WorkerClassify` (runner.ts) is its other end. One request at
 * a time; the working arrays live as long as the worker and serve every
 * recording and method.
 */

const buffers = new ClassifyBuffers()

/** The results' own buffers, for a transfer list. */
function resultBuffers(results: readonly (MovementResult | null)[]): ArrayBuffer[] {
  const out: ArrayBuffer[] = []
  for (const result of results) {
    if (!result) continue
    const { intervals: i, fixations: f } = result
    for (const array of [i.startUs, i.endUs, i.kind, f.startUs, f.endUs, f.x, f.y]) {
      if (array.buffer instanceof ArrayBuffer) out.push(array.buffer)
    }
  }
  return out
}

/**
 * Answers one request, posting progress after each recording, then the
 * results or why it stopped: `run` classifies the records, `compare`
 * counts the trials' sections.
 */
export async function handleClassifyRequest(request: ClassifyRequest, post: (reply: ClassifyReply, transfer: ArrayBuffer[]) => void): Promise<void> {
  const { generation } = request
  const progress = (done: number) => post({ type: 'progress', generation, done }, [])
  try {
    if (request.type === 'run') {
      const results = await classifyAll(request.records, request.setting, progress, buffers)
      post({ type: 'done', generation, results }, resultBuffers(results))
    } else {
      const compared = await compareAll(request.trials, request.compared, progress, buffers)
      post({ type: 'compared', generation, compared }, [...resultBuffers(compared.results), ...compared.counts.flatMap(c => (c.buffer instanceof ArrayBuffer ? [c.buffer] : []))])
    }
  } catch (error) {
    post({ type: 'fail', generation, message: error instanceof Error ? error.message : String(error) }, [])
  }
}

// Registers only inside a worker, so tests and the main thread can import the handler without one.
if ('WorkerGlobalScope' in globalThis) {
  self.onmessage = (event: MessageEvent<ClassifyRequest>) => {
    void handleClassifyRequest(event.data, (reply, transfer) => self.postMessage(reply, { transfer }))
  }
}
