import { describe, it, expect } from 'vitest'
import { buildScarfEventTooltipContent } from '../src/lib/plots/scarf/core/tooltip'
import { buildScanpathTooltipContent } from '../src/lib/plots/scanpath/core/tooltip'

describe('buildScarfEventTooltipContent', () => {
  it('shows the moment of a point event', () => {
    expect(buildScarfEventTooltipContent('P1', 'Click', 12.34, 12.34, true)).toEqual([
      { key: 'Participant', value: 'P1' },
      { key: 'Event', value: 'Click' },
      { key: 'Time', value: '12.3 ms' },
    ])
  })
  it('shows start, end and duration of an interval event', () => {
    expect(buildScarfEventTooltipContent('P1', 'Speech', 100, 350.26, false)).toEqual([
      { key: 'Participant', value: 'P1' },
      { key: 'Event', value: 'Speech' },
      { key: 'Start', value: '100.0 ms' },
      { key: 'End', value: '350.3 ms' },
      { key: 'Duration', value: '250.3 ms' },
    ])
  })
})

describe('buildScanpathTooltipContent', () => {
  it('lists rank, time span and position of a fixation', () => {
    expect(
      buildScanpathTooltipContent({ rank: 3, x: 640.4, y: 0.512345, start: 200, duration: 150.25 })
    ).toEqual([
      { key: 'Fixation order', value: '3' },
      { key: 'Start', value: '200.0 ms' },
      { key: 'End', value: '350.3 ms' },
      { key: 'Duration', value: '150.3 ms' },
      { key: 'Position (x, y)', value: '640, 0.512' },
    ])
  })
})
