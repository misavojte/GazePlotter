import { describe, it, expect } from 'vitest'
import { migrateNoAoiHistory, runMigrations as runMigrationsTyped } from '../src/lib/data/ingest/workspace/migrations'
const runMigrations = runMigrationsTyped as (parsedJson: unknown) => any
import {
  carryNoAoiParam,
  carrySummaryStatistic,
  createMetricInstance,
  createDefaultMetricInstances,
  isStrandedAoiAggregate,
  picksUnnamed,
  resolveInstance,
  type MetricInstance,
} from '../src/lib/metrics/instances'
import { STARTING_METRICS } from '../src/lib/metrics/startingMetrics'
// A v4 file runs the WHOLE chain (v4 → v5 → v6), so these assert the ceiling,
// not the v5 step's own stamp — sourced from the constant so the next bump
// doesn't leave a stale literal behind.
import { CURRENT_SCHEMA_VERSION } from '../src/lib/data/types'
import { getRecipe } from '../src/lib/metrics/core/defineMetric'

// Reference starter count for seed assertions. Matches STARTING_METRICS length.
const STARTER_COUNT = STARTING_METRICS.length

type V4GridItem = Record<string, unknown> & {
  id: string
  type: string
  x: number
  y: number
  w: number
  h: number
  settings: Record<string, unknown>
}

function buildV4File(
  gridItems: V4GridItem[] = [],
  overrides: { dynamicVisibility?: Record<string, number[]> } = {},
): Record<string, unknown> {
  return {
    version: 4,
    data: {
      stimuli: { data: [['S1']], orderVector: [0] },
      participants: { data: [['P1']], orderVector: [0] },
      participantsSelections: [],
      categories: { data: [], orderVector: [] },
      aois: {
        data: [[]],
        orderVector: [[]],
        dynamicVisibility: overrides.dynamicVisibility ?? {},
      },
      noAoiTreatment: { color: '#cbd5e1', displayedName: 'No AOI' },
      isOrdinalOnly: false,
    },
    gridItems,
    fileMetadata: null,
  }
}

describe('V4 → V5 consolidated migration: metric-instance seeding', () => {
  it('seeds metricInstances with the slug-keyed starter library', () => {
    const migrated = runMigrations(buildV4File())

    expect(migrated.version).toBe(CURRENT_SCHEMA_VERSION)
    const seeded = migrated.data.metricInstances as MetricInstance[]
    expect(Array.isArray(seeded)).toBe(true)
    expect(seeded.length).toBe(STARTER_COUNT)
    for (const inst of seeded) {
      expect(typeof inst.id).toBe('string')
      // No `system` marker — every instance is equally user-owned.
      expect((inst as unknown as { system?: unknown }).system).toBeUndefined()
    }
    // Spot-check a few expected slugs.
    const ids = new Set(seeded.map(i => i.id))
    expect(ids.has('absoluteTime')).toBe(true)
    expect(ids.has('transitionCount-fix')).toBe(true)
    expect(ids.has('rqaDet')).toBe(true)
  })

  it('materializes the event occurrences from legacy dynamicVisibility', () => {
    const migrated = runMigrations(buildV4File([], { dynamicVisibility: { '0_AOI 1': [1, 2] } }))
    // Events are the store's entries (none here: the visibility names no AOI of S1); the channels are a library.
    expect(migrated.data.eventData).toBeUndefined()
    expect(migrated.data.occurrences).toBeUndefined()
    expect(migrated.data.events).toEqual({ entries: [] })
    expect(Array.isArray(migrated.data.channels.items)).toBe(true)
  })
})

