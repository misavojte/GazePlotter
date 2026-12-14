/**
 * THE format registry. One entry per supported input format.
 *
 * ADDING A NEW FORMAT
 *   1. Create `formats/<vendor>.ts` — for row-oriented text exports use
 *      `defineRowFormat` (detection sniff + delimiter + RowParser factory);
 *      for bundles and folders implement `ArchiveFormatDefinition`.
 *   2. Insert it into the matching list below, AT THE RIGHT SPECIFICITY
 *      POSITION (see ordering rules), and nothing else — detection, the UI,
 *      persistence, and the worker all derive from this file.
 *
 * ORDERING RULES (STREAM_FORMATS order IS the detection contract):
 *   - First `detect()` that resolves wins, so MORE SPECIFIC sniffs must
 *     come BEFORE weaker ones. Pinned by tests/ingestRegistry.test.ts:
 *       · csv-segmented-duration before csv-segmented before csv
 *         (each is a superset sniff of the next);
 *       · varjo last among vendors — its sniff ('Time' + 'Actor Label')
 *         is weak enough to shadow the csv family but lose to vendors.
 *   - ARCHIVE_FORMATS claim in order: a folder claim (begaze-folder,
 *     tobii-project, the folder's index checked) before a claim by file name (any .zip), so a
 *     claimed folder is read whole.
 *   - Type ids are persisted in workspace files (parseSettings.type):
 *     APPEND-ONLY — never rename or reuse an existing id.
 */
import type {
  ArchiveFormatDefinition,
  ArchiveFormatInput,
  EnrichmentFormatDefinition,
  StreamFormatDefinition,
  WorkspaceFormatDefinition,
} from '../kernel/format'
import { buildParseSettings } from '../kernel/format'
import type { FormatRegistry } from '../kernel/job'
import { detectStreamFormat } from '../kernel/job'
import type { SourceProbe } from '../kernel/source'
import type { ParseSettings } from '../types'
import { tobiiFormat } from './tobii'
import { gazePointFormat } from './gazepoint'
import { beGazeFormat } from './begaze'
import { ogamaFormat } from './ogama'
import { varjoFormat } from './varjo'
import { csvFormat } from './csv'
import { csvSegmentedFromToFormat } from './csvSegmentedFromTo'
import { csvSegmentedDurationFormat } from './csvSegmentedDuration'
import { pupilCloudZipFormat } from './pupilCloudZip'
import { beGazeFolderFormat } from './begazeFolder/format'
import { tobiiProjectFormat } from './tobiiProject/format'
import { workspaceJsonFormat } from './workspaceJson'
import { workspaceZipFormat } from './workspaceZip'
import { csvEventFormat } from './csvEvent'
import type { CapabilityDef, CapabilityKey, CapabilityRemedy } from '$lib/data/capabilities'

export const STREAM_FORMATS: readonly StreamFormatDefinition[] = [
  tobiiFormat,
  gazePointFormat,
  beGazeFormat,
  ogamaFormat,
  varjoFormat,
  csvSegmentedDurationFormat,
  csvSegmentedFromToFormat,
  csvFormat,
]

export const ARCHIVE_FORMATS: readonly ArchiveFormatDefinition[] = [
  beGazeFolderFormat,
  tobiiProjectFormat,
  pupilCloudZipFormat,
]

/** Whether an archive format reads every file of a dropped folder: then it stays one group; else its files go as if dropped one by one. */
export async function claimsWholeFolder(files: readonly ArchiveFormatInput[]): Promise<boolean> {
  if (files.length === 0) return false
  for (const def of ARCHIVE_FORMATS) if ((await def.claim(files)).length === files.length) return true
  return false
}

export const WORKSPACE_FORMATS: readonly WorkspaceFormatDefinition[] = [
  workspaceJsonFormat,
  workspaceZipFormat,
]

/**
 * Event-file formats, claimed during the main-thread upload partition and
 * consumed AFTER the dataset exists (never by the worker job). Checked
 * BEFORE stream detection — an event file must not fall through to a
 * gaze format. Order within the list follows the usual specificity rule.
 */
export const ENRICHMENT_FORMATS: readonly EnrichmentFormatDefinition[] = [
  csvEventFormat,
]

/** First enrichment format claiming the probe, or null. */
export function detectEnrichmentFormat(
  probe: SourceProbe
): EnrichmentFormatDefinition | null {
  for (const def of ENRICHMENT_FORMATS) {
    if (def.detect(probe)) return def
  }
  return null
}

/** The registry handed to `IngestJob` in production. */
export const FORMAT_REGISTRY: FormatRegistry = {
  stream: STREAM_FORMATS,
  archive: ARCHIVE_FORMATS,
  workspace: WORKSPACE_FORMATS,
}

/**
 * Every type id a parsed file can carry in `parseSettings.type`, plus
 * 'unknown' for undetectable content. Derived — adding a format extends
 * this union automatically.
 */
export type FormatTypeId =
  | (typeof STREAM_FORMATS)[number]['ids'][number]
  | (typeof ARCHIVE_FORMATS)[number]['id']
  | 'unknown'

/** The format's name as people know it ("Tobii Pro Lab"), from a persisted
 *  type id; the id itself for one no format claims. */
export function formatDisplayName(typeId: string): string {
  const stream = STREAM_FORMATS.find(def => def.ids.some(id => id === typeId))
  const archive = ARCHIVE_FORMATS.find(def => def.id === typeId)
  return stream?.displayName ?? archive?.displayName ?? typeId
}

/**
 * The way to get capability `c` in the app: its own remedy, else importing
 * the recordings from a format that brings it (`brings`), each named with
 * what its export must hold; null when neither exists. The one source of
 * the import remedies: UI, `inspect`, `help capabilities` and the docs.
 */
export function remedyOf(c: CapabilityDef): CapabilityRemedy | null {
  if (c.remedy) return c.remedy
  const from = bringerExports(c.key)
  return from ? { text: `Import the recordings again from ${from}.` } : null
}

/**
 * "a Tobii Pro Lab project, or Tobii Pro Lab exports with the gaze point of
 * each eye": the formats that bring `key`, a folder by name and a file format
 * as its exports, each with what it must hold; '' for none.
 */
export const bringerExports = (key: CapabilityKey): string =>
  [
    ...ARCHIVE_FORMATS.flatMap(def => def.brings.filter(b => b.key === key).map(b => `a ${def.displayName}${b.when ? ` with ${b.when}` : ''}`)),
    ...STREAM_FORMATS.flatMap(def => def.brings.filter(b => b.key === key).map(b => `${def.displayName} exports${b.when ? ` with ${b.when}` : ''}`)),
  ].join(', or ')

/**
 * Resolve the probe's type id against the registry, or 'unknown'.
 * Convenience over `detectStreamFormat` for diagnostics and tests.
 */
export function detectTypeId(probe: SourceProbe): FormatTypeId {
  return (detectStreamFormat(STREAM_FORMATS, probe)?.typeId ??
    'unknown') as FormatTypeId
}

/**
 * Detect the probe's stream format and assemble its `ParseSettings`
 * (without user input — the job adds that after prompting).
 * @throws Error('Unknown file type') when no format claims the probe.
 */
export function classifyProbe(probe: SourceProbe): ParseSettings {
  const match = detectStreamFormat(STREAM_FORMATS, probe)
  if (!match) throw new Error('Unknown file type')
  return buildParseSettings(match.def, match.typeId, probe, '')
}
