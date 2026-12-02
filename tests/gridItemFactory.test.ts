import { describe, expect, it } from 'vitest'
import { createGridItem } from '$lib/workspace/grid/itemFactory'

describe('gridItemFactory', () => {
  it('creates a grid item with merged defaults from the plot registry', () => {
    const item = createGridItem('aoiComparison', {
      type: 'aoiComparison',
      id: 42,
      settings: {
        stimulusId: 3,
      },
    })

    expect(item).toMatchObject({
      id: 42,
      type: 'aoiComparison',
      x: 0,
      y: 0,
      w: 12,
      h: 12,
      min: { w: 11, h: 10 },
    })
    expect(item.settings).toMatchObject({
      stimulusId: 3,
      hideEmptyParticipants: false,
      metricInstanceIds: ['absoluteTime'],
    })
  })
})
