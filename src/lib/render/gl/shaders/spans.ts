// SPANS fields: rows of segments evaluated per pixel, as exact dwell shares.
import { SPAN_EXACT_SEGMENTS, SPAN_SLOT_PASS, SPAN_STACK_FROM, SPAN_STACK_TO } from '../../coverage'
import { SPANS_VALUES, SPAN_PART_STRIDE, SPAN_ROW_STRIDE, SPAN_VALUE_ENTRY, SPAN_WEIGHT_STEPS } from '../../scene'
import { f } from './common'

export const SPANS_GLSL = `// ----- SPANS ---------------------------------------------------------------------------------

float shares[${SPAN_SLOT_PASS}];

/** A segment start relative to the base tick: subtracted as integers, then a float. */
float segTime(int at) { return float(int(blockU(at) - vBase)); }

/** Index of the last segment that starts at or before t, or -1. */
int findSeg(int starts, int n, float t) {
  int lo = -1;
  int hi = n;
  for (int it = 0; it < 34; it++) {
    if (hi - lo <= 1) break;
    int mid = (lo + hi) >> 1;
    if (segTime(starts + mid) <= t) lo = mid; else hi = mid;
  }
  return lo;
}

/** pos(t): segment j holding t plus the fraction of the way to the next start (its own end for the last). */
float segPos(int starts, int meta, uint styleBits, int n, int j, float t) {
  if (j < 0) return 0.0;
  float rs = segTime(starts + j);
  float re = j + 1 < n ? segTime(starts + j + 1) : rs + float(blockU(meta + j) >> styleBits);
  return float(j) + (re > rs ? clamp((t - rs) / (re - rs), 0.0, 1.0) : 1.0);
}

/** A row's local slot of a global slot: binary search of its ascending slot list. */
int localSlot(int list, int count, int slot) {
  int lo = 0, hi = count - 1;
  for (int it = 0; it < 32; it++) {
    if (lo > hi) break;
    int mid = (lo + hi) >> 1;
    int s = int(blockU(list + mid));
    if (s == slot) return mid;
    if (s < slot) lo = mid + 1; else hi = mid - 1;
  }
  return -1;
}

/** The overlap of segment j with [tA, tB]. */
float segOverlap(int starts, int meta, uint styleBits, int j, float tA, float tB) {
  float sr = segTime(starts + j);
  return max(min(sr + float(blockU(meta + j) >> styleBits), tB) - max(sr, tA), 0.0);
}

/**
 * Adds segment j's time in [tA, tB] by part weight to the shares of local slots [low, low +
 * SPAN_SLOT_PASS) of the row; returns its sparse colour times that time.
 */
vec4 addSegment(int palette, int starts, int meta, uint styleBits, int styles, int styleCount, int list, int rowSlots, int low, int j, float tA, float tB, float ry0, float rh, float py) {
  float o = segOverlap(starts, meta, styleBits, j, tA, tB);
  if (o <= 0.0) return vec4(0.0);
  int style = int(blockU(meta + j) & ((1u << styleBits) - 1u));
  int partFirst = int(blockF(styles + style * 2));
  int partCount = int(blockF(styles + style * 2 + 1));
  int parts = styles + styleCount * 2;
  vec4 acc = vec4(0.0);
  for (int q = 0; q < partCount; q++) {
    int at = parts + (partFirst + q) * ${SPAN_PART_STRIDE};
    int slot = int(blockF(at));
    int k = localSlot(list, rowSlots, slot) - low;
    if (k >= 0 && k < ${SPAN_SLOT_PASS}) shares[k] += o * blockF(at + 3) / ${f(SPAN_WEIGHT_STEPS)};
    acc += premul(paletteEntry(palette + slot)) * cov1(ry0 + blockF(at + 1) * rh, ry0 + blockF(at + 2) * rh, py);
  }
  return acc * o;
}

/** A value track's sums over segment j's time in [tA, tB]: value times time, finite time, all time. */
vec3 addValue(int starts, int meta, int values, int j, float tA, float tB) {
  float o = segOverlap(starts, meta, 0u, j, tA, tB);
  float v = blockF(values + j);
  return isMissing(v) ? vec3(0.0, 0.0, o) : vec3(v * o, o, o);
}

vec4 spanField(int row, int paletteStart, uvec4 fa, uvec4 fb, uvec4 fc, uvec4 fd, float px, float py) {
  bool valued = (fa.y & ${SPANS_VALUES}u) != 0u;
  int starts = int(fa.z);
  int meta = int(fa.w);
  int cum = int(fb.x);
  int rows = int(fb.y);
  int styles = int(fb.z);
  int styleCount = int(fb.w);
  int cumStep = max(int(fc.y), 1);
  int base = int(fc.z);
  uint styleBits = fd.x;
  int lists = int(fd.y);
  int r = int(vParam.y) * ${SPAN_ROW_STRIDE};
  int first = int(blockU(rows + r));
  int n = int(blockU(rows + r + 1));
  int cumFirst = int(blockU(rows + r + 2));
  int list = lists + int(blockU(rows + r + 3));
  int rowSlots = valued ? 0 : int(blockU(rows + r + 4));
  float rx0 = min(vRect.x, vRect.z), rx1 = max(vRect.x, vRect.z);
  float ry0 = min(vRect.y, vRect.w), ry1 = max(vRect.y, vRect.w);
  float rh = ry1 - ry0;
  float ta = vAux.x + (px - 0.5 - vAux.y) * vAux.z;
  float tb = vAux.x + (px + 0.5 - vAux.y) * vAux.z;
  float tA = clamp(min(ta, tb), vAux2.x, vAux2.y);
  float tB = clamp(max(ta, tb), vAux2.x, vAux2.y);
  if (!(tB > tA) || n <= 0) return vec4(0.0);
  int s0 = starts + first;
  int m0 = meta + first;
  int j0 = findSeg(s0, n, tA);
  int j1 = findSeg(s0, n, tB);
  if (j1 < 0) return vec4(0.0);
  int from = max(j0, 0);
  float span = tB - tA;
  bool exact = j1 - from + 1 <= ${SPAN_EXACT_SEGMENTS};
  // Edge segments one by one, whole blocks of the cumulative table between them.
  int e0 = (from + cumStep) / cumStep;
  int e1 = j1 / cumStep;
  int headEnd = exact ? j1 + 1 : min(e0 * cumStep, j1 + 1);
  int tailFrom = exact ? j1 + 1 : max(e1 * cumStep, headEnd);
  bool table = !exact && e1 > e0;

  if (valued) {
    int v0 = styles + first;
    vec3 sums = vec3(0.0);
    for (int j = from; j < headEnd; j++) sums += addValue(s0, m0, v0, j, tA, tB);
    for (int j = tailFrom; j <= j1; j++) sums += addValue(s0, m0, v0, j, tA, tB);
    if (table) {
      int a0 = cum + cumFirst + e0 * ${SPAN_VALUE_ENTRY};
      int a1 = cum + cumFirst + e1 * ${SPAN_VALUE_ENTRY};
      // Written out: sums[k] with a loop index is a dynamic vector index, emulated on D3D.
      sums += vec3(
        (blockF(a1) - blockF(a0)) + (blockF(a1 + 1) - blockF(a0 + 1)),
        (blockF(a1 + 2) - blockF(a0 + 2)) + (blockF(a1 + 3) - blockF(a0 + 3)),
        (blockF(a1 + 4) - blockF(a0 + 4)) + (blockF(a1 + 5) - blockF(a0 + 5)));
    }
    vec4 colour = vec4(0.0);
    if (sums.y > 0.0) colour += rampColor(row, paletteStart, base, sums.x / sums.y) * sums.y;
    if (sums.z - sums.y > 0.0) colour += rampColor(row, paletteStart, base, uintBitsToFloat(0x7fc00000u)) * (sums.z - sums.y);
    return colour / span * cov1(ry0, ry1, py) * cov1(rx0, rx1, px);
  }

  int palette = paletteStart + base;
  float density = segPos(s0, m0, styleBits, n, j1, tB) - segPos(s0, m0, styleBits, n, j0, tA);
  float w = smoothstep_(${f(SPAN_STACK_FROM)}, ${f(SPAN_STACK_TO)}, density);
  vec4 sparse = vec4(0.0);
  vec4 dense = vec4(0.0);
  float c = 0.0;
  // One pass per SPAN_SLOT_PASS local slots of the row; the first also sums the sparse colour.
  for (int low = 0; low == 0 || (w > 0.0 && low < rowSlots); low += ${SPAN_SLOT_PASS}) {
    for (int k = 0; k < ${SPAN_SLOT_PASS}; k++) shares[k] = 0.0;
    for (int j = from; j < headEnd; j++) {
      vec4 part = addSegment(palette, s0, m0, styleBits, styles, styleCount, list, rowSlots, low, j, tA, tB, ry0, rh, py);
      if (low == 0) sparse += part;
    }
    for (int j = tailFrom; j <= j1; j++) addSegment(palette, s0, m0, styleBits, styles, styleCount, list, rowSlots, low, j, tA, tB, ry0, rh, py);
    int passSlots = min(rowSlots - low, ${SPAN_SLOT_PASS});
    if (table) {
      int a0 = cum + cumFirst + e0 * rowSlots * 2 + low * 2;
      int a1 = cum + cumFirst + e1 * rowSlots * 2 + low * 2;
      for (int k = 0; k < passSlots; k++) {
        uint lo0 = blockU(a0 + 2 * k), hi0 = blockU(a0 + 2 * k + 1);
        uint lo1 = blockU(a1 + 2 * k), hi1 = blockU(a1 + 2 * k + 1);
        uint borrow = lo1 < lo0 ? 1u : 0u;
        shares[k] += (float(hi1 - hi0 - borrow) * 4294967296.0 + float(lo1 - lo0)) / ${f(SPAN_WEIGHT_STEPS)};
      }
    }
    if (w > 0.0) {
      for (int k = 0; k < passSlots; k++) {
        float s = shares[k] / span;
        dense += premul(paletteEntry(palette + int(blockU(list + low + k)))) * cov1(ry0 + c * rh, ry0 + (c + s) * rh, py);
        c += s;
      }
    }
    if (rowSlots <= ${SPAN_SLOT_PASS}) break;
  }
  // Past SPAN_EXACT_SEGMENTS the density is far above SPAN_STACK_TO, so w is 1 there.
  vec4 result = exact ? mix(sparse / span, dense, w) : dense;
  return result * cov1(rx0, rx1, px);
}

`
