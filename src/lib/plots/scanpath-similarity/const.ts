import { UI_COLORS } from '$lib/color'

export const SCANPATH_SIMILARITY_DEFAULTS = {
  /** 0 = Auto: the threshold follows `edgePercent`. */
  threshold: 0,
  /** The ScanGraph paper's advised graph: 5% of possible edges. */
  edgePercent: 5,
} as const

export const SCANGRAPH_LAYOUT = {
  nodeRadius: 6,
  linkColor: UI_COLORS.MUTED_MARK,
  linkOpacity: 0.6,
  highlightColor: '#e53e3e',
  highlightFill: '#fbbf24',
  nodeFill: '#4a90d9',
  nodeRim: '#fff',
  chargeStrength: -120,
  linkDistance: 60,
} as const
