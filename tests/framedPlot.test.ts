import { describe, it, expect } from 'vitest'
import {
  resolveFrameLayout,
  type FrameGutters,
} from '../src/lib/plots/shared/frame'

describe('resolveFrameLayout', () => {
  const bounds = { left: 0, top: 0, right: 400, bottom: 300 }

  it('returns the full content rect when no gutters are declared', () => {
    const { rect } = resolveFrameLayout({}, bounds)
    expect(rect).toMatchObject({ x: 0, y: 0, width: 400, height: 300 })
    expect(rect.right).toBe(400)
    expect(rect.bottom).toBe(300)
    expect(rect.legendY).toBe(300)
  })

  it('adds explicit pad insets per edge', () => {
    const g: FrameGutters = { pad: { left: 50, right: 20, top: 10, bottom: 30 } }
    const { rect } = resolveFrameLayout(g, bounds)
    expect(rect).toMatchObject({ x: 50, y: 10, width: 330, height: 260 })
  })

  it('reserves a legend block at the bottom', () => {
    const { rect } = resolveFrameLayout({ legendHeight: 40 }, bounds)
    expect(rect.height).toBe(260)
    expect(rect.legendY).toBe(260)
  })

  it('centres a square data rect within the available area', () => {
    // wide bounds → square uses the smaller (height) and centres horizontally
    const { rect } = resolveFrameLayout({ aspect: 1 }, bounds)
    expect(rect.width).toBe(300)
    expect(rect.height).toBe(300)
    expect(rect.x).toBe(50) // (400 − 300) / 2
    expect(rect.y).toBe(0)
  })

  it('caps the rect at maxHeight and centres it vertically', () => {
    const { rect } = resolveFrameLayout({ maxHeight: 100 }, bounds)
    expect(rect.height).toBe(100)
    expect(rect.y).toBe(100) // (300 − 100) / 2
    expect(rect.bottom).toBe(200)
  })

  it('keeps the legend block snug below the capped rect', () => {
    const { rect } = resolveFrameLayout({ maxHeight: 100, legendHeight: 40 }, bounds)
    // carve above the legend is 260 tall → rect centred at (260 − 100) / 2
    expect(rect.y).toBe(80)
    expect(rect.bottom).toBe(180)
    // no bottom gutter declared, so the legend follows the rect directly
    expect(rect.legendY).toBe(180)
  })

  it('leaves the rect alone when maxHeight is not binding', () => {
    const { rect } = resolveFrameLayout({ maxHeight: 500 }, bounds)
    expect(rect).toMatchObject({ y: 0, height: 300 })
  })

  it('measures tick labels + title to size the bottom gutter', () => {
    const withAxis = resolveFrameLayout({}, bounds, {
      bottom: { ticks: { positions: [0, 1], labels: ['0', '100'] }, title: 'Time [ms]' },
    })
    const bare = resolveFrameLayout({}, bounds)
    // an axis with labels + title must reserve real vertical space
    expect(withAxis.rect.height).toBeLessThan(bare.rect.height)
    expect(withAxis.bottomTitleOffset).toBeGreaterThan(0)
  })

  it('measures reserved labels the figure draws itself with the tick labels', () => {
    const ticks = { positions: [0, 1], labels: ['0', '9'] }
    const tickOnly = resolveFrameLayout({}, bounds, { left: { ticks } })
    const reserved = resolveFrameLayout({}, bounds, { left: { ticks, reserve: ['1000000'] } })
    const reserveOnly = resolveFrameLayout({}, bounds, { left: { reserve: ['1000000'] } })
    expect(reserved.rect.x).toBeGreaterThan(tickOnly.rect.x)
    expect(reserveOnly.rect.x).toBe(reserved.rect.x)
  })

  it('never produces negative dimensions when gutters exceed the bounds', () => {
    const { rect } = resolveFrameLayout({ pad: { left: 500 } }, bounds)
    expect(rect.width).toBe(0)
    expect(rect.height).toBeGreaterThanOrEqual(0)
  })
})
