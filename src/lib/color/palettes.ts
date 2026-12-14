/**
 * Discrete categorical color palette optimized for accessibility.
 * Used for AOIs, participants, and general color coding.
 */
export const CATEGORICAL_PALETTE = [
  '#1f77b4', // Blue
  '#ff7f0e', // Orange
  '#2ca02c', // Green
  '#d62728', // Red
  '#9467bd', // Purple
  '#8c564b', // Brown
  '#e377c2', // Pink
  '#7f7f7f', // Gray
  '#bcbd22', // Olive
  '#17becf', // Cyan
  '#aec7e8', // Light blue
]

/**
 * Neutral greys (R = G = B) for everything drawn inside a plot, so a grey never
 * reads as a category colour; the app chrome keeps its Slate tokens. Steps are
 * 8 apart in CIE L* (97 at 50 to 17 at 950). Plots take greys through the roles
 * in {@link UI_COLORS} and {@link INACTIVE_COLOR}, never a step directly.
 */
export const PLOT_GREY = {
  50: '#f6f6f6',
  100: '#dfdfdf',
  200: '#c9c9c9',
  300: '#b3b3b3',
  400: '#9e9e9e',
  500: '#898989',
  600: '#747474',
  700: '#616161',
  800: '#4e4e4e',
  900: '#3b3b3b',
  950: '#2a2a2a',
} as const

/** "No value here" in every plot: inactive, empty, non-finite or out-of-range
 *  cells, and the recurrence plot's trivial main diagonal. */
export const INACTIVE_COLOR = PLOT_GREY[100]

/** Colour roles for plots. Text roles meet WCAG AA (4.5:1) on white. */
export const UI_COLORS = {
  /** Primary grid line color (slightly darker for contrast) */
  GRID_PRIMARY: PLOT_GREY[200],
  /** Secondary grid line color (light, for subtle subdivisions) */
  GRID_SECONDARY: PLOT_GREY[50],
  /** Primary text color for plot labels and axes (14:1 on white) */
  TEXT_PRIMARY: PLOT_GREY[950],
  /** Secondary text for less prominent labels and placeholders (6.2:1 on white,
      4.6:1 on INACTIVE_COLOR) */
  TEXT_SECONDARY: PLOT_GREY[700],
  /** Default background for panels and modals */
  BG_PRIMARY: '#ffffff',
  /** Borders and row dividers */
  BORDER_DEFAULT: PLOT_GREY[100],
  /** Faint fill behind header or label cells inside a plot */
  SURFACE_SUBTLE: PLOT_GREY[50],
  /** Data marks that carry no colour of their own (dots, summary markers) */
  INK: PLOT_GREY[950],
  /** Lines joining marks in sequence (scanpath saccades) */
  CONNECTOR: PLOT_GREY[700],
  /** De-emphasised marks: dimmed by a highlight, or background structure */
  MUTED_MARK: PLOT_GREY[400],
  /** Mark whose style is missing; should never show in a healthy plot */
  FALLBACK_MARK: PLOT_GREY[500],
  /** Error or alert color */
  DANGER: '#d62728',
  /** Dark outline color for event markers and legend icons */
  MARKER_OUTLINE: PLOT_GREY[900],
} as const

/**
 * Semantic fallback colors.
 */
export const COLOR_FALLBACKS = {
  BLACK: '#000000',
  WHITE: '#ffffff',
  TRANSPARENT: 'transparent',
} as const

/**
 * The AOI colours, each with the word the AOI library says for it ("Colour
 * changed to magenta"). Fifteen distinct hues and no grey: grayscale is
 * reserved for eye-movement categories ({@link DEFAULT_CATEGORY_COLORS}) and
 * the "No AOI" treatment ({@link DEFAULT_NO_AOI_COLOR}), so a grey AOI would
 * read as a non-fixation. The AOI colour picker offers exactly these.
 */
