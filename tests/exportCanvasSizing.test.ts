import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CANVAS_EXPORT_MARGIN,
  getWorkspaceCanvasExportDimensions,
} from '$lib/modals/export/shared/helpers'

const gridConfig = {
  cellSize: { width: 40, height: 40 },
  gap: 10,
  minWidth: 3,
  minHeight: 3,
}

describe('getWorkspaceCanvasExportDimensions', () => {
  it('adds the default 20px margin around the sheet', () => {
    // Grid px: 12 cells = 12 * 40 + 11 * 10 = 590 each way.
    // Width: the whole tile, 590, + 2 * 20 margin = 630.
    // Height: 590 less the 40 px name band and the 32 px strip, + 40 margin = 558.
    expect(
      getWorkspaceCanvasExportDimensions(
        { w: 12, h: 12 },
        gridConfig,
        DEFAULT_CANVAS_EXPORT_MARGIN
      )
    ).toEqual({
      width: 630,
      height: 558,
    })
  })

  it('keeps dimensions positive for the smallest grid item sizes', () => {
    // Width: 1 cell = 40 px, + 40 = 80.
    // Height: 1 cell = 40 px less the band and the strip is nothing, floored to 1, + 40 = 41.
    expect(
      getWorkspaceCanvasExportDimensions(
        { w: 1, h: 1 },
        gridConfig,
        DEFAULT_CANVAS_EXPORT_MARGIN
      )
    ).toEqual({
      width: 80,
      height: 41,
    })
  })
})
