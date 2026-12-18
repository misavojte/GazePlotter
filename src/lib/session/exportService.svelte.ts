import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { DataType } from '$lib/data/types'
import type { ErrorService } from '$lib/errors'
import type { GridState } from '$lib/workspace/grid/gridState.svelte'
import type { IngestService } from './ingestService.svelte'
import type { ToastState } from '$lib/toaster/toastState.svelte'
import {
  buildScanGraph,
  buildTabularExport,
  buildWorkspace,
  type ExportPayload,
} from '$lib/data/export/controller'
import { segmentTable, type SegmentSelection } from '$lib/data/export/mappers/segments'
import { eventTable, type EventSelection } from '$lib/data/export/mappers/events'
import type { ExportTable } from '$lib/data/export/mappers/utils'
import type { CsvFormatOptions } from '$lib/data/export/encoders/csv'
import { writeBlobZip } from '$lib/data/zip/blobZip'
import {
  type MetricDataExportOptions,
  exportMetrics,
  notRecordedText,
  notComputedText,
} from '$lib/data/export/mappers/metrics'
import type { SaveFile } from './download'
import type { NoAoiHandling } from '$lib/metrics/core/noAoi'
import type { ExportProgress } from '$lib/data/export/progress'
import { analysisToOperations, exportAnalysis, renamesLeftOut } from '$lib/data/analysis'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import { countText } from '$lib/shared/format'

type ExportServiceDeps = {
  engine: DataEngine
  errorService: Pick<ErrorService, 'report'>
  grid: GridState
  ingest: IngestService
  toastState: Pick<ToastState, 'addSuccess'>
  /** Session-resolved `saveFile` embedding option (web: anchor download). */
  saveFile: SaveFile
}

/** What a tabular export delivers, and for which stimuli and participants (at least one each). */
type TabularExportOptions = {
  fileName: string
  exportType: 'csv' | 'individual-csv'
  stimulusIds: ReadonlySet<string>
  participantIds: ReadonlySet<string>
  csvOptions?: CsvFormatOptions
}

export type SegmentedExportOptions = SegmentSelection & TabularExportOptions

export type EventExportOptions = EventSelection & TabularExportOptions

export type ScangraphExportOptions = {
  fileName: string
  stimulusId: number
  /** Fold consecutive same-AOI fixations ("AABBC" → "ABC") before export. */
  collapsed: boolean
  /** Which fixations in no AOI the strings keep. */
  noAoi: NoAoiHandling
}

export type FigureBatchExportOptions = {
  fileName: string
  /** Rendered figure images, already encoded; names are complete zip entry names. */
  files: Array<{ name: string; content: Blob }>
  /** How many figures the user selected — the toast reports partial coverage. */
  requestedCount: number
}

export class ExportService {
  progress = $state<{ position: number; total: number; name: string } | null>(null)

  /** Progress sink handed to the builders. */
  private readonly track: ExportProgress = (position, total, name) => {
    this.progress = { position, total, name }
  }

  constructor(private readonly deps: ExportServiceDeps) {}

  private getExportData(): DataType {
    const data = this.deps.engine.toDataType()
    if (!data) throw new Error('Data engine metadata or segments not available')
    return data
  }

  /** Single delivery point; owns the extension-join policy. False: the
   *  user cancelled the host's save dialog, nothing was exported. */
  private deliver({ content, extension }: ExportPayload, fileName: string): Promise<boolean> {
    const finalName = fileName.endsWith(extension)
      ? fileName
      : fileName + extension
    return this.deps.saveFile(content, finalName, extension)
  }

  private resolveFileName(fileName: string): string {
    const trimmed = fileName.trim()
    if (trimmed.length === 0) {
      throw new Error('File name cannot be empty')
    }
    return trimmed
  }

  /** `action` resolves whether the file was delivered: a cancelled save
   *  dialog is no export, and says nothing. */
  private async runExport(
    action: () => Promise<boolean>,
    /** A thunk resolves AFTER the action, so the message can report what the
     *  export actually produced (e.g. the row count). */
    successMessage: string | (() => string),
    context?: Record<string, unknown>
  ): Promise<boolean> {
    try {
      if (!(await action())) return false
      this.deps.toastState.addSuccess(
        typeof successMessage === 'function' ? successMessage() : successMessage
      )
      return true
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Export failed unexpectedly'
      this.deps.errorService.report({
        origin: 'export',
        severity: 'recoverable',
        userMessage: message,
        cause: error,
        context,
      })
      return false
    } finally {
      this.progress = null
    }
  }

