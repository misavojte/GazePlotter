/**
 * Registry smoke for the event comparison plot. Lives in its own file so
 * registry.ts initializes FIRST, the same order production uses; a test that
 * imports a plot subpath before the registry would freeze a
 * partially-initialized registry entry instead.
 */
import { describe, it, expect } from 'vitest'
import { plotRegistry } from '../src/lib/plots/registry'
import { maskOf } from '../src/lib/data/capabilities'

describe('event comparison registration', () => {
  it('is registered with valid defaults', () => {
    const def = plotRegistry.eventComparison
    expect(def.name).toBe('Event Comparison')
    expect(def.group).toBe('metric')
    const defaults = def.getDefaultSettings()
    // The library flow: default instance is the seeded eventDuration starter.
    expect(defaults.metricInstanceIds).toEqual(['eventDuration'])
    expect(defaults.orderBy).toBe('channel')
    expect(defaults.statisticalOverlay).toBe('meanCi95')
    expect(def.consumesMetrics?.outputShape).toBe('event-vector')
    // No axis without events, and no eye movement dependency, so event-only
    // studies still get the plot.
    expect(def.requires).toEqual(['events'])
    expect(def.requiresMask).toBe(maskOf(['events']))
  })
})
