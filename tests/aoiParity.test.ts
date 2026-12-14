/**
 * Fixation metrics on the format fixtures, before and after the move to the
 * v7 core (recordings, given spans, hit index blocks). The snapshot
 * `tests/fixtures/aoiParity.snapshot.json` was written by the segment-pool
 * engine (1.11) with `PARITY_WRITE=1`; this test recomputes it on the
 * current engine and compares per AOI name.
 *
 * Documented differences, checked rather than ignored:
 * - No AOI splits into No AOI and Outside (Outside is gaze off the picture,
 *   known only where a picture is attached). A transition matrix's index is
 *   now the slot (side aoiCount + 2); its cells are compared under their
 *   1.11 index, the split No AOI row and column only outside the gate, where
 *   the matrix mean is compared too (Outside absent, not 0). For the additive metrics
 *   (dwell, its share, fixation count) their sum equals the old No AOI and
 *   the any-fixation value is unchanged. For the others No AOI and Outside
 *   are two regions now (a step from one to the other is a new visit, each
 *   has its own first fixation), so those two fields are not compared on a
 *   stimulus with a picture; every AOI field still is.
 * - Times moved from Float32 ms to Float64 µs. 1.11 rounded every stored
 *   time to a Float32 (about 0.008 ms at 100 s), so values may differ by
 *   that rounding, summed: compared at 0.1 ms absolute or 2e-4 relative (sums over many short segments carry it most).
 * - A metric that needs one AOI per fixation (`instanceNeeds`) has no value
 *   on a stimulus where shown AOIs share fixations: plots refuse it there.
 *   1.11 counted such fixations in several AOIs at once, so those keys are
 *   not compared; that they exist is checked.
 */
