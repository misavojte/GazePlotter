// i2mc-reference: GazePlotter's I2MC against the authors' reference
// implementation (I2MC_Python 2.2.8, run as a black box).
//
//   node scripts/validation/run.mjs i2mc-reference <study> --python <python>
//
// The study (a Pro Lab project folder, a TSV with gaze samples, a GazePlotter
// study) is read through GazePlotter's import. Every recording with gaze
// samples and visual angle is classified by GazePlotter's I2MC with the
// authors' values, and its gaze points are piped to the reference in
// `python` (which has `pip install I2MC==2.2.8`) with the same values; the
// reference's fixations come back on its stdout. No file holds samples.
// Only counts and differences are printed: no name, key or sample value.
// Exit code 0: every fixation matched and every sample agrees; 1:
// differences; 2: not checked (the sentence says why).
import { basename } from 'node:path'
import { I2MC_DEFAULTS, I2mcBuffers, runI2mc } from '$lib/data/eyeMovements/i2mc/i2mc'
import type { GazeInput } from '$lib/data/eyeMovements/gaze'
import type { I2mcParams } from '$lib/data/eyeMovements/i2mc/types'
import { parseClassifier, wordsOf } from '$lib/data/eyeMovements/methods'
import { sameValue } from '$lib/data/fields'
import { addTable, agreementOf, indexSpans, median, newTable, pythonArgument, recordingCount, recordingInputs, Reference, referenceOptions, type ReferenceFixations, sampleAt, sampleTable, spansOf } from './gaze'
import { argumentsOf, heading, line, loadEngine, share, spread, stop } from './lib'

const valuesLine = (params: I2mcParams) => wordsOf({ method: 'i2mc', params })

const USAGE = 'Usage: node scripts/validation/run.mjs i2mc-reference <study> --python <python with I2MC 2.2.8> [--values "<i2mc values>"]'

/** `--values "merge=off filter=off"`: values other than the authors', as `classification = i2mc` takes them, to trace a difference to a step. */
function valuesArgument(): I2mcParams {
  const at = process.argv.indexOf('--values')
  if (at < 0) return I2MC_DEFAULTS
  const words = (process.argv[at + 1] ?? '').split(/\s+/).filter(w => w !== '')
  process.argv.splice(at, 2)
  const setting = parseClassifier('i2mc', words)
  if ('error' in setting || setting.method !== 'i2mc') stop(`--values: ${'error' in setting ? setting.error : 'not I2MC values'}. ${USAGE}`)
  return setting.params
}

const python = pythonArgument() ?? stop(`the reference needs --python. ${USAGE}`)
const params = valuesArgument()
const { paths } = await argumentsOf(USAGE, 1)
heading('I2MC: GazePlotter against the authors\' reference implementation (I2MC_Python 2.2.8)')
const { engine } = await loadEngine(paths[0])
const total = recordingCount(engine)
if (total === 0) stop(`${basename(paths[0])} has no recordings with gaze samples and visual angle.`)

const reference = new Reference(python)
const buffers = new I2mcBuffers()
const rates = new Set<number>()
const totals = { recordings: 0, refused: 0, ours: 0, theirs: 0, matched: 0, exact: 0 }
const startDiff: number[] = []
const endDiff: number[] = []
const positionPx: number[] = []
const shifts = { startLater: 0, startEarlier: 0, endLater: 0, endEarlier: 0 }
const kappas: number[] = []
const pooled = newTable()
const self = newTable()
const refusals = new Map<string, number>()

