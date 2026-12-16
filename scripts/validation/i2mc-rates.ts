// i2mc-rates: what I2MC with the authors' values finds at 150, 120 and 60 Hz
// against what it finds at the native rate. Evidence for the docs, not a
// gate: the authors' values resolve per rate to their README's suggestion
// (`i2mcAuthorsAt`), with no rate floor.
//
//   node scripts/validation/run.mjs i2mc-rates <study> [--python <python>]
//
// The study is read through GazePlotter's import. From each recording's
// native samples (with visual angle) the script makes 150 Hz (every 2nd
// sample at 300 Hz), 120 Hz (linear interpolation onto a 120 Hz grid, a
// grid point lost when either native neighbour is) and 60 Hz (every 5th
// sample), classifies each with I2MC's authors' values and with I-VT, and
// compares each with the same method at the native rate, sample by sample
// on the native samples. With --python (I2MC 2.2.8 installed), the
// reference classifies each slower rate with the same values too. Only
// counts and agreement figures are printed: no name, key or sample value.
// Exit code 0: figures printed; 2: not checked.
import { basename } from 'node:path'
import { I2MC_DEFAULTS, i2mcAuthorsAt } from '$lib/data/eyeMovements/i2mc/i2mc'
import { IVT_PRESETS, ivtRefusal } from '$lib/data/eyeMovements/ivt/ivt'
import { shortestWindowMs } from '$lib/data/eyeMovements/ivt/refusals'
import type { IvtParams } from '$lib/data/eyeMovements/ivt/types'
import { ClassifyBuffers, runClassifier, wordsOf } from '$lib/data/eyeMovements/methods'
import type { GazeInput } from '$lib/data/eyeMovements/gaze'
import {
  addTable,
  agreementOf,
  everyNth,
  indexSpans,
  median,
  newTable,
  pythonArgument,
  recordingCount,
  recordingInputs,
  Reference,
  referenceOptions,
  regrid,
  sampleTable,
  spansOf,
} from './gaze'
import { argumentsOf, heading, line, loadEngine, stop } from './lib'

const USAGE = 'Usage: node scripts/validation/run.mjs i2mc-rates <study> [--python <python with I2MC 2.2.8>]'

// A relative criterion (kappa no lower than I-VT's at the rate) was set
// before the first run and dropped: it failed even at 150 Hz, where the
// authors' own default values apply, so it measured I-VT's stability under
// down-sampling, not I2MC's validity. The figures are reported as they are.

interface Rate {
  hz: number
  /** The slower samples, from the native ones. */
  make: (input: GazeInput) => GazeInput
  /** What the slower samples are. */
  how: string
}

const python = pythonArgument()
const { paths } = await argumentsOf(USAGE, 1)
heading('I2MC at slower rates: GazePlotter against itself at the native rate')
const { engine } = await loadEngine(paths[0])
const total = recordingCount(engine)
if (total === 0) stop(`${basename(paths[0])} has no recordings with gaze samples and visual angle.`)

const nativeOf = new Set((engine.evidence?.samples ?? []).map(record => record.nominalHz))
if (nativeOf.size !== 1) stop(`the recordings are at ${[...nativeOf].join(', ')} Hz; this check takes one native rate.`)
const native = [...nativeOf][0]
const decimate = (hz: number) => (input: GazeInput) => everyNth(input, native / hz)
const made = (hz: number): Pick<Rate, 'make' | 'how'> =>
  Number.isInteger(native / hz)
    ? { make: decimate(hz), how: `one sample in ${native / hz}` }
    : { make: input => regrid(input, hz), how: 'linear interpolation onto its grid' }
const RATES: Rate[] = [150, 120, 60].map(hz => ({ hz, ...made(hz) })).filter(rate => rate.hz < native)
if (RATES.length === 0) stop(`the recordings are at ${native} Hz, not above 150 Hz.`)

/** The Fixation preset, or at a rate it refuses, the shortest window that holds 3 samples. */
function ivtAt(hz: number): IvtParams {
  const fixation = IVT_PRESETS.fixation
  return ivtRefusal(fixation, hz, 'both') ? { ...fixation, windowUs: shortestWindowMs(hz) * 1000 } : fixation
}

interface Tally {
  i2mcKappa: number[]
  ivtKappa: number[]
  fixations: number[]
  meanMs: number[]
  i2mcTable: Float64Array
  referenceTable: Float64Array
  referenceKappa: number[]
  referenceRefused: number
}
const tally = (): Tally => ({ i2mcKappa: [], ivtKappa: [], fixations: [], meanMs: [], i2mcTable: newTable(), referenceTable: newTable(), referenceKappa: [], referenceRefused: 0 })
const nativeTally = tally()
const tallies = new Map(RATES.map(rate => [rate.hz, tally()]))

