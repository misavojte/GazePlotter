import { stat, writeFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { didYouMean } from '$lib/data/analysis'
import { getEventChannels, getParticipant, getStimuli, getStimulus } from '$lib/data/engine/selectors'
import { exportMetrics, inDefaultExport, noFixationText } from '$lib/data/export/mappers/metrics'
import { eventRangeText } from '$lib/data/engine/timeWindow'
import { timeRangeQualifier } from '$lib/plots/shared/labels'
import { getMetric, listMetrics } from '$lib/metrics/core/defineMetric'
import { soundReductions } from '$lib/metrics/core/measurement'
import { projectionOutputShape } from '$lib/metrics/core/projection'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import { createDefaultMetricInstances, createMetricInstance, type MetricInstance } from '$lib/metrics/instances'
import { factorsFromNames } from '../design'
import { aoiNames, entityGroups, nearOrAll } from '../entities'
import { type Io, Unmatched, json, settle } from '../io'
import { load, sha256 } from '../load'
import { missingReferences, unfit } from '../metrics'
import { OPTIONS, type Values, bound } from '../options'

export async function runCommand(paths: string[], values: Values, io: Io): Promise<void> {
  const format = values.format as 'long' | 'wide'
  const { decimal } = values
  const startBound = values.start === undefined ? { ms: 0 } : bound(values.start)!
  const endBound = values.end === undefined ? { ms: 0 } : bound(values.end)!
  const timeStart = startBound.ms
  const timeEnd = endBound.ms
  // Seconds given for milliseconds compute over next to nothing: said, since the table would not.
  if (!endBound.event && timeEnd > 0 && timeEnd < 100)
    io.stderr(`warning: --end ${timeEnd} is ${timeEnd} ms (${timeEnd} s = ${timeEnd * 1000})\n`)
  // The range in words, for the console and the run record: event ranges as the codebook words them.
  const events = {
    startEvent: startBound.event,
    endEvent: endBound.event,
    startOccurrence: startBound.occurrence,
    endOccurrence: endBound.occurrence,
    startPoint: startBound.point,
    endPoint: endBound.point,
  }
  const rangeText = eventRangeText({ start: timeStart, end: timeEnd, ...events }) ?? timeRangeQualifier(timeStart, timeEnd)
  const out = values.out && (/\.csv$/i.test(values.out) ? values.out : `${values.out}.csv`)
  const stem = out?.slice(0, -4)
  // What the run reads is never what it writes.
  const same = (a: string, b: string) => resolve(a).toLowerCase() === resolve(b).toLowerCase()
  const written = out ? [out, `${stem}.run.json`, ...(values.codebook ? [`${stem}-codebook.csv`] : [])] : []
  const clash = written.find(target => paths.some(source => same(source, target)))
  if (clash) throw new Error(`--out ${values.out} would overwrite ${clash}, which this run reads; choose another name.`)

  const { engine, unmatched } = await load(paths, values, io)
  // The recordings are not read here, but they are what the study came from: never written over.
  const made = out && engine.metadata!.source?.inputs.find(i => i.name.toLowerCase() === basename(out).toLowerCase())
  if (made) throw new Error(`--out ${values.out} is named like ${made.name}, a recording this study was made from; choose another name.`)
  const instances = engine.metadata!.metricInstances
  const perSelection = values.per === 'selection'
  // A metric between participants has no value for one of them, so none to reduce across a selection.
  const whyNot = (inst: MetricInstance) =>
    perSelection && projectionOutputShape(inst.projection) === 'participant-pair-matrix'
      ? 'compares participants with each other, so it has no value per selection'
      : unfit(inst, format, engine.capabilities)
  // A metric in the table is a configured instance (base, parameters,
  // projection), never "a metric" in the abstract, so the choice is
  // explicit: named ids, every instance, or the Analysis that lists them.
  const fit = instances.filter(i => !whyNot(i))
  const groups = entityGroups(engine, 'participants', values.participants, unmatched)
  const participantIds = [...new Set(groups.flatMap(g => g.keys))]
  const stimulusIds = [...new Set(entityGroups(engine, 'stimuli', values.stimuli, unmatched).flatMap(g => g.keys))]
  const aois = aoiNames(engine, values.aois, unmatched)
  // The study's design: what the stimulus names say.
  const pattern = engine.metadata!.design?.stimulus
  const by = pattern === undefined ? null : factorsFromNames(engine, stimulusIds, pattern, unmatched)
  // An event bound names a channel of these files (by displayed name, trimmed).
  const channels = [...new Set(getStimuli(engine).flatMap(st => getEventChannels(engine, st.id).map(c => c.displayedName.trim())))]
  for (const [name, b] of [['start', startBound], ['end', endBound]] as const) {
    if (!b.event || channels.includes(b.event)) continue
    unmatched.push(
      channels.length === 0
        ? `--${name} ${b.event}: these files have no event data; add the event files to the same command (docs/upload-data/events)`
        : `--${name}: no event ${b.event}.${nearOrAll(b.event, channels)}`
    )
  }
  if (!values.metrics) {
    settle(unmatched, values.lenient, io)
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
  // A set of instances by keyword: every one, or those giving one number per trial.
  const keyword = values.metrics?.trim().replace(/[\s,]+$/, '').toLowerCase()
  const scalarOnly = keyword === 'scalar'
  if (values.metrics && keyword !== 'all' && !scalarOnly) {
    // A key is an instance of this dataset (by id, then label), else a
    // starter instance, else a base metric, computed as its default
    // instance. Whichever it is, the table names it by the key.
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
    // Every instance the table holds, each named by its id: labels repeat.
    // `all` leaves time series out, as the app's export does.
    // `scalar` takes only those giving one number per trial, a table row each.
    const wanted = (i: MetricInstance) => !scalarOnly || projectionOutputShape(i.projection) === 'scalar'
    shaped = fit.filter(i => !wanted(i))
    series = fit.filter(i => wanted(i) && !inDefaultExport(i))
    chosen = fit.filter(i => wanted(i) && !series.includes(i)).map(inst => ({ ...inst, label: inst.id }))
    leftOut = instances.filter(i => !fit.includes(i) && wanted(i))
  }
  const missing = missingReferences(engine, chosen)
  unmatched.push(...missing.map(m => m.why))
  chosen = chosen.filter(inst => !missing.some(m => m.id === inst.id))
  // Asked to sum what can only be averaged: the mean would come out under the name of a sum.
  const unsound = perSelection
    ? chosen.filter(i => i.reduction && !soundReductions(getMetric(i.baseId)?.meta.measurementClass ?? 'relational').includes(i.reduction))
    : []
  for (const inst of unsound)
    unmatched.push(`metric ${inst.id}: reduction ${inst.reduction} does not apply to ${inst.baseId}, which can only be averaged`)
  chosen = chosen.filter(inst => !unsound.includes(inst))
  const notApplied = settle(unmatched, values.lenient, io)
  // Said, never silent.
  if (leftOut.length > 0)
    io.stderr(
      `warning: not table-shaped, left out: ${leftOut.map(i => i.id).join(', ')}\n`
    )
  if (series.length > 0)
    io.stderr(`note: windowed left out (name to include): ${series.map(i => i.id).join(', ')}\n`)
  if (shaped.length > 0)
    io.stderr(`note: scalar: ${chosen.length} per-trial instances, ${shaped.length} of other shape left out\n`)
  engine.setMetricInstances(chosen)

  const result = await exportMetrics(engine, {
    fileName: 'metrics',
    participantIds,
    ...(perSelection ? { groups: groups.map(g => ({ name: g.name, participantIds: g.keys })) } : {}),
    stimulusIds,
    ...(aois ? { aoiNames: aois } : {}),
    ...(by ? { factors: by } : {}),
    metricInstanceIds: chosen.map(i => i.id),
    format,
    csvOptions: { decimalSeparator: decimal as '.' | ',' },
    timeStart,
    timeEnd,
    ...events,
    hideNoAoi: values['hide-no-aoi'],
    includeCodebook: values.codebook,
  }).catch(error => {
    if (!(error instanceof RangeError && /string length/i.test(error.message))) throw error
    throw new Error(
      'The table is too large to build. Ask for fewer metrics, participants, or stimuli; ' +
        'a transition matrix has a row for every pair of AOIs, so grouping AOIs (renames in an Analysis) shrinks it most.'
    )
  })
  if (result.rows === 0) {
    if (!values.lenient) throw new Unmatched('the table has no rows')
    io.stderr('warning: no rows\n')
  }
  for (const id of result.refMissing)
    io.stderr(`warning: ${id}: AOI, type or channel missing on some stimuli (empty there)\n`)
  // Trials a participant did not record have no rows: easy to miss when counting rows per trial.
  // What happened to the data last: a reader who keeps the tail of the output keeps the facts that change the table.
  if (by) io.stderr(by.note)
  // One line for the trials: how many are in the table, the time range, and why the others are not. A trial
  // missing the event the range starts or ends at has no time range, so no rows (not a windowed metric's windows).
  const trials = participantIds.length * stimulusIds.length
  const left = result.leftOut[0]
  const why = [
    ...(rangeText ? [`range ${rangeText}`] : []),
    ...(left ? [`${result.leftOut.length} lack event: ${left.reason}${out ? '' : ` (${left.participant} on ${left.stimulus})`}`] : []),
    ...(result.noFixation.length > 0 ? [noFixationText(result.noFixation.length)] : []),
  ]
  if (why.length > 0)
    io.stderr(
      `note: ${trials - result.leftOut.length - result.noFixation.length}/${trials} trials in table (${why.join('; ')})` +
        (out ? `; ${stem}.run.json lists the rest\n` : '\n')
    )

  // A text file ends with a newline; the app's download has none to add.
  const lines = (text: string) => (text.endsWith('\n') ? text : `${text}\n`)
  if (!out) return io.stdout(lines(result.dataContent))
  const write = (path: string, text: string) =>
    writeFile(path, text).catch(error => {
      throw new Error(`${path}: cannot write there (${(error as NodeJS.ErrnoException).code})`)
    })
  await write(out, lines(result.dataContent))
  if (result.codebookContent !== null) await write(`${stem}-codebook.csv`, lines(result.codebookContent))
  // `rerun` is the arguments that repeat the run: the study, and the options.
  const kept = (['metrics', 'participants', 'stimuli', 'aois', 'per', 'start', 'end', 'format', 'decimal'] as const).flatMap(name =>
    values[name] !== undefined && values[name] !== (OPTIONS[name] as { default?: string }).default
      ? [`--${name}=${values[name]}`]
      : []
  )
  await write(
    `${stem}.run.json`,
    json({
      gazeplotter: GAZEPLOTTER_VERSION,
      // The study this read, and the recordings it was made from.
      study: { name: basename(paths[0]), bytes: (await stat(paths[0])).size, sha256: await sha256(paths[0]) },
      inputs: engine.metadata!.source?.inputs ?? [],
      participants: participantIds.map(id => getParticipant(engine, id).displayedName),
      stimuli: stimulusIds.map(id => getStimulus(engine, id).displayedName),
    ...(aois ? { aois: [...aois] } : {}),
      // The pattern and what it made of the names, level by level.
      ...(by ? { design: { stimulus: by.pattern, factors: Object.fromEntries(by.names.map((name, i) => [name, by.levels[i]])) } } : {}),
      metrics: chosen.map(i => i.id),
      leftOut: [...leftOut, ...series, ...shaped].map(i => i.id),
      timeStart,
      timeEnd,
      // The time range in words, as the codebook gives it.
      ...(rangeText && (startBound.event || endBound.event) ? { timeRange: rangeText } : {}),
      format,
      per: values.per,
      decimal,
      rows: result.rows,
      noFixation: result.noFixation,
      noTimeRange: result.leftOut,
      notApplied,
      rerun: [
        'run',
        ...paths,
        ...kept,
        ...(values['hide-no-aoi'] ? ['--hide-no-aoi'] : []),
        ...(values.lenient ? ['--lenient'] : []),
      ],
    })
  )
  io.stderr(`Wrote ${result.rows} rows to ${out}\n`)
}
