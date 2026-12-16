// The colours, type sizes and spacing every chrome helper and kit draws with, read from the tokens
// the plots use today. Colours are RGBA in encoded sRGB, 0 to 1, straight alpha (scene.ts, PALETTE).
//
// Imported from leaf modules only (no Svelte, no document), so the engine runs in Node and in a
// worker. Values whose source today lives in a module that pulls Svelte or the DOM, or in a file
// the engine switch deletes, are copied here with their source named; at the switch this file
// becomes their one home.
import { INACTIVE_COLOR, UI_COLORS } from '$lib/color/palettes'
import { sampleRamp, type ColorRamp } from '$lib/color/scale'
import { JOIN_TICK_COLOR } from '$lib/plots/shared/timelineUtils'
import { typographicMinus } from '$lib/shared/format'
import { FACE_REGULAR, FACE_SEMIBOLD, type Typesetter } from '../font'
import type { SceneBuilder } from '../scene'
import type { LegendSpec } from './legend'
import type { NamesSpec } from './names'

// ---------------------------------------------------------------------------------------------
// Colour parsing
// ---------------------------------------------------------------------------------------------

function hexChannel(value: string, from: number, length: number): number {
  const v = parseInt(value.slice(from, from + length), 16)
  return length === 1 ? (v * 17) / 255 : v / 255
}

/**
 * A CSS colour of the app's styling into out[at .. at + 3]: #rgb, #rgba, #rrggbb, #rrggbbaa,
 * rgb() and rgba(). Anything else reads as mid grey, so a broken colour shows instead of vanishing.
 */
export function parseCssColor(css: string, out: Float32Array, at: number): void {
  const value = css.trim().toLowerCase()
  let r = 0.5
  let g = 0.5
  let b = 0.5
  let a = 1
  const isHex = /^#[0-9a-f]+$/.test(value)
  if (isHex && (value.length === 4 || value.length === 5)) {
    r = hexChannel(value, 1, 1)
    g = hexChannel(value, 2, 1)
    b = hexChannel(value, 3, 1)
    if (value.length === 5) a = hexChannel(value, 4, 1)
  } else if (isHex && (value.length === 7 || value.length === 9)) {
    r = hexChannel(value, 1, 2)
    g = hexChannel(value, 3, 2)
    b = hexChannel(value, 5, 2)
    if (value.length === 9) a = hexChannel(value, 7, 2)
  } else {
    const m = /^rgba?\(([^)]*)\)$/.exec(value)
    if (m) {
      const parts = m[1].split(/[\s,/]+/).filter(p => p.length > 0)
      const channel = (p: string) => (p.endsWith('%') ? parseFloat(p) / 100 : parseFloat(p) / 255)
      if (parts.length >= 3) {
        r = channel(parts[0])
        g = channel(parts[1])
        b = channel(parts[2])
        if (parts.length >= 4) a = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3])
      }
    }
  }
  out[at] = r
  out[at + 1] = g
  out[at + 2] = b
  out[at + 3] = a
}

const parsed = new Map<string, Float32Array>()

/**
 * A CSS colour as one RGBA palette entry, its alpha multiplied by `alpha`. Parsed once per colour
 * and alpha and kept: never write into the result. For b.colors and constant inks of an overlay.
 */
export function cssRgba(css: string, alpha = 1): Float32Array {
  const key = `${css}|${alpha}`
  const known = parsed.get(key)
  if (known) return known
  const out = new Float32Array(4)
  parseCssColor(css, out, 0)
  out[3] *= alpha
  parsed.set(key, out)
  return out
}

/** CSS colours as consecutive RGBA palette entries, for b.colors. Parse them once, in a kit's prepare. */
export function cssPalette(css: readonly string[], alpha = 1): Float32Array {
  const out = new Float32Array(css.length * 4)
  for (let i = 0; i < css.length; i++) {
    parseCssColor(css[i], out, i * 4)
    out[i * 4 + 3] *= alpha
  }
  return out
}

/** Samples of a smooth colour scale, for the engine's ramp between them and a colour bar's stops. */
export const RAMP_SAMPLES = 256

/**
 * A colour scale as ramp stops: a stepped scale's own classes when `steps`, else RAMP_SAMPLES
 * samples in OKLab (sampleRamp), so the engine's sRGB mix between them follows the scale's curve
 * and a stepped scale's class edges stay sharp in a colour bar. Call it in a kit's prepare.
 */
export function rampStops(ramp: ColorRamp, steps: boolean): Float32Array {
  if (ramp.stepped && steps) return cssPalette(ramp.colors)
  return cssPalette(Array.from({ length: RAMP_SAMPLES }, (_, i) => sampleRamp(ramp, i / (RAMP_SAMPLES - 1))))
}

// ---------------------------------------------------------------------------------------------
// The chrome palette: the first entries of every scene, at fixed indices, so a kit's tint and
// overlay name them without a lookup. emitChromeColors declares them; it must be the first palette
// call of an emit.
// ---------------------------------------------------------------------------------------------

