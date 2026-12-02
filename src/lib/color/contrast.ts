import { hexToRgb } from './conversions'

/**
 * Determines if a color is light or dark
 * @param hexColor - Hex color to evaluate
 * @returns boolean - true if the color is dark, false if light
 */
export function isDarkColor(hexColor: string): boolean {
  const { r, g, b } = hexToRgb(hexColor)

  // Calculate perceived brightness using the formula
  // (0.299*R + 0.587*G + 0.114*B)
  const brightness = (0.299 * r + 0.587 * g + 0.114 * b) / 255

  // Return true if the color is dark
  return brightness < 0.5
}

/**
 * Gets appropriate text color (black or white) for a background color
 * @param backgroundColor - Hex color of the background
 * @returns '#000000' for light backgrounds, '#FFFFFF' for dark backgrounds
 */
export function getContrastTextColor(backgroundColor: string): string {
  return isDarkColor(backgroundColor) ? '#FFFFFF' : '#000000'
}

/** WCAG relative luminance (0–1) of a hex colour. */
function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex)
  const lin = (v: number) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** WCAG contrast ratio between two hex colours (1–21). */
export function contrastRatio(a: string, b: string): number {
  const x = relativeLuminance(a)
  const y = relativeLuminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