const I2MC_AUTHORS = { method: 'i2mc', params: I2MC_DEFAULTS } as const
const buffers = new ClassifyBuffers()
const reference = python ? new Reference(python) : null
const meanMs = (f: { count: number; startUs: Float64Array; endUs: Float64Array }) => {
  let sum = 0
  for (let i = 0; i < f.count; i++) sum += f.endUs[i] - f.startUs[i]
  return f.count > 0 ? sum / f.count / 1000 : Number.NaN
}
const kappaOf = (table: Float64Array) => agreementOf(table).kappa

let recordings = 0
for await (const inputs of recordingInputs(engine)) {
  recordings++
  const i2mcNative = runClassifier(I2MC_AUTHORS, inputs, buffers).fixations
  const i2mcSpans = spansOf(i2mcNative)
  const ivtSpans = spansOf(runClassifier({ method: 'ivt', params: ivtAt(native) }, inputs, buffers).fixations)
  nativeTally.fixations.push(i2mcNative.count)
  nativeTally.meanMs.push(meanMs(i2mcNative))
  for (const rate of RATES) {
    const t = tallies.get(rate.hz) ?? stop('a rate without a tally.')
    const slow = inputs.map(rate.make)
    // The authors' values resolve to their suggestion for the slower rate.
    const ours = runClassifier(I2MC_AUTHORS, slow, buffers).fixations
    t.fixations.push(ours.count)
    t.meanMs.push(meanMs(ours))
    const table = sampleTable(inputs, i2mcSpans, spansOf(ours))
    addTable(t.i2mcTable, table)
    const k = kappaOf(table)
    if (k !== null) t.i2mcKappa.push(k)
    const ivt = kappaOf(sampleTable(inputs, ivtSpans, spansOf(runClassifier({ method: 'ivt', params: ivtAt(rate.hz) }, slow, buffers).fixations)))
    if (ivt !== null) t.ivtKappa.push(ivt)
    if (!reference) continue
    // GazePlotter and the reference at the slower rate, on its own samples, stretch by stretch.
    const both = newTable()
    let refused = false
    for (const input of slow) {
      const theirs = await reference.classify(input, referenceOptions(input, i2mcAuthorsAt(rate.hz)))
      if (typeof theirs === 'string') {
        refused = true
        break
      }
      addTable(both, sampleTable([input], spansOf(ours), indexSpans(input, theirs.first, theirs.last, theirs.count)))
    }
    if (refused) {
      t.referenceRefused++
      continue
    }
    addTable(t.referenceTable, both)
    const r = kappaOf(both)
    if (r !== null) t.referenceKappa.push(r)
  }
}
reference?.close()

const pct = (a: number, b: number) => `${a >= b ? '+' : ''}${((100 * (a - b)) / b).toFixed(1)} %`
const fixed = (v: number | null, d = 3) => (v === null || Number.isNaN(v) ? '-' : v.toFixed(d))
line('Recordings', `${recordings} of ${total} at ${native} Hz`)
line(`${native} Hz, authors' values`, `fixations median ${median(nativeTally.fixations)}, mean duration median ${fixed(median(nativeTally.meanMs), 1)} ms`)
for (const rate of RATES) {
  const t = tallies.get(rate.hz) ?? stop('a rate without a tally.')
  const count = median(t.fixations)
  const mean = median(t.meanMs)
  const nativeCount = median(nativeTally.fixations)
  const nativeMean = median(nativeTally.meanMs)
  process.stdout.write(`${rate.hz} Hz (${rate.how})\n`)
  line("  I2MC, the authors' values at this rate", wordsOf({ method: 'i2mc', params: i2mcAuthorsAt(rate.hz) }))
  line('  Sample kappa against the native rate, median', `${fixed(median(t.i2mcKappa))} (pooled ${fixed(kappaOf(t.i2mcTable))}; I-VT ${fixed(median(t.ivtKappa))} at ${wordsOf({ method: 'ivt', params: ivtAt(rate.hz) })})`)
  line('  Fixations, median', `${count} (${pct(count, nativeCount)})`)
  line('  Mean duration, median', `${fixed(mean, 1)} ms (${pct(mean, nativeMean)})`)
  if (reference)
    line(
      '  Reference at this rate, same values: sample kappa against GazePlotter, median',
      `${fixed(median(t.referenceKappa))} (pooled ${fixed(kappaOf(t.referenceTable))})${t.referenceRefused ? `, ${t.referenceRefused} refused` : ''}`
    )
}