describe('V4 → V5 transition-matrix settings migration', () => {
  function buildTMFile(aggregationMethod: string): Record<string, unknown> {
    return buildV4File([
      {
        id: 'tm-1',
        type: 'transitionMatrix',
        x: 0,
        y: 0,
        w: 12,
        h: 12,
        settings: {
          stimulusId: 0,
          groupId: -1,
          aggregationMethod,
          colorScale: [],
        },
      },
    ])
  }

  it('bumps the version to the current schema', () => {
    expect(runMigrations(buildTMFile('sum')).version).toBe(CURRENT_SCHEMA_VERSION)
  })

  it('drops aggregationMethod from migrated settings', () => {
    const s = runMigrations(buildTMFile('sum')).gridItems[0].settings
    expect(s.aggregationMethod).toBeUndefined()
  })

  it('sum → metricInstanceId = "transitionCount-fix"', () => {
    const s = runMigrations(buildTMFile('sum')).gridItems[0].settings
    expect(s.metricInstanceIds[0]).toBe('transitionCount-fix')
  })

  it('probability → metricInstanceId = "transitionProbability-fix"', () => {
    const s = runMigrations(buildTMFile('probability')).gridItems[0].settings
    expect(s.metricInstanceIds[0]).toBe('transitionProbability-fix')
  })

  it('dwellTime → metricInstanceId = "transitionDwellMean-fix"', () => {
    const s = runMigrations(buildTMFile('dwellTime')).gridItems[0].settings
    expect(s.metricInstanceIds[0]).toBe('transitionDwellMean-fix')
  })

  it('segmentDwellTime → metricInstanceId = "transitionDwellMean-visit"', () => {
    const s = runMigrations(buildTMFile('segmentDwellTime')).gridItems[0].settings
    expect(s.metricInstanceIds[0]).toBe('transitionDwellMean-visit')
  })

  // Starter-backed since transitionRelativeFrequency was seeded: the migration
  // points at the slug rather than minting a duplicate custom instance.
  it('frequencyRelative → "transitionRelativeFrequency-fix"', () => {
    const m = runMigrations(buildTMFile('frequencyRelative'))
    expect(m.gridItems[0].settings.metricInstanceIds[0]).toBe(
      'transitionRelativeFrequency-fix'
    )
    const matching = (m.data.metricInstances as MetricInstance[]).filter(
      i => i.baseId === 'transitionRelativeFrequency'
    )
    expect(matching).toHaveLength(1)
  })

  it('probability2 / probability3 → custom transitionProbability instances with step 2/3', () => {
    for (const [method, step] of [['probability2', 2], ['probability3', 3]] as const) {
      const m = runMigrations(buildTMFile(method))
      const id = m.gridItems[0].settings.metricInstanceIds[0]
      expect(typeof id).toBe('string')
      const created = (m.data.metricInstances as MetricInstance[]).find(i => i.id === id)
      expect(created).toBeDefined()
      expect(created!.baseId).toBe('transitionProbability')
      // Fixations in no AOI rides its default, so it is not stored.
      expect(created!.params).toEqual({ mode: 'fixation', step })
    }
  })

  it('unknown aggregationMethod falls back to "transitionCount-fix"', () => {
    const s = runMigrations(buildTMFile('notARealMethod')).gridItems[0].settings
    expect(s.metricInstanceIds[0]).toBe('transitionCount-fix')
  })

  it('all matrix starter slugs are present in seeded metricInstances', () => {
    const m = runMigrations(buildTMFile('sum'))
    const ids = (m.data.metricInstances as MetricInstance[]).map(i => i.id)
    for (const slug of [
      'transitionCount-fix',
      'transitionCount-visit',
      'transitionProbability-fix',
      'transitionDwellMean-fix',
      'transitionDwellMean-visit',
    ]) {
      expect(ids).toContain(slug)
    }
  })

  it('deduplicates repeated legacy custom methods across grid items', () => {
    const file = buildV4File([
      {
        id: 'tm-1',
        type: 'transitionMatrix',
        x: 0, y: 0, w: 12, h: 12,
        settings: { stimulusId: 0, groupId: -1, aggregationMethod: 'probability2', colorScale: [] },
      },
      {
        id: 'tm-2',
        type: 'transitionMatrix',
        x: 0, y: 12, w: 12, h: 12,
        settings: { stimulusId: 0, groupId: -1, aggregationMethod: 'probability2', colorScale: [] },
      },
    ])
    const m = runMigrations(file)
    const [id1, id2] = m.gridItems.map((g: any) => g.settings.metricInstanceIds[0])
    expect(id1).toBe(id2)
    // Only one custom instance for that baseId+params. Uses probability2,
    // which genuinely has no starter — the step-1 `transitionProbability-fix`
    // starter is a different instance and must not be conflated with it.
    const instances = (m.data.metricInstances as MetricInstance[]).filter(
      i => i.baseId === 'transitionProbability' && Number(i.params.step) === 2,
    )
    expect(instances).toHaveLength(1)
  })
})