export const AOI_PALETTE: readonly { color: string; name: string }[] = [
  { color: '#e6194b', name: 'red' },
  { color: '#f58231', name: 'orange' },
  { color: '#ffe119', name: 'yellow' },
  { color: '#bfef45', name: 'lime' },
  { color: '#3cb44b', name: 'green' },
  { color: '#42d4f4', name: 'cyan' },
  { color: '#4363d8', name: 'blue' },
  { color: '#911eb4', name: 'purple' },
  { color: '#f032e6', name: 'magenta' },
  { color: '#800000', name: 'maroon' },
  { color: '#9a6324', name: 'brown' },
  { color: '#808000', name: 'olive' },
  { color: '#469990', name: 'teal' },
  { color: '#000075', name: 'navy' },
  { color: '#fabed4', name: 'pink' },
]

/**
 * Default colours for AOIs when none are specified: the {@link AOI_PALETTE}
 * in order, wide enough that AOIs in a typical study do not collide (the
 * old 5-colour list made the 6th AOI identical to the 1st, silently merging
 * two regions in scarf, AOI-stream and recurrence views).
 */
export const DEFAULT_AOI_COLORS: readonly string[] = AOI_PALETTE.map(p => p.color)

/**
 * Grayscale base color palette for categories (e.g. Saccades, Blinks) if none are specified.
 * Every other step of {@link PLOT_GREY} (16 L* apart), leaving {@link DEFAULT_NO_AOI_COLOR}
 * on the step between the two lightest.
 */
export const DEFAULT_CATEGORY_COLORS = [
  PLOT_GREY[700],
  PLOT_GREY[500],
  PLOT_GREY[300],
  PLOT_GREY[100],
] as const

/**
 * Default color for "No AOI" treatment.
 */
export const DEFAULT_NO_AOI_COLOR = PLOT_GREY[200]

/**
 * Colour of "Outside the stimulus": a grey, as it is not an AOI, 56 L* from
 * No AOI so the two part in grayscale and print, and 16 L* from the darkest
 * category grey.
 */
export const OUTSIDE_COLOR = PLOT_GREY[900]

/**
 * Colour scales: a palette is a list of colour stops at positions 0–1 and how
 * many classes it is read in (steps; 0 = continuous), as ColorBrewer defines a
 * scheme. A plot's colour scale is its own copy of both, so editing a library
 * palette never silently changes a figure already made with it.
 *
 * No sequential/diverging type: a diverging palette is simply one whose stops
 * are arranged that way. No reverse flag either: a reversed palette is a
 * palette with its stops the other way round (the editor's Reverse flips
 * them). Between stops, colours blend in OKLab.
 */
export type ColorStop = { p: number; c: string }

export type Palette = {
  id: string
  name: string
  stops: ColorStop[]
  /** Classes the palette is read in: 0 or absent = continuous. */
  steps?: number
}

/** The plot setting: the palette's stops and steps, copied when picked.
 *  `palette` names where they came from (for the menu). */
export type ColorScale = {
  stops: ColorStop[]
  palette?: string
  steps?: number
}

/** The stops the other way round: the highest colour first. */
export const reversedStops = (stops: readonly ColorStop[]): ColorStop[] =>
  stops.map(s => ({ p: 1 - s.p, c: s.c })).sort((a, b) => a.p - b.p)

/** Continuous, or banded into 5, 7 or 9 classes. */
export const COLOR_SCALE_STEPS = [0, 5, 7, 9] as const

/** Evenly spaced stops from a colour list. */
export const evenStops = (colors: readonly string[]): ColorStop[] =>
  colors.map((c, i) => ({ p: colors.length === 1 ? 0 : i / (colors.length - 1), c }))

/**
 * The built-in palettes, as their full published definitions (ColorBrewer and
 * matplotlib), not three-colour approximations. Heat (starts at white, so it
 * vanishes on a white background) and Green to red (unreadable with red-green
 * colour blindness) are retired; Blue to red is the diverging replacement and
 * Cividis the colour-blind-safe sequential one.
 */
