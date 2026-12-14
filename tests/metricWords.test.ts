import { describe, expect, it } from 'vitest'
import { acceptedProjections } from '../src/lib/data/analysis/analysis'
import { PROJECTION_WORDS, parseMetric, printMetric, scopesFor } from '../src/lib/data/analysis/metricWords'
import { tokens } from '../src/lib/data/analysis/words'
import { getMetric, getRecipe, listMetrics } from '../src/lib/metrics/core/defineMetric'
import { soundReductions } from '../src/lib/metrics/core/measurement'
import { isSummaryLeafKind, type LeafKind, type Projection } from '../src/lib/metrics/core/projection'
import { recipeSupports } from '../src/lib/metrics/core/validation'
import { createMetricInstance, type MetricInstance } from '../src/lib/metrics/instances'

const parse = (text: string) => parseMetric(tokens(text).slice(1))
const entryOf = (text: string) => {
  const parsed = parse(text)
  if ('error' in parsed) throw new Error(parsed.error)
  return parsed
}
const errorOf = (text: string) => {
  const parsed = parse(text)
  if (!('error' in parsed)) throw new Error(`${text} was read: ${parsed.normal}`)
  return parsed.error
}

/** A projection with the statistic an unset one means written out, as the line writes it. */
const written = (inst: MetricInstance): unknown => {
  const sampled = getMetric(inst.baseId)?.meta.sampleSummary
  const fill = (p: Projection): Projection =>
    p.kind === 'windowed' ? { ...p, inner: fill(p.inner) as never } : sampled && isSummaryLeafKind(p.kind) ? { statistic: 'mean', ...p } as never : p
  return JSON.parse(JSON.stringify(fill(inst.projection)))
}

describe('metric words: every projection of every metric survives print and parse', () => {
  const variants: [string, MetricInstance][] = []
  for (const { meta } of listMetrics()) {
    const recipe = getRecipe(meta.id)!
    const leaves = acceptedProjections(meta.id)
    const projections: (Projection | undefined)[] = [undefined, ...leaves]
    for (const leaf of leaves) {
      const windowed: Projection = { kind: 'windowed', window: meta.windowUnit === 'ms' ? { windowSize: 500, stepSize: 250 } : { windowSize: 10, stepSize: 5 }, inner: leaf }
      if (recipeSupports(recipe, windowed) === true) projections.push(windowed)
    }
    for (const projection of projections) {
      const make = (more: Partial<MetricInstance> = {}) => createMetricInstance({ id: 'x', baseId: meta.id, label: 'x', ...(projection ? { projection } : {}), ...more })!
      const name = `${meta.id} ${projection ? JSON.stringify(projection) : '(no scope)'}`
      variants.push([name, make()])
      if (soundReductions(meta.measurementClass).includes('sum')) variants.push([`${name} across sum`, make({ reduction: 'sum' })])
      const param = meta.params.find(p => p.type === 'boolean' || p.type === 'enum')
      if (param) {
        const other = param.type === 'boolean' ? !param.default : param.options!.find(o => o.value !== param.default)!.value
        // Only where the switched param still takes the scope (a switch may rule one out: `ParamDef.whenOn`).
        if (!projection || recipeSupports(recipe, projection, { [param.id]: other }) === true)
          variants.push([`${name} ${param.id}=${other}`, make({ params: { [param.id]: other } })])
      }
      const leaf = projection && (projection.kind === 'windowed' ? projection.inner : projection)
      if (meta.sampleSummary && leaf && isSummaryLeafKind(leaf.kind) && projection)
        variants.push([`${name} stat median`, make({ projection: projection.kind === 'windowed' ? { ...projection, inner: { ...leaf, statistic: 'median' } as never } : ({ ...leaf, statistic: 'median' } as never) })])
    }
  }
  it('covers a lot', () => expect(variants.length).toBeGreaterThan(150))
  it.each(variants)('%s', (_name, inst) => {
    const line = printMetric(inst)
    const { entry, normal } = entryOf(line)
    // The line is the normal form of itself, and replays to the same instance.
    expect(normal).toBe(line)
    const back = createMetricInstance({ ...entry, id: 'x', label: 'x' })!
    expect(written(back)).toEqual(written(inst))
    expect(back.params).toEqual(inst.params)
    expect(back.baseId).toBe(inst.baseId)
  })

  it('has words for every kind but the identities', () => {
    const kinds = Object.keys(PROJECTION_WORDS) as LeafKind[]
    for (const kind of kinds) expect(PROJECTION_WORDS[kind].length === 0).toBe(kind.startsWith('identity-'))
  })
})

