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
import { generateMetadataForBatchCsv, generateUnifiedCsv } from '$lib/data/export/mappers/segments'
import { generateEventBatchCsv, generateEventUnifiedCsv } from '$lib/data/export/mappers/events'
import type { CsvFormatOptions } from '$lib/data/export/encoders/csv'
import { writeBlobZip } from '$lib/data/zip/blobZip'
import { unfoldMerges } from '$lib/data/merge/applyMerges'
import { getStimulus } from '$lib/data/engine'
import type { ExportNaming } from '$lib/data/export/types'
import {
  type MetricDataExportOptions,
  exportMetrics,
  noFixationText,
} from '$lib/data/export/mappers/metrics'
import type { SaveFile } from './download'
import type { ExportProgress } from '$lib/data/export/progress'
import { analysisToOperations, exportAnalysis } from '$lib/data/analysis'
import { GAZEPLOTTER_VERSION } from '$lib/version'

type ExportServiceDeps = {
  engine: DataEngine
  errorService: Pick<ErrorService, 'report'>
  grid: GridState
  ingest: IngestService
  toastState: Pick<ToastState, 'addSuccess'>
  /** Session-resolved `saveFile` embedding option (web: anchor download). */
  saveFile: SaveFile
}

export type SegmentedExportOptions = {
  fileName: string
  exportType: 'csv' | 'individual-csv'
  stimulusIds: Set<string>
  participantIds: Set<string>
  filterCategoryIds?: Set<number>
  /** Displayed AOI names the AOI column keeps; unset = every AOI. */
  keepAoiNames?: Set<string>
  csvOptions?: CsvFormatOptions
  naming?: ExportNaming
}

export type EventExportOptions = {
  fileName: string
  exportType: 'csv' | 'individual-csv'
  stimulusIds: Set<string>
  participantIds: Set<string>
  /** Displayed channel names to keep; unset = every channel. */
  channelNames?: Set<string>
  csvOptions?: CsvFormatOptions
  naming?: ExportNaming
}

