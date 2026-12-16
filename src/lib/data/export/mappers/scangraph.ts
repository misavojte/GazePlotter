import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getAois } from '$lib/data/engine'
import { buildAoiSlots, isUnjudged, checkNeed, nonAoiEntries, refusalMessage } from '$lib/metrics/core/aoiSlots'
import { collectAllScanpaths, scanpathParticipantIds, type ScanpathEncoding } from '$lib/metrics/core/scanpathEncoding'
import { wholeRecording } from '$lib/data/engine/timeRange'
import { noAoiParam, type NoAoiHandling } from '$lib/metrics/core/noAoi'
import { aoiLetterIndexOf, NO_AOI_SYMBOL, OUTSIDE_SYMBOL, symbolOf } from '$lib/metrics/core/scanpathAlphabet'
import { OUTSIDE_TREATMENT } from '$lib/data/types'

/**
 * The export's Fixations in no AOI setting: Skip Outside the stimulus by
 * default, as scanpath similarity, since ScanGraph compares the order of
 * attention on the material.
 */
export const SCANGRAPH_NO_AOI = noAoiParam('skip_outside')

/**
 * What the file writes for fixations in no AOI, one sentence for the export's
 * Check: `noAoi` as it acts on the stimulus, `outside` whether the stimulus
 * tells Outside the stimulus apart, `noAoiName` the displayed No AOI name.
 */
export function scangraphEncodingWords(noAoi: NoAoiHandling, outside: boolean, noAoiName: string): string {
  if (noAoi === 'skip') return 'Fixations in no AOI are left out.'
  if (!outside) return `${noAoiName} is written as ${NO_AOI_SYMBOL}.`
  if (noAoi === 'skip_outside') return `${noAoiName} is written as ${NO_AOI_SYMBOL}; fixations off the picture or video are left out.`
  return `${noAoiName} is written as ${NO_AOI_SYMBOL}, ${OUTSIDE_TREATMENT.displayedName} as ${OUTSIDE_SYMBOL}.`
}

/**
 * ScanGraph TXT in OGAMA's "Similarity Measurements" layout: one row per
 * participant with a scanpath string. Strings come from the same encoder the
 * Scanpath Similarity metric uses (fixations only, each fixation's label,
 * merge-aware letters, `encoding.noAoi`), so the file matches what the app
 * itself analyses. The key line names only the symbols that occur: the
 * non-AOI entries first, then the AOI letters sorted.
 * Like that metric it needs one AOI per fixation: when AOIs of the stimulus
 * share fixations it refuses with the plots' refusal text.
 * The `# Contents:` line makes the file re-ingestable as OGAMA format; the
 * column header must stay at row index 8 for that ingest to find it.
 */
export function generateScanGraph(
  engine: DataEngine,
  stimulusId: number,
  encoding: ScanpathEncoding
): string {
  const meta = engine.metadata
  if (!meta || !engine.cells || !engine.hits) {
    throw new Error('Data engine not ready for ScanGraph export')
  }

  const inRange = stimulusId >= 0 && stimulusId < meta.stimuli.partIds
  const aois = inRange ? getAois(engine, stimulusId) : []
  const slots = inRange ? buildAoiSlots(engine, stimulusId) : null
  const refusal = slots ? checkNeed(slots, 'partition') : null
  if (refusal) throw new Error(refusalMessage(refusal, aois.map(a => a.name), null))
  // The participants the Scanpath Similarity plot compares under "All":
  // order-vector driven (no ghost rows for merged-away participants), and only
  // those with a recording on the stimulus, whose AOIs can be told.
  const participantIds = scanpathParticipantIds(engine, stimulusId).filter(p => !slots || !isUnjudged(slots, p))
  const entries = collectAllScanpaths(engine, slots, participantIds, encoding, () => wholeRecording())

  const used = new Set<string>()
  for (const e of entries) for (const ch of e.scanpath) used.add(ch)
  const entryKeys = slots
    ? nonAoiEntries(meta, slots, false)
        .map(entry => ({ symbol: symbolOf(entry.slot, slots.noAoiSlot), name: entry.name }))
        .filter(({ symbol }) => used.has(symbol))
    : []
  for (const { symbol } of entryKeys) used.delete(symbol)
  const keys = [
    ...entryKeys.map(({ symbol, name }) => `${symbol} = ${name}`),
    ...[...used].sort().map(l => `${l} = ${aois[aoiLetterIndexOf(l)]?.name ?? ''}`),
  ]

  // CRLF throughout: the ingest's row splitter honors ONE detected delimiter,
  // so a mixed-endings file would fold the header block into a single row.
  const lines = [
    '# Contents: Similarity Measurements of scanpaths.',
    '#',
    '#',
    '# Key:',
    keys.length > 0 ? `# ${keys.join(', ')}` : '#',
    '#',
    '# The following part is the sequence similarity of the scanpaths',
    '#',
    'Sequence Similarity\tScanpath string',
    ...entries.map(e => `${e.label}\t${e.scanpath}`),
  ]
  return lines.join('\r\n') + '\r\n'
}