  /** The workspace as one `.gazeplotter` file (see WorkspaceFile for saving),
   *  and the media files whose bytes could not be read, by name: the file
   *  keeps everything else, and opening it says which media is missing. */
  async buildWorkspaceFile(): Promise<{ content: Blob; leftOutMedia: string[] }> {
    // The evidence is per imported row and the libraries hold who joins
    // whom, so the dataset is saved as it is.
    const { content, skippedMedia } = await buildWorkspace(
      this.getExportData(),
      this.deps.grid.items,
      this.deps.ingest.reads,
      this.deps.engine.files
    )
    return {
      content,
      leftOutMedia: skippedMedia.map(id => this.deps.engine.metadata?.media.fileName[id] ?? ''),
    }
  }

  /** Shared shell of the two tabular exports. */
  private exportCsvOrZip(
    options: SegmentedExportOptions | EventExportOptions,
    context: Record<string, unknown>,
    kind: '' | 'event ',
    table: (data: DataType) => ExportTable
  ): Promise<boolean> {
    // The toast names what was delivered: the user picks it up in Downloads.
    let delivered = ''
    return this.runExport(
      async () => {
        if (options.stimulusIds.size === 0) {
          throw new Error('Select at least one stimulus to export')
        }
        if (options.participantIds.size === 0) {
          throw new Error('Select at least one participant to export')
        }
        const data = this.getExportData()
        const fileName = this.resolveFileName(options.fileName)
        const payload = await buildTabularExport(
          options.exportType,
          fileName,
          kind,
          () => table(data),
          options.csvOptions,
          this.track
        )
        delivered = fileName.endsWith(payload.extension) ? fileName : fileName + payload.extension
        return this.deliver(payload, fileName)
      },
      () => `Exported ${delivered}`,
      context
    )
  }

  async exportSegmentedData(options: SegmentedExportOptions): Promise<boolean> {
    return this.exportCsvOrZip(
      options,
      {
        exportType: options.exportType,
        fileName: options.fileName,
        stimulusCount: options.stimulusIds.size,
        participantCount: options.participantIds.size,
        filterCategoryIds: options.filterCategoryIds
          ? Array.from(options.filterCategoryIds)
          : undefined,
        naming: options.naming ?? 'displayed',
      },
      '',
      data => segmentTable(data, options)
    )
  }

  async exportEventData(options: EventExportOptions): Promise<boolean> {
    return this.exportCsvOrZip(
      options,
      {
        exportType: options.exportType,
        fileName: options.fileName,
        stimulusCount: options.stimulusIds.size,
        participantCount: options.participantIds.size,
        naming: options.naming ?? 'displayed',
      },
      'event ',
      data => eventTable(data, options)
    )
  }

  async exportScangraph(options: ScangraphExportOptions): Promise<boolean> {
    let delivered = ''
    return this.runExport(
      async () => {
        const fileName = this.resolveFileName(options.fileName)
        const payload = buildScanGraph(this.deps.engine, options.stimulusId, { collapsed: options.collapsed, noAoi: options.noAoi })
        delivered = fileName.endsWith(payload.extension) ? fileName : fileName + payload.extension
        return this.deliver(payload, fileName)
      },
      () => `Exported ${delivered}`,
      {
        exportType: 'scangraph',
        fileName: options.fileName,
        stimulusId: options.stimulusId,
      }
    )
  }

  /** Deliver pre-rendered figure images: a single requested figure as a bare
   *  image, several bundled into one ZIP. Rendering happens in the modal
   *  (figures are live Svelte components); this owns the packaging, delivery,
   *  and user acknowledgement. */
  async exportFigures(options: FigureBatchExportOptions): Promise<boolean> {
    return this.runExport(
      async () => {
        if (options.files.length === 0) {
          throw new Error('No figures could be rendered for export')
        }
        const fileName = this.resolveFileName(options.fileName)

        if (options.requestedCount === 1) {
          const file = options.files[0]
          const extension = file.name.slice(file.name.lastIndexOf('.'))
          return this.deliver({ content: file.content, extension }, fileName)
        }

        const { blob } = await writeBlobZip(options.files)
        return this.deliver({ content: blob, extension: '.zip' }, fileName)
      },
      () => {
        const count = options.files.length
        return count === options.requestedCount
          ? `Exported ${countText(count, 'figure')}`
          : `Exported ${count} of ${options.requestedCount} figures`
      },
      {
        exportType: 'figures',
        fileName: options.fileName,
        figureCount: options.files.length,
        requestedCount: options.requestedCount,
      }
    )
  }

