import { describe, expect, it } from 'vitest'
import {
  BUILTIN_PALETTES,
  lowEndVanishes,
  migrateColorList,
  paletteScale,
  reversedStops,
  sampleStops,
  scaleFromPalette,
  scaleRamp,
  simulateVision,
  sampleRamp,
  rampGradientStops,
  cssGradient,
  swatchSvg,
  getColorForValue,
  bandIndex,
} from '$lib/color'
import { runMigrations } from '$lib/data/ingest/workspace/migrations'

describe('colour scales', () => {
  it('gives each plot its own copy of a palette', () => {
    const a = paletteScale('viridis')
    const b = paletteScale('viridis')
    a.stops[0].c = '#ffffff'
    expect(b.stops[0].c).toBe('#440154')
    expect(BUILTIN_PALETTES.find(p => p.id === 'viridis')!.stops[0].c).toBe('#440154')
  })

  it('samples stops at their positions, not evenly', () => {
    const stops = [
      { p: 0, c: '#000000' },
      { p: 0.9, c: '#000000' },
      { p: 1, c: '#ffffff' },
    ]
    expect(sampleStops(stops, 0.5)).toBe('#000000')
    expect(sampleStops(stops, 1)).toBe('#ffffff')
  })

  it('bands a stepped scale into flat classes with hard edges', () => {
    const ramp = scaleRamp({ ...paletteScale('blues'), steps: 5 })
    expect(ramp.stepped).toBe(true)
    expect(new Set(ramp.colors).size).toBe(5)
    // Each class is flat up to its edge, and the next one starts exactly there.
    expect(sampleRamp(ramp, 0)).toBe(ramp.colors[0])
    expect(sampleRamp(ramp, 0.1999)).toBe(ramp.colors[0])
    expect(sampleRamp(ramp, 0.2)).toBe(ramp.colors[1])
    expect(sampleRamp(ramp, 1)).toBe(ramp.colors[4])
    // Gradients get two stops at each band edge: a hard edge, not a blend.
    const stops = rampGradientStops(ramp)
    expect(stops).toHaveLength(10)
    expect(stops[1]).toEqual([0.2, ramp.colors[0]])
    expect(stops[2]).toEqual([0.2, ramp.colors[1]])
    expect(cssGradient(ramp)).toContain(`${ramp.colors[0]} 20%, ${ramp.colors[1]} 20%`)
    expect(swatchSvg(ramp)).toContain(`<stop offset="0.200" stop-color="${ramp.colors[0]}"/><stop offset="0.200" stop-color="${ramp.colors[1]}"/>`)
  })

  it('takes the classes at k/(N−1): 7 steps of a 7-stop ColorBrewer scheme are that scheme', () => {
    const blues = paletteScale('blues')
    expect(scaleRamp({ ...blues, steps: 7 }).colors).toEqual(blues.stops.map(s => s.c))
    // The end classes keep the scale's end colours at any N.
    const five = scaleRamp({ ...blues, steps: 5 }).colors
    expect([five[0], five[4]]).toEqual([blues.stops[0].c, blues.stops[6].c])
  })

  it('puts a value computed onto a band edge in the band that starts there', () => {
    const ramp = scaleRamp({ ...paletteScale('blues'), steps: 5 })
    // 0.6 / 3 is 0.19999999999999998 in floating point; the legend starts band 1 at 0.6.
    expect(getColorForValue(0.6, 0, 3, ramp)).toBe(ramp.colors[1])
    expect(getColorForValue(1.2, 0, 3, ramp)).toBe(ramp.colors[2])
    expect(getColorForValue(0.5999, 0, 3, ramp)).toBe(ramp.colors[0])
    expect(bandIndex(1, 5)).toBe(4)
    expect(bandIndex(-Infinity, 5)).toBe(0)
    expect(bandIndex(Infinity, 5)).toBe(4)
  })

  it('keeps a continuous scale smooth', () => {
    const ramp = scaleRamp(paletteScale('blues'))
    expect(ramp.stepped).toBe(false)
    expect(rampGradientStops(ramp)).toHaveLength(ramp.colors.length)
  })

  it('reverses a palette end for end by flipping its stops', () => {
    const forward = scaleRamp(paletteScale('viridis'))
    const reversed = scaleRamp({ stops: reversedStops(paletteScale('viridis').stops) })
    expect(reversed.colors[0]).toBe(forward.colors[forward.colors.length - 1])
    expect(reversed.colors[reversed.colors.length - 1]).toBe(forward.colors[0])
  })

  it('copies a palette’s steps with its stops', () => {
    const scale = scaleFromPalette({ id: 'mine', name: 'Mine', stops: paletteScale('blues').stops, steps: 7 })
    expect(scale).toMatchObject({ palette: 'mine', steps: 7 })
    expect(new Set(scaleRamp(scale).colors).size).toBe(7)
  })

  it('migrates a pre-1.11 colour list without changing its colours', () => {
    const scale = migrateColorList(['#440154', '#21918c', '#fde725'])
    expect(scale.palette).toBe('viridis')
    expect(scale.stops.map(s => s.c)).toEqual(['#440154', '#21918c', '#fde725'])
    expect(scale.stops.map(s => s.p)).toEqual([0, 0.5, 1])
    // The retired Heat preset keeps its look but loses its name.
    expect(migrateColorList(['#ffffff', '#fd8d3c', '#7f0000']).palette).toBeUndefined()
  })

  it('flags only a lowest colour that vanishes on white', () => {
    expect(lowEndVanishes([{ p: 0, c: '#ffffff' }, { p: 1, c: '#000000' }])).toBe(true)
    for (const palette of BUILTIN_PALETTES) expect(lowEndVanishes(palette.stops)).toBe(false)
  })

  it('previews red–green colour blindness and greyscale', () => {
    const grey = simulateVision('#ff0000', 'grey')
    expect(grey.slice(1, 3)).toBe(grey.slice(3, 5))
    expect(simulateVision('#ff0000', 'deutan')).not.toBe('#ff0000')
  })
})

describe('workspace migration of colour scales', () => {
  it('turns a stored colour list into a colour scale', () => {
    const migrated = runMigrations({
      version: 6,
      data: { metricInstances: [] },
      gridItems: [{ type: 'transitionMatrix', settings: { colorScale: ['#f7fbff', '#4292c6', '#08306b'] } }],
    }) as any
    const scale = migrated.gridItems[0].settings.colorScale
    expect(scale.palette).toBe('blues')
    expect(scale.stops).toHaveLength(3)
    expect(scale.steps).toBe(0)
  })

  it('turns a stored reverse flag into flipped stops, so the figure looks the same', () => {
    const before = { ...paletteScale('viridis'), steps: 5, reverse: true }
    const migrated = runMigrations({
      version: 6,
      data: { metricInstances: [] },
      gridItems: [{ type: 'transitionMatrix', settings: { colorScale: before } }],
    }) as any
    const scale = migrated.gridItems[0].settings.colorScale
    expect(scale).not.toHaveProperty('reverse')
    expect(scale.steps).toBe(5)
    // No longer the built-in's colours in its order, so no longer named after it.
    expect(scale.palette).toBeUndefined()
    // The same bands, the other way round.
    const forward = scaleRamp({ ...paletteScale('viridis'), steps: 5 })
    expect(scaleRamp(scale).colors).toEqual([...forward.colors].reverse())
  })
})
