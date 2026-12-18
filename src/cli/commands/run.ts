import { mkdir, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'
import { didYouMean } from '$lib/data/analysis'
import { getParticipant, getStimulus } from '$lib/data/engine/selectors'
import { exportMetrics, inDefaultExport, notRecordedText } from '$lib/data/export/mappers/metrics'
import { printMetric } from '$lib/data/analysis/metricWords'
import { listMetrics } from '$lib/metrics/core/defineMetric'
import { projectionOutputShape } from '$lib/metrics/core/projection'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import { createDefaultMetricInstances, createMetricInstance, type MetricInstance } from '$lib/metrics/instances'
import { type Io, Unmatched, json, settle } from '../io'
import { load, sha256 } from '../load'
import { missingReferences, unfit } from '../metrics'
import { OPTIONS, type Values } from '../options'
import { cliRange, cliRangeText, resolveScope } from '../query'
import { rangeRepeats, rangeSummary } from '$lib/plots/shared/timeRange'

export async function runCommand(paths: string[], values: Values, io: Io): Promise<void> {
  const format = values.format as 'long' | 'wide'
  const { decimal } = values
  const asked = cliRange(values, io)
  const rowsPer = values.rows === 'occurrence' ? 'occurrence' : 'recording'
  const out = values.out && (/\.csv$/i.test(values.out) ? values.out : `${values.out}.csv`)
  const stem = out?.slice(0, -4)
  const same = (a: string, b: string) => resolve(a).toLowerCase() === resolve(b).toLowerCase()
  const written = out ? [out, `${stem}.run.json`, ...(values.codebook ? [`${stem}-codebook.csv`] : [])] : []
  const clash = written.find(target => paths.some(source => same(source, target)))
  if (clash) throw new Error(`--out ${values.out} would overwrite ${clash}, which this run reads; choose another name.`)
  // The folder is made before anything is computed, so a path that cannot be written fails at once.
  if (out)
    await mkdir(dirname(resolve(out)), { recursive: true }).catch(error => {
      throw new Error(`--out ${values.out}: cannot make its folder (${(error as NodeJS.ErrnoException).code})`)
    })

  const { engine, unmatched } = await load(paths, values, io)
  // The recordings are not read here, but must not be overwritten.
  const made = out && engine.metadata!.source?.inputs.find(i => i.name.toLowerCase() === basename(out).toLowerCase())
  if (made) throw new Error(`--out ${values.out} is named like ${made.name}, a recording this study was made from; choose another name.`)
  const instances = engine.metadata!.metricInstances
  const whyNot = (inst: MetricInstance) => unfit(inst, format, engine.studyBits)
  // A table column is a configured instance (base, parameters, projection), so the choice is explicit.
  const fit = instances.filter(i => !whyNot(i))
  const { participantIds, stimulusIds, aois, by, ranges } = resolveScope(engine, values, asked, unmatched)
  const rangeTexts = ranges.flatMap(range => cliRangeText(range) ?? [])
  if (!values.metrics) {
    settle(unmatched, values.lenient, io, 'computed')
    const library = fit.map(i => `  ${i.id}  ${i.label}`)
    throw new Error(
      `Say which metrics to compute: --metrics <ids>, --metrics all, or --metrics scalar.\n` +
        `Instances in this study (help metrics lists the base metrics):\n${library.join('\n')}`
    )
  }
  let chosen: MetricInstance[]
  let leftOut: MetricInstance[] = []
  let series: MetricInstance[] = []
  let shaped: MetricInstance[] = []
  const keyword = values.metrics?.trim().replace(/[\s,]+$/, '').toLowerCase()
  const scalarOnly = keyword === 'scalar'
  if (values.metrics && keyword !== 'all' && !scalarOnly) {
    // A key resolves to a dataset instance (id, then label), else a starter instance, else a base metric with default parameters.
    const starters = createDefaultMetricInstances()
    const known = [...instances, ...starters].map(i => i.id).concat(listMetrics().map(m => m.meta.id))
    const askedBy = new Map<string, string>()
    const instanceFor = (key: string): MetricInstance | string => {
      if (/^(all|scalar)$/i.test(key)) return `${key} stands alone: it is a set of instances, not one of a list`
      const hits = instances.filter(i => i.id === key)
      if (hits.length === 0) hits.push(...instances.filter(i => i.label === key))
      if (hits.length > 1) return `metric label ${key} is ambiguous: ${hits.map(h => h.id).join(', ')}`
      const inst = hits[0] ?? starters.find(i => i.id === key) ?? createMetricInstance({ baseId: key, id: key })
      if (!inst)
        return (
          `no metric ${key}.` +
          (didYouMean(key, known) || ' inspect lists the instances; help metrics <word> finds base metrics by a word of their name.')
        )
      if (askedBy.has(inst.id)) return `metric ${key} is ${askedBy.get(inst.id)} again`
      const why = whyNot(inst)
      if (why) return `metric ${key} ${why}`
      askedBy.set(inst.id, key)
      return { ...inst, id: key, label: key }
    }
    const resolved = values.metrics.split(',').map(s => s.trim()).filter(Boolean).map(instanceFor)
    unmatched.push(...resolved.filter(r => typeof r === 'string'))
    chosen = resolved.filter(r => typeof r !== 'string')
  } else {
    // Named by id because labels repeat. `all` leaves time series out, as the app's export does.
    const wanted = (i: MetricInstance) => !scalarOnly || projectionOutputShape(i.projection) === 'scalar'
    shaped = fit.filter(i => !wanted(i))
    series = fit.filter(i => wanted(i) && !inDefaultExport(i))
    chosen = fit.filter(i => wanted(i) && !series.includes(i)).map(inst => ({ ...inst, label: inst.id }))
    leftOut = instances.filter(i => !fit.includes(i) && wanted(i))
  }
  const missing = missingReferences(engine, chosen)
  unmatched.push(...missing.map(m => m.why))
  chosen = chosen.filter(inst => !missing.some(m => m.id === inst.id))
  const notApplied = settle(unmatched, values.lenient, io, 'computed')
  if (leftOut.length > 0)
    io.stderr(
      `warning: not table-shaped, left out: ${leftOut.map(i => i.id).join(', ')}\n`
    )
  if (series.length > 0)
    io.stderr(`note: windowed left out (name to include): ${series.map(i => i.id).join(', ')}\n`)
  if (shaped.length > 0)
    io.stderr(`note: scalar: ${chosen.length} per-recording instances, ${shaped.length} of other shape left out\n`)
  engine.setMetricInstances(chosen)

  const result = await exportMetrics(engine, {
    fileName: 'metrics',
    participantIds,
    stimulusIds,
    ...(aois ? { aoiNames: aois } : {}),
    ...(by ? { factors: by } : {}),
    metricInstanceIds: chosen.map(i => i.id),
    format,
    csvOptions: { decimalSeparator: decimal as '.' | ',' },
    ranges,
    rowsPer,
    hideNoAoi: values['hide-no-aoi'],
    includeCodebook: values.codebook,
  }).catch(error => {
    if (!(error instanceof RangeError && /string length/i.test(error.message))) throw error
    throw new Error(
      'The table is too large to build. Ask for fewer metrics, participants, or stimuli; ' +
        'a transition matrix has a row for every pair of AOIs, so grouping AOIs (renaming them to one name) shrinks it most.'
    )
  })
  for (const id of result.refMissing)
    io.stderr(`warning: ${id}: AOI, type or channel missing on some stimuli (empty there)\n`)
  // A metric has no rows where the AOIs refuse it (they share fixations, or when one is visible is not known).
  // Said before an empty table is refused: then it is why the table is empty.
  for (const { metric, stimulus, reason } of result.notComputed)
    io.stderr(`warning: ${metric} on ${stimulus}: not computed, ${reason}\n`)
  if (result.rows === 0) {
    // Never done, --lenient or not: exit 0 is read as a result. Recordings the range left out are why, when there are any.
    const first = result.leftOut[0]
    throw new Unmatched(first ? `the table has no rows: ${result.leftOut.length} left out, ${first.reason} (${first.participant} on ${first.stimulus})` : 'the table has no rows')
  }
  // Last, so a reader who keeps only the tail still gets the facts that change the table.
  if (by) io.stderr(by.note)
  // A recording without a range (an event it lacks) has no rows there.
  // With several ranges, each recording counts once per range. The range in the pane's words.
  const recordings = participantIds.length * stimulusIds.length * ranges.length
  const summaries = rangeTexts.length > 0 ? ranges.map(range => rangeSummary(range, rangeRepeats(engine, stimulusIds, range))) : []
  const left = result.leftOut[0]
  const why = [
    ...summaries,
    ...(left ? [`${result.leftOut.length} left out: ${left.reason}${out ? '' : ` (${left.participant} on ${left.stimulus})`}`] : []),
    ...(result.notRecorded.length > 0 ? [notRecordedText(result.notRecorded.length, result.reads)] : []),
  ]
  if (why.length > 0)
    io.stderr(
      `note: ${recordings - result.leftOut.length - result.notRecorded.length * ranges.length} of ${recordings} ${ranges.length > 1 ? 'recording ranges' : 'recordings'} (${why.join('; ')})` +
        (out ? `; ${stem}.run.json lists the rest\n` : '\n')
    )

  const lines = (text: string) => (text.endsWith('\n') ? text : `${text}\n`)
  if (!out) return io.stdout(lines(result.dataContent))
  const write = (path: string, text: string) =>
    writeFile(path, text).catch(error => {
      throw new Error(`${path}: cannot write there (${(error as NodeJS.ErrnoException).code})`)
    })
  await write(out, lines(result.dataContent))
  if (result.codebookContent !== null) await write(`${stem}-codebook.csv`, lines(result.codebookContent))
  const kept = (['metrics', 'participants', 'stimuli', 'aois', 'start', 'end', 'rows', 'format', 'decimal'] as const).flatMap(name =>
    values[name] !== undefined && values[name] !== (OPTIONS[name] as { default?: string }).default
      ? [`--${name}=${values[name]}`]
      : []
  )
  await write(
    `${stem}.run.json`,
    json({
      gazeplotter: GAZEPLOTTER_VERSION,
      // A study is one file; recordings read straight from a folder have no one hash: set makes a study of them.
      study: (await stat(paths[0])).isDirectory()
        ? { name: basename(paths[0]) }
        : { name: basename(paths[0]), bytes: (await stat(paths[0])).size, sha256: await sha256(paths[0]) },
      inputs: engine.metadata!.source?.inputs ?? [],
      participants: participantIds.map(id => getParticipant(engine, id).name),
      stimuli: stimulusIds.map(id => getStimulus(engine, id).name),
    ...(aois ? { aois: [...aois] } : {}),
      ...(by ? { design: { stimulus: by.pattern, factors: Object.fromEntries(by.names.map((name, i) => [name, by.levels[i]])) } } : {}),
      // Each as its full line, defaults written out: the numbers are defined here, not only in the study, which a later set changes.
      metrics: chosen.map(inst => printMetric(inst)),
      leftOut: [...leftOut, ...series, ...shaped].map(i => i.id),
      // Each range as the engine reads it, and in the codebook's words.
      ranges,
      ...(rangeTexts.length > 0 ? { timeRange: rangeTexts.join('; ') } : {}),
      rowsPer,
      format,
      decimal,
      rows: result.rows,
      notRecorded: result.notRecorded,
      noTimeRange: result.leftOut,
      notComputed: result.notComputed,
      notApplied,
      rerun: [
        'run',
        ...paths,
        ...kept,
        ...values.during.map(d => `--during=${d}`),
        ...(values['hide-no-aoi'] ? ['--hide-no-aoi'] : []),
        ...(values.lenient ? ['--lenient'] : []),
      ],
    })
  )
  io.stderr(`Wrote ${result.rows} rows to ${out}\n`)
}