/** Ink of the chrome palette, by index. */
export const INK = {
  /** Text that names the data in place: participants, AOIs, stimuli (UI_COLORS.TEXT_PRIMARY). */
  NAME: 0,
  /** Text the eye consults: tick values, axis titles, legends (UI_COLORS.TEXT_SECONDARY). */
  SCALE: 1,
  /** Axis rules and tick marks (UI_COLORS.GRID_PRIMARY). */
  RULE: 2,
  /** Grid lines inside the data (UI_COLORS.GRID_SECONDARY). */
  GRID: 3,
  /** The sheet itself (UI_COLORS.BG_PRIMARY). */
  SHEET: 4,
  /** Warning tint of the whole sheet and its text (placeholder.ts). */
  WARNING: 5,
  WARNING_TEXT: 6,
  ERROR: 7,
  ERROR_TEXT: 8,
  /** The accent of a live control: --c-info (DesignTokens.svelte). */
  ACCENT: 9,
  /** The playback rail, and a glyph that cannot be pressed: --c-black at 16 %. */
  TRACK: 10,
  /** Marks without a colour of their own (UI_COLORS.INK) and dimmed marks (UI_COLORS.MUTED_MARK). */
  MARK: 11,
  MUTED_MARK: 12,
  /** The outline of an event strip's bar in a legend (UI_COLORS.MARKER_OUTLINE). */
  OUTLINE: 13,
  /** No value here: empty, non-finite or out-of-range cells (INACTIVE_COLOR). */
  INACTIVE: 14,
  /** The hover and plot cursor's colour. */
  CURSOR: 15,
  /** The cursor's tint of a strip it marks (MATRIX_STRIP_ALPHA). */
  CURSOR_STRIP: 16,
  /** The sheet half covering what lies under a readout. */
  HALO: 17,
  /** A join: where time laid over every occurrence leaves the time between two out (JOIN_TICK_COLOR). */
  JOIN: 18,
  /** The cursor's faint tint of the window a windowed value summarises (markCrosshairStrip). */
  CURSOR_WINDOW: 19,
} as const
export const CHROME_COLOR_COUNT = 20

/** The hover mark's dash and gap, content px (CROSSHAIR_DASH). */
export const CURSOR_DASH = 2
export const CURSOR_GAP = 2
/** The soft corners of a strip the cursor tints, content px (markCrosshairStrip). */
export const CURSOR_STRIP_RADIUS = 3

const CHROME_COLORS: Float32Array = (() => {
  const css: [string, number][] = [
    [UI_COLORS.TEXT_PRIMARY, 1],
    [UI_COLORS.TEXT_SECONDARY, 1],
    [UI_COLORS.GRID_PRIMARY, 1],
    [UI_COLORS.GRID_SECONDARY, 1],
    [UI_COLORS.BG_PRIMARY, 1],
    ['#fff5d6', 1],
    ['#7a4a00', 1],
    ['#ffeceb', 1],
    ['#a8071a', 1],
    ['#5856f5', 1],
    ['#1a1b22', 0.16],
    [UI_COLORS.INK, 1],
    [UI_COLORS.MUTED_MARK, 1],
    [UI_COLORS.MARKER_OUTLINE, 1],
    [INACTIVE_COLOR, 1],
    ['#007acc', 1],
    ['#007acc', 0.18],
    [UI_COLORS.BG_PRIMARY, 0.85],
    [JOIN_TICK_COLOR, 1],
    ['#007acc', 0.08],
  ]
  const out = new Float32Array(css.length * 4)
  css.forEach(([c, a], i) => out.set(cssRgba(c, a), i * 4))
  return out
})()

/**
 * The chrome's own palette entries after the fixed inks: one ink per name of each name axis, then
 * the legend's swatches, one ink per legend label and one per swatch outline, so each name and item
 * dims alone (tint.ts).
 */
export interface ChromeParts {
  readonly names?: readonly (NamesSpec | null)[]
  readonly legend?: LegendSpec | null
}

/** Where emitChromeColors put each part. -1 for a part not given. */
export interface ChromeInks {
  /** First ink of each names spec, in the order given. */
  readonly names: readonly number[]
  /** First swatch of the legend; its label inks follow its swatches, its outline inks its labels. */
  readonly legend: number
  /** The first palette index free for the kit. */
  readonly next: number
}

/** The palette indices emitChromeColors gives the parts, without a builder: what a kit's tint reads. */
export function chromeInks(parts: ChromeParts = {}): ChromeInks {
  let next = CHROME_COLOR_COUNT
  const names: number[] = []
  for (const spec of parts.names ?? []) {
    names.push(spec === null ? -1 : next)
    next += spec === null ? 0 : spec.labels.length
  }
  let legend = -1
  if (parts.legend && parts.legend.labels.length > 0) {
    legend = next
    next += 3 * parts.legend.labels.length
  }
  return { names, legend, next }
}

/** n copies of a chrome ink as palette entries. */
function repeated(ink: number, n: number): Float32Array {
  const out = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) chromeColor(ink, out, i * 4)
  return out
}

/**
 * Declares the chrome palette at indices 0 to CHROME_COLOR_COUNT - 1 and the inks of the parts
 * after it (chromeInks). Throws unless it is the first palette call: call it first in every emit
 * and every overlay.
 */
