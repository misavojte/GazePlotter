// What both programs begin with: the version header, the mark kinds and the row and texture reads.
import { MARK } from '../../scene'
import { LINEAR_WIDTH } from '../resources'

/** Bit of vInfo.y beside the mark flags. */
const HAS_CLIP = 256

export const f = (v: number): string => (Number.isInteger(v) ? v.toFixed(1) : String(v))
const HALF_PI = 1.5707963267948966

export const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
`

export const COMMON = `
const int RECT = ${MARK.RECT}, DISC = ${MARK.DISC}, LINE = ${MARK.LINE}, TRIANGLE = ${MARK.TRIANGLE};
const int SHADOW = ${MARK.SHADOW}, GLYPH = ${MARK.GLYPH}, FIELD = ${MARK.FIELD}, IMAGE = ${MARK.IMAGE};
const int HAS_CLIP = ${HAS_CLIP};

uniform sampler2D uRowF;
uniform usampler2D uRowI;
uniform sampler2D uPalette;
uniform sampler2D uFont;
uniform vec2 uTarget;

ivec2 lin(int t) { return ivec2(t & ${LINEAR_WIDTH - 1}, t >> ${Math.log2(LINEAR_WIDTH)}); }
vec4 rowF(int row, int k) { return texelFetch(uRowF, ivec2(k, row), 0); }
uvec4 rowI(int row, int k) { return texelFetch(uRowI, ivec2(k, row), 0); }
// Component i of a texel by a one-hot mask, not v[i]: a dynamic index into a vector is emulated
// with branches on D3D (ANGLE warns it is slow). Exact for every bit pattern, Inf and NaN included.
uint pick(uvec4 v, int i) {
  uvec4 m = uvec4(equal(ivec4(i), ivec4(0, 1, 2, 3))) * 0xffffffffu;
  return (v.x & m.x) | (v.y & m.y) | (v.z & m.z) | (v.w & m.w);
}
float rowFloat(int row, int base, int i) { return uintBitsToFloat(pick(floatBitsToUint(rowF(row, base + (i >> 2))), i & 3)); }
uint rowWord(int row, int base, int i) { return pick(rowI(row, base + (i >> 2)), i & 3); }
vec4 fontTexel(int t) { return texelFetch(uFont, lin(t), 0); }
vec4 paletteEntry(int index) { return texelFetch(uPalette, lin(index), 0); }

/** turnVector of coverage.ts: cosine and sine by whole quarter turns and a Taylor series. */
vec2 turnVector(float theta) {
  float q = floor(theta / ${HALF_PI} + 0.5);
  float r = theta - q * ${HALF_PI};
  float r2 = r * r;
  float s = r * (1.0 + r2 * (${-1 / 6} + r2 * (${1 / 120} + r2 * (${-1 / 5040} + r2 * (${1 / 362880} + r2 * (${-1 / 39916800} + r2 * (${1 / 6227020800} + r2 * ${-1 / 1307674368000})))))));
  float c = 1.0 + r2 * (-0.5 + r2 * (${1 / 24} + r2 * (${-1 / 720} + r2 * (${1 / 40320} + r2 * (${-1 / 3628800} + r2 * (${1 / 479001600} + r2 * (${-1 / 87178291200} + r2 * ${1 / 20922789888000})))))));
  int n = int(q) & 3;
  return n == 0 ? vec2(c, s) : n == 1 ? vec2(-s, c) : n == 2 ? vec2(-c, -s) : vec2(s, -c);
}
`
