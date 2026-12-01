import { describe, expect, it } from 'vitest'
import { missingReferences } from '../src/cli/metrics'
import { applyOperation } from '../src/lib/data/analysis/operations'
import { ingest } from '../src/lib/data/ingest/ingest'
import type { Projection } from '../src/lib/metrics/core/projection'

const GAZE = `Time,Participant,Stimulus,AOI
0,P1,Map_A,Region_1
1,P1,Map_A,Region_2
2,P2,Map_A,Region_1
`

const name = (n: string) => ({ by: 'name' as const, name: n })
const slot = (n: number) => ({ by: 'slot' as const, slot: n })

// Each case is one projection, as the operation line that writes it and as the object the CLI receives.
const CASES: { title: string; line: string; projection: Projection; misses: string[]; cliMisses?: string[]; refused?: string }[] = [
  { title: 'aoi by name', line: 'visitCount of aoi Nope across mean', projection: { kind: 'pick-aoi', aoiRef: name('Nope') }, misses: ['AOI Nope'] },
  { title: 'from by name', line: 'transitionCount of from Nope', projection: { kind: 'matrix-row', aoiRef: name('Nope') }, misses: ['AOI Nope'] },
  { title: 'to by name', line: 'transitionCount of to Nope', projection: { kind: 'matrix-col', aoiRef: name('Nope') }, misses: ['AOI Nope'] },
  {
    title: 'cell: both names, from first',
    line: 'transitionCount of from Gone to Nope',
    projection: { kind: 'matrix-cell', fromAoi: name('Gone'), toAoi: name('Nope') },
    misses: ['AOI Gone', 'AOI Nope'],
  },
  // A position cannot be checked by name; the grammar no longer writes one.
  { title: 'aoi by position', line: 'visitCount of aoi #7 across mean', projection: { kind: 'pick-aoi', aoiRef: slot(7) }, misses: [], refused: '#7 is a position' },
  { title: 'AOI padding is not trimmed', line: 'visitCount of aoi " Region_1 " across mean', projection: { kind: 'pick-aoi', aoiRef: name(' Region_1 ') }, misses: ['AOI  Region_1 '] },
  { title: 'unknown type', line: 'movementCount of type Nope across mean', projection: { kind: 'pick-category', categoryName: 'Nope' }, misses: ['eye-movement type Nope'] },
  { title: 'padded known type is found', line: 'movementCount of type " Fixation " across mean', projection: { kind: 'pick-category', categoryName: ' Fixation ' }, misses: [] },
  { title: 'unknown channel', line: 'eventCount of channel Nope across mean', projection: { kind: 'pick-event', eventName: 'Nope' }, misses: ['event channel Nope'] },
  { title: 'padded unknown channel: the CLI says it trimmed, the operation as written', line: 'eventCount of channel " Nope " across mean', projection: { kind: 'pick-event', eventName: ' Nope ' }, misses: ['event channel  Nope '], cliMisses: ['event channel Nope'] },
  { title: 'empty type', line: 'movementCount of type "" across mean', projection: { kind: 'pick-category', categoryName: '' }, misses: ['eye-movement type '] },
  { title: 'blank type', line: 'movementCount of type "  " across mean', projection: { kind: 'pick-category', categoryName: '  ' }, misses: ['eye-movement type   '], cliMisses: ['eye-movement type '] },
  { title: 'empty channel', line: 'eventCount of channel "" across mean', projection: { kind: 'pick-event', eventName: '' }, misses: ['event channel '] },
  { title: 'blank channel', line: 'eventCount of channel "  " across mean', projection: { kind: 'pick-event', eventName: '  ' }, misses: ['event channel   '], cliMisses: ['event channel '] },
  { title: 'no references', line: 'fixationCount of any fixation across mean', projection: { kind: 'pick-any-fixation' }, misses: [] },
  { title: 'a known AOI', line: 'visitCount of aoi Region_1 across mean', projection: { kind: 'pick-aoi', aoiRef: name('Region_1') }, misses: [] },
]

describe('a channel or type stored with padding', () => {
  const padded = async () => {
    const engine = (await ingest([new File([GAZE], 'rec.csv')])).engine
    engine.metadata!.eventData.data = [[['Click ', 'Click ', '#000000']]]
    engine.metadata!.categories.data[1] = ['Blink ', 'Blink ', '#111111']
    return engine
  }
  const click = { kind: 'pick-event' as const, eventName: 'Click' }
  const blink = { kind: 'pick-category' as const, categoryName: 'Blink' }

  it('the CLI finds a channel by its trimmed name', async () => {
    const engine = await padded()
    const inst = { ...engine.toDataType()!.metricInstances[0], id: 'm', projection: click }
    expect(missingReferences(engine, [inst])).toEqual([])
  })

  it('the CLI finds a type by its trimmed name', async () => {
    const engine = await padded()
    const inst = { ...engine.toDataType()!.metricInstances[0], id: 'm', projection: blink }
    expect(missingReferences(engine, [inst])).toEqual([])
  })

  // operations.ts already trimmed both sides; these two guard that.
  it('the operation finds it by its trimmed name', async () => {
    const data = (await padded()).toDataType()!
    expect(applyOperation(data, 'metric m = eventCount of channel Click across mean').unmatched).toEqual([])
  })

  it('the operation finds a type by its trimmed name', async () => {
    const data = (await padded()).toDataType()!
    expect(applyOperation(data, 'metric m = movementCount of type Blink across mean').unmatched).toEqual([])
  })
})

describe('names a metric projection refers to', () => {
  for (const c of CASES) {
    it(`${c.title}: the CLI lists every miss`, async () => {
      const engine = (await ingest([new File([GAZE], 'rec.csv')])).engine
      const inst = { ...engine.toDataType()!.metricInstances[0], id: 'm', projection: c.projection }
      const found = missingReferences(engine, [inst])
      expect(found.map(f => f.why.replace(/^metric m: no /, '').replace(/\..*$/s, ''))).toEqual(c.cliMisses ?? c.misses)
    })

    it(`${c.title}: the operation says the first miss`, async () => {
      const data = (await ingest([new File([GAZE], 'rec.csv')])).engine.toDataType()!
      const done = applyOperation(data, `metric m = ${c.line}`)
      if (c.refused) return expect(done.unmatched[0]).toContain(c.refused)
      const said = done.unmatched.map(w => w.replace(/^no /, '').replace(/\..*$/s, ''))
      expect(said.filter(w => !/^(AOI|eye-movement type|event channel) /.test(w))).toEqual([])
      expect(said).toEqual(c.misses.slice(0, 1))
    })
  }
})
