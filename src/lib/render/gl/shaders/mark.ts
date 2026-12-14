// The mark: soft edge and clip, then main, which picks the kind and writes the pixel.
import { SOFT_CLIP } from '../../coverage'
import { FIELD_BANDS, FIELD_GRID, FIELD_SPANS, FIELD_STRIDE, MARK_SOFT_CLIP } from '../../scene'
import { f } from './common'
import { RI_FIELDS, RI_HEAD } from './layout'

export const MARK_GLSL = `// ----- the mark ------------------------------------------------------------------------------

/** softEdge of coverage.ts. */
float softEdge(float inside, float over, float reach) {
  float l = min(max(over, 0.0), reach);
  return l < 1.0e-3 ? clamp01(inside + 0.5) : meanClamp((inside - 0.5) / l, (inside + 0.5) / l);
}

float clipCoverage(float px, float py, int flags) {
  if ((flags & HAS_CLIP) == 0) return 1.0;
  if ((flags & ${MARK_SOFT_CLIP}) != 0) {
    // softClipCoverage of coverage.ts against the mark's extent.
    float reach = ${f(SOFT_CLIP)} * vScale;
    return softEdge(px - vClip.x, vClip.x - vExtent.x, reach) * softEdge(vClip.z - px, vExtent.z - vClip.z, reach) *
      softEdge(py - vClip.y, vClip.y - vExtent.y, reach) * softEdge(vClip.w - py, vExtent.w - vClip.w, reach);
  }
  return cov1(vClip.x, vClip.z, px) * cov1(vClip.y, vClip.w, py);
}

void main() {
  float px = gl_FragCoord.x;
  float py = uTarget.y - gl_FragCoord.y;
  int kind = vInfo.x;
  int flags = vInfo.y;
  int row = vInfo.z;
  float clip = clipCoverage(px, py, flags);
  vec4 color;
  if (kind == RECT) {
    float cov = vParam.y > 0.0
      ? rectStrokeCoverage(vRect.x, vRect.y, vRect.z, vRect.w, vParam.x, vParam.y, px, py)
      : roundRectCoverage(vRect.x, vRect.y, vRect.z, vRect.w, vParam.x, px, py);
    color = vColor * cov;
  } else if (kind == DISC) {
    float cov = vParam.y > 0.0
      ? ringCoverage(vRect.x, vRect.y, vParam.x, vParam.y, px, py)
      : discCoverage(vRect.x, vRect.y, vParam.x, px, py);
    color = vColor * cov;
  } else if (kind == LINE) {
    color = vColor * lineCoverage(vRect.x, vRect.y, vRect.z, vRect.w, vParam.x, vParam.y, vParam.z, vParam.w > 0.5, px, py);
  } else if (kind == TRIANGLE) {
    color = vColor * triangleCoverage(vRect.x, vRect.y, vRect.z, vRect.w, int(vParam.x + 0.5), px, py);
  } else if (kind == SHADOW) {
    color = vColor * shadowCoverage(vRect.x, vRect.y, vRect.z, vRect.w, vParam.x, px, py);
  } else if (kind == GLYPH) {
    float dx = px - vRect.x;
    float dy = py - vRect.y;
    float lx = vAux.x * dx + vAux.y * dy;
    float ly = -vAux.y * dx + vAux.x * dy;
    float s = vAux.w;
    color = vColor * glyphCoverage(vInfo.w, (lx - vAux.z) / s, -ly / s, 1.0 / s);
  } else if (kind == FIELD) {
    int at = ${RI_FIELDS} + vInfo.w * ${FIELD_STRIDE / 4};
    uvec4 fa = rowI(row, at);
    uvec4 fb = rowI(row, at + 1);
    uvec4 fc = rowI(row, at + 2);
    uvec4 fd = rowI(row, at + 3);
    int paletteStart = int(rowI(row, ${RI_HEAD}).y);
    vec4 field = vec4(0.0);
    if (fa.x == ${FIELD_GRID}u) field = gridField(row, paletteStart, fa, fb, px, py);
    else if (fa.x == ${FIELD_SPANS}u) field = spanField(row, paletteStart, fa, fb, fc, fd, px, py);
    else if (fa.x == ${FIELD_BANDS}u) field = bandField(paletteStart, fa, fb, px, py);
    color = field * vColor.a;
  } else {
    color = imageField(vInfo.w, px, py) * vColor.a;
  }
  outColor = color * clip;
}
`