describe('V4 → V5 bar-plot settings migration', () => {
  function buildBarFile(aggregationMethod: string | undefined): Record<string, unknown> {
    return buildV4File([
      {
        id: 'bar-1',
        type: 'barPlot',
        x: 0,
        y: 0,
        w: 8,
        h: 8,
        settings: {
          stimulusId: 0,
          groupId: -1,
          ...(aggregationMethod !== undefined ? { aggregationMethod } : {}),
        },
      },
    ])
  }

  const expectedSlugFor: Record<string, string> = {
    absoluteTime:             'absoluteTime',
    relativeTime:             'relativeTime',
    averageEntries:           'visitCount',
    avgDwellDuration:         'visitDuration',
    averageFixationCount:     'fixationCount',
    avgFixationDuration:      'fixationDuration',
    timeToFirstFixation:      'timeToFirstFixation',
    avgFirstFixationDuration: 'firstFixationDuration',
  }

  it('bumps the version to the current schema', () => {
    expect(runMigrations(buildBarFile('absoluteTime')).version).toBe(CURRENT_SCHEMA_VERSION)
  })

  it('drops aggregationMethod from migrated settings', () => {
    const m = runMigrations(buildBarFile('absoluteTime'))
    expect(m.gridItems[0].settings.aggregationMethod).toBeUndefined()
  })

  for (const [method, expectedSlug] of Object.entries(expectedSlugFor)) {
    it(`${method} → metricInstanceId = "${expectedSlug}"`, () => {
      const m = runMigrations(buildBarFile(method))
      expect(m.gridItems[0].settings.metricInstanceIds[0]).toBe(expectedSlug)
    })
  }

  it('unknown aggregationMethod falls back to "absoluteTime"', () => {
    const m = runMigrations(buildBarFile('notARealMethod'))
    expect(m.gridItems[0].settings.metricInstanceIds[0]).toBe('absoluteTime')
  })

  it('missing aggregationMethod falls back to "absoluteTime"', () => {
    const m = runMigrations(buildBarFile(undefined))
    expect(m.gridItems[0].settings.metricInstanceIds[0]).toBe('absoluteTime')
  })

  it('leaves non-barPlot / non-transitionMatrix grid items untouched', () => {
    const file = buildV4File([
      {
        id: 'bar-1',
        type: 'barPlot',
        x: 0, y: 0, w: 8, h: 8,
        settings: { stimulusId: 0, groupId: -1, aggregationMethod: 'absoluteTime' },
      },
      {
        id: 'scarf-1',
        type: 'scarf',
        x: 0, y: 8, w: 6, h: 6,
        settings: { stimulusId: 0, timeline: 'absolute' },
      },
    ])
    const m = runMigrations(file)
    const scarf = m.gridItems.find((g: any) => g.type === 'scarf')
    expect(scarf.settings.metricInstanceIds).toBeUndefined()
    expect(scarf.settings.aggregationMethod).toBeUndefined()
  })

  it('initializes hideNoAoi to false when it is undefined on barPlot', () => {
    const file = buildV4File([
      {
        id: 'bar-1',
        type: 'barPlot',
        x: 0, y: 0, w: 8, h: 8,
        settings: { stimulusId: 0, groupId: -1, aggregationMethod: 'absoluteTime' },
      },
    ])
    const m = runMigrations(file)
    expect(m.gridItems[0].settings.hideNoAoi).toBe(false)
  })

  it('keeps hideNoAoi value if it is already defined', () => {
    const file = buildV4File([
      {
        id: 'bar-1',
        type: 'barPlot',
        x: 0, y: 0, w: 8, h: 8,
        settings: { stimulusId: 0, groupId: -1, aggregationMethod: 'absoluteTime', hideNoAoi: true },
      },
    ])
    const m = runMigrations(file)
    expect(m.gridItems[0].settings.hideNoAoi).toBe(true)
  })

  it('initializes hideNoAoi to false when it is undefined on aoiStreamPlot', () => {
    const file = buildV4File([
      {
        id: 'stream-1',
        type: 'aoiStreamPlot',
        x: 0, y: 0, w: 8, h: 8,
        settings: { stimulusId: 0, groupId: -1, binSize: 500 },
      },
    ])
    const m = runMigrations(file)
    expect(m.gridItems[0].settings.hideNoAoi).toBe(false)
  })

  it('keeps hideNoAoi value if it is already defined on aoiStreamPlot', () => {
    const file = buildV4File([
      {
        id: 'stream-1',
        type: 'aoiStreamPlot',
        x: 0, y: 0, w: 8, h: 8,
        settings: { stimulusId: 0, groupId: -1, binSize: 500, hideNoAoi: true },
      },
    ])
    const m = runMigrations(file)
    expect(m.gridItems[0].settings.hideNoAoi).toBe(true)
  })

  it('initializes hideNoAoi to false when it is undefined on transitionMatrix', () => {
    const file = buildV4File([
      {
        id: 'tm-1',
        type: 'transitionMatrix',
        x: 0, y: 0, w: 8, h: 8,
        settings: { stimulusId: 0, groupId: -1, aggregationMethod: 'sum' },
      },
    ])
    const m = runMigrations(file)
    expect(m.gridItems[0].settings.hideNoAoi).toBe(false)
  })

  it('keeps hideNoAoi value if it is already defined on transitionMatrix', () => {
    const file = buildV4File([
      {
        id: 'tm-1',
        type: 'transitionMatrix',
        x: 0, y: 0, w: 8, h: 8,
        settings: { stimulusId: 0, groupId: -1, aggregationMethod: 'sum', hideNoAoi: true },
      },
    ])
    const m = runMigrations(file)
    expect(m.gridItems[0].settings.hideNoAoi).toBe(true)
  })

  it('initializes hideNoAoi to false when it is undefined on scarf', () => {
    const file = buildV4File([
      {
        id: 'scarf-1',
        type: 'scarf',
        x: 0, y: 0, w: 8, h: 8,
        settings: { stimulusId: 0, groupId: -1 },
      },
    ])
    const m = runMigrations(file)
    expect(m.gridItems[0].settings.hideNoAoi).toBe(false)
  })

  it('keeps hideNoAoi value if it is already defined on scarf', () => {
    const file = buildV4File([
      {
        id: 'scarf-1',
        type: 'scarf',
        x: 0, y: 0, w: 8, h: 8,
        settings: { stimulusId: 0, groupId: -1, hideNoAoi: true },
      },
    ])
    const m = runMigrations(file)
    expect(m.gridItems[0].settings.hideNoAoi).toBe(true)
  })
})