export type ScangraphExportOptions = {
  fileName: string
  stimulusId: number
  /** Fold consecutive same-AOI fixations ("AABBC" → "ABC") before export. */
  collapsed: boolean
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
    const meta = this.deps.engine.metadata
    const segments = this.deps.engine.segments
    if (!meta || !segments) {
      throw new Error('Data engine metadata or segments not available')
    }
    // Re-stitch the binary stores the engine holds outside `metadata` back
    // into the serializable shape: segments and the event occurrence buffers.
    return {
      ...meta,
      segments,
      eventData: {
        ...meta.eventData,
        events: this.deps.engine.getEventBuffersJson(),
      },
    }
  }

  /** Single delivery point; owns the extension-join policy. */
  private deliver({ content, extension }: ExportPayload, fileName: string): void {
    const finalName = fileName.endsWith(extension)
      ? fileName
      : fileName + extension
    this.deps.saveFile(content, finalName, extension)
  }

  private resolveFileName(fileName: string): string {
    const trimmed = fileName.trim()
    if (trimmed.length === 0) {
      throw new Error('File name cannot be empty')
    }
    return trimmed
  }

  private async runExport(
    action: () => void | Promise<void>,
    /** A thunk resolves AFTER the action, so the message can report what the
     *  export actually produced (e.g. the row count). */
    successMessage: string | (() => string),
    context?: Record<string, unknown>
  ): Promise<boolean> {
    try {
      await action()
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

  /** The workspace as one `.gazeplotter` file (see WorkspaceFile for saving).
   *  Throws when a medium's bytes cannot be read: a file missing them is no
   *  save. */
  async buildWorkspaceFile(): Promise<Blob> {
    // Original-on-disk (PLANMERGE §4): persist the pristine pre-merge data +
    // the merge log, not the folded working view. `unfoldMerges` is a no-op
    // when nothing is merged. The merged view is re-derived on load.
    const { content, skippedMedia } = await buildWorkspace(
      unfoldMerges(this.getExportData()),
      this.deps.grid.items,
      this.deps.ingest.metadata,
      this.deps.engine.media
    )
    if (skippedMedia.length > 0) {
      const names = skippedMedia
        .map(id => getStimulus(this.deps.engine, id).displayedName)
        .join(', ')
      throw new Error(
        `Reference media for ${names} could not be read (its file may have moved). Reattach it in Edit stimuli & selections, then save again.`
      )
    }
    return content
  }

  /** Shared shell of the two tabular exports. */
  private exportCsvOrZip(
    options: Pick<
      SegmentedExportOptions,
      'fileName' | 'exportType' | 'stimulusIds' | 'participantIds' | 'naming'
    >,
    context: Record<string, unknown>,
    kind: '' | 'event ',
    unified: (data: DataType, naming: ExportNaming) => string,
    batch: (
      data: DataType,
      naming: ExportNaming
    ) => Array<{ fileName: string; content: string }>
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
        const naming = options.naming ?? 'displayed'
        const payload = await buildTabularExport(
          options.exportType,
          fileName,
          kind,
          () => unified(data, naming),
          () => batch(data, naming),
          this.track
        )
        this.deliver(payload, fileName)
        delivered = fileName.endsWith(payload.extension) ? fileName : fileName + payload.extension
      },
      () => `Exported ${delivered}`,
      context
    )
  }

  async exportSegmentedData(options: SegmentedExportOptions): Promise<boolean> {
    const { stimulusIds, participantIds, filterCategoryIds, keepAoiNames, csvOptions } = options
    const args = [stimulusIds, participantIds, filterCategoryIds, keepAoiNames, csvOptions] as const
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
      (data, naming) => generateUnifiedCsv(data, ...args, naming),
      (data, naming) => generateMetadataForBatchCsv(data, ...args, naming)
    )
  }

  async exportEventData(options: EventExportOptions): Promise<boolean> {
    const args = [
      options.stimulusIds,
      options.participantIds,
      options.channelNames,
      options.csvOptions,
    ] as const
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
      (data, naming) => generateEventUnifiedCsv(data, ...args, naming),
      (data, naming) => generateEventBatchCsv(data, ...args, naming)
    )
  }

  async exportScangraph(options: ScangraphExportOptions): Promise<boolean> {
    let delivered = ''
    return this.runExport(
      () => {
        const fileName = this.resolveFileName(options.fileName)
        const payload = buildScanGraph(this.deps.engine, options.stimulusId, options.collapsed)
        this.deliver(payload, fileName)
        delivered = fileName.endsWith(payload.extension) ? fileName : fileName + payload.extension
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
          this.deliver({ content: file.content, extension }, fileName)
          return
        }

        const { blob } = await writeBlobZip(options.files)
        this.deliver({ content: blob, extension: '.zip' }, fileName)
      },
      () => {
        const count = options.files.length
        return count === options.requestedCount
          ? `Exported ${count} ${count === 1 ? 'figure' : 'figures'}`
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

  /** The workspace's analysis (renames, merges, selections, metrics) as
   *  operations, one a line: what `gazeplotter set study --do <file>` replays
   *  onto new recordings, and the app's own words for each change. */
  private operationsText(): string {
    const data = this.deps.engine.toDataType()
    if (!data) throw new Error('No data to describe')
    const header = `# GazePlotter ${GAZEPLOTTER_VERSION}: gazeplotter set <study> <recordings> --do <this file>`
    return [header, ...analysisToOperations(exportAnalysis(data)), ''].join('\n')
  }

  async exportAnalysis(fileName: string): Promise<boolean> {
    let delivered = ''
    return this.runExport(
      () => {
        const name = this.resolveFileName(fileName)
        this.deliver({ content: this.operationsText(), extension: '.txt' }, name)
        delivered = name.endsWith('.txt') ? name : `${name}.txt`
      },
      () => `Exported ${delivered}`,
      { exportType: 'analysis', fileName }
    )
  }

  /** `buildContent` runs inside the shell so its failures report normally. */
  async exportMetadataReport(options: {
    fileName: string
    buildContent: () => string
  }): Promise<boolean> {
    let delivered = ''
    return this.runExport(
      () => {
        const name = this.resolveFileName(options.fileName)
        this.deliver({ content: options.buildContent(), extension: '.csv' }, name)
        delivered = name.endsWith('.csv') ? name : `${name}.csv`
      },
      () => `Exported ${delivered}`,
      { exportType: 'metadata-report', fileName: options.fileName }
    )
  }

  async exportMetricData(
    options: MetricDataExportOptions
  ): Promise<boolean> {
    let exportedRows = 0
    let leftOutTrials: { reason: string }[] = []
    let unrecorded = 0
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
      leftOutTrials = result.leftOut
      unrecorded = result.noFixation.length

      if (options.includeCodebook && result.codebookContent !== null) {
        // The codebook documents the table; the operations replay it (CLI),
        // so the two travel together.
        const { blob } = await writeBlobZip([
          { name: `${fileName}.csv`, content: result.dataContent },
          { name: `${fileName}-codebook.csv`, content: result.codebookContent },
          { name: `${fileName}.analysis.txt`, content: this.operationsText() },
        ])
        this.deliver({ content: blob, extension: '.zip' }, fileName)
      } else {
        this.deliver({ content: result.dataContent, extension: '.csv' }, fileName)
      }
    },
      () => {
        const metricCount = options.metricInstanceIds.length
        const stimulusCount = options.stimulusIds.length
        // Never silent: trials an event range found no window in are said.
        const left = leftOutTrials.length
          ? `; ${leftOutTrials.length} ${leftOutTrials.length === 1 ? 'trial' : 'trials'} left out (${leftOutTrials[0].reason})`
          : ''
        // Trials with no fixation (not recorded) have no rows, as in the CLI.
        const none = unrecorded ? `; ${noFixationText(unrecorded)} left out` : ''
        return `Exported ${exportedRows} rows (${metricCount} ${metricCount === 1 ? 'metric' : 'metrics'} across ${stimulusCount} ${stimulusCount === 1 ? 'stimulus' : 'stimuli'})${left}${none}`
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
