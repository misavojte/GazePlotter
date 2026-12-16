// The playback control (render/chrome/playback.ts), drawn on the board under the sheet of a plot
// that plays: the kit rules, the rail in covered time, the regions of the key, the rail, a join and
// the note, the trail's start, the fade of a strip too small, and stills parked and playing.
import { describe, expect, it } from 'vitest'
import { checkKit } from '$lib/render/kit/rules'
import { plotStill } from '$lib/render/kit/still'
import { parseCssColor } from '$lib/render/chrome/tokens'
import {
  clockTime, clockTrail, onTrailEdge, PARKED_PLAYBACK, PLAYBACK_BOX, playbackKit, playbackTimeAt, railCovered, railTime,
  type PlaybackInput, type PlaybackState,
} from '$lib/render/chrome/playback'
import { GRID_ITEM_FOOT_HEIGHT } from '$lib/workspace/grid/const'
import { boxOf, drawStill, pixel, text } from '../helpers/plotStills'

const BOARD = [0.945, 0.949, 0.96, 1] as const

const ONE_SPAN = Float64Array.of(0, 8000)
/** Three occurrences of an event: 2 s, 2 s and 2 s with gaps between. */
const RAIL = Float64Array.of(0, 2000, 3000, 5000, 6000, 8000)

function input(over: Partial<PlaybackInput> = {}): PlaybackInput {
  return { rail: ONE_SPAN, event: 'Task', enabled: true, note: null, ...over }
}

function decide(i: PlaybackInput, width: number, height = GRID_ITEM_FOOT_HEIGHT) {
  return playbackKit.decide(i, { width, height, text })
}

function hitAt(i: PlaybackInput, width: number, state: PlaybackState, x: number, y: number) {
  const s = plotStill(playbackKit, i, text, width, GRID_ITEM_FOOT_HEIGHT, 1, state)
  return playbackKit.hit?.(i, decide(i, width), { scene: s.scene, placement: s.placement, text, x, y }) ?? null
}

const still = (name: string, i: PlaybackInput, width: number, scale: number, state: PlaybackState) =>
  drawStill(`playback-${name}`, plotStill(playbackKit, i, text, width, GRID_ITEM_FOOT_HEIGHT, scale, state), width, GRID_ITEM_FOOT_HEIGHT, scale, BOARD)

