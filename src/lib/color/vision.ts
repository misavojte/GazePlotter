import { hexToLinear, hexToOklab, linearToHex, oklabToHex } from './oklab'

/**
 * How a colour reads without red-green distinction or without hue at all: the
 * palette editor previews a scale this way so a palette that collapses for
 * colour-blind readers (about 8 % of men) is caught before it is used.
 * Viénot, Brettel & Mollon (1999) dichromat projections, in linear light.
 */
export type VisionMode = 'deutan' | 'protan' | 'grey'

const PROJECTIONS: Record<'deutan' | 'protan', number[][]> = {
  deutan: [[0.29275, 0.70725, 0], [0.29275, 0.70725, 0], [-0.02234, 0.02234, 1]],
  protan: [[0.11238, 0.88762, 0], [0.11238, 0.88762, 0], [0.00401, -0.00401, 1]],
}

export function simulateVision(hex: string, mode: VisionMode): string {
  if (mode === 'grey') return oklabToHex([hexToOklab(hex)[0], 0, 0])
  const lin = hexToLinear(hex)
  return linearToHex(PROJECTIONS[mode].map(row => row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2]))
}
