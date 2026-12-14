/**
 * One playhead per player (Scanpath, Fixation Heatmap), in recording ms, on the
 * player's own span. Plots selected together start, pause and seek together (a
 * RUN), each keeping its span, so a short recording ends while a long one plays
 * on. Time-axis plots of the stimulus read a playing clock through the plot
 * cursor port (playback is not undoable). The clock is the wall clock: a
 * video shows the frame its frame source has for the clock's time, so frames
 * never lead and never drift from the fixations.
 */
import { clamp } from '$lib/shared/math'
import { intoSpans } from '$lib/data/engine/timeRange'
import { SvelteMap } from 'svelte/reactivity'
import { sessionScoped } from '$lib/session/context'

/** `rest`: where the player parks the clock when idle (a video's first trail); absent = show all.
    `saved`: the moment saved with the plot; a paused clock moves there when it changes (load, undo).
    `spans`: a range over every occurrence (recording ms, pairs): the clock passes only through them. */
type Player = {
  span: { start: number; end: number }
  speed: number
  rest?: number | null
  saved?: number | null
  spans?: Float64Array | null
}

/** Clocks started together, at the starter's speed; `saved` once their moments are committed. */
export type PlaybackRun = { clocks: PlaybackClock[]; speed: number; saved: boolean }

const EMPTY_SPAN = { start: 0, end: 0 }

export class PlaybackClock {
  /** Recording ms; null = parked without a rest time, the player shows everything. */
  time = $state<number | null>(null)
  playing = $state(false)
  /** Until the figure sets it: an empty span, nothing to play. */
  player = $state.raw<Player | null>(null)
  /** The run it last played in, itself included; null when it played alone. */
  run: PlaybackRun | null = null
  readonly plotId: number
  /** The plot's stimulus, for the time-axis plots that read it. */
  readonly stimulusId: () => number
  /** Parked at the player's rest time rather than moved there by a seek or play. */
  private atRest = false
  private raf = 0
  private lastAt = 0

  constructor(plotId: number, stimulusId: () => number) {
    this.plotId = plotId
    this.stimulusId = stimulusId
  }

  /** An empty span (a placeholder) is no span. */
  get span(): { start: number; end: number } {
    const span = this.player?.span
    return span && span.end > span.start ? span : EMPTY_SPAN
  }

  get speed(): number {
    return this.run?.speed ?? this.player?.speed ?? 1
  }

  get rest(): number | null {
    return this.player?.rest ?? null
  }

  /** The time it holds of its own; null when parked (at rest or showing everything). */
  get moment(): number | null {
    return this.atRest ? null : this.time
  }

  setPlayer(player: Player): void {
    const saved = player.saved ?? null
    const changed = saved !== (this.player?.saved ?? null)
    this.player = player
    if (!this.playing) {
      // A new saved moment (load, undo) moves the clock; our own commit is already there.
      if (changed && saved !== this.time) return saved === null ? this.park() : this.seek(saved)
      if (this.time === null || this.atRest) return this.park()
    }
    // A shrunken span must not strand the playhead outside it.
    const { start, end } = this.span
    if (this.time !== null && (this.time < start || this.time > end)) this.seek(this.time)
  }

  /** From `from` (clamped), else from where it stands, the top when parked or at the end. */
  play(from?: number): void {
    const { start, end } = this.span
    if (end <= start) return
    if (from !== undefined) this.seek(from)
    else if (this.time === null || this.atRest || this.time >= end - 1) this.time = start
    this.atRest = false
    this.playing = true
    this.lastAt = performance.now()
    this.stopTicking()
    this.raf = requestAnimationFrame(this.tick)
  }

  pause(): void {
    this.playing = false
    this.stopTicking()
  }

  /** Pause its run; else play with `mates` from its own moment, all at its speed. */
  toggle(mates: PlaybackClock[] = []): void {
    if (this.playing) {
      for (const c of this.runMates()) c.pause()
      this.pause()
      return
    }
    const clocks = [this, ...mates.filter(m => m !== this && m.span.end > m.span.start)]
    const run = clocks.length > 1 ? { clocks, speed: this.player?.speed ?? 1, saved: false } : null
    for (const c of clocks) {
      c.pause()
      c.run = run
    }
    this.play()
    if (this.time === null) return
    // One wall clock for the run: the mates count from the starter's instant, so they never drift.
    for (const m of clocks.slice(1)) {
      m.play(this.time)
      m.lastAt = this.lastAt
    }
  }

  /** Clamped to the span, and between two spans to the next one; keeps playing if it was. */
  seek(time: number): void {
    const { start, end } = this.span
    this.atRest = false
    this.time = this.intoSpans(clamp(time, start, Math.max(start, end)))
    this.lastAt = performance.now()
  }

  /** A time the player's spans hold: the time between occurrences is skipped. */
  private intoSpans(t: number): number {
    const spans = this.player?.spans
    return spans ? intoSpans(spans, t) : t
  }

  /** A seek from the play bar: a playing run moves with it, ended members included. */
  scrub(time: number): void {
    this.seek(time)
    if (this.playing) for (const c of this.runMates()) c.play(time)
  }

  /** Stop and park: at the rest time, else showing everything. */
  reset(): void {
    this.pause()
    this.park()
  }

  /** The other clocks still in its run. */
  private runMates(): PlaybackClock[] {
    const run = this.run
    return run ? run.clocks.filter(c => c !== this && c.run === run) : []
  }

  private park(): void {
    const rest = this.rest
    if (rest === null) {
      this.time = null
      this.atRest = false
      return
    }
    this.seek(rest)
    this.atRest = true
  }

  /** No frame request exists outside a browser, so only cancel a real one. */
  private stopTicking(): void {
    if (this.raf) cancelAnimationFrame(this.raf)
    this.raf = 0
  }

  private tick = (now: number) => {
    this.raf = 0
    if (!this.playing || this.time === null) return
    const dt = now - this.lastAt
    this.lastAt = now
    const t = this.intoSpans(this.time + dt * this.speed)
    const { end } = this.span
    this.time = Math.min(t, end)
    if (t < end) this.raf = requestAnimationFrame(this.tick)
    // At the end, back to the rest time (a video's last frame is often a fade to black); else hold it.
    else if (this.rest !== null) this.reset()
    else this.pause()
  }

}

/** A session's clocks, one per player plot. */
export class PlaybackClocks {
  private clocks = new SvelteMap<number, PlaybackClock>()

  /** A fresh clock for the plot, replacing any a remounted copy left behind. */
  open(plotId: number, stimulusId: () => number): PlaybackClock {
    const c = new PlaybackClock(plotId, stimulusId)
    this.clocks.set(plotId, c)
    return c
  }

  get(plotId: number): PlaybackClock | undefined {
    return this.clocks.get(plotId)
  }

  /** Stops the clock; drops it unless a newer one holds the plot. */
  close(clock: PlaybackClock): void {
    clock.reset()
    if (this.clocks.get(clock.plotId) === clock) this.clocks.delete(clock.plotId)
  }

  /** The playing clocks' times on the stimulus. */
  playingTimes(stimulusId: number): number[] {
    const times: number[] = []
    for (const c of this.clocks.values()) {
      if (c.playing && c.time !== null && c.stimulusId() === stimulusId) times.push(c.time)
    }
    return times
  }

}

/** This session's clocks; resolve at component init. */
export const usePlaybackClocks = sessionScoped(() => new PlaybackClocks())
