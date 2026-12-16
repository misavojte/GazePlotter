/**
 * Canvas-based estimation of text widths.
 */

/**
 * Cache for Canvas contexts per unique font string.
 * Keeping a context per font avoids the overhead of setting ctx.font,
 * which can be a bottleneck when measuring many strings.
 */
const contextCache = new Map<string, CanvasRenderingContext2D>()

/** The measuring context for `fontKey`, created and cached on first use. */
function measureContext(fontKey: string): CanvasRenderingContext2D | null {
  let ctx = contextCache.get(fontKey)
  if (!ctx && typeof document !== 'undefined') {
    const newCtx = document.createElement('canvas').getContext('2d')
    if (newCtx) {
      newCtx.font = fontKey
      contextCache.set(fontKey, newCtx)
      ctx = newCtx
    }
  }
  return ctx ?? null
}

/**
 * Measured widths by font family, then size, then text: a hit builds no key
 * string. Each font's map is cleared when it reaches {@link WIDTHS_PER_FONT},
 * so one-off strings (tooltip values) cannot freeze it with stale entries.
 */
const widthCache = new Map<string, Map<number, Map<string, number>>>()
const WIDTHS_PER_FONT = 2000

function fontWidths(family: string, fontSize: number): Map<string, number> {
  let sizes = widthCache.get(family)
  if (!sizes) widthCache.set(family, (sizes = new Map()))
  let widths = sizes.get(fontSize)
  if (!widths) sizes.set(fontSize, (widths = new Map()))
  return widths
}

/**
 * The CSS font stack used by browsers to render the default system sans-serif font.
 * This ensures the canvas measurement uses the *same font* as the DOM
 * (e.g., San Francisco on Mac, Segoe UI Variable on Windows 11). KEEP IN SYNC
 * with `--font-sans` in DesignTokens.svelte.
 */
export const SYSTEM_SANS_SERIF_STACK =
  '"Figtree", -apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'

/** The same stack with Windows 11's cut drawn for 12px and under, for plot
 *  text; KEEP IN SYNC with `--font-small`. */
export const SYSTEM_SANS_SERIF_SMALL_STACK =
  '"Figtree", -apple-system, BlinkMacSystemFont, "Segoe UI Variable Small", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'

/**
 * Estimates the width of a text string in pixels based on its content and font size,
 * using a specified or default font family.
 *
 * This implementation is highly optimized with:
 * 1. Memoization of measurement results
 * 2. Per-font context caching to avoid font reassignment overhead
 *
 * @param text The text string to measure
 * @param fontSize Font size in pixels
 * @param fontFamily Font family defaults to system sans-serif stack
 * @returns Width in pixels
 */
export const estimateTextWidth = (
  text: string,
  fontSize: number,
  fontFamily: string = SYSTEM_SANS_SERIF_STACK
): number => {
  // Use "sans-serif" as default if generic request
  const family =
    fontFamily === 'sans-serif' ? SYSTEM_SANS_SERIF_STACK : fontFamily
  const widths = fontWidths(family, fontSize)
  const cachedWidth = widths.get(text)
  if (cachedWidth !== undefined) return cachedWidth

  const ctx = measureContext(`${fontSize}px ${family}`)
  if (ctx) {
    const width = ctx.measureText(text).width
    if (widths.size >= WIDTHS_PER_FONT) widths.clear()
    widths.set(text, width)
    return width
  }

  // 3. Fallback path: SSR or context failure
  // '0.55' is an arbitrary average width for a sans-serif character relative to fontSize
  const averageCharWidthFactor = 0.55
  return text.length * fontSize * averageCharWidthFactor
}