export function emitChromeColors(b: SceneBuilder, parts: ChromeParts = {}): ChromeInks {
  const first = b.colors(CHROME_COLORS)
  if (first !== 0) throw new Error(`the chrome palette must come first in a scene, it landed at ${first}`)
  for (const spec of parts.names ?? []) if (spec !== null && spec.labels.length > 0) b.colors(repeated(INK.NAME, spec.labels.length))
  const legend = parts.legend
  if (legend && legend.labels.length > 0) {
    b.colors(legend.colors)
    b.colors(repeated(INK.SCALE, legend.labels.length))
    b.colors(repeated(INK.OUTLINE, legend.labels.length))
  }
  return chromeInks(parts)
}

/** One chrome colour as RGBA, for a kit that needs the value (a tint, a ramp's missing entry). */
export function chromeColor(index: number, out: Float32Array, at: number): void {
  for (let k = 0; k < 4; k++) out[at + k] = CHROME_COLORS[index * 4 + k]
}

// ---------------------------------------------------------------------------------------------
// Type: Figtree faces of the font tables, sizes in content pixels.
// ---------------------------------------------------------------------------------------------

export const FACE = { REGULAR: FACE_REGULAR, SEMIBOLD: FACE_SEMIBOLD } as const

/** FONT_PRIMARY.SIZE and LEGEND_FONT.SIZE (plots/shared/const.ts): every plot label, tick and title. */
export const TEXT_SIZE = 12
/** The placeholder's text. */
export const PLACEHOLDER_SIZE = 13
/** The sheet's corner radius, content px: the tile's sheet and a plot's warning tint share it. */
export const SHEET_RADIUS = 14
/** Line pitch of wrapped text: the placeholder's LINE_HEIGHT over its size. */
export const LINE_PITCH = 19 / 13

/**
 * The digit group separator of plot numbers. SI asks for a thin space (groupThousands); the font
 * tables hold no U+2009, so the no-break space stands in: a glyph the tables have, measured as drawn.
 */
const GROUP_SEPARATOR = String.fromCharCode(0xa0)

/**
 * A plot number with `decimals` places: digits grouped by three from five digits up, a true minus,
 * every glyph one the font tables hold. Tick labels, colour bar ends and indices all use it.
 */
export function formatNumber(value: number, decimals: number): string {
  const v = Math.abs(value) < Math.pow(10, -decimals) / 2 ? 0 : value
  const fixed = Math.abs(v).toFixed(decimals)
  const dot = fixed.indexOf('.')
  const whole = dot < 0 ? fixed : fixed.slice(0, dot)
  const grouped = whole.length < 5 ? whole : whole.replace(/\B(?=(\d{3})+(?!\d))/g, GROUP_SEPARATOR)
  return typographicMinus((v < 0 ? '-' : '') + grouped + (dot < 0 ? '' : fixed.slice(dot)))
}

/** Cap height of a face in em, for centring a label on a line: the baseline sits half a cap below the centre. */
export function capHeight(text: Typesetter, face: number): number {
  return text.font.metrics[face * 4 + 2]
}

/** Ascent and descent of a face in em, both positive: a run's line box reaches this far above and below its baseline. */
export function ascent(text: Typesetter, face: number): number {
  return text.font.metrics[face * 4]
}
export function descent(text: Typesetter, face: number): number {
  return -text.font.metrics[face * 4 + 1]
}

// ---------------------------------------------------------------------------------------------
// Spacing in content pixels
// ---------------------------------------------------------------------------------------------

// One rhythm for every kit: the sheet's inner pads, then the gaps between the groups (data, tick
// labels and names, axis title, colour bar, legend), each a step wider than the one inside it.

/** From the data's edge to its tick labels and names. */
export const TICK_LABEL_GAP = 10
/** Between tick labels and the axis title. */
export const AXIS_TITLE_GAP = 10
/** Between the lowest axis element and a colour bar or legend, and between the two. */
export const LEGEND_GAP = 22
/** Room above the data, under the sheet's top edge. */
export const PAD_TOP = 14
/** Room at the plot's left and right edges. */
export const PAD_SIDE = 20
/** Room under the lowest group (data, axis, colour bar or legend), over the sheet's bottom edge. */
export const PAD_BOTTOM = 14
/** TICK_LENGTH (plotArea.ts). */
export const TICK_LENGTH = 5
/** A join's tick into the data, content px. */
export const JOIN_TICK = 6
/** A line of a title: the text size and the room under its descenders. */
export const TITLE_LINE = TEXT_SIZE * 1.25
/** The least pitch at which names stand one per row or column; below it an axis names every k-th item (names.ts). */
export const NAME_PITCH = TEXT_SIZE + 2
/** The longest a name may run; a longer one is cut with an ellipsis (names.ts). */
export const NAME_MAX = 160
/**
 * The shortest run a names band cuts its names to (NamesBand.cut), content px, or their whole run
 * when shorter: a plot that cannot give them that keeps the axis's title alone.
 */
export const NAME_LEAST = 48
/** The room an upright column name keeps beside its neighbour's. */
export const COLUMN_PAD = 6