describe('V4 → V5 aoi-stream binSize → metricInstanceIds migration', () => {
  function aoiStreamItems(binSizes: number[]): V4GridItem[] {
    return binSizes.map((binSize, idx) => ({
      id: `stream-${idx}`,
      type: 'aoiStreamPlot',
      x: 0,
      y: idx * 10,
      w: 12,
      h: 10,
      settings: { stimulusId: 0, groupId: -1, binSize },
    }))
  }

  it('replaces binSize with metricInstanceIds → the matching starter slug', () => {
    const m = runMigrations(buildV4File(aoiStreamItems([500])))
    const item = m.gridItems[0]
    expect(item.settings.binSize).toBeUndefined()
    // binSize 500 reuses the seeded `absoluteTime-aoi-windowed-500` starter.
    expect(item.settings.metricInstanceIds).toEqual(['absoluteTime-aoi-windowed-500'])
  })

  it('reuses the matching starter for repeated binSizes (no duplicate minted)', () => {
    const m = runMigrations(buildV4File(aoiStreamItems([500, 500, 500])))
    const ids = m.gridItems.map((g: any) => g.settings.metricInstanceIds[0])
    expect(new Set(ids).size).toBe(1)
    const matches = (m.data.metricInstances as MetricInstance[]).filter(
      (i: any) => i.id === 'absoluteTime-aoi-windowed-500'
    )
    expect(matches).toHaveLength(1)
  })

  it('mints a distinct windowed instance for each non-starter binSize', () => {
    const m = runMigrations(buildV4File(aoiStreamItems([500, 1000, 250])))
    const ids = new Set<string>(
      m.gridItems.map((g: any) => g.settings.metricInstanceIds[0])
    )
    expect(ids).toEqual(
      new Set([
        'absoluteTime-aoi-windowed-500',
        'absoluteTime-aoi-windowed-1000',
        'absoluteTime-aoi-windowed-250',
      ])
    )
    const lib = new Set((m.data.metricInstances as MetricInstance[]).map(i => i.id))
    expect(lib.has('absoluteTime-aoi-windowed-1000')).toBe(true)
    expect(lib.has('absoluteTime-aoi-windowed-250')).toBe(true)
  })

  it('falls back to a 500 ms bin when binSize is missing', () => {
    const items: V4GridItem[] = [
      {
        id: 'stream-x',
        type: 'aoiStreamPlot',
        x: 0,
        y: 0,
        w: 12,
        h: 10,
        settings: { stimulusId: 0, groupId: -1 },
      },
    ]
    const m = runMigrations(buildV4File(items))
    expect(m.gridItems[0].settings.metricInstanceIds).toEqual([
      'absoluteTime-aoi-windowed-500',
    ])
  })

  it('skips an aoi-stream item that already carries a metricInstanceId', () => {
    const items: V4GridItem[] = [
      {
        id: 'stream-pre',
        type: 'aoiStreamPlot',
        x: 0,
        y: 0,
        w: 12,
        h: 10,
        settings: {
          stimulusId: 0,
          groupId: -1,
          metricInstanceId: 'pre-existing-slug',
        },
      },
    ]
    const m = runMigrations(buildV4File(items))
    // The binSize pass skips it; the normalization pass folds the singular id
    // into the canonical array.
    expect(m.gridItems[0].settings.metricInstanceIds).toEqual(['pre-existing-slug'])
    expect(m.gridItems[0].settings.binSize).toBeUndefined()
  })
})

describe('V4 → V5 metric-reference normalization to metricInstanceIds: string[]', () => {
  it('barPlot aggregationMethod is translated and folded into metricInstanceIds', () => {
    const m = runMigrations(buildV4File([{
      id: 'b', type: 'barPlot', x: 0, y: 0, w: 6, h: 6,
      settings: { stimulusId: 0, groupId: -1, aggregationMethod: 'averageEntries' },
    }]))
    const s = m.gridItems[0].settings
    expect(s.metricInstanceIds).toEqual(['visitCount'])
    expect(s.metricInstanceId).toBeUndefined()
    expect(s.aggregationMethod).toBeUndefined()
  })

  it('evolvingMetrics settings.selectedMetricId → metricInstanceIds: [id]', () => {
    const m = runMigrations(buildV4File([{
      id: 'e', type: 'evolvingMetrics', x: 0, y: 0, w: 6, h: 6,
      settings: { stimulusId: 0, groupId: -1, selectedMetricId: 'avgFixationDuration-any-windowed' },
    }]))
    const s = m.gridItems[0].settings
    expect(s.metricInstanceIds).toEqual(['avgFixationDuration-any-windowed'])
    expect(s.selectedMetricId).toBeUndefined()
  })

  it('evolvingMetrics settings.selectedMetricId === null → metricInstanceIds: []', () => {
    const m = runMigrations(buildV4File([{
      id: 'e', type: 'evolvingMetrics', x: 0, y: 0, w: 6, h: 6,
      settings: { stimulusId: 0, groupId: -1, selectedMetricId: null },
    }]))
    expect(m.gridItems[0].settings.metricInstanceIds).toEqual([])
  })

  it('metricCorrelation settings.enabledMetricIds → metricInstanceIds (rename only)', () => {
    const m = runMigrations(buildV4File([{
      id: 'mc', type: 'metricCorrelation', x: 0, y: 0, w: 6, h: 6,
      settings: { stimulusId: 0, groupId: -1, enabledMetricIds: ['rqaRec', 'rqaDet'] },
    }]))
    const s = m.gridItems[0].settings
    expect(s.metricInstanceIds).toEqual(['rqaRec', 'rqaDet'])
    expect(s.enabledMetricIds).toBeUndefined()
  })

  it('combines bar-plot translation and aoi-stream binSize migration end-to-end', () => {
    const m = runMigrations(buildV4File([
      {
        id: 'b', type: 'barPlot', x: 0, y: 0, w: 6, h: 6,
        settings: { stimulusId: 0, groupId: -1, aggregationMethod: 'averageEntries' },
      },
      {
        id: 'a', type: 'aoiStreamPlot', x: 0, y: 6, w: 12, h: 10,
        settings: { stimulusId: 0, groupId: -1, binSize: 500 },
      },
    ]))
    const bar = m.gridItems.find((g: any) => g.type === 'aoiComparison').settings
    const stream = m.gridItems.find((g: any) => g.type === 'aoiStreamPlot').settings
    expect(bar.metricInstanceIds).toEqual(['visitCount'])
    expect(stream.binSize).toBeUndefined()
    expect(stream.metricInstanceId).toBeUndefined()
    expect(stream.metricInstanceIds).toEqual(['absoluteTime-aoi-windowed-500'])
  })
})

