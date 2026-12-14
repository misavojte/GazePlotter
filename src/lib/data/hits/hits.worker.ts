import { computeHits } from './kernel'
import type { HitBlock, HitReply, HitRequest } from './types'

/**
 * Worker bridge for the hit kernel, the only code here that knows about
 * the worker scope. `WorkerHits` (runner.ts) is its other end.
 *
 * Inbound:  HitRequest { generation, inputs }
 * Outbound: HitReply 'done' { generation, blocks } with the blocks' buffers
 *           transferred, or 'fail' { generation, message }.
 *
 * The generation is echoed so the caller can drop stale replies. No
 * SharedArrayBuffer: inputs arrive by structured clone or transfer, and the
 * blocks leave by transfer.
 */

export interface HitResponse {
  reply: HitReply
  /** Buffers to transfer with the reply: the blocks' own, each once. */
  transfer: ArrayBuffer[]
}

/** The buffers of a block, for a transfer list. Each array owns its buffer. */
export function blockBuffers(block: HitBlock): ArrayBuffer[] {
  return [
    block.runs.buffer,
    block.partialRow.buffer,
    block.partialItem.buffer,
    block.partialT0.buffer,
    block.partialT1.buffer,
  ]
}

/** Handles one request: computes the blocks, or reports why it could not. */
export function handleHitMessage(request: HitRequest): HitResponse {
  const { generation } = request
  try {
    const blocks = request.inputs.map(computeHits)
    return { reply: { type: 'done', generation, blocks }, transfer: blocks.flatMap(blockBuffers) }
  } catch (error) {
    return {
      reply: { type: 'fail', generation, message: error instanceof Error ? error.message : String(error) },
      transfer: [],
    }
  }
}

// Registers only inside a worker, so tests and the main thread can import
// the handler without one.
if ('WorkerGlobalScope' in globalThis) {
  self.onmessage = (event: MessageEvent<HitRequest>) => {
    const { reply, transfer } = handleHitMessage(event.data)
    self.postMessage(reply, { transfer })
  }
}