export const BUILTIN_PALETTES: readonly Palette[] = [
  { id: 'ylorrd', name: 'Yellow to red', stops: evenStops(['#ffffb2', '#fed976', '#feb24c', '#fd8d3c', '#fc4e2a', '#e31a1c', '#b10026']) },
  { id: 'viridis', name: 'Viridis', stops: evenStops(['#440154', '#472d7b', '#3b528b', '#2c728e', '#21918c', '#28ae80', '#5ec962', '#addc30', '#fde725']) },
  { id: 'cividis', name: 'Cividis', stops: evenStops(['#00224e', '#123570', '#3b496c', '#575d6d', '#707173', '#8a8678', '#a59c74', '#c3b369', '#e1cc55', '#fee838']) },
  { id: 'inferno', name: 'Inferno', stops: evenStops(['#000004', '#1b0c41', '#4a0c6b', '#781c6d', '#a52c60', '#cf4446', '#ed6925', '#fb9b06', '#f7d13d', '#fcffa4']) },
  { id: 'blues', name: 'Blues', stops: evenStops(['#eff3ff', '#c6dbef', '#9ecae1', '#6baed6', '#4292c6', '#2171b5', '#084594']) },
  { id: 'bluered', name: 'Blue to red', stops: evenStops(['#2166ac', '#67a9cf', '#d1e5f0', '#f7f7f7', '#fddbc7', '#ef8a62', '#b2182b']) },
]

export type BuiltinPaletteId = (typeof BUILTIN_PALETTES)[number]['id']

export function builtinPalette(id: string): Palette | undefined {
  return BUILTIN_PALETTES.find(p => p.id === id)
}

/** A fresh colour scale from a built-in palette: a plot default. */
export function paletteScale(id: BuiltinPaletteId | string): ColorScale {
  const palette = builtinPalette(id) ?? BUILTIN_PALETTES[0]
  return scaleFromPalette(palette)
}

/** A plot's own copy of a palette: its stops and steps. */
export function scaleFromPalette(palette: Palette): ColorScale {
  return { stops: palette.stops.map(s => ({ ...s })), palette: palette.id, steps: palette.steps ?? 0 }
}

/** The colour scale an older workspace stored as a plain colour list: evenly
 *  spaced stops, named after the built-in palette it matches (if any). */
export function migrateColorList(colors: readonly string[]): ColorScale {
  const lower = colors.map(c => c.toLowerCase())
  const legacy = LEGACY_PRESETS.find(p => p.colors.length === lower.length && p.colors.every((c, i) => c === lower[i]))
  // A retired preset keeps its colours (the figure must not change) but no name.
  return { stops: evenStops(lower), palette: legacy?.id, steps: 0 }
}

/** A stored scale with the retired `reverse` flag: its stops flipped instead,
 *  so the figure looks the same. Anything else comes back unchanged. */
export function migrateScaleReverse(scale: ColorScale & { reverse?: boolean }): ColorScale {
  if (!('reverse' in scale)) return scale
  const { reverse, ...rest } = scale
  return reverse ? { ...rest, stops: reversedStops(rest.stops), palette: undefined } : rest
}

/** The pre-1.11 three-colour presets, matched by migration to name the palette. */
const LEGACY_PRESETS: { id?: string; colors: string[] }[] = [
  { id: 'viridis', colors: ['#440154', '#21918c', '#fde725'] },
  { id: 'inferno', colors: ['#000004', '#bb3754', '#fcffa4'] },
  { id: 'ylorrd', colors: ['#ffeda0', '#fd8d3c', '#bd0026'] },
  { id: 'blues', colors: ['#f7fbff', '#4292c6', '#08306b'] },
  { id: 'blues', colors: ['#f7fbff', '#08306b'] },
]
