// The vertex shader: one mark's six vertices from the mark arena and the parameter rows.
import { SHADOW_REACH } from '../../coverage'
import { FADE_MS } from '../../placement'
import {
  FIELD_SPANS, FIELD_STRIDE, MARK_GROW, MARK_KEEP_INSIDE, MARK_NOW_X0, MARK_NOW_X1, MARK_ROUND_CAPS, MARK_TIMED, NONE8,
  PLACE_CHANNELS,
} from '../../scene'
import { COMMON, HEADER, f } from './common'
import { RF_BOXES, RF_FADES, RF_HEAD, RF_PLACE, RF_SCALES, RF_TIME, RI_BOXES, RI_FIELDS, RI_HEAD, RI_SCALES } from './layout'

/** A line whose end points lie within this many device pixels of the target's centre gets a quad along the segment; farther ones keep their clamped box, where float32 corners would be coarse. */
const LINE_QUAD_REACH = 16384


export const VERTEX_SHADER = `${HEADER}
uniform sampler2D uMarkF;
uniform usampler2D uMarkI;
uniform usampler2D uMarkRow;
uniform float uClock;
/** The first mark of the run drawn: an instance is a mark, its four vertices a triangle strip. */
uniform int uMarkStart;
${COMMON}
flat out ivec4 vInfo;
flat out vec4 vRect;
flat out vec4 vParam;
flat out vec4 vColor;
flat out vec4 vClip;
flat out vec4 vAux;
flat out vec4 vAux2;
flat out vec4 vExtent;
flat out uint vBase;
flat out float vScale;

/** fadeValue of placement.ts. */
float fadeValue(int row, int c) {
  float from = rowFloat(row, ${RF_FADES}, c * 3);
  float to = rowFloat(row, ${RF_FADES}, c * 3 + 1);
  if (from == to) return to;
  float t = clamp((uClock - rowFloat(row, ${RF_FADES}, c * 3 + 2)) / ${f(FADE_MS)}, 0.0, 1.0);
  return from + (to - from) * t;
}

/** channelValue of placement.ts. */
float channelValue(int row, int c) {
  if (c == ${NONE8}) return 1.0;
  return c < ${PLACE_CHANNELS} ? rowFloat(row, ${RF_PLACE}, c) : fadeValue(row, c - ${PLACE_CHANNELS});
}

/** axisUnit of placement.ts: the tick minus the window origin in 32-bit integers, then the fraction, over the length. */
float axisUnit(int row, int box, int axis, float unit, uint tick) {
  int s = int((rowWord(row, ${RI_BOXES}, box) >> uint(axis * 8)) & 255u);
  if (s == ${NONE8}) return unit;
  uint whole = rowWord(row, ${RI_SCALES}, s);
  vec4 w = rowF(row, ${RF_SCALES} + s);
  int delta = int(tick - whole);
  return (float(delta) - w.x) / w.y;
}

/** nowUnit of placement.ts: the playback time from the window origin plus a signed offset in ticks, over the length. */
float nowUnit(int row, int box, uint offset) {
  int s = int(rowWord(row, ${RI_BOXES}, box) & 255u);
  if (s == ${NONE8}) return -1.0e9;
  vec4 w = rowF(row, ${RF_SCALES} + s);
  return (w.z + float(int(offset))) / w.y;
}

void main() {
  int m = uMarkStart + gl_InstanceID;
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));

  vec4 u = texelFetch(uMarkF, lin(m * 3), 0);
  vec4 o = texelFetch(uMarkF, lin(m * 3 + 1), 0);
  vec4 p = texelFetch(uMarkF, lin(m * 3 + 2), 0);
  uvec4 ia = texelFetch(uMarkI, lin(m * 2), 0);
  uvec4 ib = texelFetch(uMarkI, lin(m * 2 + 1), 0);
  int row = int(texelFetch(uMarkRow, lin(m), 0).r);

  int kind = int(ia.x & 255u);
  int box = int((ia.x >> 8) & 255u);
  int clip = int((ia.x >> 16) & 255u);
  int flags = int(ia.x >> 24);
  int pal = int(ia.y & 65535u);
  int fade = int((ia.y >> 16) & 255u);
  int turn = int(ia.y >> 24);

  vec4 head = rowF(row, ${RF_HEAD});
  vec2 org = head.xy;
  float cs = head.z;
  vec4 bx = rowF(row, ${RF_BOXES} + box);
  vec2 b0 = org + bx.xy;
  // markPoints: plot origin + box origin + unit * box size + offset * content scale.
  float ux0 = (flags & ${MARK_NOW_X0}) != 0 ? nowUnit(row, box, ib.x) : axisUnit(row, box, 0, u.x, ib.x);
  float ux1 = (flags & ${MARK_NOW_X1}) != 0 ? nowUnit(row, box, ib.y) : axisUnit(row, box, 0, u.z, ib.y);
  vec2 p0 = b0 + vec2(ux0, axisUnit(row, box, 1, u.y, ib.z)) * bx.zw + o.xy * cs;
  vec2 p1 = b0 + vec2(ux1, axisUnit(row, box, 1, u.w, ib.w)) * bx.zw + o.zw * cs;

  float alpha = head.w * channelValue(row, fade);
  float progress = 1.0;
  bool parked = rowF(row, ${RF_TIME}).z > 0.5;
  // A mark that follows the time is not drawn while parked.
  if (parked && (flags & ${MARK_NOW_X0 | MARK_NOW_X1}) != 0) alpha = 0.0;
  if ((flags & ${MARK_TIMED}) != 0 && !parked) {
    // timedAlpha and timedProgress of placement.ts.
    uint whole = rowI(row, ${RI_HEAD}).x;
    vec4 time = rowF(row, ${RF_TIME});
    float sinceStart = float(int(whole - ia.z)) + time.x;
    float timed;
    if (sinceStart < 0.0) {
      timed = 0.0;
    } else {
      float sinceEnd = float(int(whole - ia.w)) + time.x;
      if (sinceEnd <= 0.0) timed = 1.0;
      else if (time.y <= 0.0) timed = 0.0;
      else timed = 1.0 - min(sinceEnd / time.y, 1.0);
    }
    alpha *= timed;
    int span = int(ia.w - ia.z);
    progress = span > 0 ? clamp(sinceStart / float(span), 0.0, 1.0) : (sinceStart >= 0.0 ? 1.0 : 0.0);
  }

  int paletteStart = int(rowI(row, ${RI_HEAD}).y);
  int index = 0;
  int extra = 0;
  if (kind == FIELD || kind == IMAGE) {
    // A field or an image brings its own colours: the mark carries only the factor.
    vColor = vec4(alpha);
  } else {
    vec4 colour = paletteEntry(paletteStart + pal);
    alpha *= colour.a;
    vColor = vec4(colour.rgb * alpha, alpha);
  }

  vClip = vec4(0.0);
  if (clip != ${NONE8}) {
    vec4 cb = rowF(row, ${RF_BOXES} + clip);
    vClip = vec4(org + cb.xy, org + cb.xy + cb.zw);
    extra |= HAS_CLIP;
  }

  vRect = vec4(p0, p1);
  vParam = p;
  vAux = vec4(0.0);
  vAux2 = vec4(0.0);
  vBase = 0u;
  vScale = cs;
  // softExtent of painter.ts: the mark's own extent, which a soft clip measures.
  vExtent = vec4(min(p0, p1), max(p0, p1));
  vec2 lo = min(p0, p1) - 1.0;
  vec2 hi = max(p0, p1) + 1.0;
  vec2 pos = vec2(0.0);
  bool oriented = false;
  bool hidden = alpha <= 0.0;

  if (kind == GLYPH) {
    int g = int(p.x);
    float s = p.y * cs;
    vec4 bb = fontTexel(g);
    float theta = turn == ${NONE8} ? 0.0 : channelValue(row, turn);
    float k = turn == ${NONE8} ? 1.0 : channelValue(row, turn + 1);
    if ((flags & ${MARK_KEEP_INSIDE}) != 0 && clip != ${NONE8}) {
      // keepInside of coverage.ts on each axis, as markPoints moves the anchor.
      vec2 k0 = vec2((p.z + o.w) * cs, u.z * cs);
      vec2 k1 = vec2((p.w + o.w) * cs, u.w * cs);
      vec2 held = clamp(p0, vClip.xy, vClip.zw);
      p0 += max(vClip.xy - (held + k0), 0.0) + min(vClip.zw - (held + k1), 0.0);
      vRect.xy = p0;
    }
    float pen = (o.z + o.w * k) * cs;
    float pad = 1.0 / s;
    vec2 em = mix(bb.xy - pad, bb.zw + pad, corner);
    vec2 local = vec2(pen + em.x * s, -em.y * s);
    vec2 cs2 = turnVector(theta);
    float ct = cs2.x;
    float st = cs2.y;
    pos = p0 + vec2(ct * local.x - st * local.y, st * local.x + ct * local.y);
    // glyphExtent of coverage.ts: the run's line box, turned.
    float along = o.w * k;
    vec2 e0 = vec2(1.0e30), e1 = vec2(-1.0e30);
    for (int q = 0; q < 4; q++) {
      vec2 l = vec2((q & 1) != 0 ? p.w + along : p.z + along, (q & 2) != 0 ? u.w : u.z) * cs;
      vec2 e = p0 + vec2(ct * l.x - st * l.y, st * l.x + ct * l.y);
      e0 = min(e0, e);
      e1 = max(e1, e);
    }
    vExtent = vec4(e0, e1);
    vAux = vec4(ct, st, pen, s);
    vAux2 = bb;
    index = g;
    hidden = hidden || !(s > 0.0) || bb.w <= bb.y;
  } else {
    if (kind == RECT) {
      vParam = vec4(p.x * cs, p.y * cs, 0.0, 0.0);
    } else if (kind == DISC) {
      // discSize of painter.ts: the grown radius, times the size channel.
      float size = channelValue(row, turn);
      float r = p.x;
      if ((flags & ${MARK_GROW}) != 0 && (flags & ${MARK_TIMED}) != 0) r = p.z + (p.x - p.z) * sqrt(progress);
      r *= size * cs;
      vParam = vec4(r, p.y * size * cs, 0.0, 0.0);
      lo = p0 - r - 1.0;
      hi = p0 + r + 1.0;
      vExtent = vec4(p0 - max(r, 0.0), p0 + max(r, 0.0));
    } else if (kind == LINE) {
      float w = p.x * cs;
      vParam = vec4(w, p.y * cs, p.z * cs, (flags & ${MARK_ROUND_CAPS}) != 0 ? 1.0 : 0.0);
      lo -= 0.5 * w;
      hi += 0.5 * w;
      vExtent += vec4(-0.5 * w, -0.5 * w, 0.5 * w, 0.5 * w);
      // lineCoverage is zero past 0.5 w + 0.5 of the segment along and across, so the quad can lie
      // along the segment instead of over its bounding box: a long diagonal covers a thin strip,
      // not the empty triangle around it. Clamping the corners to the target is exact only for an
      // axis-aligned box, so a line reaching far outside the view keeps the box.
      vec2 reach = max(abs(p0 - 0.5 * uTarget), abs(p1 - 0.5 * uTarget));
      if (max(reach.x, reach.y) < ${f(LINE_QUAD_REACH)}) {
        vec2 seg = p1 - p0;
        float len = length(seg);
        vec2 dir = len > 0.0 ? seg / len : vec2(1.0, 0.0);
        float pad = 0.5 * w + 1.0;
        pos = p0 + dir * mix(-pad, len + pad, corner.x) + vec2(-dir.y, dir.x) * mix(-pad, pad, corner.y);
        oriented = true;
      }
    } else if (kind == SHADOW) {
      float sigma = p.x * cs;
      vParam = vec4(sigma, 0.0, 0.0, 0.0);
      lo -= ${f(SHADOW_REACH)} * sigma;
      hi += ${f(SHADOW_REACH)} * sigma;
    } else if (kind == FIELD) {
      index = int(p.x);
      int fieldKind = int(rowWord(row, ${RI_FIELDS}, index * ${FIELD_STRIDE}));
      if (fieldKind == ${FIELD_SPANS}) {
        // The time at device x, relative to a base tick, so the base is subtracted as integers.
        uint x0 = ib.x;
        uint x1 = ib.y;
        int s = int(rowWord(row, ${RI_BOXES}, box) & 255u);
        uint base;
        if (s != ${NONE8}) {
          base = rowWord(row, ${RI_SCALES}, s);
          vec4 w = rowF(row, ${RF_SCALES} + s);
          vAux = vec4(w.x, b0.x, w.y / bx.z, 0.0);
        } else {
          base = x0;
          vAux = vec4(0.0, p0.x, float(int(x1 - x0)) / (p1.x - p0.x), 0.0);
        }
        vBase = base;
        vAux2 = vec4(float(int(x0 - base)), float(int(x1 - base)), 0.0, 0.0);
      }
    } else if (kind == IMAGE) {
      index = int(p.x);
      // The colour a dimmed image goes toward (scene.ts, IMAGE).
      vAux = paletteEntry(paletteStart + pal);
    }
    // The quad held to the target: a mark reaching far outside the view still gives a small quad.
    if (!oriented) pos = clamp(mix(lo, hi, corner), vec2(-1.0), uTarget + 1.0);
  }
  if (hidden) pos = vec2(-1.0e6);
  vInfo = ivec4(kind, flags | extra, row, index);
  gl_Position = vec4(pos.x / uTarget.x * 2.0 - 1.0, 1.0 - pos.y / uTarget.y * 2.0, 0.0, 1.0);
}
`