import { describe, expect, it } from 'vitest'
import { readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { ingest } from '$lib/data/ingest/ingest'
import { listMetrics } from '$lib/metrics/core/defineMetric'
import { createMetricInstance } from '$lib/metrics/instances'
import { query } from '$lib/metrics/query'
import { instanceNeeds } from '$lib/metrics/filters'
import { aoiOverlaps, buildAoiSlots } from '$lib/metrics/core/aoiSlots'
import { getAois } from '$lib/data/engine'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { wholeRecording } from '../src/lib/data/engine/timeRange'

const SNAPSHOT = resolve(__dirname, 'fixtures/aoiParity.snapshot.json')
const WRITE = process.env.PARITY_WRITE === '1'

const GAZE_CSV = `Time,Participant,Stimulus,AOI
0,P1,Map_A,Region_1
1,P1,Map_A,Region_1
2,P1,Map_A,Region_2
3,P1,Map_A,
4,P2,Map_A,Region_1
5,P2,Map_A,Region_1
6,P1,Map_B,Region_1
7,P1,Map_B,Region_2
`

type Fixture = { name: string; files: () => Promise<File[]> }

const staticFile = async (name: string) =>
  new File([await readFile(resolve(__dirname, '../static/data', name))], name)

const FIXTURES: Fixture[] = [
  { name: 'demo.json', files: async () => [await staticFile('demo.json')] },
  { name: 'etvis.json', files: async () => [await staticFile('etvis.json')] },
  { name: 'etvis26.json', files: async () => [await staticFile('etvis26.json')] },
  { name: 'demo.gazeplotter', files: async () => [await staticFile('demo.gazeplotter')] },
  { name: 'csv', files: async () => [new File([GAZE_CSV], 'rec.csv')] },
]

/** Values per AOI name, plus No AOI (with Outside folded in) and any fixation. */
type Row = Record<string, number | null>
type Snapshot = Record<string, Record<string, Row>>

const num = (v: number) => (Number.isFinite(v) ? v : null)

/** No AOI plus Outside equals the old No AOI for these, and any fixation is unchanged. */
const ADDITIVE = new Set(['absoluteTime', 'relativeTime', 'fixationCount'])

function measure(engine: DataEngine): Record<string, Row> {
  const meta = engine.metadata
  if (!meta) throw new Error('no dataset')
  const out: Record<string, Row> = {}
  for (const metric of listMetrics()) {
    const id = metric.meta.id
    const inst = createMetricInstance({ baseId: id, id })
    if (!inst) continue
    // By row: no fixture joins, so every row is its own item, keyed as 1.11 keyed it.
    for (let s = 0; s < meta.stimuli.partIds; s++) {
      const names = getAois(engine, s).map(a => a.name)
      const slots = buildAoiSlots(engine, s)
      const refused = instanceNeeds(inst).includes('partition') && slots !== null && aoiOverlaps(slots).length > 0
      for (let p = 0; p < meta.participants.partIds; p++) {
        const key = `${id}|${s}|${p}`
        if (refused) {
          out[key] = { '@refused': 1 }
          continue
        }
        const r = query(inst, { engine, stimulusId: s, participantId: p, spans: wholeRecording() })
        if (r.shape === 'scalar') out[key] = { value: num(r.value) }
        else if (r.shape === 'aoi-vector') {
          const row: Row = {}
          names.forEach((n, i) => (row[n] = num(r.values[i])))
          const outsideKnown = r.slots.entries.includes(r.slots.outsideSlot)
          const outside = outsideKnown ? r.values[r.slots.outsideSlot] : 0
          const noAoi = r.values[r.slots.noAoiSlot]
          row['@noAoi+outside'] = num((Number.isFinite(noAoi) ? noAoi : 0) + (Number.isFinite(outside) ? outside : 0))
          row['@any'] = num(r.values[r.slots.anyFixationSlot])
          if (outsideKnown) row['@outsideKnown'] = 1
          out[key] = row
        } else if (r.shape === 'category-vector' || r.shape === 'event-vector') {
          const row: Row = {}
          r.values.forEach((v, i) => (row[String(i)] = num(v)))
          out[key] = row
        } else if (r.shape === 'aoi-pair-matrix') {
          // 1.11 indexed side aoiCount + 1, Outside folded into No AOI; the
          // index is now the slot, side aoiCount + 2. Each cell under its 1.11
          // index; where Outside is told apart the No AOI row and column split,
          // so only the AOI cells are written there.
          const row: Row = {}
          const n = r.slots.noAoiSlot
          const outsideKnown = r.slots.entries.includes(r.slots.outsideSlot)
          for (let i = 0; i <= n; i++) {
            for (let j = 0; j <= n; j++) {
              if (!outsideKnown || (i < n && j < n)) row[String(i * (n + 1) + j)] = num(r.matrix[i * r.size + j])
            }
          }
          if (outsideKnown) row['@outsideKnown'] = 1
          else {
            // Outside absent, not 0: the matrix mean reads the 1.11 cells.
            const mean = query({ ...inst, id: `${id}-mean`, projection: { kind: 'matrix-aggregate', reducer: 'mean' } }, { engine, stimulusId: s, participantId: p, spans: wholeRecording() })
            row['@mean'] = mean.shape === 'scalar' ? num(mean.value) : null
          }
          out[key] = row
        }
      }
    }
  }
  return out
}

const close = (a: number | null, b: number | null) =>
  a === b || (a !== null && b !== null && Math.abs(a - b) <= Math.max(0.1, Math.abs(b) * 2e-4))

describe('fixation metrics: v7 core against the 1.11 segment pool', () => {
  it.runIf(WRITE || existsSync(SNAPSHOT))('match on every format fixture', async () => {
    const snapshot: Snapshot = {}
    for (const fixture of FIXTURES) {
      const { engine } = await ingest(await fixture.files(), { prompts: { 'begaze-eye': 'right' } })
      snapshot[fixture.name] = measure(engine)
    }
    if (WRITE) {
      await writeFile(SNAPSHOT, JSON.stringify(snapshot))
      return
    }
    const before: Snapshot = JSON.parse(await readFile(SNAPSHOT, 'utf8'))
    const mismatches: string[] = []
    let compared = 0
    let split = 0
    let refused = 0
    let means = 0
    for (const [fixture, rows] of Object.entries(before)) {
      for (const [key, row] of Object.entries(rows)) {
        const now = snapshot[fixture]?.[key]
        const metric = key.split('|')[0]
        if (now?.['@refused'] === 1) {
          refused++
          continue
        }
        // A 1.11 matrix outside the gate: its mean over the cells with a value.
        if (now && '@mean' in now) {
          const cells = Object.values(row).filter((v): v is number => v !== null)
          const before = cells.length > 0 ? cells.reduce((a, b) => a + b, 0) / cells.length : null
          compared++
          means++
          if (!close(now['@mean'] ?? null, before)) mismatches.push(`${fixture} ${key} @mean: ${before} -> ${now['@mean']}`)
        }
        for (const [field, value] of Object.entries(row)) {
          if (now?.['@outsideKnown'] === 1 && (field === '@noAoi+outside' || field === '@any') && !ADDITIVE.has(metric)) {
            split++
            continue
          }
          // A matrix cell of the No AOI row or column where it split in two.
          if (now?.['@outsideKnown'] === 1 && !field.startsWith('@') && !(field in now)) {
            split++
            continue
          }
          compared++
          const got = now?.[field] ?? null
          if (!close(got, value)) mismatches.push(`${fixture} ${key} ${field}: ${value} -> ${got}`)
        }
      }
    }
    if (process.env.PARITY_DUMP) await writeFile(process.env.PARITY_DUMP, mismatches.join('\n'))
    expect(compared).toBeGreaterThan(1000)
    // demo.gazeplotter has pictures: the split is exercised.
    expect(split).toBeGreaterThan(0)
    // Transition matrices outside the gate: their mean equals 1.11's.
    expect(means).toBeGreaterThan(0)
    // etvis Task5 and etvis26 overlap: their sequence metrics are refused.
    expect(refused).toBeGreaterThan(0)
    expect(mismatches.slice(0, 40)).toEqual([])
  }, 600_000)
})
