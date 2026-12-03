import type {
  DataType,
  DatasetExclusionNotice,
  EventChannelMeta,
  MergeLogEntry,
} from '$lib/data/types'
import type { DataCapabilities } from '$lib/data/types'
import type { EventBufferReader } from '$lib/data/binary'
import type { ErrorRecord } from '$lib/errors'
import type { FileInputType, FileMetadataType } from '$lib/data/ingest/types'
import { sumFileSizes } from '$lib/shared/format'
import { describePairingError } from '$lib/data/intervalPairing'
import { escapeCsvField } from '$lib/data/export/encoders/csv'
import { naturalCompare } from '$lib/shared/naturalCompare'

type MetadataSource = Pick<DataType, 'aois' | 'participants' | 'stimuli'> & {
  eventData: EventChannelMeta
}

type BrowserPerformanceMemory = {
  usedJSHeapSize: number
  totalJSHeapSize: number
  jsHeapSizeLimit: number
}

export interface MetadataMemoryInfo {
  used: number
  total: number
  limit: number
  available: boolean
}

interface MetadataAoiCount {
  stimulusName: string
  count: number
}

interface MetadataEventCount {
  stimulusName: string
  channels: number
  events: number
}

export interface MetadataOverview {
  numberOfStimuli: number
  numberOfParticipants: number
  segmented: boolean
  spatial: boolean
  event: boolean
  aoiCounts: {
    perStimulus: MetadataAoiCount[]
    total: number
  }
  eventCounts: {
    perStimulus: MetadataEventCount[]
    /** Distinct channel names across all stimuli (channels are often shared). */
    distinctChannels: number
    /** Total event occurrences across every channel and participant. */
    totalEvents: number
  }
}

export interface MetadataFormatters {
  formatDate: (value: string) => string
  formatDuration: (value: number) => string
  formatFileSize: (value: number) => string
}

export interface MetadataReportInput {
  overview: MetadataOverview
  memoryInfo: MetadataMemoryInfo
  currentFileInput: FileInputType | null
  isSameAsSource: boolean
  fileMetadata: FileMetadataType | null
  hasValidData: boolean
  recentErrors: ErrorRecord[]
  dataExclusions: DatasetExclusionNotice[]
  /** Active entity merges (PLANMERGE.md) — the reproducibility record of which
      stimuli/participants were combined. Absent/empty when nothing was merged. */
  merges?: MergeLogEntry[]
}

/** One line of the report: a label and its value. */
export interface MetadataRow {
  label: string
  value: string | number
  /** error: a failure's message; mono: verbatim text; pre: a block (stack, context). */
  tone?: 'error' | 'mono' | 'pre'
}

/** One card on screen, one run of lines in the CSV. */
export type MetadataBlock =
  | { rows: MetadataRow[]; failure?: boolean }
  | { columns: string[]; cells: (string | number)[][] }
  | { note: string; warning?: boolean }

export interface MetadataSection {
  title: string
  blocks: MetadataBlock[]
}

function createEmptyMetadataOverview(): MetadataOverview {
  return {
    numberOfStimuli: 0,
    numberOfParticipants: 0,
    segmented: false,
    spatial: false,
    event: false,
    aoiCounts: {
      perStimulus: [],
      total: 0,
    },
    eventCounts: {
      perStimulus: [],
      distinctChannels: 0,
      totalEvents: 0,
    },
  }
}

function createEmptyMemoryInfo(): MetadataMemoryInfo {
  return {
    used: 0,
    total: 0,
    limit: 0,
    available: false,
  }
}

function areArraysEqual<T>(left: readonly T[], right: readonly T[]): boolean {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  )
}

function isBrowserPerformanceMemory(
  value: unknown
): value is BrowserPerformanceMemory {
  return (
    typeof value === 'object' &&
    value !== null &&
    'usedJSHeapSize' in value &&
    typeof value.usedJSHeapSize === 'number' &&
    'totalJSHeapSize' in value &&
    typeof value.totalJSHeapSize === 'number' &&
    'jsHeapSizeLimit' in value &&
    typeof value.jsHeapSizeLimit === 'number'
  )
}