describe('playback kit', () => {
  it('keeps the kit rules, with one span, a rail of spans and a note', () => {
    expect(checkKit(playbackKit, input(), text)).toEqual([])
    expect(checkKit(playbackKit, input({ rail: RAIL }), text)).toEqual([])
    expect(checkKit(playbackKit, input({ note: 'The video could not be opened', enabled: false }), text)).toEqual([])
  })

  it('maps the rail of several spans in covered time, both ways', () => {
    expect(railCovered(RAIL, Infinity)).toBe(6000)
    expect(railCovered(RAIL, 4000)).toBe(3000)
    expect(railCovered(RAIL, 2500)).toBe(2000)
    expect(railTime(RAIL, 3000)).toBe(4000)
    expect(railTime(RAIL, 2000)).toBe(2000)
    for (let c = 0; c <= 6000; c += 125) expect(railCovered(RAIL, railTime(RAIL, c))).toBeCloseTo(c, 9)
    expect(clockTime(RAIL, PARKED_PLAYBACK)).toBe(8000)
    expect(clockTrail({ time: null, playing: false, trail: 500 })).toBe(Infinity)
    expect(clockTrail({ time: 4000, playing: true, trail: 0 })).toBe(Infinity)
    expect(clockTrail({ time: 4000, playing: true, trail: 500 })).toBe(500)
  })

  it('names the key, a join and the time under the rail', () => {
    const i = input({ rail: RAIL })
    const s = plotStill(playbackKit, i, text, 480, GRID_ITEM_FOOT_HEIGHT, 1, PARKED_PLAYBACK)
    const track = boxOf(s.placement, PLAYBACK_BOX.TRACK)
    const key = boxOf(s.placement, PLAYBACK_BOX.KEY)
    const cy = GRID_ITEM_FOOT_HEIGHT / 2
    expect(hitAt(i, 480, PARKED_PLAYBACK, key.x + key.w / 2, cy)?.target).toEqual({ kind: 'play' })
    const joinHit = hitAt(i, 480, PARKED_PLAYBACK, track.x + track.w / 3 + 2, cy)
    expect(joinHit?.target).toEqual({ kind: 'join', join: 0, time: 3000 })
    expect(joinHit?.rows).toEqual([{ key: '', value: '2nd Task starts' }])
    const scrub = hitAt(i, 480, PARKED_PLAYBACK, track.x + track.w / 2, cy)
    expect(scrub?.target.kind).toBe('scrub')
    expect(scrub?.target.kind === 'scrub' ? scrub.target.time : 0).toBeCloseTo(4000, 6)
    expect(scrub?.cursor?.times).toEqual([scrub?.target.kind === 'scrub' ? scrub.target.time : -1])
    expect(playbackTimeAt(s.placement, RAIL, track.x + track.w / 2)).toBeCloseTo(4000, 6)
    // Past the rail's ends the time holds at them.
    expect(playbackTimeAt(s.placement, RAIL, track.x - 50)).toBe(0)
    expect(playbackTimeAt(s.placement, RAIL, track.x + track.w + 50)).toBe(8000)
  })

  it('finds the trail start only while a moment shows with a trail', () => {
    const i = input()
    const playing: PlaybackState = { time: 6000, playing: true, trail: 2000 }
    const s = plotStill(playbackKit, i, text, 480, GRID_ITEM_FOOT_HEIGHT, 1, playing)
    // The surface's setTime writes the clock into the placement; a still leaves it parked.
    const placement = { ...s.placement, time: playing.time ?? 0, trail: playing.trail }
    const track = boxOf(placement, PLAYBACK_BOX.TRACK)
    const edge = track.x + track.w / 2
    const cy = GRID_ITEM_FOOT_HEIGHT / 2
    expect(onTrailEdge(placement, ONE_SPAN, edge, cy)).toBe(true)
    expect(onTrailEdge(placement, ONE_SPAN, edge + 20, cy)).toBe(false)
    const hit = playbackKit.hit?.(i, decide(i, 480), { scene: s.scene, placement, text, x: edge, y: cy }) ?? null
    expect(hit?.target).toEqual({ kind: 'trail' })
    expect(onTrailEdge(s.placement, ONE_SPAN, edge, cy)).toBe(false)
  })

  it('says the note before the time and keeps the rail at least half the strip', () => {
    const note = 'The video could not be opened, the plot shows the recording without it'
    const i = input({ note, enabled: false })
    const s = plotStill(playbackKit, i, text, 480, GRID_ITEM_FOOT_HEIGHT, 1, PARKED_PLAYBACK)
    const box = boxOf(s.placement, PLAYBACK_BOX.NOTE)
    const track = boxOf(s.placement, PLAYBACK_BOX.TRACK)
    expect(box.w).toBeGreaterThan(0)
    expect(box.x).toBeGreaterThan(track.x + track.w)
    expect(box.w).toBeLessThanOrEqual(240)
    const hit = hitAt(i, 480, PARKED_PLAYBACK, box.x + box.w / 2, GRID_ITEM_FOOT_HEIGHT / 2)
    expect(hit?.target).toEqual({ kind: 'note' })
    expect(hit?.rows).toEqual([{ key: '', value: note }])
  })

  it('fades out whole on a strip too small to hold it, and then answers no hit', () => {
    expect(decide(input(), 480).fades[0]).toBe(1)
    expect(decide(input(), 480, 12).fades[0]).toBe(0)
    expect(decide(input(), 40).fades[0]).toBe(0)
    const s = plotStill(playbackKit, input(), text, 40, GRID_ITEM_FOOT_HEIGHT, 1, PARKED_PLAYBACK)
    expect(playbackKit.hit?.(input(), decide(input(), 40), { scene: s.scene, placement: s.placement, text, x: 4, y: 16 }) ?? null).toBeNull()
  })

  it('draws a plain rail parked, and the played part in the accent while playing', async () => {
    const accent = new Float32Array(4)
    parseCssColor('#5856f5', accent, 0)
    const bytes = Array.from(accent.subarray(0, 3), v => Math.round(v * 255))
    const parked = await still('parked', input({ rail: RAIL }), 480, 2, PARKED_PLAYBACK)
    const live = await still('playing', input({ rail: RAIL }), 480, 2, { time: 4000, playing: true, trail: 0 })
    const track = boxOf(live.placement, PLAYBACK_BOX.TRACK)
    const cy = live.placement.boxes[3] / 2
    const quarter = pixel(live.img, track.x + track.w / 4, cy)
    for (let k = 0; k < 3; k++) expect(Math.abs(quarter[k] - bytes[k])).toBeLessThanOrEqual(3)
    const plain = pixel(parked.img, track.x + track.w / 4, cy)
    expect(Math.abs(plain[2] - bytes[2]) + Math.abs(plain[0] - bytes[0])).toBeGreaterThan(40)
    // The glyph stands in the key, the time at the right end.
    const key = boxOf(live.placement, PLAYBACK_BOX.KEY)
    expect(pixel(live.img, key.x + key.w / 2 - 6, cy)[0]).toBeLessThan(140)
  })
})