describe('STARTING_METRICS — settings-file integrity', () => {
  it('has unique ids', () => {
    const ids = new Set(STARTING_METRICS.map(s => s.id))
    expect(ids.size).toBe(STARTING_METRICS.length)
  })

  it('every baseId resolves to a registered recipe', () => {
    for (const spec of STARTING_METRICS) {
      expect(getRecipe(spec.baseId), `starter "${spec.id}" baseId=${spec.baseId}`).toBeDefined()
    }
  })

  it('createDefaultMetricInstances builds the full starter set', () => {
    const instances = createDefaultMetricInstances()
    expect(instances.length).toBe(STARTING_METRICS.length)
    expect(instances.map(i => i.id)).toEqual(STARTING_METRICS.map(s => s.id))
  })

  it('windowed AOI starters (the AOI Timeline consumers) pin `sum` so the band is a cohort total, except the relativeTime share', () => {
    const byId = new Map(createDefaultMetricInstances().map(i => [i.id, i]))
    for (const slug of [
      'absoluteTime-aoi-windowed-500',
      'fixationCount-aoi-windowed-500',
      'visitCount-aoi-windowed-500',
    ]) {
      expect(byId.get(slug)?.reduction, slug).toBe('sum')
    }
    // relativeTime is already a per-participant share (intensive) — it stays
    // mean (no override), and `sum` is not in its sound set.
    expect(byId.get('relativeTime-aoi-windowed-500')?.reduction).toBeUndefined()
  })

  it('matrix starters exist with the curated 5-instance library', () => {
    const matrixSlugs = [
      'transitionCount-fix',
      'transitionCount-visit',
      'transitionProbability-fix',
      'transitionDwellMean-fix',
      'transitionDwellMean-visit',
    ]
    const library = createDefaultMetricInstances()
    const byId = new Map(library.map(i => [i.id, i]))
    for (const slug of matrixSlugs) {
      expect(byId.get(slug), slug).toBeDefined()
    }
  })
})

describe('version-independent: groupAggregation → reduction rename', () => {
  const buildWithAgg = (groupAggregation: string): Record<string, unknown> => ({
    version: 5,
    data: {
      metricInstances: [
        {
          id: 'x',
          baseId: 'absoluteTime',
          params: {},
          label: 'X',
          projection: { kind: 'identity-aoi-vector' },
          groupAggregation,
        },
      ],
    },
    gridItems: [],
    fileMetadata: null,
  })

  it('carries a sound legacy value across and drops the old key', () => {
    const inst = runMigrations(buildWithAgg('sum')).data.metricInstances[0]
    expect(inst.reduction).toBe('sum')
    expect('groupAggregation' in inst).toBe(false)
  })

  it('drops an unsound legacy value (median / proportion) so it rides the default', () => {
    for (const legacy of ['median', 'proportion']) {
      const inst = runMigrations(buildWithAgg(legacy)).data.metricInstances[0]
      expect(inst.reduction, legacy).toBeUndefined()
      expect('groupAggregation' in inst, legacy).toBe(false)
    }
  })
})

describe('version-independent: unnamed aggregate-aoi extremes are pruned', () => {
  const buildWithInstances = (instances: unknown[]): Record<string, unknown> => ({
    version: 5,
    data: { metricInstances: instances },
    gridItems: [],
    fileMetadata: null,
  })
  const inst = (id: string, baseId: string, projection: unknown) => ({
    id, baseId, params: {}, label: id, projection,
  })

  it('prunes an aggregate-aoi instance whose metric no longer names the extreme', () => {
    // 1.9.x offered max/min on every aoi-vector metric; fixationDuration now
    // deliberately names none (its Summary `statistic` would double-reduce).
    const m = runMigrations(buildWithInstances([
      inst('stranded', 'fixationDuration', { kind: 'aggregate-aoi', reducer: 'max' }),
      inst('kept', 'absoluteTime', { kind: 'aggregate-aoi', reducer: 'max' }),
    ]))
    const ids = (m.data.metricInstances as MetricInstance[]).map(i => i.id)
    expect(ids).not.toContain('stranded')
    expect(ids).toContain('kept')
  })

  it('prunes a WINDOWED aggregate-aoi on an opted-out metric (inner leaf checked)', () => {
    const m = runMigrations(buildWithInstances([
      inst('stranded-w', 'visitDuration', {
        kind: 'windowed',
        window: { windowSize: 1000, stepSize: 1000 },
        inner: { kind: 'aggregate-aoi', reducer: 'min' },
      }),
    ]))
    expect((m.data.metricInstances as MetricInstance[]).length).toBe(0)
  })

  it('leaves unknown recipes untouched (this registry is not their arbiter)', () => {
    const m = runMigrations(buildWithInstances([
      inst('foreign', 'someFutureMetric', { kind: 'aggregate-aoi', reducer: 'max' }),
    ]))
    expect((m.data.metricInstances as MetricInstance[]).map(i => i.id)).toContain('foreign')
  })

  it('leaves non-aggregate projections and named extremes alone', () => {
    const m = runMigrations(buildWithInstances([
      inst('vec', 'fixationDuration', { kind: 'identity-aoi-vector' }),
      inst('ttf-min', 'timeToFirstFixation', { kind: 'aggregate-aoi', reducer: 'min' }),
    ]))
    expect((m.data.metricInstances as MetricInstance[]).map(i => i.id)).toEqual(['vec', 'ttf-min'])
  })
})

