// GRID fields: hard cells, the smooth blend and the pooled pyramid.
import { GRID_POOL_FROM, GRID_POOL_SPAN, GRID_POOL_TO, GRID_TAPS } from '../../coverage'
import { GRID_POOL, GRID_SMOOTH } from '../../scene'
import { f } from './common'

export const GRID_GLSL = `// ----- GRID ----------------------------------------------------------------------------------

/** One axis of a hard grid: the cells under the pixel's footprint and their overlap in cell units. */
void gridAxis(float p, float start, float cell, int n, out int idx[${GRID_TAPS}], out float wt[${GRID_TAPS}]) {
  float a = clamp((p - 0.5 - start) / cell, 0.0, float(n));
  float b = clamp((p + 0.5 - start) / cell, 0.0, float(n));
  for (int t = 0; t < ${GRID_TAPS}; t++) { idx[t] = 0; wt[t] = 0.0; }
  if (b - a <= ${f(GRID_TAPS - 1)}) {
    int i0 = int(floor(a));
    for (int t = 0; t < ${GRID_TAPS}; t++) {
      int i = i0 + t;
      if (i >= n) break;
      float w = min(b, float(i + 1)) - max(a, float(i));
      if (w > 0.0) { idx[t] = i; wt[t] = w; }
    }
  } else {
    float part = (b - a) / ${f(GRID_TAPS)};
    for (int t = 0; t < ${GRID_TAPS}; t++) {
      float c = a + (float(t) + 0.5) * part;
      idx[t] = min(int(floor(c)), n - 1);
      wt[t] = part;
    }
  }
}

/** Between two values by a weight; a weight of 0 or 1 takes one value alone, so a missing neighbour does not spread. */
float held(float a, float b, float w) { return w <= 0.0 ? a : w >= 1.0 ? b : mix(a, b, w); }

/** Bilinear between cell centres, held at the border: the lower cell and the weight of the upper. */
void heldCell(float u, int n, out int i0, out int i1, out float w) {
  float uc = clamp(u, 0.0, float(n - 1));
  i0 = min(int(floor(uc)), max(n - 2, 0));
  i1 = min(i0 + 1, n - 1);
  w = uc - float(i0);
}

float smoothstep_(float lo, float hi, float v) {
  float t = clamp01((v - lo) / (hi - lo));
  return t * t * (3.0 - 2.0 * t);
}

/** poolLevel of coverage.ts. */
int poolLevel(float d) {
  int k = 0;
  float span = ${f(GRID_POOL_SPAN)};
  for (int i = 0; i < 30; i++) {
    if (d <= span) break;
    span *= 2.0;
    k++;
  }
  return k;
}

/** poolMax of painter.ts: the largest level-k value over the footprint, NaN only when all are. */
float poolMax(int values, int pyramid, int cols, int rows, float ax, float bx, float ay, float by, int k) {
  int c = cols;
  int r = rows;
  int at = values;
  if (k > 0) {
    at = pyramid;
    for (int i = 1; i <= 30; i++) {
      c = (c + 1) >> 1;
      r = (r + 1) >> 1;
      if (i == k) break;
      at += c * r;
    }
  }
  float scale = exp2(float(k));
  int i0 = min(int(floor(ax / scale)), c - 1);
  int j0 = min(int(floor(ay / scale)), r - 1);
  bool found = false;
  float best = 0.0;
  // The cells that start before the footprint's end.
  for (int j = j0; j < r && float(j) * scale < by; j++) {
    for (int i = i0; i < c && float(i) * scale < bx; i++) {
      float v = blockF(at + j * c + i);
      if (isMissing(v)) continue;
      if (!found || v > best) best = v;
      found = true;
    }
  }
  return found ? best : uintBitsToFloat(0x7fc00000u);
}

vec4 gridField(int row, int paletteStart, uvec4 fa, uvec4 fb, float px, float py) {
  int values = int(fa.z);
  int cols = int(fa.w);
  int rows = int(fb.x);
  int ramp = int(fb.y);
  int pyramid = int(fb.z);
  float x0 = min(vRect.x, vRect.z), x1 = max(vRect.x, vRect.z);
  float y0 = min(vRect.y, vRect.w), y1 = max(vRect.y, vRect.w);
  if (cols <= 0 || rows <= 0) return vec4(0.0);
  float cw = (x1 - x0) / float(cols);
  float ch = (y1 - y0) / float(rows);
  if (!(cw > 0.0) || !(ch > 0.0)) return vec4(0.0);
  if ((fa.y & ${GRID_SMOOTH}u) == 0u) {
    float ax = clamp((px - 0.5 - x0) / cw, 0.0, float(cols)), bx = clamp((px + 0.5 - x0) / cw, 0.0, float(cols));
    float ay = clamp((py - 0.5 - y0) / ch, 0.0, float(rows)), by = clamp((py + 0.5 - y0) / ch, 0.0, float(rows));
    if (!(bx > ax) || !(by > ay)) return vec4(0.0);
    float d = max(bx - ax, by - ay);
    float pooled = fa.y == ${GRID_POOL}u ? smoothstep_(${f(GRID_POOL_FROM)}, ${f(GRID_POOL_TO)}, d) : 0.0;
    vec4 acc = vec4(0.0);
    if (pooled < 1.0) {
      int ix[${GRID_TAPS}]; float wx[${GRID_TAPS}]; int iy[${GRID_TAPS}]; float wy[${GRID_TAPS}];
      gridAxis(px, x0, cw, cols, ix, wx);
      gridAxis(py, y0, ch, rows, iy, wy);
      for (int b = 0; b < ${GRID_TAPS}; b++) {
        if (wy[b] <= 0.0) continue;
        for (int a = 0; a < ${GRID_TAPS}; a++) {
          if (wx[a] <= 0.0) continue;
          acc += rampColor(row, paletteStart, ramp, blockF(values + iy[b] * cols + ix[a])) * (wx[a] * wy[b]);
        }
      }
      acc *= cw * ch * (1.0 - pooled);
    }
    if (pooled > 0.0) {
      float v = poolMax(values, cols * rows > 1 ? pyramid : values, cols, rows, ax, bx, ay, by, poolLevel(d));
      acc += rampColor(row, paletteStart, ramp, v) * ((bx - ax) * cw * (by - ay) * ch * pooled);
    }
    return acc;
  }
  float fx0 = max(px - 0.5, x0), fx1 = min(px + 0.5, x1);
  float fy0 = max(py - 0.5, y0), fy1 = min(py + 0.5, y1);
  if (fx1 <= fx0 || fy1 <= fy0) return vec4(0.0);
  vec4 acc = vec4(0.0);
  for (int j = 0; j < ${GRID_TAPS}; j++) {
    float sy = fy0 + (float(j) + 0.5) * (fy1 - fy0) / ${f(GRID_TAPS)};
    int j0; int j1; float wv;
    heldCell((sy - y0) / ch - 0.5, rows, j0, j1, wv);
    for (int i = 0; i < ${GRID_TAPS}; i++) {
      float sx = fx0 + (float(i) + 0.5) * (fx1 - fx0) / ${f(GRID_TAPS)};
      int i0; int i1; float wu;
      heldCell((sx - x0) / cw - 0.5, cols, i0, i1, wu);
      float top = held(blockF(values + j0 * cols + i0), blockF(values + j0 * cols + i1), wu);
      float bottom = held(blockF(values + j1 * cols + i0), blockF(values + j1 * cols + i1), wu);
      acc += rampColor(row, paletteStart, ramp, held(top, bottom, wv));
    }
  }
  return acc / ${f(GRID_TAPS * GRID_TAPS)} * ((fx1 - fx0) * (fy1 - fy0));
}

`
