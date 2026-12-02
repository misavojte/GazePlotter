import { gazePositionRow, timeSpanRows } from '$lib/plots/shared/labels'
import type { TooltipRow } from '$lib/tooltip/tooltipState.svelte'
import type { ScanpathFixation } from '../types'

/** The fixation tooltip rows, embedded by the kit's `hit`. */
export const buildScanpathTooltipContent = (
  fixation: ScanpathFixation
): TooltipRow[] => [
  { key: 'Fixation order', value: fixation.rank.toString() },
  ...timeSpanRows(fixation.start, fixation.start + fixation.duration),
  gazePositionRow(fixation.x, fixation.y),
]