describe('version-independent: a type or channel pick without a text name is dropped', () => {
  const file = (instances: unknown[]) => ({ version: 5, data: { metricInstances: instances }, gridItems: [], fileMetadata: null })
  const inst = (id: string, projection: unknown) => ({ id, baseId: 'fixationDuration', params: {}, label: id, projection })

  it('drops non-string and missing names, also inside a window, and keeps named picks', () => {
    const m = runMigrations(file([
      inst('num-type', { kind: 'pick-category', categoryName: 5 }),
      inst('no-channel', { kind: 'pick-event' }),
      inst('win-type', {
        kind: 'windowed',
        window: { windowSize: 1000, stepSize: 1000 },
        inner: { kind: 'pick-category', categoryName: null },
      }),
      inst('type', { kind: 'pick-category', categoryName: 'Fixation' }),
      inst('channel', { kind: 'pick-event', eventName: 'click' }),
    ]))
    expect((m.data.metricInstances as MetricInstance[]).map(i => i.id)).toEqual(['type', 'channel'])
  })
})

describe('resolveInstance — direct lookup, no fallback', () => {
  const library: MetricInstance[] = [
    { id: 'transitionCount-fix',   baseId: 'transitionCount', params: { mode: 'fixation' }, label: 'TC fix',   projection: { kind: 'identity-aoi-pair-matrix' } },
    { id: 'transitionCount-visit', baseId: 'transitionCount', params: { mode: 'visit' },    label: 'TC visit', projection: { kind: 'identity-aoi-pair-matrix' } },
    { id: 'custom-uuid-1234',      baseId: 'transitionCount', params: { mode: 'fixation' }, label: 'Custom',   projection: { kind: 'identity-aoi-pair-matrix' } },
  ]

  it('returns the direct instance when its id exists', () => {
    expect(resolveInstance(library, 'custom-uuid-1234')?.id).toBe('custom-uuid-1234')
  })

  it('returns undefined when id is missing', () => {
    expect(resolveInstance(library, 'nonexistent')).toBeUndefined()
  })

  it('returns undefined when id is null', () => {
    expect(resolveInstance(library, null)).toBeUndefined()
  })
})

describe('version-independent: statistic param → summary leaf', () => {
  const build = (
    baseId: string,
    projection: unknown,
    params: Record<string, unknown> = { statistic: 'median' },
  ): Record<string, unknown> => ({
    version: 5,
    data: {
      metricInstances: [{ id: 'x', baseId, params, label: 'X', projection }],
    },
    gridItems: [],
    fileMetadata: null,
  })
  const migrated = (...args: Parameters<typeof build>) =>
    runMigrations(build(...args)).data.metricInstances[0]

  it('moves the param onto a pick-aoi leaf', () => {
    const inst = migrated('fixationDuration', {
      kind: 'pick-aoi',
      aoiRef: { by: 'name', name: 'Logo' },
    })
    expect(inst.projection.statistic).toBe('median')
    expect('statistic' in inst.params).toBe(false)
  })

  it('moves it onto a pick-any-fixation leaf, and through a windowed wrapper', () => {
    const inst = migrated('visitDuration', {
      kind: 'windowed',
      window: { windowSize: 1000, stepSize: 100 },
      inner: { kind: 'pick-any-fixation' },
    }, { statistic: 'max' })
    expect(inst.projection.inner.statistic).toBe('max')
    expect(inst.projection.window).toEqual({ windowSize: 1000, stepSize: 100 })
    expect('statistic' in inst.params).toBe(false)
  })

  it('consumes the param on an IDENTITY leaf, which has nowhere to carry it', () => {
    // The accepted cost of the move: a vector is the unmarked per-slot mean.
    // The param is still dropped — left behind it would key the raw cache
    // while `finalize` read the projection.
    const inst = migrated('fixationDuration', { kind: 'identity-aoi-vector' })
    expect('statistic' in inst.params).toBe(false)
    expect(inst.projection).toEqual({ kind: 'identity-aoi-vector' })
  })

  it('never overwrites a statistic the leaf already states', () => {
    const inst = migrated('fixationDuration', {
      kind: 'pick-aoi',
      aoiRef: { by: 'name', name: 'Logo' },
      statistic: 'min',
    })
    expect(inst.projection.statistic).toBe('min')
    expect('statistic' in inst.params).toBe(false)
  })

  it('leaves an unknown recipe untouched — this build is not the arbiter of theirs', () => {
    const inst = migrated('someFutureMetric', { kind: 'identity-scalar' })
    expect(inst.params.statistic).toBe('median')
  })

  it('is idempotent and leaves statistic-free instances untouched', () => {
    const once = build('fixationDuration', { kind: 'pick-aoi', aoiRef: { by: 'name', name: 'Logo' } })
    const first = runMigrations(once).data.metricInstances[0]
    const second = runMigrations({
      version: 5,
      data: { metricInstances: [first] },
      gridItems: [],
      fileMetadata: null,
    }).data.metricInstances[0]
    expect(second).toEqual(first)
    const plain = migrated('fixationCount', { kind: 'identity-aoi-vector' }, {})
    expect(plain.params).toEqual({})
  })
})

