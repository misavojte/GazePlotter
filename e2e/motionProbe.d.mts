/** What the probe of motionProbe.mjs takes and gives, for the specs that install it. */

export type Row = number[]
export interface Frame { t: number; z: number; busy: boolean; tiles: Row[] }
export interface Recording { names: string[]; frames: Frame[]; inputFrames: number; settled: boolean }
export type Input =
  | { type: 'wheel'; x: number; y: number; dx?: number; dy?: number; ctrl?: boolean }
  | { type: 'pointerdown' | 'pointermove' | 'pointerup'; x: number; y: number; target?: string }
  | null
export interface Box { left: number; top: number; width: number; height: number }
export interface Look {
  zoom: number
  x: number
  y: number
  frame: Box
  ratio: number
  tiles: { name: string; selected: boolean; tile: Box; header: Box }[]
}
export interface RecordOptions { inputs?: Input[]; ink?: boolean; load?: boolean; maxSettleMs?: number }
export interface MotionProbe {
  record(options?: RecordOptions): Promise<Recording>
  look(): Look
  dispatch(input: Input): void
  loaded: Promise<Recording>
}
declare global {
  interface Window {
    __motion: MotionProbe
  }
}

/** The init script that puts the probe on the page as `window.__motion`. */
export function installMotionProbe(): void