describe('metric words: reading', () => {
  it('writes everything out', () => {
    expect(entryOf('metric m = fixationDuration of any fixation stat median').normal).toBe(
      'metric m = fixationDuration of any fixation stat median across mean'
    )
    expect(entryOf('metric s = transitionCount mode=visit of total sum excluding self-transitions across sum').normal).toBe(
      'metric s = transitionCount mode=visit no_aoi=keep of total sum excluding self-transitions across sum'
    )
    expect(entryOf('metric w = fixationCount of any fixation window 1000 ms').normal).toContain('window 1000ms step 1000ms across')
    expect(entryOf('metric d=fixationDuration of aoi Logo').normal).toBe('metric d = fixationDuration of aoi Logo stat mean across mean')
    // A metric with no statistic does not write one: its participants already have one value per cell.
    expect(entryOf('metric d = absoluteTime of aoi Logo').normal).toBe('metric d = absoluteTime of aoi Logo across mean')
  })

  it('takes clauses in any order, once each', () => {
    const a = entryOf('metric m = fixationDuration of any fixation stat median across mean').normal
    expect(entryOf('metric m = fixationDuration across mean stat median of any fixation').normal).toBe(a)
    expect(errorOf('metric m = fixationDuration stat median stat mean')).toContain('stat is given twice')
  })

  it('keeps a name that is a keyword apart from the keyword, by its quotes', () => {
    for (const name of ['all', 'stat', 'to', 'of', 'window', 'aoi', '#3', 'Logo left']) {
      const line = `metric m = fixationDuration of aoi "${name}" stat mean across mean`
      const { entry, normal } = entryOf(line)
      expect(entry.projection).toMatchObject({ kind: 'pick-aoi', aoiRef: { by: 'name', name } })
      expect(entryOf(normal).normal).toBe(normal)
    }
    // A bare keyword where a name belongs is said to need quotes, not read as the name.
    expect(errorOf('metric m = fixationDuration of aoi window')).toContain("window is a keyword: write the name in quotes, aoi 'window'")
    expect(errorOf('metric m = fixationDuration of aoi')).toContain("aoi needs an AOI's name")
    // A position is refused: a merge or a replay would point it at another AOI, and say nothing.
    expect(errorOf('metric m = fixationDuration of aoi #3')).toContain('#3 is a position, and positions change when AOIs are joined or files are replayed: name the AOI')
    expect(entryOf('metric m = transitionCount of from A to B').entry.projection).toMatchObject({ kind: 'matrix-cell', fromAoi: { name: 'A' }, toAoi: { name: 'B' } })
    expect(entryOf('metric m = transitionCount of from A').entry.projection).toMatchObject({ kind: 'matrix-row' })
    expect(entryOf('metric m = transitionCount of to A').entry.projection).toMatchObject({ kind: 'matrix-col' })
    expect(entryOf('metric m = visitCount of highest AOI').entry.projection).toMatchObject({ kind: 'aggregate-aoi', reducer: 'max' })
    expect(entryOf('metric m = visitCount of lowest aoi').entry.projection).toMatchObject({ reducer: 'min' })
  })

  it('refuses with a reason that teaches', () => {
    expect(errorOf('metric m = fixationDuration of all')).toMatch(/no scope "all" for fixationDuration\. Did you mean aoi, any\? After of it takes: aoi <aoi>; any fixation\. Without of: one value per AOI\./)
    expect(errorOf('metric m = fixationDuration of all')).toContain('help metrics fixationDuration')
    expect(errorOf('metric m = fixationCount of any fixation window 1000')).toContain('window 1000 needs its unit: 1000ms')
    expect(errorOf('metric m = fixationCount of any fixation window 1000fix')).toContain('counted in milliseconds: write 1000ms')
    expect(errorOf('metric m = fixationDuration of any fixation across sum')).toContain('can only be averaged across participants: write across mean')
    expect(errorOf('metric m = fixationDuration stat median')).toContain('stat applies where one participant')
    expect(errorOf('metric m = fixationDuration excluding self-transitions')).toContain('goes with of total')
    expect(errorOf('metric m = nope')).toContain('no metric nope.')
    expect(errorOf('metric {"id": "x", "baseId": "visitCount"}')).toContain('a metric is words now, not JSON')
    expect(errorOf('metric')).toContain('usage: metric <id> = <base>')
  })

  it('lists the scopes a base accepts, as words', () => {
    expect(scopesFor('transitionCount').map(s => s.words)).toEqual(
      expect.arrayContaining(['self-transitions', 'from <aoi>', 'to <aoi>', 'from <aoi> to <aoi>', 'total sum|mean|max|min'])
    )
    expect(scopesFor('fixationDuration').map(s => s.words)).toEqual(['aoi <aoi>', 'any fixation'])
    expect(scopesFor('visitCount').map(s => s.words)).toEqual(expect.arrayContaining(['highest aoi', 'lowest aoi']))
  })
})