describe('V5 → V6: barPlottingType → orientation', () => {
  const buildV5 = (settings: Record<string, unknown>): Record<string, unknown> => ({
    version: 5,
    data: { metricInstances: [] },
    gridItems: [
      { id: 'p1', type: 'aoiComparison', x: 0, y: 0, w: 8, h: 8, settings },
    ],
  })
  const settingsOf = (file: Record<string, unknown>) =>
    runMigrations(file).gridItems[0].settings

  it('moves the value onto `orientation` and drops the old key', () => {
    const s = settingsOf(buildV5({ stimulusId: 0, barPlottingType: 'vertical' }))
    expect(s.orientation).toBe('vertical')
    expect('barPlottingType' in s).toBe(false)
  })

  it('bumps a v5 file to the current schema', () => {
    expect(runMigrations(buildV5({ barPlottingType: 'vertical' })).version).toBe(
      CURRENT_SCHEMA_VERSION
    )
  })

  // The whole chain, not just the last hop: a v4 file carries the old key too,
  // so v4 → v5 must hand off rather than stamp the ceiling and skip this step.
  it('reaches v4 files through the full chain', () => {
    const m = runMigrations({
      version: 4,
      data: { stimuli: { data: [] }, participants: { data: [] } },
      gridItems: [{
        id: 'b', type: 'barPlot', x: 0, y: 0, w: 8, h: 8,
        settings: { stimulusId: 0, groupId: -1, barPlottingType: 'vertical' },
      }],
    })
    expect(m.version).toBe(CURRENT_SCHEMA_VERSION)
    expect(m.gridItems[0].type).toBe('aoiComparison')
    expect(m.gridItems[0].settings.orientation).toBe('vertical')
    expect('barPlottingType' in m.gridItems[0].settings).toBe(false)
  })

  it('is idempotent and never clobbers an explicit orientation', () => {
    const once = runMigrations(buildV5({ barPlottingType: 'vertical' }))
    const twice = runMigrations(JSON.parse(JSON.stringify(once)))
    expect(twice.gridItems[0].settings.orientation).toBe('vertical')

    const conflict = settingsOf(
      buildV5({ barPlottingType: 'vertical', orientation: 'horizontal' })
    )
    expect(conflict.orientation).toBe('horizontal')
  })

  it('leaves settings without the key untouched', () => {
    const s = settingsOf(buildV5({ stimulusId: 3, orderBy: 'aoi' }))
    expect(s).toEqual({ stimulusId: 3, orderBy: 'aoi', hideNoAoi: false })
  })
})

describe('Scanpath playbackWindow → trailLength', () => {
  const settingsOf = (settings: Record<string, unknown>) =>
    runMigrations({
      version: CURRENT_SCHEMA_VERSION,
      data: { metricInstances: [] },
      gridItems: [{ id: 's', type: 'scanpath', x: 0, y: 0, w: 8, h: 8, settings }],
    }).gridItems[0].settings

  it('carries a set trail and drops the old default 0, so the medium decides', () => {
    expect(settingsOf({ stimulusId: 0, playbackWindow: 3000 })).toEqual({ stimulusId: 0, trailLength: 3000 })
    expect(settingsOf({ stimulusId: 0, playbackWindow: 0 })).toEqual({ stimulusId: 0 })
  })

  it('keeps an explicit All under the new key', () => {
    expect(settingsOf({ stimulusId: 0, trailLength: 0 })).toEqual({ stimulusId: 0, trailLength: 0 })
  })

  it('drops the retired syncPlayback switch', () => {
    expect(settingsOf({ stimulusId: 0, syncPlayback: false })).toEqual({ stimulusId: 0 })
  })
})

describe('raw-JSON projection helpers without a projection', () => {
  it('isStrandedAoiAggregate is false and carrySummaryStatistic leaves the instance untouched', () => {
    const inst = { baseId: 'fixationDuration', params: {} }
    expect(isStrandedAoiAggregate(inst)).toBe(false)
    expect(carrySummaryStatistic(inst)).toBe(inst)
  })

  it.each([null, 'text', {}, { baseId: 'fixationDuration' }])('all three treat %j as a no-op', raw => {
    expect(isStrandedAoiAggregate(raw)).toBe(false)
    expect(picksUnnamed(raw)).toBe(false)
    expect(carrySummaryStatistic(raw)).toBe(raw)
  })

  it('carrySummaryStatistic only consumes the stale param, inventing no projection', () => {
    const out = carrySummaryStatistic({ baseId: 'fixationDuration', params: { statistic: 'median' } })
    expect(out).toEqual({ baseId: 'fixationDuration', params: {} })
  })
})

