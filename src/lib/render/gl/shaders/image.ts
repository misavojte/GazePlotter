// IMAGE fields: the texel reads, the taps and the grey and dim adjustment.
import { GREY_B, GREY_G, GREY_R, IMAGE_TAPS } from '../../coverage'
import { f } from './common'

export const IMAGE_GLSL = `// ----- IMAGE ---------------------------------------------------------------------------------

vec4 imageTexel(int unit, ivec2 p) {
  if (unit == 0) return texelFetch(uImage0, p, 0);
  if (unit == 1) return texelFetch(uImage1, p, 0);
  if (unit == 2) return texelFetch(uImage2, p, 0);
  return texelFetch(uImage3, p, 0);
}

ivec2 imageSize(int unit) {
  if (unit == 0) return textureSize(uImage0, 0);
  if (unit == 1) return textureSize(uImage1, 0);
  if (unit == 2) return textureSize(uImage2, 0);
  return textureSize(uImage3, 0);
}

vec4 imageField(int unit, float px, float py) {
  float x0 = min(vRect.x, vRect.z), x1 = max(vRect.x, vRect.z);
  float y0 = min(vRect.y, vRect.w), y1 = max(vRect.y, vRect.w);
  float fx0 = max(px - 0.5, x0), fx1 = min(px + 0.5, x1);
  float fy0 = max(py - 0.5, y0), fy1 = min(py + 0.5, y1);
  if (fx1 <= fx0 || fy1 <= fy0) return vec4(0.0);
  ivec2 size = imageSize(unit);
  if (size.x <= 0 || size.y <= 0) return vec4(0.0);
  vec4 acc = vec4(0.0);
  for (int j = 0; j < ${IMAGE_TAPS}; j++) {
    float sy = fy0 + (float(j) + 0.5) * (fy1 - fy0) / ${f(IMAGE_TAPS)};
    int j0; int j1; float wv;
    heldCell((sy - y0) / (y1 - y0) * float(size.y) - 0.5, size.y, j0, j1, wv);
    for (int i = 0; i < ${IMAGE_TAPS}; i++) {
      float sx = fx0 + (float(i) + 0.5) * (fx1 - fx0) / ${f(IMAGE_TAPS)};
      int i0; int i1; float wu;
      heldCell((sx - x0) / (x1 - x0) * float(size.x) - 0.5, size.x, i0, i1, wu);
      vec4 top = mix(premul(imageTexel(unit, ivec2(i0, j0))), premul(imageTexel(unit, ivec2(i1, j0))), wu);
      vec4 bottom = mix(premul(imageTexel(unit, ivec2(i0, j1))), premul(imageTexel(unit, ivec2(i1, j1))), wu);
      acc += mix(top, bottom, wv);
    }
  }
  acc *= (fx1 - fx0) * (fy1 - fy0) / ${f(IMAGE_TAPS * IMAGE_TAPS)};
  // imageAdjust of coverage.ts: grey by P1, then toward the mark's palette colour by P2.
  float grey = dot(acc.rgb, vec3(${GREY_R}, ${GREY_G}, ${GREY_B}));
  acc.rgb = mix(acc.rgb, vec3(grey), vParam.y);
  acc.rgb = mix(acc.rgb, vAux.rgb * acc.a, vParam.z);
  return acc;
}

`
