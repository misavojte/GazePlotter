import { describe, expect, it } from 'vitest'
import {
  BUILTIN_PALETTES,
  lowEndVanishes,
  migrateColorList,
  paletteScale,
  reversedStops,
  sampleStops,
  scaleFromPalette,
  scaleColors,
  simulateVision,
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

  it('bands a stepped scale into flat classes', () => {
    const colors = scaleColors({ ...paletteScale('blues'), steps: 5 })
    const bands = new Set(colors)
    expect(bands.size).toBe(5)
    // Each class is a run of one colour.
    expect(colors[0]).toBe(colors[colors.length / 5 - 1])
  })

  it('reverses a palette end for end by flipping its stops', () => {
    const forward = scaleColors(paletteScale('viridis'))
    const reversed = scaleColors({ stops: reversedStops(paletteScale('viridis').stops) })
    expect(reversed[0]).toBe(forward[forward.length - 1])
    expect(reversed[reversed.length - 1]).toBe(forward[0])
  })

  it('copies a palette’s steps with its stops', () => {
    const scale = scaleFromPalette({ id: 'mine', name: 'Mine', stops: paletteScale('blues').stops, steps: 7 })
    expect(scale).toMatchObject({ palette: 'mine', steps: 7 })
    expect(new Set(scaleColors(scale)).size).toBe(7)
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
    const forward = scaleColors({ ...paletteScale('viridis'), steps: 5 })
    expect(scaleColors(scale)).toEqual([...forward].reverse())
  })
})
