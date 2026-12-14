// The fragment shader's mirror of coverage.ts, function by function, with the same names.
import { FONT_BANDS } from '../../font'
import { f } from './common'
import { FONT_BAND_TEXELS } from './layout'

export const MIRROR_GLSL = `// ----- coverage.ts ---------------------------------------------------------------------------

float cov1(float a, float b, float c) { return min(max(min(b, c + 0.5) - max(a, c - 0.5), 0.0), 1.0); }
float clamp01(float v) { return min(max(v, 0.0), 1.0); }

float rectCoverage(float x0, float y0, float x1, float y1, float px, float py) {
  return cov1(min(x0, x1), max(x0, x1), px) * cov1(min(y0, y1), max(y0, y1), py);
}

float roundRectCoverage(float x0, float y0, float x1, float y1, float radius, float px, float py) {
  if (radius <= 0.0) return rectCoverage(x0, y0, x1, y1, px, py);
  float hx = 0.5 * abs(x1 - x0);
  float hy = 0.5 * abs(y1 - y0);
  float r = min(radius, min(hx, hy));
  float qx = r - min(px - min(x0, x1), max(x0, x1) - px);
  float qy = r - min(py - min(y0, y1), max(y0, y1) - py);
  float ox = max(qx, 0.0);
  float oy = max(qy, 0.0);
  float d = sqrt(ox * ox + oy * oy) + min(max(qx, qy), 0.0) - r;
  return clamp01(0.5 - d);
}

float rectStrokeCoverage(float x0, float y0, float x1, float y1, float radius, float stroke, float px, float py) {
  float ax = min(x0, x1), bx = max(x0, x1), ay = min(y0, y1), by = max(y0, y1);
  float outer = roundRectCoverage(ax, ay, bx, by, radius, px, py);
  if (bx - ax <= 2.0 * stroke || by - ay <= 2.0 * stroke) return outer;
  return max(outer - roundRectCoverage(ax + stroke, ay + stroke, bx - stroke, by - stroke, max(radius - stroke, 0.0), px, py), 0.0);
}

float discCoverage(float cx, float cy, float radius, float px, float py) {
  if (radius <= 0.0) return 0.0;
  float dx = px - cx, dy = py - cy;
  float d = sqrt(dx * dx + dy * dy);
  float rr = radius * radius;
  return rr < 1.0 / 3.0 ? clamp01(1.0 - d) * 3.0 * rr : clamp01(0.5 + sqrt(rr - 1.0 / 12.0) - d);
}

float ringCoverage(float cx, float cy, float radius, float stroke, float px, float py) {
  return max(discCoverage(cx, cy, radius, px, py) - discCoverage(cx, cy, radius - stroke, px, py), 0.0);
}

/** Dash pattern arithmetic along the line: whole periods by floor, a length, not a position. */
float dashLength(float a, float b, float dash, float gap) {
  float period = dash + gap;
  float fa = floor(a / period), fb = floor(b / period);
  return fb * dash + min(b - fb * period, dash) - fa * dash - min(a - fa * period, dash);
}

float lineCoverage(float ax, float ay, float bx, float by, float width, float dash, float gap, bool roundCaps, float px, float py) {
  float ex = bx - ax, ey = by - ay;
  float len = sqrt(ex * ex + ey * ey);
  float dirX = len > 0.0 ? ex / len : 1.0;
  float dirY = len > 0.0 ? ey / len : 0.0;
  float rx = px - ax, ry = py - ay;
  float sx = bx - px, sy = by - py;
  float alongA = rx * dirX + ry * dirY;
  float alongB = sx * dirX + sy * dirY;
  float across = alongA <= alongB ? ry * dirX - rx * dirY : sx * dirY - sy * dirX;
  float half_ = 0.5 * width;
  if (roundCaps && (alongA < 0.0 || alongB < 0.0)) {
    float cx = alongA < 0.0 ? rx : sx;
    float cy = alongA < 0.0 ? ry : sy;
    return cov1(-half_, half_, sqrt(cx * cx + cy * cy));
  }
  float on = min(0.5, alongA) + min(0.5, alongB);
  if (on <= 0.0) return 0.0;
  if (dash <= 0.0) return cov1(-half_, half_, across) * on;
  float period = dash + gap;
  float lo = max(alongA - 0.5, 0.0);
  float phase = lo - floor(lo / period) * period;
  return cov1(-half_, half_, across) * dashLength(phase, phase + on, dash, gap);
}

float triangleCoverage(float x0, float y0, float x1, float y1, int direction, float px, float py) {
  float ax = min(x0, x1), bx = max(x0, x1), ay = min(y0, y1), by = max(y0, y1);
  bool horizontal = direction == 0 || direction == 2;
  float depth = horizontal ? bx - ax : by - ay;
  float halfBase = 0.5 * (horizontal ? by - ay : bx - ax);
  float u = horizontal ? px - ax : py - ay;
  if (direction == 2 || direction == 3) u = depth - u;
  float v = abs(horizontal ? py - 0.5 * (ay + by) : px - 0.5 * (ax + bx));
  float slant = sqrt(depth * depth + halfBase * halfBase);
  if (slant <= 0.0) return 0.0;
  float d = max(-u, (u * halfBase + (v - halfBase) * depth) / slant);
  return clamp01(0.5 - d);
}

float erf_(float x) {
  float a = min(abs(x), 6.0);
  float p = 1.0 + a * (0.0705230784 + a * (0.0422820123 + a * (0.0092705272 + a * (0.0001520143 + a * (0.0002765672 + a * 0.0000430638)))));
  float p2 = p * p;
  float p4 = p2 * p2;
  float p8 = p4 * p4;
  float y = 1.0 - 1.0 / (p8 * p8);
  return x < 0.0 ? -y : y;
}

float shadowCoverage(float x0, float y0, float x1, float y1, float sigma, float px, float py) {
  float k = 1.0 / (max(sigma, 0.01) * 1.4142135623730951);
  float sx = erf_((px - min(x0, x1)) * k) - erf_((px - max(x0, x1)) * k);
  float sy = erf_((py - min(y0, y1)) * k) - erf_((py - max(y0, y1)) * k);
  return 0.25 * sx * sy;
}

float rampIntegral(float t) {
  float c = clamp01(t);
  return 0.5 * c * c + max(t - 1.0, 0.0);
}

float meanClamp(float a, float b) {
  // Wholly past either end first: far from the ramp, rampIntegral(b) - rampIntegral(a) cancels to
  // float32 noise that a short d would blow up.
  if (min(a, b) >= 1.0) return 1.0;
  if (max(a, b) <= 0.0) return 0.0;
  float d = b - a;
  return abs(d) < 1.0e-5 ? clamp01(0.5 * (a + b)) : (rampIntegral(b) - rampIntegral(a)) / d;
}

/** glyphCoverage of coverage.ts over the font texture. Band indices come from floor, positions do not. */
float glyphCoverage(int glyph, float ex, float ey, float h) {
  vec4 bb = fontTexel(glyph);
  float y0 = bb.y;
  float bandH = (bb.w - y0) / ${f(FONT_BANDS)};
  if (bandH <= 0.0) return 0.0;
  float xl = ex - 0.5 * h;
  float yb = ey - 0.5 * h;
  float yt = ey + 0.5 * h;
  int b0 = int(min(max(floor((yb - y0) / bandH), 0.0), ${f(FONT_BANDS - 1)}));
  int b1 = int(min(max(floor((yt - y0) / bandH), 0.0), ${f(FONT_BANDS - 1)}));
  float acc = 0.0;
  for (int b = b0; b <= b1; b++) {
    float lo = max(yb, y0 + float(b) * bandH);
    float hi = min(yt, y0 + float(b + 1) * bandH);
    if (hi <= lo) continue;
    vec4 bt = fontTexel(uFontLayout.x + glyph * ${FONT_BAND_TEXELS} + (b >> 1));
    vec2 range = (b & 1) == 0 ? bt.xy : bt.zw;
    int first = int(range.x);
    int end = first + int(range.y);
    for (int s = first; s < end; s++) {
      vec4 sg = fontTexel(uFontLayout.y + s);
      float ca = min(max(sg.y, lo), hi);
      float cb = min(max(sg.w, lo), hi);
      if (ca == cb) continue;
      float slope = (sg.z - sg.x) / (sg.w - sg.y);
      float x1 = sg.x + (ca - sg.y) * slope;
      float x2 = sg.x + (cb - sg.y) * slope;
      acc += (cb - ca) / h * meanClamp((x1 - xl) / h, (x2 - xl) / h);
    }
  }
  return min(abs(acc), 1.0);
}

`
