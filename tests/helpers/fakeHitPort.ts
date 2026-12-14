import { handleHitMessage } from '$lib/data/hits/hits.worker'
import type { HitPort } from '$lib/data/hits/runner'
import type { HitReply, HitRequest } from '$lib/data/hits/types'

/**
 * A stand-in for the hit worker: crosses every message by structured clone
 * with the transfer list, as postMessage does, and answers only when told.
 */
export class FakeHitPort implements HitPort {
  onmessage: ((event: MessageEvent<HitReply>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  readonly queue: HitRequest[] = []

  postMessage(message: HitRequest, transfer: Transferable[]): void {
    this.queue.push(structuredClone(message, { transfer }))
  }

  /** The worker answers its oldest request. */
  answer(): void {
    const request = this.queue.shift()
    if (!request) return
    const { reply, transfer } = handleHitMessage(request)
    this.onmessage?.(new MessageEvent('message', { data: structuredClone(reply, { transfer }) }))
  }
}
