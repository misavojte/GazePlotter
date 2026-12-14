import { hexToLinear } from './oklab'

/** WCAG relative luminance (0-1) of a colour. */
function relativeLuminance(color: string): number {
  const [r, g, b] = hexToLinear(color)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio between two colours (1-21). */
export function contrastRatio(a: string, b: string): number {
  const x = relativeLuminance(a)
  const y = relativeLuminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** Dark: white text on it has more WCAG contrast than black text. */
export const isDarkColor = (color: string): boolean => contrastRatio(color, '#ffffff') > contrastRatio(color, '#000000')

/** The text colour, black or white, with the more WCAG contrast on `backgroundColor`. */
export const getContrastTextColor = (backgroundColor: string): string => (isDarkColor(backgroundColor) ? '#FFFFFF' : '#000000')