describe('the help examples', () => {
  it('every metric line in help operations is one the parser reads', async () => {
    const { OPERATIONS } = await import('../src/lib/data/analysis/operations')
    const lines = OPERATIONS.flatMap(o => [...o.examples]).filter(e => e.startsWith('metric '))
    expect(lines.length).toBeGreaterThanOrEqual(4)
    for (const line of lines) expect(errorOrNormal(line), line).not.toMatch(/^ERROR/)
  })
})

function errorOrNormal(line: string): string {
  const parsed = parse(line)
  return 'error' in parsed ? `ERROR ${parsed.error}` : parsed.normal
}

describe('metric words: what the reviewers found', () => {
  it('a label or an id that is a keyword, a position or an odd string survives print and parse', () => {
    const odd = ['stat', 'of', 'across', 'window', 'step', 'excluding', 'to', '#3', 'a=b', 'two words', 'say "hi"', 'ends with \\', '{json}', 'x#y']
    for (const label of odd) {
      const inst = createMetricInstance({ id: 'x', baseId: 'fixationDuration', label, projection: { kind: 'pick-any-fixation', statistic: 'mean' } })!
      const line = printMetric(inst)
      const { entry, normal } = entryOf(line)
      expect(normal, label).toBe(line)
      expect(entry.label, label).toBe(label)
    }
    // An id as well, where it is allowed.
    for (const id of ['my metric', 'a=b', '#3', 'x\\']) {
      const line = printMetric(createMetricInstance({ id, baseId: 'visitCount', label: id })!)
      expect(entryOf(line).normal).toBe(line)
    }
  })

  it('takes a parameter as a value of its type, or says what it is', () => {
    expect(errorOf('metric a = transitionCount no_aoi=true')).toBe('no_aoi is one of keep, skip_outside, skip, not true')
    expect(errorOf('metric a = transitionCount mode=banana')).toBe('mode is one of fixation, visit, not banana')
    expect(errorOf('metric a = transitionProbability step=abc')).toBe('step is a whole number from 1 to 10, not abc')
    expect(errorOf('metric a = transitionProbability step=20')).toBe('step is a whole number from 1 to 10, not 20')
    expect(errorOf('metric a = transitionProbability step=1.5')).toBe('step is a whole number from 1 to 10, not 1.5')
    expect(errorOf('metric a = transitionCount stepp=2')).toBe('no parameter stepp (it has mode, no_aoi)')
    expect(entryOf('metric a = transitionCount no_aoi=skip mode=visit').normal).toContain('mode=visit no_aoi=skip')
    // Accepted on every study; where Outside cannot occur it acts as keep.
    expect(entryOf('metric a = rqaRec no_aoi=skip_outside').normal).toContain('no_aoi=skip_outside')
  })

  it('refuses a retired parameter, naming the form that replaced it', () => {
    expect(errorOf('metric r = rqaRec include_no_aoi=true')).toBe('include_no_aoi=true is now written no_aoi=keep')
    expect(errorOf('metric r = rqaRec include_no_aoi=false')).toBe('include_no_aoi=false is now written no_aoi=skip')
    expect(errorOf('metric t = transitionCount skip_no_aoi=true')).toBe('skip_no_aoi=true is now written no_aoi=skip')
    expect(errorOf('metric t = transitionCount skip_no_aoi=false')).toBe('skip_no_aoi=false is now written no_aoi=keep')
    expect(errorOf('metric t = transitionCount skip_no_aoi=yes')).toBe('skip_no_aoi is now written no_aoi (one of keep, skip_outside, skip)')
    // A metric without the new parameter never had the old one.
    expect(errorOf('metric f = fixationDuration skip_no_aoi=true')).toBe('no parameter skip_no_aoi (it has none)')
  })

  it("a fresh default instance's line replays JSON-equal", () => {
    for (const baseId of ['rqaRec', 'transitionCount', 'scanpathLevenshteinSimilarity', 'transitionSimilarity']) {
      const inst = createMetricInstance({ id: 'x', baseId, label: 'x' })!
      const back = createMetricInstance({ ...entryOf(printMetric(inst)).entry, id: 'x', label: 'x' })!
      expect(JSON.stringify(back.params), baseId).toBe(JSON.stringify(inst.params))
    }
  })

  it('needs an id, and takes any word as one, written back so that it reads again', () => {
    expect(errorOf('metric "" = fixationDuration')).toContain('needs an id')
    // The id has its own place, before `=`: `total` or `stat` is no clash there, and is quoted where it is written.
    for (const id of ['aoi', 'of', 'stat', 'to', 'total']) {
      const { normal } = entryOf(`metric ${id} = fixationDuration`)
      expect(normal).toBe(`metric ${['of', 'stat', 'to'].includes(id) ? `'${id}'` : id} = fixationDuration across mean`)
      expect(entryOf(normal).normal).toBe(normal)
    }
  })

  it('says what is missing, in words', () => {
    expect(errorOf('metric m = transitionCount of total')).toBe('total needs one of sum, mean, max, min')
    expect(errorOf('metric m = fixationDuration of aoi')).toBe("aoi needs an AOI's name")
    expect(errorOf('metric m = transitionCount of from A to')).toBe("to needs an AOI's name")
    expect(errorOf('metric m = transitionCount of from')).toBe("from needs an AOI's name")
    expect(errorOf('metric m = fixationDuration of any fixation label My count')).toContain('count: not expected after label (a label of more than one word goes in quotes)')
    expect(errorOf('metric m = fixationDuration of any fixation stat median mean')).toContain('mean: not expected after stat')
    expect(errorOf('metric k = {"id":"k"}')).toContain('a metric is words now, not JSON')
    expect(errorOf('metric m')).toContain('[excluding self-transitions]')
  })

  it('says a scope or a window the base cannot take in words, never in kinds', () => {
    const none = errorOf('metric m = fixationDuration of highest aoi')
    expect(none).toBe('of highest aoi does not apply to fixationDuration. After of it takes: aoi <aoi>; any fixation. help metrics fixationDuration lists them')
    expect(errorOf('metric m = transitionProbability of total sum')).toMatch(/^of total sum does not apply to transitionProbability\. After of it takes: .*total (mean\|)?max\|min\./)
    expect(errorOf('metric m = timeToFirstFixation of any fixation window 500ms')).toContain('cannot be cut into time windows')
    for (const text of [none, errorOf('metric m = transitionProbability of total sum')]) expect(text).not.toMatch(/identity-|matrix-|pick-|aggregate-/)
  })

  it('reads a comment at the end of a line, and still a position and a colour', () => {
    expect(entryOf('metric m = fixationDuration of any fixation   # why').normal).toBe(entryOf('metric m = fixationDuration of any fixation').normal)
    expect(entryOf("metric m = fixationDuration of aoi '#3' # why").normal).toContain("of aoi '#3'")
    expect(tokens('noaoi Elsewhere #cccccc # grey').map(t => t.text)).toEqual(['noaoi', 'Elsewhere', '#cccccc'])
    expect(tokens('x "a # b" y').map(t => t.text)).toEqual(['x', 'a # b', 'y'])
  })
})
