import { PartTable } from '$lib/data/parts/table'
import { describe, it, expect } from 'vitest'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { ingest } from '$lib/data/ingest/ingest'
import { makeTwoAoiEngine } from './helpers/testEngine'
import { METRIC_MISSING_MESSAGE } from '$lib/plots/shared/drawCanvasPlaceholder'
import { aoiComparisonDefinition } from '../src/lib/plots/aoi-comparison/definition'

const getAoiComparisonData = aoiComparisonDefinition.collect

const ABSOLUTE_TIME_INSTANCE_ID = 'absoluteTime'

// The transformer tolerates PARTIAL settings (stale keys from old workspaces
// resolve to defaults); Partial<> keeps key typos compile-checked while
// allowing the omissions these cases are about.
type DataSettings = Parameters<typeof getAoiComparisonData>[1]
const partialSettings = (s: Partial<DataSettings>) => s as DataSettings

describe('Bar Plot Transformer (Integration)', () => {
  const stimulusId = 0
  // The full settings of the non-partial cases; each passes only what it is about.
  const run = (engine: ReturnType<typeof makeTwoAoiEngine>, over: Partial<DataSettings> = {}) =>
    getAoiComparisonData(engine, {
      stimulusId,
      metricInstanceIds: [ABSOLUTE_TIME_INSTANCE_ID],
      orderBy: 'aoi',
      orderDirection: 'asc',
      scaleRange: [0, 0],
      statisticalOverlay: 'none',
      ...over,
    })

  it('transforms raw segments into labeled and sorted bar data', () => {
    const engine = makeTwoAoiEngine([
      [
        [
          [0, 100, 0, 0],
          [100, 300, 0, 1],
          [300, 350, 0],
        ],
      ],
    ])

    const result = run(engine)

    expect(result.data).toHaveLength(3)
    expect(result.data[0].label).toBe('AOI A')
    expect(result.data[0].value).toBe(100)
    expect(result.data[1].label).toBe('AOI B')
    expect(result.data[1].value).toBe(200)
    expect(result.data[2].label).toBe('Outside')
    expect(result.data[2].value).toBe(50)
  })

  it('applies sorting by value descending', () => {
    const engine = makeTwoAoiEngine([
      [
        [
          [0, 100, 0, 0],
          [100, 300, 0, 1],
        ],
      ],
    ])

    const result = run(engine, { orderBy: 'value', orderDirection: 'desc' })

    expect(result.data[0].label).toBe('AOI B')
    expect(result.data[1].label).toBe('AOI A')
  })

  it('generates a nice timeline based on data max value', () => {
    const engine = makeTwoAoiEngine([[[[0, 450, 0, 0]]]])

    const result = getAoiComparisonData(
      engine,
      partialSettings({
        stimulusId,
        metricInstanceIds: [ABSOLUTE_TIME_INSTANCE_ID],
      })
    )

    expect(result.timeline.maxValue).toBeGreaterThanOrEqual(450)
  })

  it('handles custom scale range', () => {
    const engine = makeTwoAoiEngine([[[[0, 100, 0, 0]]]])

    const result = getAoiComparisonData(
      engine,
      partialSettings({
        stimulusId,
        metricInstanceIds: [ABSOLUTE_TIME_INSTANCE_ID],
        scaleRange: [0, 1000],
      })
    )

    expect(result.timeline.maxValue).toBe(1000)
  })

  it('handles lack of participants', () => {
    const engine = makeTwoAoiEngine([[]])
    const meta = engine.metadata
    if (meta) meta.participants = PartTable.empty()

    const result = getAoiComparisonData(
      engine,
      partialSettings({
        stimulusId,
      })
    )

    expect(result.data).toEqual([])
  })

  it('refuses with the pick-a-metric card when metricInstanceIds[0] references a deleted instance', () => {
    const engine = makeTwoAoiEngine([
      [
        [
          [0, 100, 0, 0],
          [100, 300, 0, 1],
        ],
      ],
    ])

    const result = run(engine, { metricInstanceIds: ['nonexistent-id'] }) // does not exist in the library

    expect(result.refusal).toBe(METRIC_MISSING_MESSAGE)
    expect(result.data).toEqual([])
  })

  it('correctly filters out Outside (No AOI) when hideNoAoi is true', () => {
    const engine = makeTwoAoiEngine([
      [
        [
          [0, 100, 0, 0],
          [100, 300, 0, 1],
          [300, 350, 0],
        ],
      ],
    ])

    const result = run(engine, { hideNoAoi: true })

    expect(result.data).toHaveLength(2)
    expect(result.data[0].label).toBe('AOI A')
    expect(result.data[0].value).toBe(100)
    expect(result.data[1].label).toBe('AOI B')
    expect(result.data[1].value).toBe(200)
    expect(result.data.find(d => d.label === 'Outside')).toBeUndefined()
  })

  it('excludes Outside (No AOI) from dataMax calculation when hideNoAoi is true', () => {
    const engine = makeTwoAoiEngine([
      [
        [
          [0, 100, 0, 0], // AOI A (100 ms)
          [100, 200, 0, 1], // AOI B (100 ms)
          [200, 700, 0], // Outside (500 ms)
        ],
      ],
    ])

    const result = run(engine, { hideNoAoi: true })

    // Max AOI value is 100 (Outside has 500 but should be excluded from scale dataMax calculation)
    expect(result.dataMax).toBe(100)
  })
})

describe('AOI Comparison on a stimulus with a picture', () => {
  it('has an Outside the stimulus entry after No AOI, hidden with it by AOIs only', async () => {
    const name = 'demo.gazeplotter'
    const file = new File([await readFile(resolve(__dirname, '../static/data', name))], name)
    const { engine } = await ingest([file], { prompts: {} })
    const meta = engine.metadata
    if (!meta) throw new Error('no dataset')
    const stimulusId = Array.from({ length: meta.stimuli.partIds }, (_, s) => s).find(s => meta.stimuli.itemName[s] === 'Yarbus Free viewing') ?? -1
    const run = (hideNoAoi: boolean) =>
      getAoiComparisonData(engine, {
        stimulusId,
        metricInstanceIds: [ABSOLUTE_TIME_INSTANCE_ID],
        orderBy: 'aoi',
        orderDirection: 'asc',
        scaleRange: [0, 0],
        statisticalOverlay: 'none',
        hideNoAoi,
      })
    const shown = run(false).data
    expect(shown.slice(-2).map(d => d.label)).toEqual([meta.noAoiTreatment.displayedName, 'Outside the stimulus'])
    expect(shown.at(-1)?.color).toBe('#3b3b3b')
    expect(shown.at(-1)?.value).toBeGreaterThan(0)
    const labels = run(true).data.map(d => d.label)
    expect(labels).not.toContain('Outside the stimulus')
    expect(labels).not.toContain(meta.noAoiTreatment.displayedName)
  }, 60_000)
})
