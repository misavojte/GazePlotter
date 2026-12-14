import type { OutlineKey, OutlineShape } from '$lib/data/types'
import type { Track } from '$lib/data/hits/types'
import { applyChange, keyOf, type TrackChange } from '$lib/data/aois/outlines'

/** The outline after `change`, or the outline itself when the edit changed nothing. */
export const edit = (t: Track, change: TrackChange | null): Track => (change ? applyChange(t, change) : t)

/** An outline's keys as values. */
export function keysOf(t: Track): OutlineKey[] {
  const out: OutlineKey[] = []
  for (let k = 0; k < t.keyTimeUs.length; k++) out.push(keyOf(t, k))
  return out
}

/** An outline as plain values, for comparing outlines as objects. */
export const plain = (t: Track): { keys: OutlineKey[]; hidden: number[] } => ({ keys: keysOf(t), hidden: Array.from(t.hidden) })

/** A drawn key at `timeUs` (null: a still outline's key). */
export const key = (timeUs: number | null, shape: OutlineShape, interpolation: OutlineKey['interpolation'] = 'linear'): OutlineKey => ({ timeUs, shape, interpolation, source: 0 })

/** An upright box by centre and size. */
export function box(cx: number, cy: number, width: number, height: number): OutlineShape {
  return { kind: 'box', angle: 0, u0: cx - width / 2, v0: cy - height / 2, u1: cx + width / 2, v1: cy + height / 2 }
}

/** A polygon at angle 0 of screen corners (x, y pairs). */
export const polygon = (points: number[]): OutlineShape => ({ kind: 'polygon', angle: 0, points })
