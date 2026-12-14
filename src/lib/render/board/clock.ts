// The frame clock: one scheduled callback at a time, and none at rest.
import type { Clock, CreateClock } from '../surface'

export const createClock: CreateClock = (schedule, frame) => {
  let pending = false
  let stopped = false

  const run = (now: number): void => {
    pending = false
    if (stopped) return
    if (frame(now)) clock.request()
  }

  const clock: Clock = {
    request() {
      if (pending || stopped) return
      pending = true
      schedule(run)
    },
    get pending() {
      return pending
    },
    stop() {
      stopped = true
      pending = false
    },
  }
  return clock
}