for await (const inputs of recordingInputs(engine)) {
  // Each stretch on its own screen by itself, as GazePlotter classifies it; a recording counts when the reference takes all of them.
  const stretches: { input: GazeInput; options: Record<string, unknown>; theirs: ReferenceFixations }[] = []
  let refused: string | null = null
  for (const input of inputs) {
    rates.add(input.nominalHz)
    const options = referenceOptions(input, params)
    const theirs = await reference.classify(input, options)
    if (typeof theirs === 'string') {
      refused = theirs
      break
    }
    stretches.push({ input, options, theirs })
  }
  if (refused !== null) {
    totals.refused++
    refusals.set(refused, (refusals.get(refused) ?? 0) + 1)
    continue
  }
  totals.recordings++
  const table = newTable()
  for (const { input, options, theirs } of stretches) {
    const ours = runI2mc(input, params, buffers).fixations
    totals.ours += ours.count
    totals.theirs += theirs.count
    const intervalMs = 1000 / input.nominalHz
    // Each of the reference's fixations found among ours: first and last sample within one sample.
    let j = 0
    for (let r = 0; r < theirs.count; r++) {
      const first = theirs.first[r]
      const last = theirs.last[r]
      const ourFirst = (k: number) => sampleAt(input.timeUs, ours.startUs[k])
      const ourLast = (k: number) => sampleAt(input.timeUs, ours.endUs[k]) - 1
      while (j < ours.count && ourLast(j) < first - 1) j++
      for (let k = j; k < ours.count && ourFirst(k) <= last + 1; k++) {
        const ds = ourFirst(k) - first
        const de = ourLast(k) - last
        if (Math.abs(ds) <= 1 && Math.abs(de) <= 1) {
          totals.matched++
          if (ds === 0 && de === 0) totals.exact++
          startDiff.push(Math.abs(ds) * intervalMs)
          endDiff.push(Math.abs(de) * intervalMs)
          shifts.startLater += ds > 0 ? 1 : 0
          shifts.startEarlier += ds < 0 ? 1 : 0
          shifts.endLater += de > 0 ? 1 : 0
          shifts.endEarlier += de < 0 ? 1 : 0
          positionPx.push(Math.hypot(ours.x[k] - theirs.x[r], ours.y[k] - theirs.y[r]))
          break
        }
      }
    }
    const theirSpans = indexSpans(input, theirs.first, theirs.last, theirs.count)
    // The reference against itself: its two-means clustering starts from random points.
    const again = await reference.classify(input, options)
    if (typeof again !== 'string') addTable(self, sampleTable([input], theirSpans, indexSpans(input, again.first, again.last, again.count)))
    addTable(table, sampleTable([input], spansOf(ours), theirSpans))
  }
  addTable(pooled, table)
  const kappa = agreementOf(table).kappa
  if (kappa !== null) kappas.push(kappa)
}
reference.close()

line('Recordings', `${totals.recordings} of ${total} at ${[...rates].sort((a, b) => a - b).join(', ')} Hz`)
for (const [why, n] of refusals) line('Refused by the reference', `${n}: ${why}`)
line(
  'Values',
  sameValue(params, I2MC_DEFAULTS)
    ? "the authors' (Hessels et al. 2017 Table 1, the reference's filter and edge steps), merge at 0.7 degrees and 40 ms on both sides"
    : `other than the authors': ${valuesLine(params)}`
)
line('Fixations', `GazePlotter ${totals.ours.toLocaleString('en-US')}, reference ${totals.theirs.toLocaleString('en-US')}`)
line("Reference's fixations found by GazePlotter (first and last sample within one sample)", share(totals.matched, totals.theirs))
line('of these, the same first and last sample', share(totals.exact, totals.matched))
line('Start difference, ms', spread(startDiff))
line('End difference, ms', spread(endDiff))
line(
  "GazePlotter's first sample one later, one earlier; last sample one later, one earlier",
  `${shifts.startLater}, ${shifts.startEarlier}; ${shifts.endLater}, ${shifts.endEarlier}`
)
line('Position difference, px', spread(positionPx))
line('Positions more than 1 px apart', share(positionPx.filter(d => d > 1).length, positionPx.length))
const all = agreementOf(pooled)
const itself = agreementOf(self)
line('The reference run twice on each recording: gaze samples given the same class', share(itself.same, itself.samples))
line('Gaze samples given the same class (fixation or not)', share(all.same, all.samples))
line('Sample kappa, median over recordings', kappas.length > 0 ? median(kappas).toFixed(3) : '-')
line('Sample kappa, pooled', all.kappa === null ? 'not defined' : all.kappa.toFixed(3))
const agree = totals.recordings > 0 && totals.matched === totals.theirs && totals.ours === totals.theirs && all.same === all.samples
process.stdout.write(agree ? 'Result: full agreement.\n' : 'Result: differences found.\n')
process.exit(totals.recordings === 0 ? 2 : agree ? 0 : 1)