describe('version-independent: skip_no_aoi and include_no_aoi become no_aoi', () => {
  const raw = (baseId: string, params: Record<string, unknown>, projection: Record<string, unknown> = { kind: 'identity-scalar' }) => ({
    id: 'x',
    baseId,
    params,
    label: 'X',
    projection,
  })
  const fileWith = (instances: unknown[], history?: unknown[]): Record<string, unknown> => ({
    version: 5,
    data: { metricInstances: instances, ...(history ? { history } : {}) },
    gridItems: [],
    fileMetadata: null,
  })
  const paramsOf = (inst: unknown) => (carryNoAoiParam(inst) as { params: Record<string, unknown> }).params
  const fresh = (baseId: string, params: Record<string, unknown>) => createMetricInstance({ baseId, params, id: 'x', label: 'X' })?.params

  it('maps each retired value through the table', () => {
    expect(paramsOf(raw('rqaDet', { l_min: 3, include_no_aoi: true }))).toEqual({ l_min: 3, no_aoi: 'keep' })
    expect(paramsOf(raw('transitionProbability', { mode: 'fixation', step: 2, skip_no_aoi: true }))).toEqual({ mode: 'fixation', step: 2, no_aoi: 'skip' })
  })

  it('an old default becomes the family default, stored as a fresh instance stores it', () => {
    expect(paramsOf(raw('rqaRec', { include_no_aoi: false }))).toEqual({})
    expect(JSON.stringify(paramsOf(raw('rqaRec', { include_no_aoi: false })))).toBe(JSON.stringify(fresh('rqaRec', {})))
    expect(paramsOf(raw('returnCount', { mode: 'visit', skip_no_aoi: false }))).toEqual({ mode: 'visit' })
    expect(JSON.stringify(paramsOf(raw('returnCount', { mode: 'visit', skip_no_aoi: false })))).toBe(JSON.stringify(fresh('returnCount', { mode: 'visit' })))
  })

  it('leaves alone an instance without a retired key, and is idempotent', () => {
    const similarity = raw('scanpathLevenshteinSimilarity', { collapsed: true })
    expect(carryNoAoiParam(similarity)).toBe(similarity)
    const duration = raw('fixationDuration', {})
    expect(carryNoAoiParam(duration)).toBe(duration)
    const once = carryNoAoiParam(raw('rqaDet', { l_min: 3, include_no_aoi: true }))
    expect(carryNoAoiParam(once)).toEqual(once)
  })

  it('runs in the load chain, after the legacy pair similarity split', () => {
    const migrated = runMigrations(
      fileWith([
        raw('rqaDet', { l_min: 3, include_no_aoi: true }),
        { ...raw('participantPairSimilarity', { method: 'levenshtein', collapsed: false }), id: 'y' },
      ])
    ).data.metricInstances
    expect(migrated[0].params).toEqual({ l_min: 3, no_aoi: 'keep' })
    expect(migrated[1].baseId).toBe('scanpathLevenshteinSimilarity')
    expect(migrated[1].params).toEqual({ collapsed: false })
  })

  it('history: the token changes, the old lines go to typed when there are none', () => {
    const entry = { when: 't', gazeplotter: '1.11.0', recordings: [], do: ['metric r = rqaRec include_no_aoi=true across mean'] }
    expect(migrateNoAoiHistory([entry])).toEqual([{ ...entry, do: ['metric r = rqaRec no_aoi=keep across mean'], typed: entry.do }])
  })

  it('history: typed already present stays untouched', () => {
    const entry = { when: 't', gazeplotter: '1.11.0', recordings: [], do: ['metric r = rqaRec include_no_aoi=false across mean'], typed: ['metric r = rqaRec'] }
    expect(migrateNoAoiHistory([entry])).toEqual([{ ...entry, do: ['metric r = rqaRec no_aoi=skip across mean'] }])
  })

  it('history: only the token changes in a long line', () => {
    const line = 'metric t = transitionCount mode=visit skip_no_aoi=false of total sum excluding self-transitions across sum'
    const [migrated] = migrateNoAoiHistory([{ when: 't', gazeplotter: '1.11.0', recordings: [], do: [line] }]) as { do: string[] }[]
    expect(migrated.do).toEqual(['metric t = transitionCount mode=visit no_aoi=keep of total sum excluding self-transitions across sum'])
  })

  it('history: other lines and entries stay byte-identical, with no typed added', () => {
    const entries = [
      { when: 't', gazeplotter: '1.11.0', recordings: [], do: ['rename aois skip_no_aoi=true Logo', 'metric f = fixationDuration of any fixation stat mean across mean'] },
      { when: 't', gazeplotter: '1.11.0', recordings: ['P1'] },
    ]
    const migrated = migrateNoAoiHistory(entries)
    expect(migrated[0]).toBe(entries[0])
    expect(migrated[1]).toBe(entries[1])
  })

  it('history runs in the load chain', () => {
    const history = [{ when: 't', gazeplotter: '1.11.0', recordings: [], do: ['metric r = rqaRec include_no_aoi=true across mean'] }]
    expect(runMigrations(fileWith([], history)).data.history[0].do).toEqual(['metric r = rqaRec no_aoi=keep across mean'])
  })
})