export function formatMetadataDate(isoString: string): string {
  return new Date(isoString).toLocaleString()
}

export function buildMetadataExportFileName(date: Date): string {
  return `GazePlotter_Metadata_${date.toISOString().split('T')[0]}.csv`
}

export function isCurrentParsingSameAsSource(
  currentFileInput: FileInputType | null,
  fileMetadata: FileMetadataType | null
): boolean {
  if (currentFileInput === null || fileMetadata === null) {
    return false
  }

  return (
    currentFileInput.parseDate === fileMetadata.parseDate &&
    areArraysEqual(currentFileInput.fileNames, fileMetadata.fileNames) &&
    areArraysEqual(currentFileInput.fileSizes, fileMetadata.fileSizes)
  )
}

export function buildMetadataOverview(
  metadata: MetadataSource | null | undefined,
  capabilities: DataCapabilities = {
    segmented: false,
    spatial: false,
    event: false,
  },
  eventReader: EventBufferReader | null = null
): MetadataOverview {
  if (metadata === null || metadata === undefined) {
    return createEmptyMetadataOverview()
  }

  const perStimulus = metadata.stimuli.data.map((stimulus, index) => {
    return {
      stimulusName: stimulus[0] ?? '',
      count: metadata.aois.data[index]?.length ?? 0,
    }
  })

  const ed = metadata.eventData
  const eventPerStimulus: MetadataEventCount[] = metadata.stimuli.data.map(
    (stimulus, index) => {
      const channels = ed?.data?.[index]?.length ?? 0
      let events = 0
      for (let c = 0; c < channels; c++) {
        events += eventReader?.getChannelOccurrenceCount(index, c) ?? 0
      }
      return { stimulusName: stimulus[0] ?? '', channels, events }
    }
  )
  const distinctChannels = new Set(
    (ed?.data ?? []).flatMap(defs => (defs ?? []).map(def => def[0]))
  ).size

  return {
    numberOfStimuli: metadata.stimuli.data.length,
    numberOfParticipants: metadata.participants.data.length,
    segmented: capabilities.segmented,
    spatial: capabilities.spatial,
    event: capabilities.event,
    aoiCounts: {
      perStimulus,
      total: perStimulus.reduce((sum, stimulus) => sum + stimulus.count, 0),
    },
    eventCounts: {
      perStimulus: eventPerStimulus,
      distinctChannels,
      totalEvents: eventPerStimulus.reduce((sum, s) => sum + s.events, 0),
    },
  }
}

export function getMetadataMemoryInfo(
  performanceInfo: unknown
): MetadataMemoryInfo {
  if (
    typeof performanceInfo !== 'object' ||
    performanceInfo === null ||
    !('memory' in performanceInfo) ||
    !isBrowserPerformanceMemory(performanceInfo.memory)
  ) {
    return createEmptyMemoryInfo()
  }

  return {
    used: performanceInfo.memory.usedJSHeapSize,
    total: performanceInfo.memory.totalJSHeapSize,
    limit: performanceInfo.memory.jsHeapSizeLimit,
    available: true,
  }
}

export function formatMemoryUtilization(
  memoryInfo: Pick<MetadataMemoryInfo, 'available' | 'limit' | 'used'>
): string {
  if (!memoryInfo.available || memoryInfo.limit <= 0) {
    return '0.0% of limit'
  }

  return `${((memoryInfo.used / memoryInfo.limit) * 100).toFixed(1)}% of limit`
}

const yesNo = (value: boolean) => (value ? 'Yes' : 'No')

const fileTable = (files: { fileNames: readonly string[]; fileSizes: readonly number[] }, size: (bytes: number) => string): MetadataBlock => ({
  columns: ['File', 'Size'],
  cells: files.fileNames.map((name, i) => [name, size(files.fileSizes[i] ?? 0)]),
})