  /** The workspace's analysis (renames, joins, selections, metrics) as
   *  operations, one a line: what `gazeplotter set study --do <file>` replays
   *  onto new recordings, and the app's own words for each change. */
  private operationsText(): string {
    const data = this.deps.engine.toDataType()
    if (!data) throw new Error('No data to describe')
    const header = `# GazePlotter ${GAZEPLOTTER_VERSION}: gazeplotter set <study> <recordings> --do <this file>`
    return [header, ...renamesLeftOut(data).map(line => `# ${line}`), ...analysisToOperations(exportAnalysis(data), data), ''].join('\n')
  }

  async exportAnalysis(fileName: string): Promise<boolean> {
    let delivered = ''
    return this.runExport(
      async () => {
        const name = this.resolveFileName(fileName)
        delivered = name.endsWith('.txt') ? name : `${name}.txt`
        return this.deliver({ content: this.operationsText(), extension: '.txt' }, name)
      },
      () => `Exported ${delivered}`,
      { exportType: 'analysis', fileName }
    )
  }

  async exportMetricData(
    options: MetricDataExportOptions
  ): Promise<boolean> {
    let exportedRows = 0
    let leftOutRecordings: { reason: string }[] = []
    let unrecorded = ''
    let notComputed: { metric: string; stimulus: string; cause: string }[] = []
    return this.runExport(async () => {
      if (options.metricInstanceIds.length === 0) {
        throw new Error('Select at least one metric to export')
      }
      if (options.stimulusIds.length === 0) {
        throw new Error('Select at least one stimulus to export')
      }
      if (options.participantIds.length === 0) {
        throw new Error('Select at least one participant to export')
      }

      const fileName = this.resolveFileName(options.fileName)
      const result = await exportMetrics(
        this.deps.engine,
        {
          ...options,
          fileName,
        },
        this.track
      )
      exportedRows = result.rows
      leftOutRecordings = result.leftOut
      unrecorded = result.notRecorded.length > 0 ? notRecordedText(result.notRecorded.length, result.reads) : ''
      notComputed = result.notComputed

      if (options.includeCodebook && result.codebookContent !== null) {
        // The codebook documents the table; the operations replay it (CLI),
        // so the two travel together.
        const { blob } = await writeBlobZip([
          { name: `${fileName}.csv`, content: result.dataContent },
          { name: `${fileName}-codebook.csv`, content: result.codebookContent },
          { name: `${fileName}.analysis.txt`, content: this.operationsText() },
        ])
        return this.deliver({ content: blob, extension: '.zip' }, fileName)
      }
      return this.deliver({ content: result.dataContent, extension: '.csv' }, fileName)
    },
      () => {
        const metricCount = options.metricInstanceIds.length
        const stimulusCount = options.stimulusIds.length
        // Never silent: recordings an event range found no range in are said.
        const left = leftOutRecordings.length
          ? `; ${countText(leftOutRecordings.length, 'recording')} left out (${leftOutRecordings[0].reason})`
          : ''
        // Recordings not recorded for these metrics have no rows, as in the CLI.
        const none = unrecorded ? `; ${unrecorded} left out` : ''
        // A metric the AOIs of a stimulus refuse: never a silent gap.
        const shared = notComputed.length ? `; ${notComputedText(notComputed)}` : ''
        return `Exported ${exportedRows} rows (${countText(metricCount, 'metric')} across ${countText(stimulusCount, 'stimulus', 'stimuli')})${left}${none}${shared}`
      },
      {
        exportType: 'metric-data',
        fileName: options.fileName,
        metricCount: options.metricInstanceIds.length,
        stimulusCount: options.stimulusIds.length,
        participantCount: options.participantIds.length,
        format: options.format,
      }
    )
  }
}
