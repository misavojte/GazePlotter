import type { DecimalSeparator } from '$lib/data/export/encoders/csv'
import type { ExportFileType } from '$lib/plots/shared/figureExport'
import type { GridConfig } from '$lib/workspace/grid'
import { tileRects } from '$lib/workspace/grid/pixels'

export const DEFAULT_CANVAS_EXPORT_MARGIN = 20

type GridSizedFrame = {
  w: number
  h: number
}

export const CSV_DELIMITER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: ',', label: 'Comma (,)' },
  { value: ';', label: 'Semicolon (;)' },
]

export const CSV_DECIMAL_SEPARATOR_OPTIONS: Array<{
  value: DecimalSeparator
  label: string
}> = [
  { value: '.', label: 'Dot (.)' },
  { value: ',', label: 'Comma (,)' },
]

/** File-step summary parts for conventions other than comma and dot, so a
 *  reused semicolon is visible before the step is opened. */
export function csvConventionsSummary(
  delimiter: string,
  decimalSeparator: DecimalSeparator
): string[] {
  return [
    ...(delimiter === ';' ? ['semicolon-separated'] : []),
    ...(decimalSeparator === ',' ? ['decimal comma'] : []),
  ]
}

export const IMAGE_TYPE_OPTIONS: Array<{
  value: ExportFileType
  label: string
}> = [
  { value: '.png', label: 'PNG' },
  { value: '.jpg', label: 'JPG' },
  { value: '.svg', label: 'SVG, vector' },
]

export const DPI_PRESET_OPTIONS = [
  { value: 96, label: '96 DPI, screen' },
  { value: 150, label: '150 DPI' },
  { value: 300, label: '300 DPI, print' },
  { value: 600, label: '600 DPI' },
]

/** The exported page: the plot's sheet on the board (never its playback strip) with the margin around it. */
export function getWorkspaceCanvasExportDimensions(
  item: GridSizedFrame,
  gridConfig: GridConfig,
  margin: number = DEFAULT_CANVAS_EXPORT_MARGIN
) {
  const { sheet } = tileRects({ x: 0, y: 0, w: item.w, h: item.h }, { x: 0, y: 0 }, gridConfig)
  const totalMargin = Math.max(0, Math.round(margin)) * 2
  return {
    width: Math.max(1, sheet.width) + totalMargin,
    height: Math.max(1, sheet.height) + totalMargin,
  }
}
