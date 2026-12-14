// Colours (premultiply, missing values, ramps) and reads of the integer and float block arrays.
import { RAMP_STEPPED } from '../../scene'
import { RF_RAMPS } from './layout'

export const DATA_GLSL = `// ----- colours -------------------------------------------------------------------------------

vec4 premul(vec4 c) { return vec4(c.rgb * c.a, c.a); }

bool isMissing(float v) { return (floatBitsToUint(v) & 0x7fffffffu) > 0x7f800000u; }

/** The RAMP of scene.ts, premultiplied. Indices are the scene's palette indices. */
vec4 rampColor(int row, int paletteStart, int ramp, float v) {
  vec4 a = rowF(row, ${RF_RAMPS} + ramp * 2);
  vec4 b = rowF(row, ${RF_RAMPS} + ramp * 2 + 1);
  int first = int(a.x);
  int count = int(a.y);
  if (isMissing(v)) return b.x < 0.0 ? vec4(0.0) : premul(paletteEntry(paletteStart + int(b.x)));
  float t = b.w == b.z ? (v < b.z ? -1.0 : v > b.w ? 2.0 : 0.0) : (v - b.z) / (b.w - b.z);
  if (t < 0.0) return premul(paletteEntry(paletteStart + (a.z < 0.0 ? first : int(a.z))));
  if (t > 1.0) return premul(paletteEntry(paletteStart + (a.w < 0.0 ? first + count - 1 : int(a.w))));
  if ((int(b.y) & ${RAMP_STEPPED}) != 0) return premul(paletteEntry(paletteStart + first + min(int(floor(t * float(count))), count - 1)));
  float s = t * float(count - 1);
  int i = min(int(floor(s)), count - 2);
  return premul(mix(paletteEntry(paletteStart + first + i), paletteEntry(paletteStart + first + i + 1), s - float(i)));
}

// ----- blocks --------------------------------------------------------------------------------

uint blockU(int i) { return texelFetch(uBlockU, lin(i), 0).r; }
float blockF(int i) { return texelFetch(uBlockF, lin(i), 0).r; }

`
