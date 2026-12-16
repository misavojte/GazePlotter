import { describe, expect, it } from 'vitest'
import { densityAlpha, densityGrid } from '../src/lib/data/media/mediaAlignment'
import { boundsOf, fitView, toScreen, toWorld, zoomAround } from '../src/lib/shared/camera/core'

describe('views', () => {
  it('fits with a uniform scale, centred, and round-trips', () => {
    const view = fitView(boundsOf({ x: 0, y: 0, width: 1920, height: 1080 }), { width: 600, height: 400 }, {
      top: 20,
      right: 20,
      bottom: 20,
      left: 20,
    })
    expect(view.zoom).toBeCloseTo(560 / 1920)
    const centre = toScreen(view, 960, 540)
    expect(centre.x).toBeCloseTo(300)
    expect(centre.y).toBeCloseTo(200)
    const back = toWorld(view, centre.x, centre.y)
    expect(back.x).toBeCloseTo(960)
    expect(back.y).toBeCloseTo(540)
  })
})

describe('view helpers', () => {
  it('zooms around the pointer', () => {
    const v = zoomAround({ x: 0, y: 0, zoom: 1 }, 2, { x: 100, y: 50 })
    expect(toWorld(v, 100, 50)).toEqual({ x: 100, y: 50 })
    expect(v.zoom).toBe(2)
  })
})

describe('density raster', () => {
  it('counts points per screen cell and drops points off the canvas', () => {
    const view = { x: 0, y: 0, zoom: 1 }
    const pts = Float64Array.from([1, 1, 2, 2, 5, 1, 50, 50, -1, 0])
    const g = densityGrid(pts, view, 9, 6, 1, 3)
    expect(g.cols).toBe(3)
    expect(g.rows).toBe(2)
    expect([...g.counts]).toEqual([2, 1, 0, 0, 0, 0])
    expect([...g.cellOf]).toEqual([0, 0, 1, -1, -1])
    expect(g.max).toBe(2)
  })

  it('scales by the device pixel ratio', () => {
    const g = densityGrid(Float64Array.from([2, 0]), { x: 0, y: 0, zoom: 1 }, 12, 3, 2, 3)
    // x = 2 css px = 4 device px, in the second 3 px cell.
    expect([...g.counts]).toEqual([0, 1, 0, 0])
  })

  it('gives lone fixations a visible floor and caps the cores', () => {
    expect(densityAlpha(0, 10)).toBe(0)
    expect(densityAlpha(1, 1)).toBeCloseTo(0.35)
    expect(densityAlpha(1, 1000)).toBeCloseTo(0.35)
    expect(densityAlpha(1000, 1000)).toBeCloseTo(0.8)
    expect(densityAlpha(31, 1000)).toBeGreaterThan(densityAlpha(10, 1000))
  })
})
