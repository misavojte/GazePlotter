import { SampleBuffers, type SampleColumn } from '$lib/data/evidence/samples'

/**
 * The synthetic recording behind the committed samples fixture
 * (tests/fixtures/samples-v1.*): 300 rows of both eyes with origins and
 * pupils, 300 Hz times that cross zero and end at 2^53 and infinity, a blink
 * of NaN, every special f32 bit pattern and a run of random patterns. Never
 * change it: the fixture was encoded from it once.
 */
export const GOLDEN_ROWS = 300
export const GOLDEN_COLUMNS: SampleColumn[] = ['lx', 'ly', 'lox', 'loy', 'loz', 'lp', 'rx', 'ry', 'rox', 'roy', 'roz', 'rp']
export const GOLDEN_DISPLAY = { corners: [-255, 160, 30, 255, 160, 30, -255, 15, 0], widthPx: 1920, heightPx: 1080 }

const SPECIAL_F32 = [
  0x7fc00000, 0xffc00000, 0x7fc00001, 0xffc12345, 0x7f800001, 0xff800001, 0x7fbfffff, 0x7fffffff, 0xffffffff,
  0x00000000, 0x80000000, 0x00000001, 0x80000001, 0x007fffff, 0x807fffff, 0x00800000, 0x7f800000, 0xff800000,
  0x7f7fffff, 0xff7fffff, 0xffffffff, 0x00000000, 0x00000001, 0xffffffff,
]

export function goldenSamples(): SampleBuffers {
  const b = new SampleBuffers()
  b.begin(GOLDEN_ROWS, 'both', true, true)
  const head = [-Infinity, -Number.MAX_VALUE, -1e6, -5e-324, -0, 0, 5e-324, 2.2250738585072014e-308]
  const tail = [2 ** 53, 2 ** 53 + 2, Number.MAX_VALUE, Infinity]
  for (let i = 0; i < GOLDEN_ROWS; i++) {
    b.timeUs[i] = i < head.length ? head[i] : i >= GOLDEN_ROWS - tail.length ? tail[i - GOLDEN_ROWS + tail.length] : 1 + (i - head.length) * 3333.3333333333335
  }
  let seed = 20261209
  for (const [c, name] of GOLDEN_COLUMNS.entries()) {
    const values = b.column(name)
    const words = new Uint32Array(values.buffer, 0, GOLDEN_ROWS)
    for (let i = 0; i < GOLDEN_ROWS; i++) {
      if (i >= 40 && i < 52) values[i] = Number.NaN
      else if (i >= 100 && i < 100 + SPECIAL_F32.length) words[i] = SPECIAL_F32[(i + c) % SPECIAL_F32.length]
      else if (i >= 200 && i < 240) words[i] = seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
      else values[i] = 100 * (c + 1) + Math.sin(i / 7) * 25 + i / 3
    }
  }
  return b
}