/**
 * The whole report, once: the dialog draws these sections and the CSV export
 * writes the same ones, so the two cannot drift apart.
 */
export function buildMetadataReport(
  input: MetadataReportInput,
  format: MetadataFormatters
): MetadataSection[] {
  const { overview, fileMetadata, currentFileInput, memoryInfo } = input
  const sections: MetadataSection[] = []
  const section = (title: string, ...blocks: (MetadataBlock | false | undefined)[]) =>
    sections.push({ title, blocks: blocks.filter((block): block is MetadataBlock => !!block) })

  section(
    'Data overview',
    {
      rows: [
        { label: 'Stimuli', value: String(overview.numberOfStimuli) },
        { label: 'Participants', value: String(overview.numberOfParticipants) },
        { label: 'AOIs', value: String(overview.aoiCounts.total) },
        { label: 'Event channels', value: String(overview.eventCounts.distinctChannels) },
        { label: 'Events', value: String(overview.eventCounts.totalEvents) },
        { label: 'Segmented', value: yesNo(overview.segmented) },
        { label: 'Spatial', value: yesNo(overview.spatial) },
        { label: 'Event', value: yesNo(overview.event) },
      ],
    },
    overview.aoiCounts.perStimulus.length > 0 && {
      columns: ['Stimulus', 'AOIs'],
      cells: overview.aoiCounts.perStimulus.map(s => [s.stimulusName, s.count]),
    },
    overview.eventCounts.distinctChannels > 0 && {
      columns: ['Stimulus', 'Event channels', 'Events'],
      cells: overview.eventCounts.perStimulus.map(s => [s.stimulusName, s.channels, s.events]),
    }
  )

  if (input.dataExclusions.length > 0) {
    const groups = input.dataExclusions.length
    section(
      'Excluded data (malformed interval markers)',
      {
        note: `${groups} participant-stimulus group${groups > 1 ? 's were' : ' was'} excluded because their interval markers did not pair. Their gaze data is not part of the dataset.`,
        warning: true,
      },
      {
        columns: ['Stimulus', 'Participant', 'Issue', 'Time / s'],
        cells: [...input.dataExclusions]
          .sort((a, b) => naturalCompare(a.stimulus, b.stimulus))
          .flatMap(notice =>
            notice.issues.map(issue => [
              notice.stimulus,
              notice.participant,
              describePairingError(issue.kind),
              issue.timeSeconds.toFixed(2),
            ])
          ),
      }
    )
  }

  if (input.merges && input.merges.length > 0) {
    section('Merges (reversible identity corrections)', {
      columns: ['Axis', 'Kept id', 'Merged in', 'When'],
      cells: input.merges.map(merge => [
        merge.axis,
        merge.representativeId,
        merge.members.map(member => member.displayedName).join(' + '),
        new Date(merge.at).toISOString(),
      ]),
    })
  }

  if (currentFileInput !== null && !input.isSameAsSource) {
    section(
      'Current parsing',
      fileTable(currentFileInput, format.formatFileSize),
      {
        rows: [
          { label: 'Total file size', value: format.formatFileSize(sumFileSizes(currentFileInput.fileSizes)) },
          { label: 'Parse date', value: format.formatDate(currentFileInput.parseDate) },
        ],
      }
    )
  }

  const source = 'Source parsing (original eye tracking export)'
  if (fileMetadata === null) {
    section(source, {
      note: input.hasValidData
        ? 'This data was parsed before GazePlotter version 1.7.0, so the original parsing metadata is not available.'
        : 'No data has been loaded.',
    })
  } else {
    const totalSize = format.formatFileSize(sumFileSizes(fileMetadata.fileSizes))
    const build = [
      { label: 'GazePlotter version', value: fileMetadata.gazePlotterVersion },
      { label: 'Client', value: fileMetadata.clientUserAgent, tone: 'mono' as const },
    ]
    if (fileMetadata.status === 'failure') {
      section(
        `${source}: failed`,
        {
          failure: true,
          rows: [
            { label: 'Error message', value: fileMetadata.userMessage, tone: 'error' },
            ...(fileMetadata.debugMessage !== fileMetadata.userMessage
              ? [{ label: 'Debug message', value: fileMetadata.debugMessage }]
              : []),
            { label: 'Error ID', value: fileMetadata.errorId },
            { label: 'Error time', value: format.formatDate(fileMetadata.errorCreatedAt) },
            ...(fileMetadata.stack
              ? [{ label: 'Error details', value: fileMetadata.stack, tone: 'pre' as const }]
              : []),
          ],
        },
        fileTable(fileMetadata, format.formatFileSize),
        {
          rows: [
            { label: 'Total file size', value: totalSize },
            ...(fileMetadata.attemptedParseDuration !== undefined
              ? [{ label: 'Attempted parse duration', value: format.formatDuration(fileMetadata.attemptedParseDuration) }]
              : []),
            { label: 'Failure date', value: format.formatDate(fileMetadata.parseDate) },
            ...build,
          ],
        }
      )
    } else {
      const settings = fileMetadata.parseSettings
      section(
        source,
        fileTable(fileMetadata, format.formatFileSize),
        {
          rows: [
            { label: 'Total file size', value: totalSize },
            { label: 'Parse duration', value: format.formatDuration(fileMetadata.parseDuration) },
            { label: 'Parse date', value: format.formatDate(fileMetadata.parseDate) },
            ...build,
          ],
        },
        {
          rows: [
            { label: 'Format', value: settings.type },
            { label: 'Row delimiter', value: JSON.stringify(settings.rowDelimiter), tone: 'mono' },
            { label: 'Column delimiter', value: JSON.stringify(settings.columnDelimiter), tone: 'mono' },
            ...(settings.userInputSetting ? [{ label: 'Answer', value: settings.userInputSetting }] : []),
            ...(fileMetadata.warnings ?? []).map(note => ({ label: 'Note', value: note })),
          ],
        }
      )
    }
  }

  if (input.recentErrors.length > 0) {
    section(
      'Recent errors',
      ...[...input.recentErrors].reverse().map(error => ({
        rows: [
          { label: `[${error.origin}] ${error.severity}`, value: format.formatDate(error.createdAt) },
          { label: 'User message', value: error.userMessage, tone: 'error' as const },
          { label: 'Debug message', value: error.debugMessage },
          ...(error.context
            ? [{ label: 'Context', value: JSON.stringify(error.context, null, 2), tone: 'pre' as const }]
            : []),
        ],
      }))
    )
  }

  if (memoryInfo.available) {
    section('RAM usage', {
      rows: [
        { label: 'JS heap used', value: format.formatFileSize(memoryInfo.used) },
        { label: 'JS heap allocated', value: format.formatFileSize(memoryInfo.total) },
        { label: 'JS heap limit', value: format.formatFileSize(memoryInfo.limit) },
        { label: 'Memory utilization', value: formatMemoryUtilization(memoryInfo) },
      ],
    })
  }

  return sections
}

/** The report as CSV: a heading line per section, then its blocks' lines. */
export function metadataReportCsv(sections: MetadataSection[], generatedAt: string): string {
  const line = (...cells: (string | number)[]) => cells.map(cell => escapeCsvField(cell)).join(',')
  const lines = ['GazePlotter Metadata Export', line('Generated', generatedAt), '']
  for (const { title, blocks } of sections) {
    lines.push(line('Section', title))
    for (const block of blocks) {
      if ('rows' in block) lines.push(...block.rows.map(row => line(row.label, row.value)))
      else if ('columns' in block) lines.push(line(...block.columns), ...block.cells.map(cells => line(...cells)))
      else lines.push(line('Note', block.note))
    }
    lines.push('')
  }
  return `${lines.join('\n')}\n`
}
