import { describe, expect, it } from 'vitest'
import { stageInsets } from '$lib/prepare/stage'

// The Prepare panes' stage: where the picture sits.
// The camera (zoom, pinch, pan) is the shared one: tests/camera.test.ts.

describe('stageInsets', () => {
  it('leaves room for the stacked placement bar on a narrow stage, more for a video', () => {
    expect(stageInsets(1000, false)).toEqual(stageInsets(1000, true))
    expect(stageInsets(599, false).bottom).toBeGreaterThan(stageInsets(600, false).bottom)
    expect(stageInsets(700, true).bottom).toBeGreaterThan(stageInsets(700, false).bottom)
  })
})
