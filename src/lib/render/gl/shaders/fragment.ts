// The fragment shader: the pieces in the order the program needs them declared. Each piece is its
// own module; the section comments inside them are the same ones the single file had.
import { BANDS_GLSL } from './bands'
import { COMMON, HEADER } from './common'
import { DATA_GLSL } from './data'
import { GRID_GLSL } from './grid'
import { IMAGE_GLSL } from './image'
import { MARK_GLSL } from './mark'
import { MIRROR_GLSL } from './mirror'
import { SPANS_GLSL } from './spans'

export const FRAGMENT_SHADER = `${HEADER}
uniform usampler2D uBlockU;
uniform sampler2D uBlockF;
uniform sampler2D uImage0;
uniform sampler2D uImage1;
uniform sampler2D uImage2;
uniform sampler2D uImage3;
uniform ivec2 uFontLayout;
${COMMON}
flat in ivec4 vInfo;
flat in vec4 vRect;
flat in vec4 vParam;
flat in vec4 vColor;
flat in vec4 vClip;
flat in vec4 vAux;
flat in vec4 vAux2;
flat in vec4 vExtent;
flat in uint vBase;
flat in float vScale;

out vec4 outColor;

` + MIRROR_GLSL + DATA_GLSL + GRID_GLSL + IMAGE_GLSL + BANDS_GLSL + SPANS_GLSL + MARK_GLSL
