import type { DecimalSeparator } from '$lib/data/export/encoders/csv'
import type { ExportFileType } from '$lib/plots/shared/figureExport'
import { PLOT_BASE_CHROME_HEIGHT } from '$lib/plots/shared/const'
import { calculatePlotDimensionsWithHeader } from '$lib/plots/shared/plotSizeUtility'
import type { GridConfig } from '$lib/workspace/grid'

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
]

export const DPI_PRESET_OPTIONS = [
  { value: 96, label: '96 DPI, screen' },
  { value: 150, label: '150 DPI' },
  { value: 300, label: '300 DPI, print' },
  { value: 600, label: '600 DPI' },
]

export function getWorkspaceCanvasExportDimensions(
  item: GridSizedFrame,
  gridConfig: GridConfig,
  margin: number = DEFAULT_CANVAS_EXPORT_MARGIN
) {
  // Mirror BasePlot's headerless sizing: every plot now renders without an
  // inline header, so the figure reclaims only the base chrome (grid-item
  // header + body padding + frame border), not the legacy inline-header
  // reserve. Keeps the default export aspect ratio matching the screen.
  const dimensions = calculatePlotDimensionsWithHeader(
    item.w,
    item.h,
    gridConfig,
    PLOT_BASE_CHROME_HEIGHT
  )

  const contentWidth = Math.max(1, Math.round(dimensions.width))
  const contentHeight = Math.max(1, Math.round(dimensions.height))
  const totalMargin = Math.max(0, Math.round(margin)) * 2

  return {
    width: contentWidth + totalMargin,
    height: contentHeight + totalMargin,
  }
}
