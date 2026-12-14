// BANDS fields: filled areas between two curves.
export const BANDS_GLSL = `// ----- BANDS ---------------------------------------------------------------------------------

/** bandPiece of coverage.ts. */
float bandPiece(float w, float a0, float a1, float b0, float b1, float py) {
  if (!(w > 0.0)) return 0.0;
  float lo = py - 0.5;
  float d0 = a0 - b0, d1 = a1 - b1;
  if (d0 * d1 >= 0.0) return abs(meanClamp(a0 - lo, a1 - lo) - meanClamp(b0 - lo, b1 - lo)) * w;
  float t = d0 / (d0 - d1);
  float am = a0 + (a1 - a0) * t, bm = b0 + (b1 - b0) * t;
  return abs(meanClamp(a0 - lo, am - lo) - meanClamp(b0 - lo, bm - lo)) * w * t +
    abs(meanClamp(am - lo, a1 - lo) - meanClamp(bm - lo, b1 - lo)) * w * (1.0 - t);
}

vec4 bandField(int paletteStart, uvec4 fa, uvec4 fb, float px, float py) {
  int xs = int(fa.z);
  int ys = int(fa.w);
  int n = int(fb.x);
  int lines = int(fb.y);
  int base = paletteStart + int(fb.z);
  int firstLayer = int(vParam.y);
  int last = min(firstLayer + int(vParam.z), lines - 1);
  float x0 = min(vRect.x, vRect.z), x1 = max(vRect.x, vRect.z);
  float y0 = min(vRect.y, vRect.w), y1 = max(vRect.y, vRect.w);
  float rw = x1 - x0, h = y1 - y0;
  if (!(rw > 0.0) || !(h > 0.0) || n < 2) return vec4(0.0);
  float uA = (max(px - 0.5, x0) - x0) / rw;
  float uB = (min(px + 0.5, x1) - x0) / rw;
  if (!(uB > uA)) return vec4(0.0);
  // bandSegment of painter.ts: the last point at or before uA, at least 0.
  int lo = 0, hi = n - 1, i0 = 0;
  for (int it = 0; it < 32; it++) {
    if (lo > hi) break;
    int mid = (lo + hi) >> 1;
    if (blockF(xs + mid) <= uA) { i0 = mid; lo = mid + 1; } else hi = mid - 1;
  }
  vec4 acc = vec4(0.0);
  for (int layer = firstLayer; layer < last; layer++) {
    float cover = 0.0;
    for (int i = i0; i < n - 1; i++) {
      float xi = blockF(xs + i);
      if (xi >= uB) break;
      float xn = blockF(xs + i + 1);
      float xa = max(xi, uA), xb = min(xn, uB);
      if (!(xb > xa)) continue;
      float span = xn - xi;
      float ta = (xa - xi) / span, tb = (xb - xi) / span;
      int la = ys + layer * n + i, lb = ys + (layer + 1) * n + i;
      float ya = blockF(la), yan = blockF(la + 1), yb = blockF(lb), ybn = blockF(lb + 1);
      cover += bandPiece((xb - xa) * rw, y0 + (ya + (yan - ya) * ta) * h, y0 + (ya + (yan - ya) * tb) * h,
        y0 + (yb + (ybn - yb) * ta) * h, y0 + (yb + (ybn - yb) * tb) * h, py);
    }
    acc += premul(paletteEntry(base + layer)) * cover;
  }
  return acc;
}

`
