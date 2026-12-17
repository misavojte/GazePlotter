import { msText } from '$lib/plots/shared/labels'
import type { TooltipRow } from '$lib/tooltip/tooltipState.svelte'
import type { RecurrenceData } from '../types'
import { pairDuration } from './collector'

/**
 * Tooltip rows for the fixation pair (row = fixation i, col = fixation j, 0-based):
 * the pair on one line, its AOIs, whether it recurs, and the duration sum.
 */
export function buildRecurrenceTooltipContent(
  data: RecurrenceData,
  row: number,
  col: number
): TooltipRow[] {
  const idx = row * data.fixationCount + col
  const isRecurrent = !!data.matrix[idx]
  const content = [{ key: 'Fixations', value: `i ${row + 1}, j ${col + 1}` }]
  if (data.fixationAois) {
    const aoiI = data.fixationAois[row]
    const aoiJ = data.fixationAois[col]
    content.push({ key: 'AOI', value: aoiI === aoiJ ? aoiI : `i ${aoiI}; j ${aoiJ}` })
  }
  content.push({ key: 'Recurrent', value: isRecurrent ? 'Yes' : 'No' })
  if (isRecurrent && data.showDuration) {
    content.push({ key: 'Duration sum', value: msText(pairDuration(data, row, col)) })
  }
  return content
}
