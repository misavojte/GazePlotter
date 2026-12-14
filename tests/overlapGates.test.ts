/**
 * The plots and exports that compute a metric on several stimuli, or on one
 * stimulus after resolving it, refuse a metric that needs one AOI per fixation
 * only where AOIs share fixations (design-notes/audit-2026-12-06/
 * overlap-decision.md, rule 4): etvis Task5, where Legend and Visualization
 * share 6, against the other etvis stimuli, which share none.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { ingest } from '$lib/data/ingest/ingest'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { createMetricInstance, type MetricInstance } from '$lib/metrics/instances'
import { plotRegistry } from '$lib/plots/registry'
import { getMetricMatrixData } from '$lib/plots/metric-matrix/core/transformer'
import { deriveMetricMatrixView } from '$lib/plots/metric-matrix/core/view'
import { getMetricCorrelationData } from '$lib/plots/metric-correlation/core/transformer'
import { exportMetrics } from '$lib/data/export/mappers/metrics'
import { buildScarfTooltipContent } from '$lib/plots/scarf/core/tooltip'
import { makeSingleParticipantEngine } from './helpers/testEngine'

const REASON = /^(Legend and Visualization|Visualization and Legend) share 6 fixations\.$/
const PLOT_REASON = /^(Legend and Visualization|Visualization and Legend) share 6 fixations\. This plot needs one AOI per fixation\.$/

describe('per-stimulus refusal where a plot or export spans stimuli', () => {
  let engine: DataEngine
  let rqa: MetricInstance
  let dwell: MetricInstance
  const stimuli = new Map<string, number>()
  beforeAll(async () => {
    const file = new File([await readFile(resolve(__dirname, '../static/data/etvis.json'))], 'etvis.json')
    engine = (await ingest([file], { prompts: { 'begaze-eye': 'right' } })).engine
    const meta = engine.metadata
    const made = createMetricInstance({ baseId: 'rqaRec', id: 'gate-rqa' })
    // A marginal scalar from the starter library: mean fixation duration.
    const marginal = meta?.metricInstances.find(i => i.id === 'fixationDuration-any')
    if (!meta || !made || !marginal) throw new Error('no dataset')
    rqa = made
    dwell = marginal
    meta.metricInstances.push(rqa)
    for (let s = 0; s < meta.stimuli.partIds; s++) if (engine.cells?.stimulusOf(s) === s) stimuli.set(meta.stimuli.itemName[s], s)
  }, 60_000)

  it('Metric Matrix refuses only the Task5 column, and its tooltip names the pair', () => {
    const settings = { ...plotRegistry.metricMatrix.getDefaultSettings(), metricInstanceIds: [rqa.id] }
    const data = getMetricMatrixData(engine, settings)
    const task5 = data.cols.findIndex(c => c.label === 'Task5')
    expect(task5).toBeGreaterThanOrEqual(0)
    expect(data.cols[task5].refusal?.why).toMatch(REASON)
    for (let c = 0; c < data.cols.length; c++) {
      const states = data.rows.map((_, r) => data.state[r * data.cols.length + c])
      if (c === task5) {
        expect(states.every(s => s === 'refused' || s === 'absent' || s === 'no-fixations')).toBe(true)
        expect(states).toContain('refused')
        expect(data.rows.every((_, r) => Number.isNaN(data.values[r * data.cols.length + c]))).toBe(true)
      } else {
        expect(data.cols[c].refusal).toBeUndefined()
        expect(states).not.toContain('refused')
      }
    }
    const row = data.rows.findIndex((_, r) => data.state[r * data.cols.length + task5] === 'refused')
    const tooltip = deriveMetricMatrixView(engine, settings).input.getCellTooltip?.(row, task5) ?? []
    expect(tooltip.find(t => t.key === 'Why')?.value).toMatch(REASON)
    expect(tooltip.find(t => t.key === 'Status')?.value).toBe('Not computed: this metric needs one AOI per fixation')
  })

  it('Stimulus Comparison leaves the Task5 row out and says so in the subtitle', () => {
    const def = plotRegistry.stimulusComparison
    const settings = { ...def.getDefaultSettings(), metricInstanceIds: [rqa.id] }
    const result = def.collect(engine, settings)
    const labels = result.data.map(d => d.label)
    expect(labels).not.toContain('Task5')
    expect(labels).toContain('Task1')
    const subtitle = def.getSubtitle?.({ item: { settings }, engine } as never)
    expect(subtitle).toContainEqual({ label: 'Left out where AOIs share fixations', value: 'Task5' })
    // A marginal metric keeps every stimulus.
    expect(def.collect(engine, { ...settings, metricInstanceIds: [dwell.id] }).data.map(d => d.label)).toContain('Task5')
  })

  it('Metric Correlation refuses on Task5 with the pair and one step, and draws on Task1', () => {
    const base = { ...plotRegistry.metricCorrelation.getDefaultSettings(), metricInstanceIds: [rqa.id, dwell.id] }
    const refused = getMetricCorrelationData(engine, { ...base, stimulusId: stimuli.get('Task5') ?? -1 })
    const refusal = refused.refusal
    if (!refusal || typeof refusal === 'string') throw new Error('not refused')
    expect(refusal.message).toMatch(PLOT_REASON)
    expect(refusal.steps).toHaveLength(1)
    const drawn = getMetricCorrelationData(engine, { ...base, stimulusId: stimuli.get('Task1') ?? -1 })
    expect(drawn.refusal).toBeUndefined()
    expect(drawn.metrics).toHaveLength(2)
  })

  for (const format of ['long', 'wide'] as const) {
    it(`the ${format} metrics export leaves the metric out on Task5 only, and says why`, async () => {
      const task5 = stimuli.get('Task5') ?? -1
      const task1 = stimuli.get('Task1') ?? -1
      const result = await exportMetrics(engine, {
        fileName: 'm',
        participantIds: [0, 1, 2],
        stimulusIds: [task1, task5],
        metricInstanceIds: [rqa.id, dwell.id],
        format,
      })
      expect(result.notComputed).toHaveLength(1)
      expect(result.notComputed[0]).toMatchObject({ stimulus: 'Task5' })
      expect(result.notComputed[0].reason).toMatch(REASON)
      const [header, ...rows] = result.dataContent.trim().split('\n').map(l => l.split(','))
      const stimulus = header.indexOf('Stimulus')
      if (format === 'long') {
        const metric = header.indexOf('Metric')
        const rqaRows = rows.filter(r => r[metric] === rqa.label)
        expect(rqaRows.length).toBeGreaterThan(0)
        expect(rqaRows.every(r => r[stimulus] === 'Task1')).toBe(true)
        expect(rows.some(r => r[metric] === dwell.label && r[stimulus] === 'Task5')).toBe(true)
      } else {
        const col = header.findIndex(h => h.startsWith(rqa.label.replace(/[^A-Za-z0-9]+/g, '_').slice(0, 3)))
        expect(col).toBeGreaterThan(stimulus)
        for (const r of rows) expect(r[col] === '', r.join(',')).toBe(r[stimulus] === 'Task5')
      }
    })
  }
})

describe('the scarf tooltip', () => {
  it('names only the AOIs of the plot selection, as the bar draws them', () => {
    const engine = makeSingleParticipantEngine([[0, 100, 0, 1, 2]], {
      aoiSelections: [{ id: 7, name: 'Only AOI 1', members: ['AOI 1'] }],
    })
    const aoiRow = (selection: number | undefined) =>
      buildScarfTooltipContent(engine, 1, selection, 0, 0, 'No AOI').find(row => row.key === 'AOI')?.value
    expect(aoiRow(undefined)).toBe('AOI 1, AOI 2')
    expect(aoiRow(7)).toBe('AOI 1')
  })
})
